#!/usr/bin/env python3
"""
Domain sources for buying and building NEW sites: GoDaddy Auctions public inventory.

GoDaddy publishes its auction inventory as free daily files at
https://inventory.auctions.godaddy.com/ (closeouts = "buy now" at $5–$50,
bid auctions ending today / tomorrow, all expiring auctions…). This script
downloads one feed, streams it (the files are hundreds of MB unzipped),
pre-filters it and writes the survivors into Domain Intelligence
(``domain_intel.py``) so the dashboard presets "build-new-*" can rank them.

It only collects data. It never bids or buys: buying stays a manual
decision approved in the dashboard (action ``purchase``).

What the feed tells us — and what it does not
=============================================
* Price, sale type (BuyNow / Bid), end time, domain age, GoDaddy valuation,
  parking pageviews: listing facts from the marketplace.
* Semrush referring domains / backlinks / authority score, plus the
  top-3 referring domains. In practice the RD figure of most expired names
  is inflated by auto-generated "SEO stats / screenshot / URL shortener"
  farms (seo-revealed.club, best-seo-domains.com…). We therefore classify the
  top-3 referrers; when all of them are farms the RD figure is NOT stored as
  a metric (``link_spam``), so presets that require RD cannot be fooled.
* Majestic fields are present but 0 for every name in current feeds.
* Nothing in the feed proves the domain's history is clean → candidates
  are queued for the Wayback check (``--enrich`` or the next pbn_auto run).

CLI::

    python scripts/domain_sources.py feeds
    python scripts/domain_sources.py godaddy --feed closeout --max-price 50 --keep 300
    python scripts/domain_sources.py godaddy --feed ending-today --min-age 10 --enrich
    python scripts/domain_sources.py godaddy --file closeout_listings.json.zip --dry-run

Storage: the shared SQLite database (``--db`` / ``CLAUDE_SEO_PBN_DB``).
Output: JSON on stdout; progress on stderr. Exit code 1 on error.
"""

from __future__ import annotations

import argparse
import io
import json
import math
import os
import re
import sys
import time
import zipfile
from datetime import datetime, timezone
from typing import Iterator, Optional

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPTS_DIR)

import domain_intel as di  # noqa: E402
import pbn_hunter as ph  # noqa: E402
import pbn_manager as pm  # noqa: E402

GODADDY_HOST = "https://inventory.auctions.godaddy.com/"
FEEDS = {
    "closeout": ("closeout_listings.json.zip", "Mua ngay $5–$50 (closeout)"),
    "ending-today": ("auctions_ending_today.json.zip", "Đấu giá kết thúc hôm nay"),
    "ending-tomorrow": ("auctions_ending_tomorrow.json.zip", "Đấu giá kết thúc ngày mai"),
    "biddable": ("biddable_auctions_non_adult.json.zip", "Tất cả phiên đang đấu giá (không 18+)"),
    "expiring": ("all_expiring_auctions.json.zip", "Tất cả domain hết hạn đang đấu giá"),
    "five-letter": ("5_letter_auctions.json.zip", "Domain 5 ký tự"),
}
SOURCE = "godaddy-semrush"           # metric source label (matches domain_intel's tool regex)
CACHE_HOURS = 6
DATA_DIR = os.path.join(os.path.dirname(pm.DEFAULT_DB), "feeds", "godaddy")
_LISTING_URL = re.compile(r"^https://(?:[a-z0-9-]+\.)*godaddy\.com/", re.I)

