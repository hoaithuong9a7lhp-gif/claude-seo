#!/usr/bin/env python3
"""
PBN / domain-portfolio manager.

Keeps an inventory of the domains you own in SQLite and answers the
operational questions a network owner has every week:

- Which domains expire soon (WHOIS) or have a dying SSL certificate?
- Which sites are down, redirecting, or parked?
- Which domains share an obvious footprint (same IP, /24 subnet,
  nameservers, registrar, Analytics / AdSense / GTM ID, CMS generator)?
- Which links point at which money site, and how skewed is the anchor
  text distribution?

Only domains you add yourself are touched. Every network request goes
through ``url_safety`` (SSRF + DNS-rebinding protection).

CLI::

    python scripts/pbn_manager.py add example.com --niche travel --registrar Namecheap --cost 12
    python scripts/pbn_manager.py import domains.csv        # header: domain,niche,registrar,host,cost,notes
    python scripts/pbn_manager.py list [--status active]
    python scripts/pbn_manager.py check [example.com]       # no domain = whole portfolio
    python scripts/pbn_manager.py expiring --days 30
    python scripts/pbn_manager.py footprint
    python scripts/pbn_manager.py link add example.com https://money.site/page --anchor "brand name"
    python scripts/pbn_manager.py link list [--target money.site]
    python scripts/pbn_manager.py report
    python scripts/pbn_manager.py remove example.com

Storage: ``~/.config/claude-seo/pbn/portfolio.db`` (override with
``--db`` or ``CLAUDE_SEO_PBN_DB``).

Output: JSON on stdout for every command. Exit code 1 on error.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import socket
import sqlite3
import ssl
import sys
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from typing import Optional
from urllib.parse import urlparse

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPTS_DIR)

import domain_history  # noqa: E402
from url_safety import (  # noqa: E402
    URLSafetyError,
    normalize_hostname,
    safe_requests_get,
    validate_url_strict,
)

DEFAULT_DB = os.path.expanduser("~/.config/claude-seo/pbn/portfolio.db")
USER_AGENT = "Mozilla/5.0 (compatible; claude-seo-portfolio/1.0)"
STATUSES = ("active", "paused", "dropped")

SCHEMA = """
CREATE TABLE IF NOT EXISTS domains (
    domain      TEXT PRIMARY KEY,
    niche       TEXT,
    registrar   TEXT,
    host        TEXT,
    cost        REAL,
    notes       TEXT,
    status      TEXT NOT NULL DEFAULT 'active',
    added_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    domain      TEXT NOT NULL REFERENCES domains(domain) ON DELETE CASCADE,
    checked_at  TEXT NOT NULL,
    data        TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS links (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    domain      TEXT NOT NULL REFERENCES domains(domain) ON DELETE CASCADE,
    target_url  TEXT NOT NULL,
    anchor      TEXT,
    source_url  TEXT,
    added_at    TEXT NOT NULL
);
"""

# Footprint signals extracted from the homepage HTML.
_ID_PATTERNS = {
    "ga_id": re.compile(r"\b(G-[A-Z0-9]{6,12}|UA-\d{4,10}-\d{1,4})\b"),
    "gtm_id": re.compile(r"\b(GTM-[A-Z0-9]{5,9})\b"),
    "adsense_id": re.compile(r"\b(?:ca-)?(pub-\d{10,20})\b"),
}
_GENERATOR_RE = re.compile(
    r"<meta[^>]+name=[\"']generator[\"'][^>]+content=[\"']([^\"']+)[\"']", re.I
)
_WP_THEME_RE = re.compile(r"/wp-content/themes/([a-z0-9_\-]+)/", re.I)
_TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.I | re.S)
_PARKED_RE = re.compile(
    r"domain (is )?for sale|buy this domain|parked (free|domain)|sedoparking|"
    r"this domain (has expired|is parked)",
    re.I,
)
_NS_RE = re.compile(r"^\s*(?:name server|nserver|nameserver)\s*:\s*(\S+)", re.I | re.M)


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def clean_domain(value: str) -> str:
    """Normalise user input (URL or bare host) to a lowercase hostname."""
    value = value.strip()
    if "://" not in value:
        value = "http://" + value
    host = urlparse(value).hostname or ""
    host = normalize_hostname(host)
    if host.startswith("www."):
        host = host[4:]
    if not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?\.)+[a-z0-9\-]{2,63}", host):
        raise ValueError(f"not a valid domain: {value!r}")
    return host


def connect(db_path: str) -> sqlite3.Connection:
    os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.executescript(SCHEMA)
    return conn


# ---------------------------------------------------------------------------
# Inventory
# ---------------------------------------------------------------------------

def add_domain(conn, domain: str, **fields) -> dict:
    domain = clean_domain(domain)
    row = {k: fields.get(k) or None for k in ("niche", "registrar", "host", "cost", "notes")}
    if row["cost"] is not None:
        row["cost"] = float(row["cost"])
    try:
        conn.execute(
            "INSERT INTO domains (domain, niche, registrar, host, cost, notes, added_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (domain, row["niche"], row["registrar"], row["host"], row["cost"], row["notes"], _now()),
        )
    except sqlite3.IntegrityError:
        conn.rollback()
        raise ValueError(f"{domain} is already in the portfolio")
    conn.commit()
    return {"domain": domain, **row}


def import_csv(conn, path: str) -> dict:
    added, skipped = [], []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        for line in csv.DictReader(fh):
            line = {(k or "").strip().lower(): (v or "").strip() for k, v in line.items()}
            raw = line.pop("domain", "")
            if not raw:
                continue
            try:
                added.append(add_domain(conn, raw, **line)["domain"])
            except ValueError as exc:
                skipped.append({"domain": raw, "reason": str(exc)})
    return {"added": added, "skipped": skipped}


def list_domains(conn, status: Optional[str] = None) -> list[dict]:
    sql, args = "SELECT * FROM domains", ()
    if status:
        sql, args = sql + " WHERE status = ?", (status,)
    out = []
    for row in conn.execute(sql + " ORDER BY domain", args):
        item = dict(row)
        item["last_check"] = latest_check(conn, row["domain"])
        out.append(item)
    return out


def latest_check(conn, domain: str) -> Optional[dict]:
    row = conn.execute(
        "SELECT checked_at, data FROM checks WHERE domain = ? ORDER BY id DESC LIMIT 1",
        (domain,),
    ).fetchone()
    if not row:
        return None
    return {"checked_at": row["checked_at"], **json.loads(row["data"])}


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------

def _ssl_expiry(domain: str, ip: str) -> Optional[str]:
    """Return the certificate notAfter date (ISO) or None."""
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((ip, 443), timeout=10) as sock:
            with ctx.wrap_socket(sock, server_hostname=domain) as tls:
                not_after = tls.getpeercert().get("notAfter")
        if not not_after:
            return None
        return datetime.fromtimestamp(ssl.cert_time_to_seconds(not_after), timezone.utc).date().isoformat()
    except (OSError, ssl.SSLError, ValueError):
        return None


def _whois(domain: str) -> dict:
    raw = domain_history._shell_whois(domain) or domain_history._socket_whois(domain)
    if not raw:
        return {"expires": None, "registrar": None, "nameservers": []}
    expires_raw = domain_history._extract(domain_history._DATE_LABELS["expires"], raw)
    return {
        "expires": domain_history._parse_date(expires_raw) if expires_raw else None,
        "registrar": domain_history._extract(domain_history._REGISTRAR_LABELS, raw),
        "nameservers": sorted({m.lower().rstrip(".") for m in _NS_RE.findall(raw)}),
    }


def extract_signals(html: str) -> dict:
    """Pull footprint identifiers out of a homepage."""
    signals: dict = {}
    for key, pattern in _ID_PATTERNS.items():
        signals[key] = sorted(set(pattern.findall(html)))
    gen = _GENERATOR_RE.search(html)
    signals["generator"] = gen.group(1).strip() if gen else None
    theme = _WP_THEME_RE.search(html)
    signals["wp_theme"] = theme.group(1).lower() if theme else None
    title = _TITLE_RE.search(html)
    signals["title"] = re.sub(r"\s+", " ", title.group(1)).strip()[:200] if title else None
    signals["parked"] = bool(_PARKED_RE.search(html[:20000]))
    return signals


def _days_until(iso_date: Optional[str]) -> Optional[int]:
    if not iso_date:
        return None
    return (date.fromisoformat(iso_date[:10]) - datetime.now(timezone.utc).date()).days


def check_domain(domain: str, *, whois: bool = True) -> dict:
    """Run DNS, HTTP, SSL and WHOIS checks for one domain."""
    result: dict = {"domain": domain, "issues": []}
    try:
        _, ip = validate_url_strict(f"https://{domain}/")
    except URLSafetyError as exc:
        result.update({"ip": None, "dns_error": str(exc)})
        result["issues"].append("dns_failed")
        ip = None

    if ip:
        result["ip"] = ip
        result["subnet24"] = ".".join(ip.split(".")[:3]) + ".0/24" if "." in ip else None
        for scheme in ("https", "http"):
            try:
                resp = safe_requests_get(
                    f"{scheme}://{domain}/", timeout=15,
                    headers={"User-Agent": USER_AGENT}, allow_redirects=True,
                )
            except Exception as exc:  # network errors are data, not crashes
                result["http_error"] = f"{type(exc).__name__}: {exc}"[:200]
                continue
            result.pop("http_error", None)
            final_host = (urlparse(resp.url).hostname or "").removeprefix("www.")
            result.update({
                "scheme": scheme,
                "http_status": resp.status_code,
                "final_url": resp.url,
                "redirected_offsite": final_host != domain,
                "server": resp.headers.get("Server"),
                "noindex": "noindex" in resp.headers.get("X-Robots-Tag", "").lower()
                or bool(re.search(r"<meta[^>]+robots[^>]+noindex", resp.text[:50000], re.I)),
            })
            result.update(extract_signals(resp.text))
            break
        if "http_status" not in result:
            result["issues"].append("site_down")
        else:
            if result["http_status"] >= 400:
                result["issues"].append(f"http_{result['http_status']}")
            if result["redirected_offsite"]:
                result["issues"].append("redirects_offsite")
            if result.get("parked"):
                result["issues"].append("parked")
            if result.get("noindex"):
                result["issues"].append("noindex")
            if result.get("scheme") == "http":
                result["issues"].append("no_https")
        result["ssl_expires"] = _ssl_expiry(domain, ip)
        ssl_days = _days_until(result["ssl_expires"])
        if ssl_days is not None and ssl_days <= 14:
            result["issues"].append("ssl_expiring")

    if whois:
        info = _whois(domain)
        result.update({
            "whois_expires": info["expires"],
            "whois_registrar": info["registrar"],
            "nameservers": info["nameservers"],
            "days_to_expiry": _days_until(info["expires"]),
        })
        if result["days_to_expiry"] is not None and result["days_to_expiry"] <= 30:
            result["issues"].append("domain_expiring")
    return result


def run_checks(conn, domains: list[str], *, whois: bool = True) -> list[dict]:
    # Sequential on purpose: url_safety's DNS pinning is process-global.
    results = [check_domain(d, whois=whois) for d in domains]
    for res in results:
        data = {k: v for k, v in res.items() if k != "domain"}
        conn.execute(
            "INSERT INTO checks (domain, checked_at, data) VALUES (?, ?, ?)",
            (res["domain"], _now(), json.dumps(data)),
        )
    conn.commit()
    return results


# ---------------------------------------------------------------------------
# Footprint + link analysis
# ---------------------------------------------------------------------------

# signal -> (severity when shared, human label)
FOOTPRINT_SIGNALS = {
    "ga_id": ("high", "Google Analytics ID"),
    "gtm_id": ("high", "Google Tag Manager ID"),
    "adsense_id": ("high", "AdSense publisher ID"),
    "ip": ("high", "IP address"),
    "subnet24": ("medium", "/24 subnet"),
    "nameservers": ("medium", "nameserver set"),
    "wp_theme": ("low", "WordPress theme"),
    "registrar": ("low", "registrar"),
}


def footprint_report(records: list[dict]) -> dict:
    """
    Group domains by shared identifiers.

    ``records`` is a list of ``{"domain": ..., <signal>: value|list}``.
    Returns clusters of 2+ domains per signal, most severe first.
    """
    buckets: dict = defaultdict(lambda: defaultdict(set))
    for rec in records:
        for signal in FOOTPRINT_SIGNALS:
            value = rec.get(signal)
            if not value:
                continue
            if signal == "nameservers":
                values = [",".join(value)] if isinstance(value, list) else [value]
            else:
                values = value if isinstance(value, list) else [value]
            for item in values:
                buckets[signal][str(item).lower()].add(rec["domain"])

    order = {"high": 0, "medium": 1, "low": 2}
    clusters = []
    for signal, groups in buckets.items():
        severity, label = FOOTPRINT_SIGNALS[signal]
        for value, members in groups.items():
            if len(members) >= 2:
                clusters.append({
                    "signal": signal, "label": label, "severity": severity,
                    "value": value, "domains": sorted(members),
                })
    clusters.sort(key=lambda c: (order[c["severity"]], -len(c["domains"]), c["signal"]))

    exposed = Counter()
    for cluster in clusters:
        if cluster["severity"] in ("high", "medium"):
            exposed.update(cluster["domains"])
    total = len(records)
    return {
        "domains_analyzed": total,
        "clusters": clusters,
        "exposed_domains": sorted(exposed),
        "exposure_ratio": round(len(exposed) / total, 2) if total else 0.0,
    }


def footprint(conn) -> dict:
    records, unchecked = [], []
    for row in conn.execute("SELECT domain, registrar FROM domains WHERE status != 'dropped'"):
        check = latest_check(conn, row["domain"])
        if not check:
            unchecked.append(row["domain"])
            continue
        check["domain"] = row["domain"]
        check["registrar"] = row["registrar"] or check.get("whois_registrar")
        records.append(check)
    report = footprint_report(records)
    report["unchecked"] = unchecked
    return report


def add_link(conn, domain: str, target_url: str, anchor: Optional[str], source_url: Optional[str]) -> dict:
    domain = clean_domain(domain)
    if not conn.execute("SELECT 1 FROM domains WHERE domain = ?", (domain,)).fetchone():
        raise ValueError(f"{domain} is not in the portfolio — add it first")
    if urlparse(target_url).scheme not in ("http", "https"):
        raise ValueError("target must be a full http(s) URL")
    conn.execute(
        "INSERT INTO links (domain, target_url, anchor, source_url, added_at) VALUES (?, ?, ?, ?, ?)",
        (domain, target_url, anchor, source_url, _now()),
    )
    conn.commit()
    return {"domain": domain, "target_url": target_url, "anchor": anchor, "source_url": source_url}


def link_summary(conn, target: Optional[str] = None) -> dict:
    rows = [dict(r) for r in conn.execute("SELECT * FROM links ORDER BY id")]
    if target:
        target = target.lower()
        rows = [r for r in rows if target in (urlparse(r["target_url"]).hostname or "")]
    per_target: dict = defaultdict(lambda: {"links": 0, "domains": set(), "anchors": Counter()})
    for row in rows:
        host = (urlparse(row["target_url"]).hostname or "").removeprefix("www.")
        entry = per_target[host]
        entry["links"] += 1
        entry["domains"].add(row["domain"])
        entry["anchors"][(row["anchor"] or "").strip().lower() or "(empty)"] += 1
    targets = []
    for host, entry in sorted(per_target.items()):
        top_anchor, top_count = entry["anchors"].most_common(1)[0]
        share = round(top_count / entry["links"], 2)
        targets.append({
            "target": host,
            "links": entry["links"],
            "linking_domains": len(entry["domains"]),
            "anchors": dict(entry["anchors"].most_common()),
            "top_anchor_share": share,
            "warning": (
                f"'{top_anchor}' is {int(share * 100)}% of anchors — over-optimised"
                if entry["links"] >= 5 and share > 0.3 and top_anchor != "(empty)" else None
            ),
        })
    return {"links": rows, "targets": targets}


def expiring(conn, days: int) -> list[dict]:
    out = []
    for row in conn.execute("SELECT domain FROM domains WHERE status != 'dropped'"):
        check = latest_check(conn, row["domain"]) or {}
        for kind, key in (("domain", "whois_expires"), ("ssl", "ssl_expires")):
            left = _days_until(check.get(key))
            if left is not None and left <= days:
                out.append({"domain": row["domain"], "type": kind, "expires": check[key], "days_left": left})
    return sorted(out, key=lambda item: item["days_left"])


def report(conn) -> dict:
    domains = list_domains(conn)
    issues = Counter()
    for item in domains:
        issues.update((item["last_check"] or {}).get("issues", []))
    return {
        "generated_at": _now(),
        "total_domains": len(domains),
        "by_status": dict(Counter(d["status"] for d in domains)),
        "by_niche": dict(Counter(d["niche"] or "(none)" for d in domains)),
        "annual_cost": round(sum(d["cost"] or 0 for d in domains if d["status"] != "dropped"), 2),
        "never_checked": [d["domain"] for d in domains if not d["last_check"]],
        "issues": dict(issues),
        "domains_with_issues": [
            {"domain": d["domain"], "issues": d["last_check"]["issues"]}
            for d in domains if d["last_check"] and d["last_check"]["issues"]
        ],
        "expiring_60d": expiring(conn, 60),
        "footprint": footprint(conn),
        "links": link_summary(conn)["targets"],
    }


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="PBN / domain-portfolio manager")
    parser.add_argument("--db", default=os.environ.get("CLAUDE_SEO_PBN_DB", DEFAULT_DB))
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("add", help="add a domain")
    p.add_argument("domain")
    for flag in ("niche", "registrar", "host", "notes"):
        p.add_argument(f"--{flag}")
    p.add_argument("--cost", type=float, help="yearly cost (domain + hosting)")

    p = sub.add_parser("import", help="bulk add from CSV")
    p.add_argument("csv_path")

    p = sub.add_parser("list", help="list domains with their latest check")
    p.add_argument("--status", choices=STATUSES)

    p = sub.add_parser("status", help="set a domain's status")
    p.add_argument("domain")
    p.add_argument("value", choices=STATUSES)

    p = sub.add_parser("remove", help="delete a domain and its history")
    p.add_argument("domain")

    p = sub.add_parser("check", help="health check (DNS, HTTP, SSL, WHOIS, footprint signals)")
    p.add_argument("domain", nargs="?")
    p.add_argument("--no-whois", action="store_true", help="skip WHOIS (faster)")

    p = sub.add_parser("expiring", help="domains / certificates expiring soon")
    p.add_argument("--days", type=int, default=30)

    sub.add_parser("footprint", help="shared-identifier clusters across the portfolio")

    p = sub.add_parser("link", help="track outbound links to money sites")
    link_sub = p.add_subparsers(dest="link_command", required=True)
    q = link_sub.add_parser("add")
    q.add_argument("domain")
    q.add_argument("target_url")
    q.add_argument("--anchor")
    q.add_argument("--source-url")
    q = link_sub.add_parser("list")
    q.add_argument("--target")

    sub.add_parser("report", help="full portfolio summary")
    return parser


def dispatch(args, conn):
    cmd = args.command
    if cmd == "add":
        return add_domain(conn, args.domain, niche=args.niche, registrar=args.registrar,
                          host=args.host, cost=args.cost, notes=args.notes)
    if cmd == "import":
        return import_csv(conn, args.csv_path)
    if cmd == "list":
        return {"domains": list_domains(conn, args.status)}
    if cmd in ("status", "remove"):
        domain = clean_domain(args.domain)
        if cmd == "status":
            cur = conn.execute("UPDATE domains SET status = ? WHERE domain = ?", (args.value, domain))
        else:
            cur = conn.execute("DELETE FROM domains WHERE domain = ?", (domain,))
        conn.commit()
        if cur.rowcount == 0:
            raise ValueError(f"{domain} is not in the portfolio")
        return {"domain": domain, cmd: args.value if cmd == "status" else True}
    if cmd == "check":
        if args.domain:
            targets = [clean_domain(args.domain)]
            if not conn.execute("SELECT 1 FROM domains WHERE domain = ?", (targets[0],)).fetchone():
                raise ValueError(f"{targets[0]} is not in the portfolio — add it first")
        else:
            targets = [r["domain"] for r in conn.execute(
                "SELECT domain FROM domains WHERE status != 'dropped' ORDER BY domain")]
        return {"checked": run_checks(conn, targets, whois=not args.no_whois)}
    if cmd == "expiring":
        return {"days": args.days, "expiring": expiring(conn, args.days)}
    if cmd == "footprint":
        return footprint(conn)
    if cmd == "link":
        if args.link_command == "add":
            return add_link(conn, args.domain, args.target_url, args.anchor, args.source_url)
        return link_summary(conn, args.target)
    if cmd == "report":
        return report(conn)
    raise ValueError(f"unknown command {cmd}")


def main(argv: Optional[list[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    conn = connect(args.db)
    try:
        result = dispatch(args, conn)
    except (ValueError, OSError) as exc:
        print(json.dumps({"error": str(exc)}))
        return 1
    finally:
        conn.close()
    print(json.dumps(result, indent=2, default=list))
    return 0


if __name__ == "__main__":
    sys.exit(main())
