#!/usr/bin/env python3
"""
Sync the local Domain Intelligence database with the Cloudflare dashboard (Worker + D1).

Split of responsibilities
=========================
* Local machine (this script, ``pbn_hunter``/``domain_intel``): data collection —
  Wayback, RDAP, HTTP checks, CSV imports. Long jobs that do not fit a Worker.
* Cloudflare D1: the user's decisions — shortlist/reject, niche/language/note,
  approval queue, filter presets, settings. Edited in the Cloudflare dashboard.

``sync`` = pull decisions from D1 → apply locally → run approved
auto-executable tasks locally (collect_data, create_workspace, template,
schedule) → recompute profiles → push profiles + task results to D1.
``init`` = first upload: also seeds D1 decisions/approvals/presets/settings
from the local database. After that D1 is the master for decisions.

Talks to D1 only through the official ``wrangler`` CLI (run from
``cloudflare/``), so credentials stay with ``wrangler login``.

CLI::

    python scripts/cf_sync.py init  [--local]
    python scripts/cf_sync.py sync  [--local] [--no-execute]
    python scripts/cf_sync.py push  [--local]          # profiles only
    python scripts/cf_sync.py sql out.sql [--init]     # write the push SQL, run nothing

``--local`` targets wrangler's local D1 (for testing with ``wrangler dev``).
Storage: the ``pbn_manager`` database (``--db`` / ``CLAUDE_SEO_PBN_DB``).
Output: JSON on stdout. Exit code 1 on error.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from collections import defaultdict
from typing import Optional

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPTS_DIR)

import domain_intel as di  # noqa: E402
import pbn_manager as pm  # noqa: E402

CF_DIR = os.path.join(os.path.dirname(SCRIPTS_DIR), "cloudflare")
D1_BINDING = "DB"
SQL_TYPES = {"number": "REAL", "bool": "INTEGER", "text": "TEXT", "date": "TEXT"}

# Tables whose master copy lives in D1 once the dashboard runs on Cloudflare.
D1_TABLES = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS decisions (
    domain TEXT PRIMARY KEY, user_status TEXT NOT NULL DEFAULT 'none', niche TEXT,
    language TEXT, user_note TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS approvals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, domain TEXT NOT NULL, action TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'pending',
    requested_by TEXT NOT NULL DEFAULT 'user', requested_at TEXT NOT NULL, decided_at TEXT,
    decision_note TEXT, executed_at TEXT, result TEXT);
CREATE TABLE IF NOT EXISTS filter_presets (
    name TEXT PRIMARY KEY, description TEXT, spec TEXT NOT NULL,
    builtin INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS intel_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bulk_previews (
    token TEXT PRIMARY KEY, action TEXT NOT NULL, targets TEXT NOT NULL, params TEXT NOT NULL,
    digest TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT);
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL,
    action TEXT NOT NULL, target TEXT, detail TEXT);
"""


# ---------------------------------------------------------------------------
# SQL helpers
# ---------------------------------------------------------------------------

def lit(value) -> str:
    """SQLite literal. Strings are quoted with '' escaping; never interpolated raw."""
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, (int, float)):
        return repr(float(value)) if isinstance(value, float) else str(value)
    if isinstance(value, (list, dict)):
        value = json.dumps(value, ensure_ascii=False, default=str)
    text = str(value).replace("\x00", "")
    return "'" + text.replace("'", "''") + "'"


def profiles_ddl() -> str:
    cols = ",\n    ".join(f"{name} {SQL_TYPES[ftype]}" for name, (ftype, _, _) in di.FIELDS.items()
                          if name != "domain")
    return ("DROP TABLE IF EXISTS profiles;\n"
            "CREATE TABLE profiles (\n    domain TEXT PRIMARY KEY,\n    " + cols +
            ",\n    owned INTEGER NOT NULL DEFAULT 0,\n    data TEXT NOT NULL,\n    detail TEXT NOT NULL\n);\n"
            "CREATE INDEX profiles_lifecycle ON profiles (lifecycle);\n"
            "CREATE INDEX profiles_traffic ON profiles (current_traffic);\n")