# Auto-generated "stats / screenshot / shortener / link-farm" referrers seen
# on most expired names. Matching is by exact name, then by pattern.
FARM_REFERRERS = {
    "seo-revealed.club", "best-seo-domains.com", "screenshots.wiki", "sweetbonanzacz.com", "bye.fyi",
    "shortenurls.eu", "knows.monster", "sergechel.info", "metamagic.top", "analyticshaven.top",
    "anchorurl.cloud", "backlinks-checker.com", "openarticle.in", "chordmp3.net", "tntcode.com",
    "bitcoinmix.biz", "blogsphere.top", "buzzshrink.website", "blinks.sbs", "8coint.com", "tunca.org",
    "drjack.world", "wants.cfd", "example3.com", "sitelike.org", "dnforum.com", "domaineye.com",
    "leakix.net", "dns.sc", "merchantgenius.io", "ycm.info", "storeleads.app", "mediaboooster.com",
    "pbnlinks.shop", "findit.co.in", "hub.biz", "ecomscout.com", "scamadviser.com", "storecensus.com",
    "siteprice.org", "scam-detector.com", "goooogla.com", "factmags.com", "trustedrevie.ws",
    "websites.freemyip.com", "xrea.com", "urlm.co", "kaila.biz", "flatnine.co",
}
_FARM_WORDS = re.compile(
    r"seo|backlink|link|domain|whois|rank|traffic|worth|valuat|stat|similar|sitelike|screenshot|"
    r"shorten|short|url|analytic|webstat|site-?info|casino|bonanza|slot|bet|poker|porn|xxx|crypto|"
    r"bitcoin|coin|loan|pharm|mp3|apk|scam|census|leads|checker|dns|price|boost|scout|index|"
    r"^\d{4,}", re.I)
_FARM_TLDS = {"top", "club", "monster", "sbs", "cfd", "fyi", "website", "xyz", "online", "site", "icu",
              "buzz", "cloud", "world", "wiki", "click", "link", "pw", "tk", "ml", "ga", "cf", "gq", "ru",
              "space", "shop", "live", "store", "bond", "lol", "rest", "today", "biz"}
# Real sites whose names happen to contain a farm word ("link", "stat", "price"…).
_TRUSTED = {"linkedin.com", "statista.com", "statcounter.com", "pricewaterhousecoopers.com",
            "pricegrabber.com", "priceline.com", "indexmundi.com", "coinbase.com", "coindesk.com",
            "bitcoin.org", "linktr.ee", "seoul.go.kr"}
_TRUSTED_SUFFIX = re.compile(r"\.(gov|edu|mil)(\.[a-z]{2})?$|\.(ac|gov|edu)\.[a-z]{2}$|\.gc\.ca$")
# Names a GP / textlink buyer will not accept even when the feed's adult flag is off.
_ADULT_NAME = re.compile(r"porn|xxx|sex|nude|naked|milf|gay|lesbian|fetish|escort|erotic|hentai|webcam|"
                         r"camgirl|bdsm|hooker|stripper|boob|tits|pussy|onlyfans", re.I)


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def is_farm_referrer(name: str) -> bool:
    name = name.strip().lower()
    if not name:
        return False
    if name in FARM_REFERRERS:
        return True
    if name in _TRUSTED or _TRUSTED_SUFFIX.search(name):
        return False
    tld = name.rsplit(".", 1)[-1]
    return tld in _FARM_TLDS or bool(_FARM_WORDS.search(name.split(".")[0]))


def _money(value) -> Optional[float]:
    if value is None:
        return None
    text = re.sub(r"[^\d.]", "", str(value))
    try:
        return float(text) if text else None
    except ValueError:
        return None


def _int(value) -> int:
    try:
        return int(float(value or 0))
    except (TypeError, ValueError):
        return 0


# ---------------------------------------------------------------------------
# Download + streaming parse
# ---------------------------------------------------------------------------

def feed_list() -> dict:
    """The file list GoDaddy publishes (metadata.json), plus the feeds this script knows."""
    import requests

    resp = requests.get(GODADDY_HOST + "metadata.json", timeout=60,
                        headers={"User-Agent": ph.USER_AGENT})
    resp.raise_for_status()
    files = {f["FileName"]: f for f in resp.json() if isinstance(f, dict) and f.get("FileName")}
    out = []
    for key, (name, label) in FEEDS.items():
        meta = files.get(name) or {}
        out.append({"feed": key, "label": label, "file": name, "size_mb": round((meta.get("FileSize") or 0) / 1e6, 1),
                    "updated": meta.get("LastModified"), "available": bool(meta)})
    return {"feeds": out}


