#!/usr/bin/env python3
"""
SEO Control Center dashboard: a local web UI (Vietnamese) over Domain Intelligence.

Runs a small HTTP server on 127.0.0.1 only and opens the browser. Every
change goes through the same preview → confirm flow as the CLI
(``domain_intel.py``); nothing is bought, deployed or published from here.

Security: binds to loopback, rejects requests whose Host header is not
the loopback address (DNS-rebinding), and requires a per-run random token
on every API call (cross-site requests cannot read it).

CLI::

    python scripts/seo_dashboard.py serve [--port 8765] [--no-browser] [--no-sync]
    python scripts/seo_dashboard.py snapshot dashboard.json   # API payload dump (for checks)

Storage: the ``pbn_manager`` database (``--db`` / ``CLAUDE_SEO_PBN_DB``).
"""

from __future__ import annotations

import argparse
import json
import os
import secrets
import sys
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Optional
from urllib.parse import parse_qs, urlparse

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPTS_DIR)

import domain_intel as di  # noqa: E402
import pbn_manager as pm  # noqa: E402

HTML_PATH = os.path.join(SCRIPTS_DIR, "seo_dashboard.html")
MAX_BODY = 2_000_000
PAGE_MAX = 500


class Backend:
    """All dashboard operations; separate from HTTP so tests can call it directly."""

    def __init__(self, db_path: str):
        self.db_path = db_path
        self._cache: Optional[list] = None
        self._cache_at = 0.0

    def conn(self):
        return di.connect(self.db_path)

    def invalidate(self):
        self._cache = None

    def _profiles(self, conn) -> list:
        if self._cache is None or time.time() - self._cache_at > 120:
            self._cache = di.profiles(conn)
            self._cache_at = time.time()
        return self._cache

    def meta(self) -> dict:
        conn = self.conn()
        try:
            return {
                "fields": [{"name": k, "type": t, "label": lbl, "group": g}
                           for k, (t, lbl, g) in di.FIELDS.items()],
                "lifecycles": di.LIFECYCLES,
                "verification": di.VERIFICATION,
                "readiness": di.READINESS,
                "kinds": {"first_party": "Đã xác minh", "estimated": "Ước tính",
                          "seller_claimed": "Người bán khai", "historical": "Lịch sử"},
                "bulk_actions": di.BULK_ACTIONS,
                "approval_actions": {k: {"label": v[0], "auto": v[1]} for k, v in di.APPROVAL_ACTIONS.items()},
                "approval_bulk": di.APPROVAL_BULK,
                "user_statuses": di.USER_STATUSES,
                "presets": di.list_presets(conn),
                "settings": di.get_settings(conn),
                "overview": self.overview(conn),
            }
        finally:
            conn.close()

    def overview(self, conn) -> dict:
        rows = self._profiles(conn)
        count = lambda key: {k: sum(1 for r in rows if r[key] == k)  # noqa: E731
                             for k in sorted({r[key] for r in rows})}
        return {
            "total": len(rows),
            "by_lifecycle": count("lifecycle"),
            "by_verification": count("traffic_verification"),
            "by_readiness": count("readiness"),
            "with_current_traffic": sum(1 for r in rows if r["current_traffic"]),
            "with_verified_traffic": sum(1 for r in rows if r["verified_traffic"]),
            "pending_approvals": conn.execute(
                "SELECT COUNT(*) FROM approvals WHERE status = 'pending'").fetchone()[0],
            "approved_waiting": conn.execute(
                "SELECT COUNT(*) FROM approvals WHERE status = 'approved'").fetchone()[0],
            "workspaces": conn.execute("SELECT COUNT(*) FROM workspaces").fetchone()[0],
        }

    def find(self, body: dict) -> dict:
        conn = self.conn()
        try:
            where = [str(w) for w in body.get("where") or []]
            sort = body.get("sort") or None
            if body.get("preset"):
                p = di.get_preset(conn, body["preset"])
                where, sort = p["where"] + where, sort or p["sort"]
            matched = di.apply_filters(self._profiles(conn), where, sort)
            offset = max(int(body.get("offset") or 0), 0)
            limit = min(max(int(body.get("limit") or 100), 1), PAGE_MAX)
            by = {}
            for r in matched:
                by[r["lifecycle"]] = by.get(r["lifecycle"], 0) + 1
            out = {"where": where, "sort": sort, "matched": len(matched), "offset": offset,
                   "by_lifecycle": by, "rows": matched[offset:offset + limit]}
            if body.get("all_domains"):
                out["all_domains"] = [r["domain"] for r in matched]
            return out
        finally:
            conn.close()

    def domain(self, name: str) -> dict:
        conn = self.conn()
        try:
            return di.show(conn, name)
        finally:
            conn.close()

    def approvals(self, status: Optional[str]) -> dict:
        conn = self.conn()
        try:
            return {"approvals": di.list_approvals(conn, status=status or None)}
        finally:
            conn.close()

    def preset_save(self, body: dict) -> dict:
        conn = self.conn()
        try:
            return di.save_preset(conn, str(body.get("name") or "").strip(),
                                  [str(w) for w in body.get("where") or []],
                                  sort=body.get("sort") or None, columns=body.get("columns") or None,
                                  description=body.get("description") or None)
        finally:
            conn.close()

    def preset_delete(self, body: dict) -> dict:
        conn = self.conn()
        try:
            return di.delete_preset(conn, str(body.get("name") or ""))
        finally:
            conn.close()

    def settings(self, body: dict) -> dict:
        conn = self.conn()
        try:
            res = di.set_setting(conn, str(body.get("key")), str(body.get("value")))
            self.invalidate()
            return res
        finally:
            conn.close()

    def preview(self, body: dict) -> dict:
        conn = self.conn()
        try:
            targets = body.get("targets") or []
            if not isinstance(targets, list) or len(targets) > 20000:
                raise ValueError("targets must be a list (max 20000)")
            params = body.get("params") or {}
            if not isinstance(params, dict):
                raise ValueError("params must be an object")
            return di.bulk_preview(conn, str(body.get("action")), targets, params)
        finally:
            conn.close()

    def confirm(self, body: dict) -> dict:
        conn = self.conn()
        try:
            return di.bulk_confirm(conn, str(body.get("token") or ""), actor="user:dashboard")
        finally:
            conn.close()
            self.invalidate()

    def sync(self) -> dict:
        conn = self.conn()
        try:
            res = di.sync(conn)
            self.invalidate()
            return res
        finally:
            conn.close()


