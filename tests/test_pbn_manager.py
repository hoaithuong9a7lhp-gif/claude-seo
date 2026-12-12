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


# --- traffic & plan -------------------------------------------------------

def test_num_parsing():
    assert pm._num("1,234") == 1234
    assert pm._num("2.5K") == 2500
    assert pm._num("") is None and pm._num("n/a") is None


def test_tier_of():
    assert [pm.tier_of(v) for v in (None, 0, 5, 150, 5000)] == \
        ["unknown", "dead", "seed", "growing", "strong"]


def test_traffic_import_aliases_and_filter(conn, tmp_path):
    for d in ("a.com", "b.com", "c.com", "d.com"):
        pm.add_domain(conn, d)
    path = tmp_path / "t.csv"
    path.write_text("Target,Organic Traffic,Organic Keywords,Referring Domains\n"
                    "a.com,\"2,400\",900,120\nb.com,150,60,30\nc.com,0,0,4\nzzz.com,5,1,1\n")
    out = pm.import_traffic_csv(conn, str(path), "ahrefs")
    assert out["recorded"] == ["a.com", "b.com", "c.com"]
    assert out["skipped"][0]["domain"] == "zzz.com"

    res = pm.filter_traffic(conn, min_traffic=100)
    assert [d["domain"] for d in res["domains"]] == ["a.com", "b.com"]
    assert res["by_tier"] == {"strong": 1, "growing": 1, "dead": 1, "unknown": 1}
    assert pm.filter_traffic(conn, tier="unknown")["domains"][0]["domain"] == "d.com"
    assert pm.traffic_history(conn, "a.com")[0]["source"] == "ahrefs"


def test_traffic_trend(conn):
    pm.add_domain(conn, "a.com")
    pm.record_traffic(conn, "a.com", traffic=1000)
    pm.record_traffic(conn, "a.com", traffic=600)
    st = pm.traffic_status(conn, "a.com")
    assert st["trend"] == "down" and st["change_pct"] == -40.0
    assert pm.filter_traffic(conn, trend="down")["matched"] == 1
    with pytest.raises(ValueError):
        pm.record_traffic(conn, "a.com")


def test_plan_rules(conn):
    pm.add_domain(conn, "dead.com", niche="travel")
    pm.add_domain(conn, "seed.com", niche="pets")
    pm.add_domain(conn, "down.com")
    _store(conn, "dead.com", issues=[])
    _store(conn, "seed.com", issues=[])
    _store(conn, "down.com", issues=["parked", "noindex"])
    pm.record_traffic(conn, "dead.com", traffic=0, referring_domains=60)
    pm.record_traffic(conn, "seed.com", traffic=10, impressions=900,
                      extra={"quick_wins": [{"keys": ["best cat food"], "position": 6.2, "impressions": 400}]})
    for _ in range(3):
        pm.add_link(conn, "seed.com", "https://money.com/", "brand", None)

    dead = pm.plan_domain(conn, "dead.com")
    assert dead["tier"] == "dead"
    assert dead["actions"][0]["area"] == "restore"

    seed = pm.plan_domain(conn, "seed.com")
    areas = {a["area"] for a in seed["actions"]}
    assert {"content", "ctr", "quick-win", "links"} <= areas
    assert any("best cat food" in a["action"] for a in seed["actions"])
    assert [a["priority"] for a in seed["actions"]] == sorted(a["priority"] for a in seed["actions"])

    down = pm.plan_domain(conn, "down.com")
    assert {a["area"] for a in down["actions"] if a["priority"] == 1} >= {"fix", "data"}

    port = pm.plan_portfolio(conn)
    assert port["focus"] == ["seed.com"]
    assert port["drop_candidates"] == []


def test_fetch_gsc_mocked(conn, monkeypatch):
    import types
    pm.add_domain(conn, "a.com")
    calls = []

    def fake_query(prop, start, end, dimensions=None, row_limit=1000):
        calls.append(prop)
        if prop.startswith("sc-domain"):
            return {"error": "no access"}
        return {"error": None, "totals": {"clicks": 280, "impressions": 14000, "position": 18.4},
                "rows": [{"query": "x", "clicks": 5, "impressions": 50, "position": 3}],
                "row_count": 1, "quick_wins": [{"keys": ["y"], "position": 7, "impressions": 300}]}

    monkeypatch.setitem(sys.modules, "gsc_query", types.SimpleNamespace(query_search_analytics=fake_query))
    res = pm.fetch_gsc(conn, "a.com", days=28)
    assert calls == ["sc-domain:a.com", "https://a.com/"]
    assert res["traffic"] == 300 and res["source"] == "gsc"
    assert pm.traffic_status(conn, "a.com")["quick_wins"][0]["keys"] == ["y"]


class _Resp:
    def __init__(self, status, data=None, url="https://rdap.verisign.com/com/v1/domain/a.com"):
        self.status_code, self._data, self.url = status, data, url
        self.text = json.dumps(data) if data is not None else ""

    def json(self):
        return self._data


def test_rdap_lookup(monkeypatch):
    import requests
    data = {
        "events": [{"eventAction": "registration", "eventDate": "2001-01-13T00:12:14Z"},
                   {"eventAction": "expiration", "eventDate": "2027-01-13T00:12:14Z"}],
        "nameservers": [{"ldhName": "NS1.EXAMPLE.NET."}, {"ldhName": "ns0.example.net"}],
        "status": ["client transfer prohibited", "Redemption Period"],
        "entities": [{"roles": ["registrar"],
                      "vcardArray": ["vcard", [["version", {}, "text", "4.0"],
                                               ["fn", {}, "text", "MarkMonitor Inc."]]]}],
    }
    monkeypatch.setattr(requests, "get", lambda *a, **k: _Resp(200, data))
    out = pm.rdap_lookup("a.com")
    assert out == {"registered": True, "created": "2001-01-13", "expires": "2027-01-13",
                   "registrar": "MarkMonitor Inc.", "nameservers": ["ns0.example.net", "ns1.example.net"],
                   "status": ["client transfer prohibited", "redemption period"], "source": "rdap"}
    assert pm._whois("a.com") == {"expires": "2027-01-13", "registrar": "MarkMonitor Inc.",
                                  "nameservers": ["ns0.example.net", "ns1.example.net"]}
    monkeypatch.setattr(requests, "get", lambda *a, **k: _Resp(404))
    assert pm.rdap_lookup("a.com")["registered"] is False
    # rdap.org's own 404 for a TLD without RDAP (.de, .se…) is "unknown", not "available"
    monkeypatch.setattr(requests, "get", lambda *a, **k: _Resp(
        404, {"errorCode": 404, "title": "No RDAP service is available for this resource"},
        url="https://rdap.org/domain/spiegel.de"))
    assert pm.rdap_lookup("spiegel.de") is None

    def boom(*a, **k):
        raise requests.ConnectionError("down")
    monkeypatch.setattr(requests, "get", boom)
    assert pm.rdap_lookup("a.com") is None