def download(feed: str, *, dest_dir: str = DATA_DIR, refresh: bool = False) -> str:
    """Fetch one known feed to the cache dir (re-used for CACHE_HOURS)."""
    if feed not in FEEDS:
        raise ValueError(f"unknown feed {feed!r}; known: {', '.join(FEEDS)}")
    name = FEEDS[feed][0]
    os.makedirs(dest_dir, exist_ok=True)
    path = os.path.join(dest_dir, name)
    if not refresh and os.path.exists(path) and time.time() - os.path.getmtime(path) < CACHE_HOURS * 3600:
        log(f"Using cached {name} (< {CACHE_HOURS} h old)")
        return path
    import requests

    log(f"Downloading {name} from GoDaddy Auctions…")
    tmp = path + ".part"
    with requests.get(GODADDY_HOST + name, stream=True, timeout=300,
                      headers={"User-Agent": ph.USER_AGENT}) as resp:
        if resp.status_code != 200:
            raise ValueError(f"GoDaddy returned HTTP {resp.status_code} for {name}")
        with open(tmp, "wb") as fh:
            for chunk in resp.iter_content(1 << 20):
                fh.write(chunk)
    os.replace(tmp, path)
    return path


def _open_text(path: str) -> io.TextIOBase:
    if zipfile.is_zipfile(path):
        zf = zipfile.ZipFile(path)
        members = [m for m in zf.namelist() if m.lower().endswith(".json")]
        if not members:
            raise ValueError(f"{path}: no .json file inside the zip")
        return io.TextIOWrapper(zf.open(members[0]), encoding="utf-8-sig")
    return open(path, encoding="utf-8-sig")


def iter_listings(path: str, chunk_size: int = 1 << 20) -> Iterator[dict]:
    """Yield the objects of the top-level ``data`` array without loading the whole file."""
    decoder = json.JSONDecoder()
    start = re.compile(r'"data"\s*:\s*\[')
    with _open_text(path) as fh:
        buf, pos, found, eof = "", 0, False, False
        while True:
            if not eof and len(buf) - pos < chunk_size:
                more = fh.read(chunk_size)
                eof = not more
                buf = buf[pos:] + more
                pos = 0
            if not found:
                m = start.search(buf, pos)
                if not m:
                    if eof:
                        raise ValueError(f"{path}: no 'data' array found")
                    pos = max(pos, len(buf) - 32)
                    continue
                pos, found = m.end(), True
            while pos < len(buf) and buf[pos] in " \t\r\n,":
                pos += 1
            if pos >= len(buf):
                if eof:
                    return
                continue
            if buf[pos] == "]":
                return
            try:
                obj, end = decoder.raw_decode(buf, pos)
            except json.JSONDecodeError:
                if eof:
                    raise
                more = fh.read(chunk_size)  # object straddles the chunk boundary
                eof = not more
                buf = buf[pos:] + more
                pos = 0
                continue
            pos = end
            if isinstance(obj, dict):
                yield obj


# ---------------------------------------------------------------------------
# Screening
# ---------------------------------------------------------------------------