def make_handler(backend: Backend, token: str, port: int):
    allowed_hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
    with open(HTML_PATH, encoding="utf-8") as fh:
        page = fh.read().replace("__API_TOKEN__", token).encode("utf-8")

    class Handler(BaseHTTPRequestHandler):
        server_version = "SEOControlCenter/1.0"

        def log_message(self, fmt, *args):  # quiet console
            pass

        def _send(self, status: int, body: bytes, ctype: str = "application/json; charset=utf-8"):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy",
                             "default-src 'self'; script-src 'self' 'unsafe-inline'; "
                             "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
                             "connect-src 'self'; frame-ancestors 'none'")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, status: int, obj):
            self._send(status, json.dumps(obj, ensure_ascii=False, default=str).encode("utf-8"))

        def _guard(self) -> bool:
            if self.headers.get("Host") not in allowed_hosts:
                self._json(403, {"error": "bad host"})
                return False
            if self.path.startswith("/api/") and not secrets.compare_digest(
                    self.headers.get("X-Token", ""), token):
                self._json(403, {"error": "bad token"})
                return False
            return True

        def _body(self) -> dict:
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                raise ValueError("request too large")
            data = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(data, dict):
                raise ValueError("JSON object expected")
            return data

        def _run(self, fn):
            try:
                self._json(200, fn())
            except (ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
                self._json(400, {"error": str(exc)})
            except Exception as exc:  # keep the server alive, show the error in the UI
                self._json(500, {"error": f"{type(exc).__name__}: {exc}"})

        def do_GET(self):
            if not self._guard():
                return
            url = urlparse(self.path)
            q = parse_qs(url.query)
            if url.path in ("/", "/index.html"):
                return self._send(200, page, "text/html; charset=utf-8")
            if url.path == "/api/meta":
                return self._run(backend.meta)
            if url.path == "/api/domain":
                return self._run(lambda: backend.domain((q.get("d") or [""])[0]))
            if url.path == "/api/approvals":
                return self._run(lambda: backend.approvals((q.get("status") or [""])[0]))
            self._json(404, {"error": "not found"})

        def do_POST(self):
            if not self._guard():
                return
            if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
                return self._json(415, {"error": "JSON only"})
            routes = {
                "/api/find": backend.find,
                "/api/presets/save": backend.preset_save,
                "/api/presets/delete": backend.preset_delete,
                "/api/settings": backend.settings,
                "/api/bulk/preview": backend.preview,
                "/api/bulk/confirm": backend.confirm,
                "/api/sync": lambda body: backend.sync(),
            }
            fn = routes.get(urlparse(self.path).path)
            if not fn:
                return self._json(404, {"error": "not found"})
            self._run(lambda: fn(self._body()))

    return Handler


def serve(db_path: str, port: int, open_browser: bool, do_sync: bool) -> int:
    backend = Backend(db_path)
    if do_sync:
        res = backend.sync()
        print(f"Đồng bộ xong: {res['total_domains']} domain, thêm {res['metrics_added']} số liệu.",
              file=sys.stderr)
    token = secrets.token_urlsafe(24)
    server = None
    for candidate in range(port, port + 20):
        try:
            server = HTTPServer(("127.0.0.1", candidate), make_handler(backend, token, candidate))
            break
        except OSError:  # port taken by another program — try the next one
            print(f"Cổng {candidate} đang bị chương trình khác dùng, thử cổng {candidate + 1}…",
                  file=sys.stderr)
    if server is None:
        print(f"Không tìm được cổng trống từ {port} đến {port + 19}. Dùng --port khác.", file=sys.stderr)
        return 1
    port = server.server_address[1]
    url = f"http://127.0.0.1:{port}/"
    print(f"Dashboard đang chạy tại {url}  (Ctrl+C để dừng)", file=sys.stderr, flush=True)
    if open_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Đã dừng dashboard.", file=sys.stderr)
    finally:
        server.server_close()
    return 0


def main(argv: Optional[list[str]] = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    p = argparse.ArgumentParser(description="SEO Control Center dashboard (local, Vietnamese UI)")
    p.add_argument("--db", default=os.environ.get("CLAUDE_SEO_PBN_DB", pm.DEFAULT_DB))
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve")
    s.add_argument("--port", type=int, default=8765)
    s.add_argument("--no-browser", action="store_true")
    s.add_argument("--no-sync", action="store_true")
    s = sub.add_parser("snapshot")
    s.add_argument("out")
    args = p.parse_args(argv)
    if args.cmd == "serve":
        return serve(args.db, args.port, not args.no_browser, not args.no_sync)
    backend = Backend(args.db)
    data = {"meta": backend.meta(), "find": backend.find({"limit": 50})}
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1, default=str)
    print(json.dumps({"path": os.path.abspath(args.out), "domains": data["meta"]["overview"]["total"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
