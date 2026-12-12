"""Offline tests for scripts/pbn_hunter.py (network mocked)."""

import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))

import pbn_hunter as ph  # noqa: E402
import pbn_manager as pm  # noqa: E402


@pytest.fixture
def conn(tmp_path):
    c = ph.connect(str(tmp_path / "p.db"))
    yield c
    c.close()


CSV = (
    "Domain,BL,DP,ABY,ACR,TF,CF,Price,End Date\n"
    "travelnotes.com,\"4,200\",180,2009,950,28,30,$120,2026-12-20\n"
    "best-casino-online.net,9000,400,2012,300,10,40,50,2026-12-20\n"
    "tiny-blog.org,40,3,2020,12,2,8,15,2026-12-21\n"
    "pricey.com,800,90,2011,400,22,25,2500,2026-12-22\n"
    "not a domain,1,1,2000,1,1,1,1,\n"
)


class FakeResp:
    def __init__(self, status=200, text="", data=None):
        self.status_code, self.text, self._data = status, text, data

    def json(self):
        return self._data


def _fake_http(history):
    """history: {domain: [(timestamp, title), ...]}"""
    def get(url, params=None):
        if url == ph.CDX_URL:
            rows = history.get(params["url"], [])
            data = [["timestamp", "statuscode"]] + [[ts, "200"] for ts, _ in rows]
            return FakeResp(200, json.dumps(data), data)
        for dom, rows in history.items():
            for ts, title in rows:
                if f"/web/{ts}id_/http://{dom}/" in url:
                    return FakeResp(200, f"<html><title>{title}</title></html>")
        return FakeResp(404)
    return get


def test_import_aliases(conn, tmp_path):
    path = tmp_path / "c.csv"
    path.write_text(CSV)
    out = ph.import_candidates(conn, str(path), "expireddomains")
    assert out["imported"] == 4 and len(out["skipped"]) == 1
    m = ph._row(conn, "travelnotes.com")["metrics"]
    assert m["backlinks"] == 4200 and m["rd"] == 180 and m["price"] == 120
    assert m["archive_year"] == 2009 and m["ends"] == "2026-12-20"
    # re-import merges and resets the verdict
    out = ph.import_candidates(conn, str(path), "again")
    assert out["updated"] == 4 and out["imported"] == 0


def test_semicolon_csv(conn, tmp_path):
    path = tmp_path / "c.csv"
    path.write_text("Domain Name;Referring Domains;Current Bid\nfoo.com;55;€80\n")
    ph.import_candidates(conn, str(path))
    assert ph._row(conn, "foo.com")["metrics"] == {"rd": 55, "price": 80}


def test_wayback_history(monkeypatch):
    stamps = [(f"20{y:02d}0601000000", f"Travel Notes {y}") for y in range(10, 22)]
    monkeypatch.setattr(ph, "_http_get", _fake_http({"travelnotes.com": stamps}))
    monkeypatch.setattr(ph.time, "sleep", lambda s: None)
    wb = ph.wayback_history("travelnotes.com", samples=4)
    assert wb["first_capture"] == "20100601" and wb["last_capture"] == "20210601"
    assert wb["captured_months"] == 12
    assert len(wb["titles"]) == 4 and wb["titles"][0]["title"] == "Travel Notes 10"


def test_whois_status(monkeypatch):
    monkeypatch.setattr(ph.pm, "rdap_lookup", lambda d: None)
    monkeypatch.setattr(ph.domain_history, "_shell_whois", lambda d: "No match for \"FOO.COM\".")
    assert ph.whois_status("foo.com") == {"registered": False, "created": None}
    monkeypatch.setattr(ph.domain_history, "_shell_whois",
                        lambda d: "Domain Name: FOO.COM\nCreation Date: 2008-03-01T00:00:00Z\n")
    assert ph.whois_status("foo.com") == {"registered": True, "created": "2008-03-01"}


def _cand(domain, metrics, titles=None, months=0, first=None):
    enr = {}
    if titles is not None:
        enr = {"wayback": {"first_capture": first, "captured_months": months,
                           "titles": [{"date": "x", "title": t} for t in titles]}}
    return {"domain": domain, "metrics": metrics, "enrichment": enr}


KW = dict(niche=["travel"], max_price=300, min_rd=10, tlds=None)


def test_score_good_domain_is_buy():
    c = _cand("travelnotes.com", {"rd": 180, "tf": 28, "cf": 30, "price": 120},
              ["Travel Notes - trips", "Travel Notes"], months=120, first="20090101")
    score, verdict, reasons = ph.score_candidate(c, **KW)
    assert verdict == "buy", reasons
    assert score >= 65
    assert any("niche match" in r for r in reasons)


