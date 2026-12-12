#!/usr/bin/env python3
"""
One-shot domain screening run: download → import → enrich → score → shortlist.

Chains the ``pbn_hunter`` steps so a candidate list can be screened with
a single command (used by ``scripts/pbn_auto.ps1`` on Windows). Nothing
is bought: the output is a CSV shortlist for a human to review.

Sources (any combination):
  --sheet-id ID --tab "Kho PBN"   a Google Sheet tab shared "anyone with the link"
  --csv path                      a local CSV export (ExpiredDomains, Ahrefs, …)
  --godaddy closeout              a GoDaddy Auctions inventory feed, pre-filtered by
                                  ``domain_sources.py`` (names to buy and build new sites)

Enrichment is resumable: every domain is committed as it finishes, so an
interrupted run continues where it stopped when started again.

CLI::

    python scripts/pbn_auto.py --sheet-id 1EUr...AXI --tab "Kho PBN" --niche travel,hotel
    python scripts/pbn_auto.py --csv expired.csv --niche travel --max-price 300
    python scripts/pbn_auto.py --skip-enrich --niche travel        # re-score only
    python scripts/pbn_auto.py --godaddy closeout --godaddy-keep 300 # buy-and-build candidates

Output: JSON summary on stdout; progress on stderr; shortlist CSV at --out.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from typing import Optional

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPTS_DIR)

import pbn_hunter as ph  # noqa: E402
import pbn_manager as pm  # noqa: E402

SHEET_CSV = "https://docs.google.com/spreadsheets/d/{sid}/gviz/tq"
DEFAULT_TLDS = "com,net,org,co.uk,de,nl,ca,us,fr,it,se"
DATA_DIR = os.path.join(os.path.dirname(pm.DEFAULT_DB), "sheets")
_SHEET_ID_RE = re.compile(r"^[A-Za-z0-9_-]{20,100}$")


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def keep_awake(on: bool) -> None:
    """Stop Windows from sleeping during a long enrich run (no-op elsewhere)."""
    if os.name != "nt":
        return
    try:
        import ctypes
        ES_CONTINUOUS, ES_SYSTEM_REQUIRED = 0x80000000, 0x00000001
        flags = ES_CONTINUOUS | (ES_SYSTEM_REQUIRED if on else 0)
        ctypes.windll.kernel32.SetThreadExecutionState(flags)
    except Exception:
        pass


def download_tab(sheet_id: str, tab: str, dest_dir: str = DATA_DIR) -> str:
    """Save one Google Sheet tab as CSV. The sheet must be link-shared."""
    if not _SHEET_ID_RE.match(sheet_id):
        raise ValueError(f"not a Google Sheet id: {sheet_id!r}")
    import requests

    resp = requests.get(SHEET_CSV.format(sid=sheet_id), params={"tqx": "out:csv", "sheet": tab},
                        timeout=120, headers={"User-Agent": ph.USER_AGENT})
    if resp.status_code != 200 or "<html" in resp.text[:500].lower():
        raise ValueError(f"could not download tab {tab!r} (HTTP {resp.status_code}); "
                         "is the sheet shared 'anyone with the link'?")
    os.makedirs(dest_dir, exist_ok=True)
    safe = re.sub(r"[^\w.-]+", "_", tab).strip("_") or "tab"
    path = os.path.join(dest_dir, f"{sheet_id[:8]}_{safe}.csv")
    with open(path, "w", encoding="utf-8", newline="") as fh:
        fh.write(resp.content.decode("utf-8-sig"))
    return path


def run(conn, *, sheet_id: Optional[str], tabs: list[str], csvs: list[str], niche: list[str],
        tlds: Optional[list[str]], max_price: Optional[float], min_rd: int, samples: int,
        batch: int, skip_enrich: bool, out: str, verdict: str) -> dict:
    summary: dict = {"sources": [], "imported": 0, "updated": 0, "enriched": 0}

    paths = [(p, os.path.splitext(os.path.basename(p))[0]) for p in csvs]
    for tab in tabs:
        log(f"Downloading tab '{tab}'…")
        paths.append((download_tab(sheet_id, tab), tab))
    for path, label in paths:
        res = ph.import_candidates(conn, path, source=label)
        summary["sources"].append({"source": label, "file": path, "imported": res["imported"],
                                   "updated": res["updated"], "skipped": len(res["skipped"])})
        summary["imported"] += res["imported"]
        summary["updated"] += res["updated"]
        log(f"Imported {res['imported']} new, {res['updated']} updated from {label}")

    if not skip_enrich:
        keep_awake(True)
        try:
            while True:
                res = ph.enrich(conn, limit=batch, samples=samples, skip_hard_rejects=True,
                                tlds=tlds)
                summary["enriched"] += res["count"]
                left = conn.execute(
                    "SELECT COUNT(*) FROM candidates WHERE promoted = 0 AND enriched_at IS NULL"
                ).fetchone()[0] - res["skipped_hard_rejects"]
                log(f"Enriched {summary['enriched']} so far, ~{max(left, 0)} left")
                if res["count"] == 0:
                    break
            # One pass over lookups that failed (rate limit, outage) or that an
            # older version stored as "no history" without an HTTP status.
            retry = ph.enrich(conn, samples=samples, skip_hard_rejects=True, tlds=tlds,
                              retry_errors=True)
            summary["retried"] = retry["count"]
            if retry["count"]:
                log(f"Re-checked {retry['count']} failed/uncertain Wayback lookups")
            summary["wayback_errors"] = sum(
                1 for (e,) in conn.execute("SELECT enrichment FROM candidates WHERE enrichment IS NOT NULL")
                if (json.loads(e).get("wayback") or {}).get("error"))
        finally:
            keep_awake(False)

    scored = ph.score_all(conn, niche=niche, max_price=max_price, min_rd=min_rd, tlds=tlds)
    summary["verdicts"] = scored["verdicts"]
    exported = ph.export_csv(conn, out, verdict)
    summary["shortlist"] = {"path": os.path.abspath(out), "verdict": verdict, "rows": exported["rows"]}
    summary["top"] = ph.list_candidates(conn, verdict=verdict, limit=15)["candidates"]
    if not any(c.get("rd") for c in summary["top"]):
        summary["note"] = ("No referring-domain figures in the source, so nothing can reach "
                           "'buy'. Export the shortlist to Ahrefs/Semrush batch analysis, then "
                           "re-run with --csv <that export> --skip-enrich.")
    return summary


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="One-shot domain screening run")
    p.add_argument("--db", default=os.environ.get("CLAUDE_SEO_PBN_DB", pm.DEFAULT_DB))
    p.add_argument("--sheet-id", help="Google Sheet id (from its URL)")
    p.add_argument("--tab", action="append", default=[], help="sheet tab name; repeatable")
    p.add_argument("--csv", action="append", default=[], help="local CSV; repeatable")
    p.add_argument("--niche", default="", help="comma-separated target keywords")
    p.add_argument("--tlds", default=DEFAULT_TLDS, help="allowed suffixes; '' allows all")
    p.add_argument("--max-price", type=float)
    p.add_argument("--min-rd", type=int, default=0,
                   help="minimum referring domains (0: source has no RD column)")
    p.add_argument("--samples", type=int, default=3, help="Wayback snapshots per domain")
    p.add_argument("--batch", type=int, default=200, help="domains per enrich batch")
    p.add_argument("--skip-enrich", action="store_true", help="import + score only")
    p.add_argument("--partner", action="store_true",
                   help="the sheet tabs are a partner's inventory (they keep the domains; you sell placements)")
    p.add_argument("--godaddy", action="append", default=[], metavar="FEED",
                   help="GoDaddy Auctions feed to screen (closeout, ending-today, ending-tomorrow, "
                        "biddable, expiring); repeatable")
    p.add_argument("--godaddy-max-price", type=float, default=60.0)
    p.add_argument("--godaddy-min-age", type=int, default=5)
    p.add_argument("--godaddy-tlds", default="com,net,org")
    p.add_argument("--godaddy-keep", type=int, default=300,
                   help="best pre-scored names kept per feed (each needs a Wayback check)")
    p.add_argument("--out", default="shortlist.csv")
    p.add_argument("--verdict", default="watch", choices=("buy", "watch", "reject"),
                   help="which verdict to export (default watch)")
    return p


def main(argv: Optional[list[str]] = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args = build_parser().parse_args(argv)
    if args.tab and not args.sheet_id:
        print(json.dumps({"error": "--tab needs --sheet-id"}))
        return 1
    split = lambda s: [x.strip().lower().lstrip(".") for x in (s or "").split(",") if x.strip()]
    gd_sources = []
    if args.godaddy:
        # marketplace feeds go straight into Domain Intelligence and the hunter
        # queue, so the enrich loop below checks their history too
        import domain_intel as di
        import domain_sources as ds

        iconn = di.connect(args.db)
        try:
            for feed in args.godaddy:
                res = ds.run_godaddy(iconn, feed=feed, path=None, tlds=split(args.godaddy_tlds) or None,
                                     max_price=args.godaddy_max_price, min_age=args.godaddy_min_age,
                                     buy_now_only=False, allow_link_spam=False, min_clean_referrers=0,
                                     keep=args.godaddy_keep, refresh=False, dry_run=False, enrich=False,
                                     samples=args.samples)
                gd_sources.append({"source": f"godaddy:{feed}", "listings": res["listings"],
                                   "passed_filters": res["passed_filters"], "kept": res["kept"]})
                log(f"GoDaddy {feed}: {res['listings']} listings, {res['passed_filters']} passed the "
                    f"filters, kept the best {res['kept']}")
        except (ValueError, OSError) as exc:
            print(json.dumps({"error": f"GoDaddy feed: {exc}"}, ensure_ascii=False))
            return 1
        finally:
            iconn.close()
    conn = ph.connect(args.db)
    try:
        summary = run(conn, sheet_id=args.sheet_id, tabs=args.tab, csvs=args.csv,
                      niche=split(args.niche), tlds=split(args.tlds) or None,
                      max_price=args.max_price, min_rd=args.min_rd, samples=args.samples,
                      batch=args.batch, skip_enrich=args.skip_enrich, out=args.out,
                      verdict=args.verdict)
    except (ValueError, OSError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    except KeyboardInterrupt:
        print(json.dumps({"stopped": "interrupted — run the same command again to resume"}))
        return 130
    finally:
        conn.close()
    summary["sources"] = gd_sources + summary["sources"]
    # Feed the central Domain Intelligence database (dashboard) — non-destructive.
    import domain_intel as di  # local: keeps this script importable without it
    iconn = di.connect(args.db)
    try:
        if args.partner:
            for tab in args.tab:
                di.add_partner(iconn, tab, label=f"Đối tác: {tab}")
        summary["domain_intel"] = di.sync(iconn)
        summary["dashboard"] = "python scripts/seo_dashboard.py serve"
    finally:
        iconn.close()
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