def assess(item: dict) -> Optional[dict]:
    """Normalise one feed row. None when the row is unusable."""
    try:
        domain = pm.clean_domain(item.get("domainName") or "")
    except ValueError:
        return None
    refs = [r.strip().lower() for r in str(item.get("semrushTopReferringDomains") or "").split(",") if r.strip()]
    farms = [r for r in refs if is_farm_referrer(r)]
    clean = [r for r in refs if r not in farms]
    link = str(item.get("link") or "")
    return {
        "domain": domain,
        "listing_type": "buy_now" if str(item.get("auctionType")).lower() == "buynow" else "auction",
        "price": _money(item.get("price")),
        "ends": str(item.get("auctionEndTime") or "")[:19] or None,
        "bids": _int(item.get("numberOfBids")),
        "url": link if _LISTING_URL.match(link) else None,
        "domain_age": _int(item.get("domainAge")) or None,
        "valuation": _money(item.get("valuation")),
        "parking_pageviews": _int(item.get("pageviews")),
        "adult": bool(item.get("isAdult")),
        "semrush_rd": _int(item.get("semrushReferringDomains")),
        "semrush_backlinks": _int(item.get("semrushBacklinks")),
        "semrush_as": _int(item.get("semrushAs")),
        "majestic_rd": _int(item.get("majesticReferringDomains")),
        "majestic_tf": _int(item.get("majesticTf")),
        "majestic_cf": _int(item.get("majesticCf")),
        "top_referrers": refs,
        "spam_referrers": farms,
        "clean_referrers": len(clean),
        # every listed top referrer is a farm → the RD figure says nothing
        "link_spam": bool(refs) and not clean,
    }


def prescore(rec: dict) -> float:
    """Cheap ranking used to decide which names get the (slow) Wayback check first."""
    s = min(40.0, 2.0 * (rec["domain_age"] or 0))
    s += 10.0 * rec["clean_referrers"]
    if not rec["link_spam"] and rec["semrush_rd"]:
        s += min(15.0, 5 * math.log10(rec["semrush_rd"] + 1))
    s += min(10.0, rec["semrush_as"] / 2)
    if rec["majestic_rd"]:
        s += min(20.0, 7 * math.log10(rec["majestic_rd"] + 1)) + min(10.0, rec["majestic_tf"] / 2)
    if rec["parking_pageviews"]:
        s += min(5.0, 2 * math.log10(rec["parking_pageviews"] + 1))
    if rec["valuation"]:
        s += min(10.0, 3 * math.log10(rec["valuation"] + 1))
    if rec["link_spam"]:
        s -= 10
    return round(s, 1)


def screen(records, *, tlds: Optional[list[str]], max_price: Optional[float], min_age: int,
           buy_now_only: bool, allow_link_spam: bool, min_clean_referrers: int) -> tuple[list, dict]:
    """Apply the hard filters. Returns (kept records, rejection counts)."""
    why: dict = {}
    kept = []

    def drop(reason):
        why[reason] = why.get(reason, 0) + 1

    for rec in records:
        if rec is None:
            drop("tên miền không hợp lệ")
        elif rec["adult"] or _ADULT_NAME.search(rec["domain"]):
            drop("18+")
        elif buy_now_only and rec["listing_type"] != "buy_now":
            drop("không phải mua ngay")
        elif ph.name_rejects(rec["domain"], tlds):
            drop("tên/đuôi không đạt")
        elif max_price is not None and (rec["price"] is None or rec["price"] > max_price):
            drop("giá vượt ngân sách")
        elif min_age and (rec["domain_age"] or 0) < min_age:
            drop("domain quá trẻ")
        elif rec["link_spam"] and not allow_link_spam:
            drop("backlink toàn trang trại spam")
        elif rec["clean_referrers"] < min_clean_referrers:
            drop("thiếu referrer sạch")
        else:
            rec["prescore"] = prescore(rec)
            kept.append(rec)
    kept.sort(key=lambda r: (-r["prescore"], r["price"] or 0, r["domain"]))
    return kept, why


# ---------------------------------------------------------------------------
# Store
# ---------------------------------------------------------------------------