@pytest.mark.parametrize("domain,metrics,titles,expect", [
    ("best-casino-online.net", {"rd": 400}, [], "spam word in domain name"),
    ("cleanname.com", {"rd": 100}, ["Nhà cái uy tín - cá cược"], "spam history"),
    ("cleanname.com", {"rd": 100}, ["激安 ブランド", "格安 通販", "Home"], "CJK titles"),
    ("tiny-blog.org", {"rd": 3}, None, "only 3 referring domains"),
    ("pricey.com", {"rd": 90, "price": 2500}, None, "over budget"),
    ("a-b-c-d.com", {"rd": 90}, None, "low-quality name"),
])
def test_hard_rejects(domain, metrics, titles, expect):
    _, verdict, reasons = ph.score_candidate(_cand(domain, metrics, titles), **KW)
    assert verdict == "reject"
    assert any(expect in r for r in reasons), reasons


def test_tld_filter_and_niche_mismatch():
    _, verdict, reasons = ph.score_candidate(
        _cand("site.xyz", {"rd": 200}), niche=[], max_price=None, min_rd=10, tlds=["com"])
    assert verdict == "reject" and ".xyz not in allowed" in reasons[0]
    _, _, reasons = ph.score_candidate(
        _cand("site.com", {"rd": 200}, ["Plumbing services"]), **KW)
    assert any("does not match target niche" in r for r in reasons)


def test_unenriched_capped_at_watch():
    c = _cand("travelbig.com", {"rd": 5000, "dr": 70, "archive_year": 2003,
                                "archive_captures": 5000, "traffic": 20000})
    score, verdict, reasons = ph.score_candidate(c, **KW)
    assert score >= 65 and verdict == "watch"
    assert "capped at watch until enriched" in reasons


def test_tf_cf_penalty():
    base = _cand("x.com", {"rd": 50, "tf": 10, "cf": 40})
    _, _, reasons = ph.score_candidate(base, niche=[], max_price=None, min_rd=10, tlds=None)
    assert any("TF/CF ratio" in r for r in reasons)


def test_run_list_export_promote(conn, tmp_path, monkeypatch):
    stamps = [(f"20{y:02d}0601000000", "Travel Notes") for y in range(9, 22)]
    monkeypatch.setattr(ph, "_http_get", _fake_http({"travelnotes.com": stamps}))
    monkeypatch.setattr(ph.time, "sleep", lambda s: None)
    monkeypatch.setattr(ph.pm, "rdap_lookup", lambda d: None)
    monkeypatch.setattr(ph.domain_history, "_shell_whois", lambda d: None)
    monkeypatch.setattr(ph.domain_history, "_socket_whois", lambda d: None)
    path = tmp_path / "c.csv"
    path.write_text(CSV)
    db = conn.execute("PRAGMA database_list").fetchone()[2]

    assert ph.main(["--db", db, "run", str(path), "--niche", "travel", "--max-price", "300"]) == 0
    buy = ph.list_candidates(conn, verdict="buy")["candidates"]
    assert [c["domain"] for c in buy] == ["travelnotes.com"]
    rejected = {c["domain"] for c in ph.list_candidates(conn, verdict="reject")["candidates"]}
    assert {"best-casino-online.net", "tiny-blog.org", "pricey.com"} <= rejected

    out = ph.export_csv(conn, str(tmp_path / "s.csv"), "buy")
    assert out["rows"] == 1
    assert "travelnotes.com" in (tmp_path / "s.csv").read_text()

    res = ph.promote(conn, "travelnotes.com", cost=120, registrar="Dynadot")
    assert res["promoted"]["domain"] == "travelnotes.com"
    assert pm.list_domains(conn)[0]["registrar"] == "Dynadot"
    assert pm.traffic_status(conn, "travelnotes.com")["referring_domains"] == 180
    assert ph.list_candidates(conn, verdict="buy")["count"] == 0
    with pytest.raises(ValueError):
        ph.promote(conn, "travelnotes.com")


def test_failed_wayback_caps_at_watch():
    c = _cand("travelnotes.com", {"rd": 180, "tf": 28, "price": 120, "archive_year": 2009,
                                  "archive_captures": 950})
    c["enrichment"] = {"wayback": {"error": "cdx: ProxyError", "titles": []}}
    _, verdict, reasons = ph.score_candidate(c, **KW)
    assert verdict == "watch"
    assert any("Wayback lookup failed" in r for r in reasons)