def meta_payload(conn) -> dict:
    return {
        "fields": [{"name": k, "type": t, "label": lbl, "group": g} for k, (t, lbl, g) in di.FIELDS.items()],
        "lifecycles": di.LIFECYCLES,
        "verification": di.VERIFICATION,
        "readiness": di.READINESS,
        "kinds": {"first_party": "Đã xác minh", "estimated": "Ước tính",
                  "seller_claimed": "Người bán khai", "historical": "Lịch sử"},
        "bulk_actions": di.BULK_ACTIONS,
        "approval_actions": {k: {"label": v[0], "auto": v[1]} for k, v in di.APPROVAL_ACTIONS.items()},
        "approval_bulk": di.APPROVAL_BULK,
        "user_statuses": list(di.USER_STATUSES),
        "setting_keys": list(di.DEFAULT_SETTINGS),
        "owned_only_actions": ["create_workspace", "deploy_site", "select_template", "publish_schedule",
                               "publish_article", "recover_content"],
        "workspaces": conn.execute("SELECT COUNT(*) FROM workspaces").fetchone()[0],
        "synced_at": di._now(),
    }


def _details(conn) -> dict:
    """Per-domain history for the detail panel, loaded in one pass per table."""
    out: dict = defaultdict(lambda: {"metrics": [], "checks": [], "top_url_rows": [], "geo_rows": []})
    for r in conn.execute("SELECT domain, metric, value, kind, source, measured_at FROM intel_metrics "
                          "ORDER BY metric, measured_at"):
        out[r["domain"]]["metrics"].append({k: r[k] for k in ("metric", "value", "kind", "source", "measured_at")})
    for r in conn.execute("SELECT domain, kind, checked_at, data FROM intel_checks ORDER BY checked_at DESC"):
        rows = out[r["domain"]]["checks"]
        if len(rows) < 4:
            rows.append({"kind": r["kind"], "checked_at": r["checked_at"], "data": json.loads(r["data"])})
    for r in conn.execute("SELECT * FROM intel_top_urls ORDER BY measured_at DESC, traffic DESC"):
        rows = out[r["domain"]]["top_url_rows"]
        if len(rows) < 20:
            rows.append({k: r[k] for k in ("url", "traffic", "keyword", "position", "source", "measured_at")})
    for r in conn.execute("SELECT * FROM intel_geo ORDER BY measured_at DESC, share DESC"):
        rows = out[r["domain"]]["geo_rows"]
        if len(rows) < 20:
            rows.append({k: r[k] for k in ("country", "share", "traffic", "source", "measured_at")})
    for r in conn.execute("SELECT domain, path FROM workspaces"):
        out[r["domain"]]["workspace"] = {"path": r["path"]}
    return out


def build_push_sql(conn, *, init: bool = False, approval_updates: Optional[list] = None) -> tuple[str, int]:
    """Full SQL script for D1. Returns (sql, profile_count)."""
    rows = di.profiles(conn)
    details = _details(conn)
    owned = {r["domain"] for r in conn.execute("SELECT domain FROM domains")}
    names = [n for n in di.FIELDS if n != "domain"]
    parts = [D1_TABLES, profiles_ddl()]
    for p in rows:
        detail = details.get(p["domain"]) or {"metrics": [], "checks": [], "top_url_rows": [], "geo_rows": []}
        values = [lit(p["domain"])] + [lit(p.get(n)) for n in names] + [
            "1" if p["domain"] in owned else "0", lit(p), lit(detail)]
        parts.append(f"INSERT INTO profiles (domain, {', '.join(names)}, owned, data, detail) "
                     f"VALUES ({', '.join(values)});")
    parts.append(f"INSERT OR REPLACE INTO meta (key, value) VALUES ('meta', {lit(meta_payload(conn))});")
    if init:
        for r in conn.execute("SELECT * FROM filter_presets"):
            parts.append("INSERT OR IGNORE INTO filter_presets (name, description, spec, builtin, updated_at) "
                         f"VALUES ({lit(r['name'])}, {lit(r['description'])}, {lit(r['spec'])}, "
                         f"{r['builtin']}, {lit(r['updated_at'])});")
        for r in conn.execute("SELECT * FROM intel_settings"):
            parts.append(f"INSERT OR IGNORE INTO intel_settings (key, value) VALUES ({lit(r['key'])}, {lit(r['value'])});")
        for r in conn.execute("SELECT * FROM intel_domains WHERE user_status != 'none' OR user_note IS NOT NULL"):
            parts.append("INSERT OR IGNORE INTO decisions (domain, user_status, niche, language, user_note, updated_at) "
                         f"VALUES ({lit(r['domain'])}, {lit(r['user_status'])}, {lit(r['niche'])}, "
                         f"{lit(r['language'])}, {lit(r['user_note'])}, {lit(r['updated_at'])});")
        for r in conn.execute("SELECT * FROM approvals"):
            cols = ("id", "domain", "action", "payload", "status", "requested_by", "requested_at",
                    "decided_at", "decision_note", "executed_at", "result")
            parts.append(f"INSERT OR IGNORE INTO approvals ({', '.join(cols)}) VALUES "
                         f"({', '.join(lit(r[c]) for c in cols)});")
    else:
        # Built-in presets: add new ones, refresh untouched ones (builtin = 1);
        # a preset the user saved under the same name (builtin = 0) is kept.
        for name, spec in di.BUILTIN_PRESETS.items():
            body = lit(json.dumps({'where': spec['where'], 'sort': spec['sort'], 'columns': spec.get('columns')}))
            parts.append("INSERT INTO filter_presets (name, description, spec, builtin, updated_at) "
                         f"VALUES ({lit(name)}, {lit(spec['description'])}, {body}, 1, {lit(di._now())}) "
                         "ON CONFLICT(name) DO UPDATE SET description = excluded.description, spec = excluded.spec "
                         "WHERE filter_presets.builtin = 1;")
        for key, value in di.DEFAULT_SETTINGS.items():
            parts.append(f"INSERT OR IGNORE INTO intel_settings (key, value) VALUES ({lit(key)}, {lit(value)});")
    for upd in approval_updates or []:
        parts.append(f"UPDATE approvals SET status = {lit(upd['status'])}, executed_at = {lit(upd.get('executed_at'))}, "
                     f"result = {lit(upd.get('result'))} WHERE id = {int(upd['id'])} AND status = 'approved';")
    parts.append(f"INSERT INTO audit_log (at, actor, action, target, detail) VALUES ({lit(di._now())}, "
                 f"'system:cf_sync', {lit('init' if init else 'push')}, NULL, {lit({'profiles': len(rows)})});")
    return "\n".join(parts) + "\n", len(rows)