def store(conn, recs: list[dict], *, feed: str, fee: float) -> dict:
    """Write listings, marketplace facts and metrics; queue names for the Wayback check."""
    marketplace = "GoDaddy Closeouts" if feed == "closeout" else "GoDaddy Auctions"
    today = di._today().isoformat()
    now = di._now()
    owned = {r["domain"] for r in conn.execute("SELECT domain FROM domains")}
    partner = {r["domain"] for r in conn.execute(
        "SELECT domain FROM intel_domains WHERE listing_type = 'partner'")}
    stats = {"stored": 0, "skipped_owned_or_partner": 0, "metrics_added": 0, "queued_for_history": 0}
    for rec in recs:
        domain = rec["domain"]
        if domain in owned or domain in partner:
            stats["skipped_owned_or_partner"] += 1
            continue
        di.ensure_domain(conn, domain)
        conn.execute(
            "UPDATE intel_domains SET listing_type = ?, marketplace = ?, asking_price = ?, currency = 'USD', "
            "listing_url = ?, listing_ends = ?, listing_at = ?, updated_at = ? WHERE domain = ?",
            (rec["listing_type"], marketplace, rec["price"], rec["url"], rec["ends"], today, now, domain))
        facts = {k: rec[k] for k in ("listing_type", "price", "ends", "bids", "domain_age", "valuation",
                                     "parking_pageviews", "semrush_rd", "semrush_backlinks", "semrush_as",
                                     "majestic_rd", "majestic_tf", "top_referrers", "spam_referrers",
                                     "clean_referrers", "link_spam", "prescore")}
        facts.update({"source": "godaddy", "feed": feed, "marketplace": marketplace,
                      # closeouts and expiring auctions are charged one year's registration on top
                      "fee": fee})
        conn.execute("INSERT INTO intel_checks (domain, kind, checked_at, data) VALUES (?, 'marketplace', ?, ?)",
                     (domain, now, json.dumps(facts)))
        if not rec["link_spam"]:
            for metric, key in (("rd", "semrush_rd"), ("backlinks", "semrush_backlinks")):
                if rec[key]:
                    stats["metrics_added"] += di.add_metric(conn, domain, metric, rec[key], kind="estimated",
                                                            source=SOURCE, measured_at=today)
        if rec["majestic_rd"]:
            stats["metrics_added"] += di.add_metric(conn, domain, "rd", rec["majestic_rd"], kind="estimated",
                                                    source="majestic-godaddy", measured_at=today)
            stats["metrics_added"] += di.add_metric(conn, domain, "tf", rec["majestic_tf"], kind="estimated",
                                                    source="majestic-godaddy", measured_at=today)
        # hunter candidate row → the Wayback / RDAP enrichment picks it up
        cand = {"price": rec["price"]}
        if rec["domain_age"]:
            cand["archive_year"] = datetime.now(timezone.utc).year - rec["domain_age"]
        row = conn.execute("SELECT metrics, enriched_at FROM candidates WHERE domain = ?", (domain,)).fetchone()
        if row:
            merged = {**json.loads(row["metrics"] or "{}"), **cand}
            conn.execute("UPDATE candidates SET metrics = ? WHERE domain = ?", (json.dumps(merged), domain))
            stats["queued_for_history"] += row["enriched_at"] is None
        else:
            conn.execute("INSERT INTO candidates (domain, source, imported_at, metrics) VALUES (?, ?, ?, ?)",
                         (domain, SOURCE, now, json.dumps(cand)))
            stats["queued_for_history"] += 1
        stats["stored"] += 1
    di.audit(conn, "import_godaddy", feed, {"stored": stats["stored"]}, actor="system")
    conn.commit()
    return stats


