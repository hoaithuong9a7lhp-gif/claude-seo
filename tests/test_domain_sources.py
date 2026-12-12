"""Offline tests for scripts/domain_sources.py (GoDaddy inventory → Domain Intelligence)."""

import json
import os
import sys
import zipfile
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))

import domain_intel as di  # noqa: E402
import domain_sources as ds  # noqa: E402
import pbn_hunter as ph  # noqa: E402
import pbn_manager as pm  # noqa: E402

TOMORROW = (date.today() + timedelta(days=1)).isoformat() + "T16:00:00Z"
YESTERDAY = (date.today() - timedelta(days=1)).isoformat() + "T16:00:00Z"


def item(name, **kw):
    base = {"domainName": name.upper(), "link": f"https://auctions.godaddy.com/trpItemListing.aspx?domain={name}",
            "auctionType": "BuyNow", "auctionEndTime": TOMORROW, "price": "$30", "numberOfBids": 0,
            "domainAge": 15, "pageviews": 0, "valuation": "$1,200", "isAdult": False,
            "majesticTf": 0, "majesticCf": 0, "majesticReferringDomains": 0,
            "semrushAs": 6, "semrushReferringDomains": 800, "semrushBacklinks": 5000,
            "semrushTopReferringDomains": "nytimes.com, wikipedia.org, utah.edu"}
    base.update(kw)
    return base


FARMS = "seo-revealed.club, best-seo-domains.com, screenshots.wiki"
ITEMS = [
    item("goodname.com"),
    item("farmlinks.com", semrushTopReferringDomains=FARMS, semrushReferringDomains=9000),
    item("young.com", domainAge=2),
    item("pricey.com", price="$400"),
    item("bidonly.net", auctionType="Bid", price="$12", numberOfBids=3),
    item("adultflag.com", isAdult=True),
    item("hotsexcams.com"),
    item("bad-name-123-x.com"),
    item("wrongtld.info"),
    item("ended.org", auctionEndTime=YESTERDAY),
]


@pytest.fixture
def feed(tmp_path):
    raw = json.dumps({"meta": {"title": "x", "fieldDescription": {"domainName": "n"}}, "data": ITEMS})
    path = tmp_path / "closeout_listings.json.zip"
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("closeout_listings.json", raw)
    return str(path)


@pytest.fixture
def conn(tmp_path):
    c = di.connect(str(tmp_path / "p.db"))
    yield c
    c.close()


def run(conn, feed, **kw):
    opts = dict(feed="closeout", path=feed, tlds=["com", "net", "org"], max_price=60, min_age=5,
                buy_now_only=False, allow_link_spam=False, min_clean_referrers=0, keep=0, refresh=False,
                dry_run=False, enrich=False, samples=1)
    opts.update(kw)
    return ds.run_godaddy(conn, **opts)


def test_streaming_parser_small_chunks(feed):
    names = [x["domainName"] for x in ds.iter_listings(feed, chunk_size=64)]
    assert names == [x["domainName"] for x in ITEMS]


def test_farm_referrer_classification():
    assert ds.is_farm_referrer("seo-revealed.club")
    assert ds.is_farm_referrer("backlinkscreator.site")
    assert ds.is_farm_referrer("432566105.live")
    for real in ("nytimes.com", "linkedin.com", "state.gov", "ox.ac.uk", "yahoo.com"):
        assert not ds.is_farm_referrer(real), real


def test_screening_counts(conn, feed):
    res = run(conn, feed, dry_run=True)
    assert res["listings"] == len(ITEMS)
    kept = {t["domain"] for t in res["top"]}
    assert kept == {"goodname.com", "bidonly.net", "ended.org"}
    assert res["rejected"]["backlink toàn trang trại spam"] == 1
    assert res["rejected"]["18+"] == 2
    assert conn.execute("SELECT COUNT(*) FROM intel_domains").fetchone()[0] == 0  # dry run writes nothing