# ---------------------------------------------------------------------------
# wrangler
# ---------------------------------------------------------------------------

def wrangler_cmd() -> list[str]:
    local_bin = os.path.join(CF_DIR, "node_modules", ".bin", "wrangler.cmd" if os.name == "nt" else "wrangler")
    if os.path.exists(local_bin):
        return [local_bin]
    npx = shutil.which("npx")
    if not npx:
        raise ValueError("wrangler not found: install Node.js, then run `npm install` in cloudflare/")
    return [npx, "--yes", "wrangler"]


def _wrangler(args: list[str], *, local: bool) -> str:
    if not os.path.exists(os.path.join(CF_DIR, "wrangler.toml")):
        raise ValueError("cloudflare/wrangler.toml missing — run scripts/cf_deploy.ps1 (or copy "
                         "wrangler.template.toml and fill database_id)")
    cmd = wrangler_cmd() + ["d1", "execute", D1_BINDING, "--local" if local else "--remote", "--yes"] + args
    res = subprocess.run(cmd, cwd=CF_DIR, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if res.returncode != 0:
        raise ValueError(f"wrangler failed ({res.returncode}): {(res.stderr or res.stdout)[-1500:]}")
    return res.stdout


def d1_query(sql: str, *, local: bool) -> list[dict]:
    out = _wrangler(["--json", "--command", sql], local=local)
    start = out.find("[")
    data = json.loads(out[start:]) if start >= 0 else []
    return data[0].get("results", []) if data else []


def d1_file(sql: str, *, local: bool) -> None:
    fd, path = tempfile.mkstemp(suffix=".sql", prefix="cf_push_")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(sql)
        _wrangler(["--file", path], local=local)
    finally:
        os.remove(path)


# ---------------------------------------------------------------------------
# pull → apply → execute → push
# ---------------------------------------------------------------------------

def apply_pulled(conn, *, decisions: list, approvals: list, presets: list, settings: list) -> dict:
    for d in decisions:
        try:
            domain = di.ensure_domain(conn, d["domain"])
        except ValueError:
            continue
        conn.execute("UPDATE intel_domains SET user_status = ?, user_note = ?, niche = COALESCE(?, niche), "
                     "language = COALESCE(?, language), updated_at = ? WHERE domain = ?",
                     (d.get("user_status") or "none", d.get("user_note"), d.get("niche"), d.get("language"),
                      d.get("updated_at") or di._now(), domain))
    conn.execute("DELETE FROM approvals")
    cols = ("id", "domain", "action", "payload", "status", "requested_by", "requested_at",
            "decided_at", "decision_note", "executed_at", "result")
    for a in approvals:
        conn.execute(f"INSERT INTO approvals ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
                     tuple(a.get(c) for c in cols))
    if presets:
        conn.execute("DELETE FROM filter_presets")
        for p in presets:
            conn.execute("INSERT INTO filter_presets (name, description, spec, builtin, updated_at) "
                         "VALUES (?, ?, ?, ?, ?)", (p["name"], p.get("description"), p["spec"],
                                                    int(p.get("builtin") or 0), p.get("updated_at") or di._now()))
    for s in settings:
        if s.get("key") in di.DEFAULT_SETTINGS:
            conn.execute("INSERT OR REPLACE INTO intel_settings (key, value) VALUES (?, ?)", (s["key"], str(s["value"])))
    di.audit(conn, "cf_pull", None, {"decisions": len(decisions), "approvals": len(approvals)}, actor="system:cf_sync")
    conn.commit()
    return {"decisions": len(decisions), "approvals": len(approvals), "presets": len(presets)}


def execute_approved(conn, progress=None) -> list[dict]:
    """Run approved tasks that are allowed to execute automatically. Others stay with the user."""
    updates = []
    for item in di.list_approvals(conn, status="approved"):
        if not item["auto_executable"]:
            continue
        try:
            res = di._execute_one(conn, item, progress=progress)
            upd = {"id": item["id"], "status": "executed", "executed_at": di._now(),
                   "result": json.dumps(res, ensure_ascii=False, default=str)[:20000]}
        except Exception as exc:  # recorded on the request
            upd = {"id": item["id"], "status": "failed", "executed_at": None,
                   "result": json.dumps({"error": str(exc)[:500]}, ensure_ascii=False)}
        conn.execute("UPDATE approvals SET status = ?, executed_at = ?, result = ? WHERE id = ?",
                     (upd["status"], upd["executed_at"], upd["result"], item["id"]))
        conn.commit()
        updates.append(upd)
    return updates


def pull(conn, *, local: bool) -> dict:
    return apply_pulled(
        conn,
        decisions=d1_query("SELECT * FROM decisions", local=local),
        approvals=d1_query("SELECT * FROM approvals ORDER BY id", local=local),
        presets=d1_query("SELECT * FROM filter_presets", local=local),
        settings=d1_query("SELECT * FROM intel_settings", local=local),
    )


def _log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def main(argv: Optional[list[str]] = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    p = argparse.ArgumentParser(description="Sync Domain Intelligence with the Cloudflare dashboard")
    p.add_argument("--db", default=os.environ.get("CLAUDE_SEO_PBN_DB", pm.DEFAULT_DB))
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("init", "sync", "push"):
        s = sub.add_parser(name)
        s.add_argument("--local", action="store_true", help="wrangler local D1 (testing)")
        if name == "sync":
            s.add_argument("--no-execute", action="store_true", help="do not run approved auto tasks")
    s = sub.add_parser("sql")
    s.add_argument("out")
    s.add_argument("--init", action="store_true")
    args = p.parse_args(argv)
    conn = di.connect(args.db)
    try:
        di.sync(conn)  # pick up the latest hunter/portfolio data first
        if args.cmd == "sql":
            sql, n = build_push_sql(conn, init=args.init)
            with open(args.out, "w", encoding="utf-8") as fh:
                fh.write(sql)
            out = {"path": os.path.abspath(args.out), "profiles": n, "bytes": len(sql.encode("utf-8"))}
        elif args.cmd == "init":
            _log("Đang tải toàn bộ dữ liệu lên D1…")
            sql, n = build_push_sql(conn, init=True)
            d1_file(sql, local=args.local)
            out = {"pushed_profiles": n, "mode": "init"}
        elif args.cmd == "push":
            sql, n = build_push_sql(conn)
            d1_file(sql, local=args.local)
            out = {"pushed_profiles": n}
        else:
            _log("Kéo quyết định từ Cloudflare về…")
            pulled = pull(conn, local=args.local)
            updates = [] if args.no_execute else execute_approved(conn, progress=_log)
            _log(f"Đã chạy {len(updates)} việc đã duyệt. Đang đẩy dữ liệu lên…")
            sql, n = build_push_sql(conn, approval_updates=updates)
            d1_file(sql, local=args.local)
            out = {"pulled": pulled, "executed": updates, "pushed_profiles": n}
    except (ValueError, OSError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    finally:
        conn.close()
    print(json.dumps(out, indent=2, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