def test_import_google_sheets_banner_headers(conn, tmp_path):
    path = tmp_path / "kho.csv"
    path.write_text(
        '"KHO WEBSITE PBN 7.746 tên miền. Chỉ số tham khảo. Về bảng giá Tên miền","Nhóm website",'
        '"Demo DR","DA","Điểm spam","TF"\n'
        '"AwardLoft.com","General .COM","70","40","0",""\n', encoding="utf-8")
    out = ph.import_candidates(conn, str(path), "dohiep")
    assert out["imported"] == 1
    # "Nhóm website" is the partner's category, never the domain column
    assert ph._row(conn, "awardloft.com")["metrics"] == {"dr": 70, "da": 40, "group": "General .COM"}


def test_match_header():
    assert ph._match_header("Referring Domains") == "rd"
    assert ph._match_header("Demo DR") == "dr"
    assert ph._match_header("Nhóm website") == "group"  # category column, not the domain
    assert ph._match_header("Website") == "domain"
    assert ph._match_header("Điểm spam") is None


def test_enrich_skip_hard_rejects(conn, tmp_path, monkeypatch):
    path = tmp_path / "c.csv"
    path.write_text("Domain,DP\ngoodsite.com,50\nbestcasino.com,50\nweird.it.com,50\n")
    ph.import_candidates(conn, str(path))
    seen = []
    monkeypatch.setattr(ph, "wayback_history", lambda d, samples=5: seen.append((d, samples)) or {"titles": []})
    out = ph.enrich(conn, whois=False, samples=2, skip_hard_rejects=True, tlds=["com"])
    assert seen == [("goodsite.com", 2)]
    assert out["skipped_hard_rejects"] == 2


def test_split_suffix_and_pseudo_cc():
    assert ph.split_suffix("shop.co.uk") == ("shop", "co.uk")
    assert ph.split_suffix("birraclub.it.com") == ("birraclub", "it.com")
    assert ph.split_suffix("sub.example.com") == ("example", "com")
    assert ph.split_suffix("example.de") == ("example", "de")
    assert any("pseudo-ccTLD" in r for r in ph.name_rejects("buntmix.de.com"))
    assert ph.name_rejects("shop.co.uk", ["co.uk"]) == []
    assert ph.name_rejects("shop.co.uk", ["com"]) == [".co.uk not in allowed TLDs"]


class _Hdr(FakeResp):
    def __init__(self, status, text="", data=None, headers=None):
        super().__init__(status, text, data)
        self.headers = headers or {}


def test_wayback_rate_limit_is_an_error_not_empty_history(monkeypatch):
    sleeps = []
    monkeypatch.setattr(ph.time, "sleep", lambda s: sleeps.append(s))
    monkeypatch.setattr(ph, "_http_get", lambda url, params=None: _Hdr(429, "", None, {"Retry-After": "7"}))
    wb = ph.wayback_history("x.com")
    assert wb["error"] == "cdx: HTTP 429" and wb["cdx_status"] == 429
    assert sleeps == [7, 7, 7]


def test_wayback_retry_then_success(monkeypatch):
    monkeypatch.setattr(ph.time, "sleep", lambda s: None)
    answers = iter([_Hdr(503), _Hdr(200, json.dumps([["t", "s"]]), [["t", "s"]])])
    monkeypatch.setattr(ph, "_http_get", lambda url, params=None: next(answers))
    wb = ph.wayback_history("x.com")
    assert wb["error"] is None and wb["cdx_status"] == 200 and wb["captured_months"] == 0


def test_needs_retry_and_retry_pass(conn, tmp_path, monkeypatch):
    assert ph.needs_retry({"wayback": {"error": "cdx: HTTP 429"}})
    assert ph.needs_retry({"wayback": {"captured_months": 0, "error": None}})      # old-format empty
    assert not ph.needs_retry({"wayback": {"captured_months": 0, "cdx_status": 200, "error": None}})
    assert not ph.needs_retry({"wayback": {"captured_months": 12, "error": None}})
    path = tmp_path / "c.csv"
    path.write_text("Domain,DP\nok.com,5\nfailed.com,5\nold.com,5\n")
    ph.import_candidates(conn, str(path))
    store = {"ok.com": {"wayback": {"captured_months": 0, "cdx_status": 200, "error": None}},
             "failed.com": {"wayback": {"error": "cdx: HTTP 429"}},
             "old.com": {"wayback": {"captured_months": 0, "error": None}}}
    for d, e in store.items():
        conn.execute("UPDATE candidates SET enrichment = ?, enriched_at = 'x' WHERE domain = ?",
                     (json.dumps(e), d))
    seen = []
    monkeypatch.setattr(ph, "wayback_history", lambda d, samples=5: seen.append(d) or
                        {"captured_months": 0, "cdx_status": 200, "error": None, "titles": []})
    out = ph.enrich(conn, whois=False, retry_errors=True)
    assert sorted(seen) == ["failed.com", "old.com"] and out["count"] == 2
