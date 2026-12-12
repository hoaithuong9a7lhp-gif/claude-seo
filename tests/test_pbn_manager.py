"""Offline tests for scripts/pbn_manager.py (no network)."""

import json
import os
import sys
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))

import pbn_manager as pm  # noqa: E402


@pytest.fixture
def conn(tmp_path):
    c = pm.connect(str(tmp_path / "p.db"))
    yield c
    c.close()


def _store(conn, domain, **data):
    conn.execute("INSERT INTO checks (domain, checked_at, data) VALUES (?, ?, ?)",
                 (domain, pm._now(), json.dumps(data)))
    conn.commit()


def test_clean_domain():
    assert pm.clean_domain("https://WWW.Example.com/path") == "example.com"
    assert pm.clean_domain("sub.example.co.uk") == "sub.example.co.uk"
    for bad in ("localhost", "not a domain", ""):
        with pytest.raises(ValueError):
            pm.clean_domain(bad)


def test_add_duplicate_and_remove(conn):
    pm.add_domain(conn, "a.com", niche="travel", cost=12)
    with pytest.raises(ValueError):
        pm.add_domain(conn, "www.a.com")
    assert pm.list_domains(conn)[0]["niche"] == "travel"
    assert pm.main(["--db", conn.execute("PRAGMA database_list").fetchone()[2], "remove", "a.com"]) == 0
    assert pm.list_domains(conn) == []


def test_import_csv(conn, tmp_path):
    path = tmp_path / "d.csv"
    path.write_text("domain,niche,cost\na.com,travel,10\nbad domain,x,1\na.com,dup,1\n")
    out = pm.import_csv(conn, str(path))
    assert out["added"] == ["a.com"]
    assert len(out["skipped"]) == 2


def test_extract_signals():
    html = """<html><head><title> My  Blog </title>
    <meta name="generator" content="WordPress 6.5">
    <script src="https://www.googletagmanager.com/gtag/js?id=G-ABC1234567"></script>
    <script>ga('create','UA-123456-2');</script><!-- GTM-ABCD123 -->
    <ins data-ad-client="ca-pub-1234567890123456"></ins>
    <link href="/wp-content/themes/Astra/style.css"></head></html>"""
    sig = pm.extract_signals(html)
    assert sig["ga_id"] == ["G-ABC1234567", "UA-123456-2"]
    assert sig["gtm_id"] == ["GTM-ABCD123"]
    assert sig["adsense_id"] == ["pub-1234567890123456"]
    assert sig["generator"] == "WordPress 6.5"
    assert sig["wp_theme"] == "astra"
    assert sig["title"] == "My Blog"
    assert sig["parked"] is False
    assert pm.extract_signals("<p>This domain is for sale</p>")["parked"] is True


def test_footprint_report():
    records = [
        {"domain": "a.com", "ip": "1.2.3.4", "subnet24": "1.2.3.0/24", "ga_id": ["G-AAAAAAA1"],
         "nameservers": ["ns1.x.com", "ns2.x.com"]},
        {"domain": "b.com", "ip": "1.2.3.9", "subnet24": "1.2.3.0/24", "ga_id": ["G-AAAAAAA1"],
         "nameservers": ["ns1.x.com", "ns2.x.com"]},
        {"domain": "c.com", "ip": "9.9.9.9", "subnet24": "9.9.9.0/24", "ga_id": [],
         "nameservers": ["ns1.y.com"]},
    ]
    rep = pm.footprint_report(records)
    signals = {c["signal"] for c in rep["clusters"]}
    assert signals == {"ga_id", "subnet24", "nameservers"}
    assert rep["clusters"][0]["severity"] == "high"
    assert rep["exposed_domains"] == ["a.com", "b.com"]
    assert rep["exposure_ratio"] == 0.67


def test_expiring_and_report(conn):
    pm.add_domain(conn, "a.com", cost=10)
    pm.add_domain(conn, "b.com", cost=5)
    soon = (date.today() + timedelta(days=10)).isoformat()
    later = (date.today() + timedelta(days=300)).isoformat()
    _store(conn, "a.com", whois_expires=soon, ssl_expires=later, issues=["domain_expiring"], ip="1.1.1.1")
    out = pm.expiring(conn, 30)
    assert [(o["domain"], o["type"]) for o in out] == [("a.com", "domain")]
    rep = pm.report(conn)
    assert rep["total_domains"] == 2
    assert rep["annual_cost"] == 15
    assert rep["never_checked"] == ["b.com"]
    assert rep["issues"] == {"domain_expiring": 1}


def test_links_anchor_warning(conn):
    pm.add_domain(conn, "a.com")
    with pytest.raises(ValueError):
        pm.add_link(conn, "zzz.com", "https://money.com/", "x", None)
    with pytest.raises(ValueError):
        pm.add_link(conn, "a.com", "money.com", "x", None)
    for anchor in ["best vpn", "best vpn", "best vpn", "Money", "https://money.com"]:
        pm.add_link(conn, "a.com", "https://www.money.com/page", anchor, None)
    summary = pm.link_summary(conn, target="money.com")
    target = summary["targets"][0]
    assert target["target"] == "money.com"
    assert target["links"] == 5 and target["linking_domains"] == 1
    assert target["top_anchor_share"] == 0.6
    assert "over-optimised" in target["warning"]


def test_check_domain_dns_failure(monkeypatch):
    def boom(url):
        raise pm.URLSafetyError("no dns")
    monkeypatch.setattr(pm, "validate_url_strict", boom)
    res = pm.check_domain("a.com", whois=False)
    assert res["issues"] == ["dns_failed"] and res["ip"] is None
