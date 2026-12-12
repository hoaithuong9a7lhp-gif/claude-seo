#!/usr/bin/env python3
"""
Expired / auction domain hunter: import candidate lists, enrich, score, shortlist.

Feeds the portfolio managed by ``pbn_manager.py`` (same SQLite database).
It filters and ranks domains; it does NOT place bids or buy anything.
Buying stays a human decision — ``promote`` adds a domain to the
portfolio once you own it.

Pipeline
========
1. ``import``  — CSV exports from ExpiredDomains.net, GoDaddy Auctions,
   DropCatch, Dynadot, Ahrefs/Majestic batch analysis… Column names are
   matched by alias (BL, DP, ABY, ACR, TF, CF, DR, DA, RD, price…).
2. ``enrich``  — public signals per domain:
     * Wayback CDX: first/last capture, number of captured months,
       homepage titles sampled across the domain's history.
     * RDAP (WHOIS fallback): registered or available, creation date.
3. ``score``   — hard rejects (spam history, spam name, hacked-site
   pattern, too few referring domains, over budget, wrong TLD) then a
   0–100 score from referring domains, authority, age, history
   continuity, traffic, niche fit and price efficiency.
   Verdict: ``buy`` (≥ 65) · ``watch`` (45–64) · ``reject``.
4. ``list`` / ``export`` — shortlist for the human buyer.
5. ``promote`` — after purchase, move the domain into the portfolio.

``run`` chains import → enrich → score in one call for scheduled use.

CLI::

    python scripts/pbn_hunter.py import expired.csv --source expireddomains
    python scripts/pbn_hunter.py enrich [--limit 50] [--no-whois] [--samples 3] [--skip-hard-rejects --tlds com,net]
    python scripts/pbn_hunter.py score --niche travel,tour,hotel --max-price 300 --min-rd 15
    python scripts/pbn_hunter.py list [--verdict buy] [--limit 20]
    python scripts/pbn_hunter.py show example.com
    python scripts/pbn_hunter.py export shortlist.csv [--verdict buy]
    python scripts/pbn_hunter.py run expired.csv --niche travel --max-price 300
    python scripts/pbn_hunter.py promote example.com --cost 180 --registrar Dynadot

Storage: the ``pbn_manager`` database (``--db`` / ``CLAUDE_SEO_PBN_DB``).
Output: JSON on stdout. Exit code 1 on error.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import re
import sys
import time
from datetime import datetime, timezone
from typing import Optional

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPTS_DIR)

import domain_history  # noqa: E402
import pbn_manager as pm  # noqa: E402
from url_safety import safe_requests_get  # noqa: E402

USER_AGENT = "Mozilla/5.0 (compatible; claude-seo-hunter/1.0)"
CDX_URL = "https://web.archive.org/cdx/search/cdx"
SNAPSHOT_URL = "https://web.archive.org/web/{ts}id_/http://{domain}/"
VERDICTS = ("buy", "watch", "reject", "unscored")

SCHEMA = """
CREATE TABLE IF NOT EXISTS candidates (
    domain       TEXT PRIMARY KEY,
    source       TEXT,
    imported_at  TEXT NOT NULL,
    metrics      TEXT NOT NULL DEFAULT '{}',
    enrichment   TEXT,
    enriched_at  TEXT,
    score        REAL,
    verdict      TEXT NOT NULL DEFAULT 'unscored',
    reasons      TEXT,
    promoted     INTEGER NOT NULL DEFAULT 0
);
"""

# CSV header (lower-cased, stripped) -> metric key.
_ALIASES = {
    "domain": "domain", "domain name": "domain", "name": "domain", "url": "domain",
    "tên miền": "domain", "ten mien": "domain", "website": "domain",
    "target": "domain", "item": "domain",
    "bl": "backlinks", "backlinks": "backlinks", "external backlinks": "backlinks",
    "rd": "rd", "referring domains": "rd", "ref domains": "rd", "dp": "rd",
    "domain pop": "rd", "domain popularity": "rd", "refdomains": "rd",
    "dr": "dr", "domain rating": "dr", "ahrefs dr": "dr",
    "tf": "tf", "trust flow": "tf", "majestic tf": "tf",
    "cf": "cf", "citation flow": "cf",
    "da": "da", "domain authority": "da", "moz da": "da",
    "aby": "archive_year", "archive birth year": "archive_year",
    "wby": "archive_year", "acr": "archive_captures", "archive crawl": "archive_captures",
    "traffic": "traffic", "organic traffic": "traffic", "est. traffic": "traffic",
    "sg": "traffic", "semrush traffic": "traffic",
    "price": "price", "current bid": "price", "bid": "price", "current price": "price",
    "buy now": "price", "buy now price": "price", "min bid": "price",
    "end date": "ends", "auction end": "ends", "end time": "ends", "ends": "ends",
    "dropping": "ends", "drop date": "ends",
    "status": "status",
    # partner inventory sheets: category and topics (text, kept as-is)
    "nhóm website": "group", "nhom website": "group", "website group": "group",
    "guest post chủ đề": "topics", "chủ đề": "topics", "chu de": "topics", "topics": "topics",
}
# Generic words that must match a whole header, never its tail
# ("Nhóm website" is a category column, not the domain).
_EXACT_ONLY = {"website", "name", "url", "item", "target", "site", "status", "bid", "ends",
               "price", "sg", "rd", "dp", "bl", "cf"}


def _match_header(header: Optional[str]) -> Optional[str]:
    """
    Map a CSV header to a metric key.

    Exact alias first; otherwise the alias the header *ends with*, so
    Google-Sheets exports that merge a banner into the header row
    ("KHO WEBSITE PBN … Tên miền", "Demo DR") still map.
    """
    text = re.sub(r"\s+", " ", (header or "")).strip().lower()
    if text in _ALIASES:
        return _ALIASES[text]
    for alias in sorted(_ALIASES, key=len, reverse=True):
        if alias not in _EXACT_ONLY and text.endswith(" " + alias):
            return _ALIASES[alias]
    return None

_NUMERIC = ("backlinks", "rd", "dr", "tf", "cf", "da", "archive_year", "archive_captures",
            "traffic", "price")

# Words that mark a domain's name or history as spam-tainted.
SPAM_TERMS = (
    "casino", "poker", "slot", "betting", "gambling", "bet365", "sportsbook", "togel",
    "viagra", "cialis", "pharmacy", "pills", "payday", "loan", "porn", "xxx", "sex",
    "escort", "adult", "replica", "hentai", "nude",
    # Vietnamese gambling vocabulary
    "nhà cái", "nha cai", "cá cược", "ca cuoc", "tài xỉu", "tai xiu", "lô đề", "lo de",
    "nổ hũ", "no hu", "đá gà", "da ga", "soi cầu", "soi cau",
)
_NAME_SPAM = re.compile(
    r"casino|poker|slot|betting|gambl|viagra|cialis|pharm|payday|loan|porn|xxx|sex|escort|"
    r"replica|hentai|nhacai|cacuoc|taixiu|lode|nohu|daga|soicau"
)
_CJK = re.compile(r"[぀-ヿ一-鿿]")
_TLD_BONUS = {"com": 6, "net": 3, "org": 4, "io": 2, "co": 2}


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def connect(db_path: str):
    conn = pm.connect(db_path)
    conn.executescript(SCHEMA)
    return conn


def _row(conn, domain: str) -> Optional[dict]:
    row = conn.execute("SELECT * FROM candidates WHERE domain = ?", (domain,)).fetchone()
    if not row:
        return None
    item = dict(row)
    for key in ("metrics", "enrichment", "reasons"):
        item[key] = json.loads(item[key]) if item[key] else ({} if key != "reasons" else [])
    return item


# ---------------------------------------------------------------------------
# Import
# ---------------------------------------------------------------------------

def import_candidates(conn, path: str, source: str = "csv") -> dict:
    imported, updated, skipped = [], [], []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        sample = fh.read(4096)
        fh.seek(0)
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        except csv.Error:
            dialect = csv.excel
        for line in csv.DictReader(fh, dialect=dialect):
            metrics: dict = {}
            for key, value in line.items():
                col = _match_header(key)
                if col and col not in metrics and value not in (None, ""):
                    metrics[col] = value.strip()
            raw = metrics.pop("domain", "")
            if not raw:
                continue
            try:
                domain = pm.clean_domain(raw)
            except ValueError as exc:
                skipped.append({"domain": raw, "reason": str(exc)})
                continue
            for key in _NUMERIC:
                if key in metrics:
                    num = pm._num(re.sub(r"[$€£₫]|usd|vnd", "", str(metrics[key]), flags=re.I), float)
                    if num is None:
                        metrics.pop(key)
                    else:
                        metrics[key] = num
            existing = _row(conn, domain)
            if existing:
                merged = {**existing["metrics"], **metrics}
                conn.execute("UPDATE candidates SET metrics = ?, source = ?, verdict = 'unscored' "
                             "WHERE domain = ?", (json.dumps(merged), source, domain))
                updated.append(domain)
            else:
                conn.execute("INSERT INTO candidates (domain, source, imported_at, metrics) "
                             "VALUES (?, ?, ?, ?)", (domain, source, _now(), json.dumps(metrics)))
                imported.append(domain)
    conn.commit()
    return {"imported": len(imported), "updated": len(updated), "skipped": skipped,
            "domains": imported + updated}


# ---------------------------------------------------------------------------
# Enrich
# ---------------------------------------------------------------------------

def _http_get(endpoint: str, params: Optional[dict] = None):
    """Single choke point for network calls (mocked in tests)."""
    return safe_requests_get(endpoint, params=params, timeout=30,
                             headers={"User-Agent": USER_AGENT})


RETRY_WAITS = (10, 30, 90)  # seconds; archive.org rate-limits bursts with 429


def wayback_history(domain: str, samples: int = 5) -> dict:
    """Capture span and sampled homepage titles from the Wayback Machine."""
    out = {"first_capture": None, "last_capture": None, "captured_months": 0,
           "titles": [], "error": None}
    params = {"url": domain, "output": "json", "fl": "timestamp,statuscode",
              "filter": "statuscode:200", "collapse": "timestamp:6"}
    resp = None
    for attempt in range(len(RETRY_WAITS) + 1):
        try:
            resp = _http_get(CDX_URL, params)
        except Exception as exc:
            out["error"] = f"cdx: {type(exc).__name__}: {exc}"[:200]
            resp = None
        if resp is not None and resp.status_code not in (429, 500, 502, 503, 504):
            break
        if attempt < len(RETRY_WAITS):
            wait = RETRY_WAITS[attempt]
            retry_after = resp.headers.get("Retry-After") if resp is not None else None
            if retry_after and str(retry_after).isdigit():
                wait = min(int(retry_after), 300)
            time.sleep(wait)
    if resp is None:
        return out  # network error recorded above
    out["cdx_status"] = resp.status_code
    if resp.status_code != 200:
        # Rate limit or outage is NOT "no history": record it so scoring
        # refuses to treat the domain as checked, and a later run retries.
        out["error"] = f"cdx: HTTP {resp.status_code}"
        return out
    out["error"] = None
    try:
        rows = resp.json() if resp.text.strip() else []
    except ValueError:
        out["error"] = "cdx: invalid JSON"
        return out
    stamps = [r[0] for r in rows[1:] if r and r[0].isdigit()]  # row 0 is the header
    if not stamps:
        return out
    out["first_capture"] = stamps[0][:8]
    out["last_capture"] = stamps[-1][:8]
    out["captured_months"] = len(stamps)
    picks = sorted({stamps[round(i * (len(stamps) - 1) / max(samples - 1, 1))]
                    for i in range(min(samples, len(stamps)))})
    for ts in picks:
        try:
            snap = _http_get(SNAPSHOT_URL.format(ts=ts, domain=domain))
            match = pm._TITLE_RE.search(snap.text[:200000]) if snap.status_code == 200 else None
            title = re.sub(r"\s+", " ", match.group(1)).strip()[:160] if match else ""
        except Exception:
            title = None
        out["titles"].append({"date": ts[:8], "title": title})
        time.sleep(0.5)  # be polite to archive.org
    return out


_AVAILABLE_RE = re.compile(r"no match for|not found|no data found|status:\s*free|"
                           r"no entries found|domain not found|available for registration", re.I)


def whois_status(domain: str) -> dict:
    rdap = pm.rdap_lookup(domain)
    if rdap is not None:
        return {"registered": rdap["registered"], "created": rdap["created"], "source": "rdap"}
    raw = domain_history._shell_whois(domain) or domain_history._socket_whois(domain)
    if not raw:
        return {"registered": None, "created": None}
    if _AVAILABLE_RE.search(raw[:3000]):
        return {"registered": False, "created": None}
    created = domain_history._extract(domain_history._DATE_LABELS["created"], raw)
    return {"registered": True,
            "created": domain_history._parse_date(created) if created else None}


# Registry second levels people buy as if they were TLDs.
_MULTI_SUFFIXES = {
    "co.uk", "org.uk", "me.uk", "ltd.uk", "plc.uk", "com.au", "net.au", "org.au", "co.nz",
    "com.br", "com.mx", "com.ar", "com.tr", "com.vn", "com.sg", "com.my", "com.ph", "com.hk",
    "co.in", "com.in", "net.in", "org.in", "co.za", "co.jp", "ne.jp", "co.kr", "com.cn",
    "edu.pl", "com.pl", "co.id", "web.id", "com.ua", "com.co", "com.pk",
}
# CentralNic-style "pseudo ccTLDs": a private second level under .com/.net,
# sold to look like a country domain. Not the real ccTLD.
_PSEUDO_CC = re.compile(r"^(?:[a-z]{2}|eu|gb|uk|us|za|sa|jpn)\.(?:com|net)$")


def split_suffix(domain: str) -> tuple[str, str]:
    """Return (registrable label, suffix), e.g. ('shop', 'co.uk') or ('x', 'it.com')."""
    parts = domain.split(".")
    if len(parts) >= 3:
        two = ".".join(parts[-2:])
        if two in _MULTI_SUFFIXES or _PSEUDO_CC.match(two):
            return parts[-3], two
    return parts[-2] if len(parts) >= 2 else domain, parts[-1]


def name_rejects(domain: str, tlds: Optional[list[str]] = None) -> list[str]:
    """Hard rejects decidable from the name alone (no network)."""
    sld, tld = split_suffix(domain)
    out = []
    if _PSEUDO_CC.match(tld):
        out.append(f".{tld} is a private pseudo-ccTLD, not the country domain")
    if _NAME_SPAM.search(re.sub(r"[^a-z0-9]", "", sld)):
        out.append("spam word in domain name")
    if sld.count("-") >= 2 or sum(c.isdigit() for c in sld) >= 4:
        out.append("low-quality name (many hyphens/digits)")
    if tlds and tld not in tlds:
        out.append(f".{tld} not in allowed TLDs")
    return out


def needs_retry(enrichment: Optional[dict]) -> bool:
    """
    True when a stored Wayback lookup should be redone: it failed, or it was
    made before HTTP status was recorded and came back empty (an empty answer
    from that version may have been a hidden rate-limit).
    """
    wb = (enrichment or {}).get("wayback") or {}
    if not enrichment:
        return False
    if wb.get("error"):
        return True
    return "cdx_status" not in wb and not wb.get("captured_months")


def enrich(conn, *, limit: Optional[int] = None, whois: bool = True, force: bool = False,
           samples: int = 5, skip_hard_rejects: bool = False,
           tlds: Optional[list[str]] = None, retry_errors: bool = False,
           domains: Optional[list[str]] = None) -> dict:
    if domains is not None:
        # only these names (e.g. a marketplace import), still skipping finished ones
        sql = "SELECT domain FROM candidates WHERE promoted = 0"
        if not force:
            sql += " AND enriched_at IS NULL"
        pending = {r["domain"] for r in conn.execute(sql)}
        domains = [d for d in dict.fromkeys(domains) if d in pending]  # keep caller's order
    elif retry_errors:
        rows = conn.execute("SELECT domain, enrichment FROM candidates WHERE promoted = 0 "
                            "AND enriched_at IS NOT NULL ORDER BY domain").fetchall()
        domains = [r["domain"] for r in rows
                   if needs_retry(json.loads(r["enrichment"]) if r["enrichment"] else None)]
    else:
        sql = "SELECT domain FROM candidates WHERE promoted = 0"
        if not force:
            sql += " AND enriched_at IS NULL"
        domains = [r["domain"] for r in conn.execute(sql + " ORDER BY imported_at, domain")]
    skipped = 0
    if skip_hard_rejects:
        kept = [d for d in domains if not name_rejects(d, tlds)]
        skipped, domains = len(domains) - len(kept), kept
    if limit:
        domains = domains[:limit]
    done = []
    for i, domain in enumerate(domains, 1):
        data = {"wayback": wayback_history(domain, samples=samples)}
        if whois:
            data["whois"] = whois_status(domain)
        conn.execute("UPDATE candidates SET enrichment = ?, enriched_at = ?, verdict = 'unscored' "
                     "WHERE domain = ?", (json.dumps(data), _now(), domain))
        conn.commit()  # progress survives Ctrl+C: re-run continues where it stopped
        done.append(domain)
        print(f"[{i}/{len(domains)}] {domain}", file=sys.stderr, flush=True)
    return {"enriched": done, "count": len(done), "skipped_hard_rejects": skipped}


# ---------------------------------------------------------------------------
# Score
# ---------------------------------------------------------------------------

def _spam_hits(text: str) -> list[str]:
    low = text.lower()
    return sorted({t for t in SPAM_TERMS if re.search(rf"(?<![a-z]){re.escape(t)}(?![a-z])", low)})


def score_candidate(cand: dict, *, niche: list[str], max_price: Optional[float],
                    min_rd: int, tlds: Optional[list[str]]) -> tuple[float, str, list[str]]:
    """Return (score 0-100, verdict, reasons)."""
    m = cand.get("metrics") or {}
    e = cand.get("enrichment") or {}
    wb = e.get("wayback") or {}
    domain = cand["domain"]
    sld, tld = split_suffix(domain)
    reasons: list[str] = []
    rejects: list[str] = []

    # ---- hard rejects -----------------------------------------------------
    rejects.extend(name_rejects(domain, tlds))
    rd = m.get("rd")
    if rd is not None and rd < min_rd:
        rejects.append(f"only {int(rd)} referring domains (< {min_rd})")
    price = m.get("price")
    if max_price is not None and price is not None and price > max_price:
        rejects.append(f"price {price:g} over budget {max_price:g}")

    titles = [t["title"] for t in wb.get("titles", []) if t.get("title")]
    history_text = " ".join(titles)
    hits = _spam_hits(history_text)
    if hits:
        rejects.append(f"spam history in Wayback titles: {', '.join(hits)}")
    if titles and sum(bool(_CJK.search(t)) for t in titles) >= max(2, len(titles) // 2) \
            and not tld in ("jp", "cn", "tw", "hk"):
        rejects.append("CJK titles on a non-CJK domain (hacked / Japanese keyword spam pattern)")
    whois = e.get("whois") or {}

    # ---- score --------------------------------------------------------------
    score = 0.0
    if rd:
        pts = min(30.0, 10 * math.log10(rd + 1))  # 10 RD ≈ 10, 100 ≈ 20, 1000 ≈ 30
        score += pts
        reasons.append(f"+{pts:.0f} referring domains ({int(rd)})")
    elif m.get("backlinks"):
        pts = min(10.0, 3 * math.log10(m["backlinks"] + 1))
        score += pts
        reasons.append(f"+{pts:.0f} backlinks only, no RD figure ({int(m['backlinks'])})")

    authority = [(k, m[k]) for k in ("dr", "tf", "da") if m.get(k) is not None]
    if authority:
        key, val = max(authority, key=lambda kv: kv[1])
        pts = min(20.0, val / 2.5)
        score += pts
        reasons.append(f"+{pts:.0f} authority ({key.upper()} {val:g})")
        if m.get("tf") is not None and m.get("cf"):
            ratio = m["tf"] / m["cf"]
            if ratio < 0.5:
                score -= 8
                reasons.append(f"-8 TF/CF ratio {ratio:.2f} (link profile looks manufactured)")

    first_year = None
    if wb.get("first_capture"):
        first_year = int(wb["first_capture"][:4])
    elif m.get("archive_year"):
        first_year = int(m["archive_year"])
    if first_year:
        age = datetime.now(timezone.utc).year - first_year
        pts = min(15.0, age * 1.0)
        score += pts
        reasons.append(f"+{pts:.0f} history since {first_year}")

    months = wb.get("captured_months") or 0
    if months:
        pts = min(10.0, months / 6)
        score += pts
        reasons.append(f"+{pts:.0f} {months} archived months (site was really live)")
    elif m.get("archive_captures"):
        pts = min(6.0, math.log10(m["archive_captures"] + 1) * 2)
        score += pts
        reasons.append(f"+{pts:.0f} archive captures ({int(m['archive_captures'])})")

    if m.get("traffic"):
        pts = min(10.0, 2.5 * math.log10(m["traffic"] + 1))
        score += pts
        reasons.append(f"+{pts:.0f} estimated traffic ({int(m['traffic'])}) — usually lost "
                       "when the old content is gone")

    if niche:
        haystack = (domain + " " + history_text).lower()
        matched = [kw for kw in niche if kw and kw.lower() in haystack]
        if matched:
            score += 10
            reasons.append(f"+10 niche match ({', '.join(matched)})")
        elif titles:
            score -= 10
            reasons.append("-10 history does not match target niche (repurposing risk)")
        else:
            reasons.append("±0 niche unknown (no Wayback titles)")

    bonus = _TLD_BONUS.get(tld, 0)
    if bonus:
        score += bonus
        reasons.append(f"+{bonus} .{tld}")

    if price is not None and price > 0:
        value = score / math.log10(price + 10)
        if value >= 30:
            score += 5
            reasons.append(f"+5 good value for {price:g}")
        elif value < 15:
            score -= 5
            reasons.append(f"-5 expensive for its metrics ({price:g})")

    history_checked = bool(e) and not wb.get("error")
    if not e:
        reasons.append("not enriched yet — history checks skipped")
    elif wb.get("error"):
        reasons.append("Wayback lookup failed — spam-history check not done (re-run enrich --force)")
    if whois.get("registered") is False:
        reasons.append("WHOIS: available to register at standard price")

    score = round(max(0.0, min(100.0, score)), 1)
    if rejects:
        return score, "reject", rejects + reasons
    verdict = "buy" if score >= 65 else "watch" if score >= 45 else "reject"
    if verdict == "buy" and not history_checked:
        verdict = "watch"
        reasons.append("capped at watch until enriched")
    return score, verdict, reasons


def score_all(conn, *, niche: list[str], max_price: Optional[float], min_rd: int,
              tlds: Optional[list[str]]) -> dict:
    counts = {v: 0 for v in VERDICTS}
    for r in conn.execute("SELECT domain FROM candidates WHERE promoted = 0").fetchall():
        cand = _row(conn, r["domain"])
        score, verdict, reasons = score_candidate(cand, niche=niche, max_price=max_price,
                                                  min_rd=min_rd, tlds=tlds)
        conn.execute("UPDATE candidates SET score = ?, verdict = ?, reasons = ? WHERE domain = ?",
                     (score, verdict, json.dumps(reasons), r["domain"]))
        counts[verdict] += 1
    conn.commit()
    counts.pop("unscored")
    return {"criteria": {"niche": niche, "max_price": max_price, "min_rd": min_rd, "tlds": tlds},
            "verdicts": counts, "top": list_candidates(conn, verdict="buy", limit=10)["candidates"]}


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------

def _summary(c: dict) -> dict:
    m, wb = c["metrics"], (c["enrichment"] or {}).get("wayback", {})
    return {
        "domain": c["domain"], "verdict": c["verdict"], "score": c["score"],
        "price": m.get("price"), "rd": m.get("rd"),
        "authority": {k: m[k] for k in ("dr", "tf", "cf", "da") if k in m},
        "first_capture": wb.get("first_capture"), "ends": m.get("ends"),
        "top_reason": (c["reasons"] or [None])[0],
    }


def list_candidates(conn, *, verdict: Optional[str] = None, limit: int = 50) -> dict:
    sql, args = "SELECT domain FROM candidates WHERE promoted = 0", []
    if verdict:
        sql += " AND verdict = ?"
        args.append(verdict)
    sql += " ORDER BY score IS NULL, score DESC, domain LIMIT ?"
    args.append(limit)
    rows = [_summary(_row(conn, r["domain"])) for r in conn.execute(sql, args)]
    return {"count": len(rows), "candidates": rows}


def export_csv(conn, path: str, verdict: Optional[str]) -> dict:
    rows = list_candidates(conn, verdict=verdict, limit=100000)["candidates"]
    with open(path, "w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(["domain", "verdict", "score", "price", "rd", "authority",
                         "first_capture", "ends", "top_reason"])
        for r in rows:
            writer.writerow([r["domain"], r["verdict"], r["score"], r["price"], r["rd"],
                             " ".join(f"{k}={v:g}" for k, v in r["authority"].items()),
                             r["first_capture"], r["ends"], r["top_reason"]])
    return {"path": path, "rows": len(rows)}


def promote(conn, domain: str, **fields) -> dict:
    domain = pm.clean_domain(domain)
    cand = _row(conn, domain)
    if not cand:
        raise ValueError(f"{domain} is not a candidate")
    wb = (cand["enrichment"] or {}).get("wayback", {})
    note = f"bought via hunter (score {cand['score']}, first capture {wb.get('first_capture')})"
    fields["notes"] = fields.get("notes") or note
    added = pm.add_domain(conn, domain, **fields)
    if cand["metrics"].get("rd") is not None or cand["metrics"].get("traffic") is not None:
        pm.record_traffic(conn, domain, source=f"hunter:{cand['source']}",
                          traffic=cand["metrics"].get("traffic"),
                          referring_domains=cand["metrics"].get("rd"))
    conn.execute("UPDATE candidates SET promoted = 1 WHERE domain = ?", (domain,))
    conn.commit()
    return {"promoted": added, "next": "run `pbn_manager.py check` once the site is live"}


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def _score_args(p):
    p.add_argument("--niche", default="", help="comma-separated target keywords")
    p.add_argument("--max-price", type=float)
    p.add_argument("--min-rd", type=int, default=10)
    p.add_argument("--tlds", help="comma-separated allowed TLDs, e.g. com,net,org")


def _enrich_args(p):
    p.add_argument("--samples", type=int, default=5, help="Wayback homepage snapshots per domain")
    p.add_argument("--skip-hard-rejects", action="store_true",
                   help="do not enrich names that fail the spam/TLD/name filters")
    p.add_argument("--tlds", help="with --skip-hard-rejects: allowed TLDs, e.g. com,net,org")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Expired / auction domain hunter")
    parser.add_argument("--db", default=os.environ.get("CLAUDE_SEO_PBN_DB", pm.DEFAULT_DB))
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("import", help="load a candidate CSV")
    p.add_argument("csv_path")
    p.add_argument("--source", default="csv")

    p = sub.add_parser("enrich", help="Wayback + WHOIS lookups")
    p.add_argument("--limit", type=int)
    p.add_argument("--no-whois", action="store_true")
    p.add_argument("--force", action="store_true", help="re-enrich already enriched domains")
    p.add_argument("--retry-errors", action="store_true",
                   help="redo only lookups that failed (rate limit, outage)")
    _enrich_args(p)

    p = sub.add_parser("score", help="apply filters and score")
    _score_args(p)

    p = sub.add_parser("run", help="import + enrich + score")
    p.add_argument("csv_path")
    p.add_argument("--source", default="csv")
    p.add_argument("--limit", type=int, help="max domains to enrich this run")
    p.add_argument("--no-whois", action="store_true")
    p.add_argument("--samples", type=int, default=5, help="Wayback homepage snapshots per domain")
    p.add_argument("--skip-hard-rejects", action="store_true",
                   help="do not enrich names that fail the spam/TLD/name filters")
    _score_args(p)

    p = sub.add_parser("list")
    p.add_argument("--verdict", choices=VERDICTS)
    p.add_argument("--limit", type=int, default=50)

    p = sub.add_parser("show")
    p.add_argument("domain")

    p = sub.add_parser("export")
    p.add_argument("csv_path")
    p.add_argument("--verdict", choices=VERDICTS)

    p = sub.add_parser("promote", help="add a bought domain to the portfolio")
    p.add_argument("domain")
    p.add_argument("--cost", type=float)
    for flag in ("niche", "registrar", "host", "notes"):
        p.add_argument(f"--{flag}")
    return parser


def _criteria(args) -> dict:
    split = lambda s: [x.strip().lower().lstrip(".") for x in (s or "").split(",") if x.strip()]
    return {"niche": split(args.niche), "max_price": args.max_price, "min_rd": args.min_rd,
            "tlds": split(args.tlds) or None}


def dispatch(args, conn):
    cmd = args.command
    if cmd == "import":
        return import_candidates(conn, args.csv_path, args.source)
    if cmd == "enrich":
        tlds = [x.strip().lower().lstrip(".") for x in (args.tlds or "").split(",") if x.strip()]
        return enrich(conn, limit=args.limit, whois=not args.no_whois, force=args.force,
                      samples=args.samples, skip_hard_rejects=args.skip_hard_rejects,
                      tlds=tlds or None, retry_errors=args.retry_errors)
    if cmd == "score":
        return score_all(conn, **_criteria(args))
    if cmd == "run":
        imp = import_candidates(conn, args.csv_path, args.source)
        crit = _criteria(args)
        enr = enrich(conn, limit=args.limit, whois=not args.no_whois, samples=args.samples,
                     skip_hard_rejects=args.skip_hard_rejects, tlds=crit["tlds"])
        res = score_all(conn, **_criteria(args))
        return {"imported": imp["imported"], "updated": imp["updated"],
                "enriched": enr["count"], **res}
    if cmd == "list":
        return list_candidates(conn, verdict=args.verdict, limit=args.limit)
    if cmd == "show":
        cand = _row(conn, pm.clean_domain(args.domain))
        if not cand:
            raise ValueError(f"{args.domain} is not a candidate")
        return cand
    if cmd == "export":
        return export_csv(conn, args.csv_path, args.verdict)
    if cmd == "promote":
        return promote(conn, args.domain, cost=args.cost, niche=args.niche,
                       registrar=args.registrar, host=args.host, notes=args.notes)
    raise ValueError(f"unknown command {cmd}")


def main(argv: Optional[list[str]] = None) -> int:
    # Windows consoles default to a legacy code page; JSON may carry
    # non-ASCII (Vietnamese niche keywords, IDN titles).
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = build_parser().parse_args(argv)
    conn = connect(args.db)
    try:
        result = dispatch(args, conn)
    except (ValueError, OSError) as exc:
        print(json.dumps({"error": str(exc)}))
        return 1
    finally:
        conn.close()
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