def run_godaddy(conn, *, feed: str, path: Optional[str], tlds, max_price, min_age, buy_now_only,
                allow_link_spam, min_clean_referrers, keep, refresh, dry_run, enrich, samples) -> dict:
    if path is None:
        path = download(feed, refresh=refresh)
    total = 0

    def records():
        nonlocal total
        for item in iter_listings(path):
            total += 1
            if total % 50000 == 0:
                log(f"  …{total} listings read")
            yield assess(item)

    kept, rejected = screen(records(), tlds=tlds, max_price=max_price, min_age=min_age,
                            buy_now_only=buy_now_only, allow_link_spam=allow_link_spam,
                            min_clean_referrers=min_clean_referrers)
    passed = len(kept)
    kept = kept[:keep] if keep else kept
    fee = float(di.get_settings(conn).get("registration_cost", 12))
    summary = {"feed": feed, "file": path, "listings": total, "passed_filters": passed, "kept": len(kept),
               "rejected": dict(sorted(rejected.items(), key=lambda kv: -kv[1])),
               "top": [{k: r[k] for k in ("domain", "listing_type", "price", "domain_age", "semrush_rd",
                                          "clean_referrers", "link_spam", "prescore")} for r in kept[:15]]}
    if dry_run:
        summary["dry_run"] = True
        return summary
    summary["store"] = store(conn, kept, feed=feed, fee=fee)
    if enrich and kept:
        log(f"Wayback + RDAP check for {len(kept)} names (Ctrl+C is safe; re-run resumes)…")
        res = ph.enrich(conn, samples=samples, domains=[r["domain"] for r in kept])
        summary["enriched"] = res["count"]
    summary["domain_intel"] = di.sync(conn)
    summary["next"] = ("Mở dashboard, chọn bộ lọc 'build-new-buy-now' hoặc 'build-new-auction'. "
                       "Domain chưa kiểm tra lịch sử nằm ở 'build-new-needs-history'.")
    return summary


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Domain sources for buying and building new sites")
    p.add_argument("--db", default=os.environ.get("CLAUDE_SEO_PBN_DB", pm.DEFAULT_DB))
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("feeds", help="list GoDaddy inventory feeds")
    g = sub.add_parser("godaddy", help="import one GoDaddy Auctions feed")
    g.add_argument("--feed", default="closeout", choices=sorted(FEEDS))
    g.add_argument("--file", help="use a local .json/.zip instead of downloading")
    g.add_argument("--tlds", default="com,net,org", help="allowed suffixes; '' allows all")
    g.add_argument("--max-price", type=float, default=60.0, help="USD, before registration fee")
    g.add_argument("--min-age", type=int, default=5, help="minimum domain age in years (0: any)")
    g.add_argument("--buy-now-only", action="store_true", help="skip bid auctions")
    g.add_argument("--allow-link-spam", action="store_true",
                   help="keep names whose top referrers are all link farms")
    g.add_argument("--min-clean-referrers", type=int, default=0, help="0–3")
    g.add_argument("--keep", type=int, default=300,
                   help="store only the N best pre-scored names (0: all) — each needs a slow Wayback check")
    g.add_argument("--refresh", action="store_true", help="ignore the download cache")
    g.add_argument("--dry-run", action="store_true", help="screen only, write nothing")
    g.add_argument("--enrich", action="store_true", help="run the Wayback + RDAP check on kept names now")
    g.add_argument("--samples", type=int, default=3, help="Wayback snapshots per domain")
    return p


def main(argv: Optional[list[str]] = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = build_parser().parse_args(argv)
    try:
        if args.cmd == "feeds":
            out = feed_list()
        else:
            tlds = [t.strip().lower().lstrip(".") for t in args.tlds.split(",") if t.strip()] or None
            conn = di.connect(args.db)
            try:
                out = run_godaddy(conn, feed=args.feed, path=args.file, tlds=tlds, max_price=args.max_price,
                                  min_age=args.min_age, buy_now_only=args.buy_now_only,
                                  allow_link_spam=args.allow_link_spam,
                                  min_clean_referrers=args.min_clean_referrers, keep=args.keep,
                                  refresh=args.refresh, dry_run=args.dry_run, enrich=args.enrich,
                                  samples=args.samples)
            finally:
                conn.close()
    except (ValueError, OSError, zipfile.BadZipFile) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    except KeyboardInterrupt:
        print(json.dumps({"stopped": "interrupted — run the same command again to resume"}))
        return 130
    print(json.dumps(out, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