def test_store_and_profiles(conn, feed):
    res = run(conn, feed, allow_link_spam=True)
    assert res["store"]["stored"] == 4
    p = {x["domain"]: x for x in di.profiles(conn)}
    good = p["goodname.com"]
    assert good["buyable_now"] is True and good["buy_route"] == "buy_now"
    assert good["buy_cost"] == 30 + 12  # registration fee added
    assert good["rd"] == 800 and good["authority_source"] == "tool"
    assert good["link_spam"] is False and good["clean_referrers"] == 3
    assert good["domain_age"] == 15 and good["valuation"] == 1200
    assert good["history_checked"] is False
    assert "godaddy" in good["sources"]
    # farm-inflated RD is never stored as a metric
    farm = p["farmlinks.com"]
    assert farm["link_spam"] is True and farm["rd"] is None
    assert any("trang trại spam" in w for w in farm["warnings"])
    # bid auctions and ended listings are not "buy now"
    assert p["bidonly.net"]["lifecycle"] == "auction" and p["bidonly.net"]["buyable_now"] is False
    assert p["ended.org"]["buy_route"] == "ended" and p["ended.org"]["buyable_now"] is False
    # queued for the Wayback check
    cand = conn.execute("SELECT source, enriched_at FROM candidates WHERE domain = 'goodname.com'").fetchone()
    assert cand["source"] == ds.SOURCE and cand["enriched_at"] is None
    needs = di.find(conn, preset="build-new-needs-history")
    assert {d["domain"] for d in needs["domains"]} == {"goodname.com", "bidonly.net", "ended.org"}


def test_build_presets_after_history_check(conn, feed):
    run(conn, feed)
    hist = {"wayback": {"captured_months": 60, "first_capture": "2008-01-01", "last_capture": "2024-01-01",
                        "cdx_status": 200, "titles": [{"date": "20100101", "title": "Good Name Hardware"}]}}
    for d in ("goodname.com", "bidonly.net"):
        conn.execute("UPDATE candidates SET enrichment = ?, enriched_at = ? WHERE domain = ?",
                     (json.dumps(hist), di._now(), d))
    conn.commit()
    buy = di.find(conn, preset="build-new-buy-now")
    assert [d["domain"] for d in buy["domains"]] == ["goodname.com"]
    auction = di.find(conn, preset="build-new-auction")
    assert [d["domain"] for d in auction["domains"]] == ["bidonly.net"]


def test_owned_and_partner_domains_are_not_overwritten(conn, feed):
    pm.add_domain(conn, "goodname.com")
    di.ensure_domain(conn, "ended.org")
    conn.execute("UPDATE intel_domains SET listing_type = 'partner', marketplace = 'Đối tác' WHERE domain = 'ended.org'")
    conn.commit()
    res = run(conn, feed)
    assert res["store"]["skipped_owned_or_partner"] == 2
    row = conn.execute("SELECT listing_type FROM intel_domains WHERE domain = 'ended.org'").fetchone()
    assert row["listing_type"] == "partner"


def test_keep_limits_and_rerun_is_idempotent(conn, feed):
    run(conn, feed, keep=1)
    assert conn.execute("SELECT COUNT(*) FROM candidates").fetchone()[0] == 1
    run(conn, feed, keep=1)
    assert conn.execute("SELECT COUNT(*) FROM candidates").fetchone()[0] == 1
    assert conn.execute("SELECT COUNT(*) FROM intel_metrics").fetchone()[0] == 2  # rd + backlinks once


def test_enrich_only_named_domains(conn, feed, monkeypatch):
    run(conn, feed)
    conn.execute("INSERT INTO candidates (domain, source, imported_at, metrics) VALUES ('other.com', 'x', ?, '{}')",
                 (di._now(),))
    conn.commit()
    seen = []
    monkeypatch.setattr(ph, "wayback_history", lambda d, samples=5: seen.append(d) or {"cdx_status": 200})
    monkeypatch.setattr(ph, "whois_status", lambda d: {"registered": True})
    res = ph.enrich(conn, domains=["bidonly.net", "goodname.com", "missing.com"])
    assert seen == ["bidonly.net", "goodname.com"] and res["count"] == 2


def test_cli_dry_run(tmp_path, feed, capsys):
    rc = ds.main(["--db", str(tmp_path / "c.db"), "godaddy", "--file", feed, "--dry-run"])
    out = json.loads(capsys.readouterr().out)
    assert rc == 0 and out["dry_run"] and out["passed_filters"] == 3


def test_unknown_feed_rejected():
    with pytest.raises(ValueError):
        ds.download("../../etc/passwd")
