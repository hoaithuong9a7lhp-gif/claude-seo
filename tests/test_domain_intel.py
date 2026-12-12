"""Offline tests for scripts/domain_intel.py and scripts/seo_dashboard.py."""

import json
import os
import sys
import threading
import urllib.error
import urllib.request
from datetime import date, timedelta

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))

import domain_intel as di  # noqa: E402
import pbn_hunter as ph  # noqa: E402
import pbn_manager as pm  # noqa: E402
import seo_dashboard as sd  # noqa: E402

TODAY = date.today()


def ago(days):
    return (TODAY - timedelta(days=days)).isoformat()


@pytest.fixture
def conn(tmp_path):
    c = di.connect(str(tmp_path / "p.db"))
    yield c
    c.close()


def add_check(conn, domain, kind, data):
    conn.execute("INSERT INTO intel_checks (domain, kind, checked_at, data) VALUES (?, ?, ?, ?)",
                 (domain, kind, di._now(), json.dumps(data)))
    conn.commit()


def prof(conn, domain):
    return di.profiles(conn, [domain])[0]


# ---------------------------------------------------------------- existing data

def test_connect_keeps_existing_tables_and_data(tmp_path):
    path = str(tmp_path / "p.db")
    old = ph.connect(path)
    old.execute("INSERT INTO candidates (domain, source, imported_at, metrics) VALUES "
                "('keep.com', 'Kho PBN', '2026-01-01T00:00:00Z', '{\"dr\": 70, \"traffic\": 900}')")
    pm.add_domain(old, "mine.com", niche="travel")
    old.commit()
    old.close()
    c = di.connect(path)
    assert c.execute("SELECT COUNT(*) FROM candidates").fetchone()[0] == 1
    res = di.sync(c)
    assert res["total_domains"] == 2
    assert di.sync(c)["metrics_added"] == 0  # idempotent
    keep = prof(c, "keep.com")
    # seller sheet numbers are claims, never current traffic
    assert keep["current_traffic"] is None
    assert keep["claimed_traffic"] == 900
    assert keep["traffic_verification"] == "seller_claim"
    assert keep["authority_source"] == "seller"
    assert keep["readiness"] == "needs_review"
    mine = prof(c, "mine.com")
    assert mine["lifecycle"] == "owned" and mine["niche"] == "travel"


def test_sync_tool_source_is_estimate_and_gsc_is_first_party(conn):
    conn.execute("INSERT INTO candidates (domain, source, imported_at, metrics) VALUES "
                 "('tool.com', 'ahrefs-batch', ?, '{\"traffic\": 300}')", (di._now(),))
    pm.add_domain(conn, "own.com")
    pm.record_traffic(conn, "own.com", source="gsc", traffic=420, impressions=9000)
    di.sync(conn)
    assert prof(conn, "tool.com")["current_traffic_kind"] == "estimated"
    own = prof(conn, "own.com")
    assert own["verified_traffic"] == 420 and own["traffic_verification"] == "first_party"


# ---------------------------------------------------------------- traffic rules

def test_historical_traffic_never_counts_as_current(conn):
    di.add_metric(conn, "old.com", "organic_traffic", 5000, kind="estimated", source="ahrefs",
                  measured_at=ago(200))
    di.add_metric(conn, "old.com", "organic_traffic", 9000, kind="historical", source="ahrefs",
                  measured_at=ago(800))
    p = prof(conn, "old.com")
    assert p["current_traffic"] is None
    assert p["historical_traffic_peak"] == 9000
    assert p["traffic_verification"] == "historical_only"
    assert any("lịch sử" in w for w in p["warnings"])
    # widening the window is the user's call and changes the answer
    di.set_setting(conn, "current_window_days", "365")
    assert prof(conn, "old.com")["current_traffic"] == 5000


def test_first_party_preferred_and_trends(conn):
    for days, val in ((370, 500), (92, 800), (31, 900), (1, 1000)):
        di.add_metric(conn, "a.com", "organic_traffic", val, kind="estimated", source="ahrefs",
                      measured_at=ago(days))
    di.add_metric(conn, "a.com", "organic_traffic", 700, kind="first_party", source="gsc",
                  measured_at=ago(2))
    p = prof(conn, "a.com")
    assert p["current_traffic"] == 700 and p["current_traffic_kind"] == "first_party"
    assert p["verified_traffic"] == 700
    # one first-party point → trend falls back to the estimate series
    assert p["trend_30d"] == pytest.approx(11.1)
    assert p["trend_90d"] == 25.0
    assert p["trend_365d"] == 100.0


def test_seller_claim_with_mixed_sources_trend_uses_one_source(conn):
    di.add_metric(conn, "b.com", "organic_traffic", 100, kind="estimated", source="semrush", measured_at=ago(35))
    di.add_metric(conn, "b.com", "organic_traffic", 400, kind="estimated", source="ahrefs", measured_at=ago(1))
    assert prof(conn, "b.com")["trend_30d"] is None  # different tools are not compared


def test_add_metric_validation(conn):
    with pytest.raises(ValueError):
        di.add_metric(conn, "x.com", "bogus", 1, kind="estimated", source="s")
    with pytest.raises(ValueError):
        di.add_metric(conn, "x.com", "dr", 1, kind="guess", source="s")
    with pytest.raises(ValueError, match="future"):
        di.add_metric(conn, "x.com", "dr", 1, kind="estimated", source="s",
                      measured_at=(TODAY + timedelta(days=3)).isoformat())
    assert di.add_metric(conn, "x.com", "dr", "n/a", kind="estimated", source="s") is False
    assert di.add_metric(conn, "x.com", "organic_traffic", "1.2K", kind="estimated", source="s")
    assert prof(conn, "x.com")["current_traffic"] == 1200


# ---------------------------------------------------------------- lifecycle

def test_lifecycle_classification(conn):
    add_check(conn, "free.com", "rdap", {"registered": False, "status": []})
    add_check(conn, "redeem.com", "rdap", {"registered": True, "status": ["redemption period"]})
    add_check(conn, "lapsed.com", "rdap", {"registered": True, "expires": ago(5), "status": []})
    add_check(conn, "live.com", "site", {"http_status": 200, "issues": []})
    add_check(conn, "park.com", "site", {"http_status": 200, "parked": True})
    add_check(conn, "reg.com", "rdap", {"registered": True, "expires": "2030-01-01", "status": []})
    di.ensure_domain(conn, "auc.com")
    conn.execute("UPDATE intel_domains SET listing_type = 'auction', listing_ends = ? WHERE domain = 'auc.com'",
                 ((TODAY + timedelta(days=2)).isoformat(),))
    di.ensure_domain(conn, "nodata.com")
    conn.commit()
    got = {p["domain"]: p["lifecycle"] for p in di.profiles(conn)}
    assert got == {"free.com": "dropped", "redeem.com": "expired", "lapsed.com": "expired",
                   "live.com": "active_site", "park.com": "parked", "reg.com": "registered_unknown",
                   "auc.com": "auction", "nodata.com": "unknown"}
    assert any("RDAP chỉ cho biết" in w for w in prof(conn, "free.com")["warnings"])


def test_dropped_domain_with_estimate_warns_traffic_not_transferable(conn):
    add_check(conn, "gone.com", "rdap", {"registered": False})
    di.add_metric(conn, "gone.com", "organic_traffic", 800, kind="estimated", source="ahrefs", measured_at=ago(3))
    p = prof(conn, "gone.com")
    assert p["readiness"] == "needs_review"
    assert any("không chuyển sang bạn" in w for w in p["warnings"])


def test_wayback_history_fields_and_spam(conn):
    enr = {"wayback": {"first_capture": "20100101", "last_capture": "20200101", "captured_months": 60,
                       "titles": [{"date": "20100101", "title": "Hanoi travel blog"},
                                  {"date": "20190101", "title": "Best online casino bonus"}],
                       "error": None, "cdx_status": 200}, "whois": {"registered": False, "created": None}}
    conn.execute("INSERT INTO candidates (domain, source, imported_at, enrichment, enriched_at) "
                 "VALUES ('hist.com', 'list', ?, ?, ?)", (di._now(), json.dumps(enr), di._now()))
    conn.commit()
    p = prof(conn, "hist.com")
    assert p["history_checked"] and p["history_spam"] is True
    assert p["wayback_months"] == 60 and p["lifecycle"] == "dropped"
    enr["wayback"].update(error="cdx: HTTP 429", cdx_status=429)
    conn.execute("UPDATE candidates SET enrichment = ? WHERE domain = 'hist.com'", (json.dumps(enr),))
    conn.commit()
    p = prof(conn, "hist.com")
    assert p["history_checked"] is False and p["history_spam"] is None


# ---------------------------------------------------------------- filters & presets

def test_filters(conn):
    di.add_metric(conn, "a.com", "organic_traffic", 500, kind="estimated", source="t")
    di.add_metric(conn, "a.com", "dr", 30, kind="estimated", source="t")
    di.add_metric(conn, "b.net", "organic_traffic", 50, kind="estimated", source="t")
    rows = di.profiles(conn)
    names = lambda exprs, sort=None: [r["domain"] for r in di.apply_filters(rows, exprs, sort)]  # noqa: E731
    assert names(["current_traffic>=100"]) == ["a.com"]
    assert names(["tld=net"]) == ["b.net"]
    assert names(["tld!=net"]) == ["a.com"]
    assert names(["domain~b."]) == ["b.net"]
    assert names(["dr?"]) == ["a.com"]
    assert names(["!dr?"]) == ["b.net"]
    assert names([], "current_traffic:desc") == ["a.com", "b.net"]
    assert names([], "-current_traffic") == ["a.com", "b.net"]
    assert names(["dr>=10"]) == ["a.com"]  # unknown values never pass numeric filters
    for bad in ("nope>=1", "current_traffic>=abc", "registered=maybe", "dr!"):
        with pytest.raises(ValueError):
            di.parse_expr(bad)


def test_presets_builtin_and_user(conn):
    names = [p["name"] for p in di.list_presets(conn)]
    assert "active-traffic" in names and "verified-traffic" in names
    di.save_preset(conn, "mine", ["dr>=20"], sort="dr:desc", columns=["domain", "dr"])
    assert di.get_preset(conn, "mine")["where"] == ["dr>=20"]
    with pytest.raises(ValueError):
        di.save_preset(conn, "bad", ["zzz>1"])
    with pytest.raises(ValueError):
        di.save_preset(conn, "../x", [])
    di.delete_preset(conn, "mine")
    with pytest.raises(ValueError):
        di.get_preset(conn, "mine")


def test_active_traffic_preset(conn):
    add_check(conn, "live.com", "site", {"http_status": 200})
    di.add_metric(conn, "live.com", "organic_traffic", 900, kind="estimated", source="ahrefs")
    add_check(conn, "gone.com", "rdap", {"registered": False})
    di.add_metric(conn, "gone.com", "organic_traffic", 900, kind="estimated", source="ahrefs")
    res = di.find(conn, preset="active-traffic")
    assert [r["domain"] for r in res["domains"]] == ["live.com"]


# ---------------------------------------------------------------- bulk & approvals

def test_bulk_preview_confirm_single_use(conn):
    di.ensure_domain(conn, "a.com")
    di.ensure_domain(conn, "b.com")
    prev = di.bulk_preview(conn, "shortlist", ["a.com", "b.com", "not a domain"])
    assert prev["count"] == 2 and len(prev["problems"]) == 1
    # nothing changes before confirmation
    assert prof(conn, "a.com")["user_status"] == "none"
    res = di.bulk_confirm(conn, prev["token"])
    assert res["done"] == 2
    assert prof(conn, "a.com")["readiness"] == "shortlisted"
    with pytest.raises(ValueError, match="already"):
        di.bulk_confirm(conn, prev["token"])
    with pytest.raises(ValueError, match="unknown"):
        di.bulk_confirm(conn, "forged")


def test_bulk_expired_token(conn):
    di.ensure_domain(conn, "a.com")
    prev = di.bulk_preview(conn, "reject", ["a.com"])
    conn.execute("UPDATE bulk_previews SET expires_at = '2000-01-01T00:00:00Z'")
    with pytest.raises(ValueError, match="expired"):
        di.bulk_confirm(conn, prev["token"])


def test_purchase_needs_approval_and_is_never_auto_executed(conn):
    add_check(conn, "casino-hub.com", "site", {"http_status": 200})
    prev = di.bulk_preview(conn, "propose", ["casino-hub.com"], {"action": "purchase"})
    assert any("spam" in w for w in prev["changes"][0]["warnings"])
    di.bulk_confirm(conn, prev["token"])
    ap = di.list_approvals(conn, status="pending")
    assert len(ap) == 1 and ap[0]["auto_executable"] is False
    ex = di.bulk_preview(conn, "execute", [str(ap[0]["id"])])
    assert ex["count"] == 0 and "pending" in ex["problems"][0]["reason"]
    di.bulk_confirm(conn, di.bulk_preview(conn, "approve", [str(ap[0]["id"])], {"note": "ok"})["token"])
    assert prof(conn, "casino-hub.com")["readiness"] == "purchase_approved"
    ex = di.bulk_preview(conn, "execute", [str(ap[0]["id"])])
    assert ex["count"] == 0 and "làm tay" in ex["problems"][0]["reason"]
    done = di.bulk_preview(conn, "mark_done", [str(ap[0]["id"])], {"note": "bought"})
    di.bulk_confirm(conn, done["token"])
    assert di.list_approvals(conn)[0]["status"] == "executed"


def test_duplicate_pending_proposal_is_merged(conn):
    a = di.propose(conn, "a.com", "purchase")
    b = di.propose(conn, "a.com", "purchase")
    assert b["duplicate"] and a["id"] == b["id"]


def test_workspace_only_for_owned_and_via_approval(conn, tmp_path):
    pm.add_domain(conn, "mine.com")
    prev = di.bulk_preview(conn, "propose", ["mine.com", "other.com"], {"action": "create_workspace"})
    assert [c["target"] for c in prev["changes"]] == ["mine.com"]
    assert prev["problems"][0]["target"] == "other.com"
    di.bulk_confirm(conn, prev["token"])
    ap_id = str(di.list_approvals(conn, status="pending")[0]["id"])
    # cannot execute before approval
    assert di.bulk_preview(conn, "execute", [ap_id])["count"] == 0
    di.bulk_confirm(conn, di.bulk_preview(conn, "approve", [ap_id])["token"])
    res = di.bulk_confirm(conn, di.bulk_preview(conn, "execute", [ap_id])["token"])
    assert res["done"] == 1
    info = di.workspace_info(conn, "mine.com")
    assert os.path.isdir(os.path.join(info["path"], "drafts"))
    assert info["meta"]["deployment"] == "not_approved"
    assert info["path"].startswith(str(tmp_path))
    with pytest.raises(ValueError):
        di.create_workspace(conn, "other.com")
    # template choice only lands after its own approval
    di.propose(conn, "mine.com", "select_template", {"template": "magazine"})
    conn.commit()
    tid = str(di.list_approvals(conn, status="pending")[0]["id"])
    di.bulk_confirm(conn, di.bulk_preview(conn, "approve", [tid])["token"])
    di.bulk_confirm(conn, di.bulk_preview(conn, "execute", [tid])["token"])
    assert di.workspace_info(conn, "mine.com")["meta"]["template"] == "magazine"


def test_failed_execution_is_recorded(conn):
    pm.add_domain(conn, "mine.com")
    di.propose(conn, "mine.com", "select_template", {})  # no template given
    conn.commit()
    tid = str(di.list_approvals(conn)[0]["id"])
    di.bulk_confirm(conn, di.bulk_preview(conn, "approve", [tid])["token"])
    res = di.bulk_confirm(conn, di.bulk_preview(conn, "execute", [tid])["token"])
    assert res["failed"] and di.list_approvals(conn)[0]["status"] == "failed"


def test_audit_log_written(conn):
    di.ensure_domain(conn, "a.com")
    di.bulk_confirm(conn, di.bulk_preview(conn, "set_niche", ["a.com"], {"value": "travel"})["token"])
    assert prof(conn, "a.com")["niche"] == "travel"
    actions = [r["action"] for r in conn.execute("SELECT action FROM audit_log")]
    assert "bulk:set_niche" in actions


# ---------------------------------------------------------------- imports

def test_csv_imports(conn, tmp_path):
    m = tmp_path / "m.csv"
    m.write_text("Target,Organic traffic,Organic keywords,Domain Rating,Referring domains,Date\n"
                 f"site.com,1.5K,320,41,210,{ago(10)}\n", encoding="utf-8")
    assert di.import_metrics(conn, str(m), source="ahrefs", kind="estimated")["added"] == 4
    lst = tmp_path / "l.csv"
    lst.write_text("Domain,Price,Auction end\nsite.com,$450,2099-01-01\n", encoding="utf-8")
    di.import_listings(conn, str(lst), marketplace="godaddy")
    top = tmp_path / "t.csv"
    top.write_text("URL,Traffic,Keyword,Position,Domain\nhttps://site.com/a,900,best a,2,site.com\n", encoding="utf-8")
    di.import_top_urls(conn, str(top), source="ahrefs")
    geo = tmp_path / "g.csv"
    geo.write_text("Domain,Country,Traffic share\nsite.com,US,70\nsite.com,VN,20\n", encoding="utf-8")
    di.import_geo(conn, str(geo), source="ahrefs")
    p = prof(conn, "site.com")
    assert p["current_traffic"] == 1500 and p["dr"] == 41 and p["rd"] == 210
    assert p["lifecycle"] == "auction" and p["asking_price"] == 450
    assert p["top_urls"] == "https://site.com/a" and p["top_countries"] == "US 70%, VN 20%"
    full = di.show(conn, "site.com")
    assert len(full["metrics"]) == 4 and full["geo_rows"]


def test_cli_find_and_bulk(tmp_path, capsys):
    db = str(tmp_path / "c.db")
    assert di.main(["--db", db, "record", "a.com", "--metric", "organic_traffic", "--value", "300",
                    "--kind", "estimated", "--source", "ahrefs"]) == 0
    capsys.readouterr()
    assert di.main(["--db", db, "find", "--where", "current_traffic>=100", "--sort", "current_traffic:desc"]) == 0
    assert json.loads(capsys.readouterr().out)["matched"] == 1
    assert di.main(["--db", db, "bulk", "watch", "--where", "current_traffic>=100"]) == 0
    token = json.loads(capsys.readouterr().out)["token"]
    assert di.main(["--db", db, "confirm", token]) == 0
    assert json.loads(capsys.readouterr().out)["done"] == 1
    assert di.main(["--db", db, "find", "--where", "nope>1"]) == 1


# ---------------------------------------------------------------- dashboard server

@pytest.fixture
def server(tmp_path):
    db = str(tmp_path / "s.db")
    c = di.connect(db)
    di.add_metric(c, "live.com", "organic_traffic", 900, kind="estimated", source="ahrefs")
    c.commit()
    c.close()
    backend = sd.Backend(db)
    token = "test-token"
    srv = sd.HTTPServer(("127.0.0.1", 0), sd.make_handler(backend, token, 0))
    port = srv.server_address[1]
    srv.RequestHandlerClass = sd.make_handler(backend, token, port)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield port, token
    srv.shutdown()
    srv.server_close()


def call(port, path, token=None, body=None, host=None):
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}")
    if token:
        req.add_header("X-Token", token)
    if host:
        req.add_header("Host", host)
    if body is not None:
        req.data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(req, timeout=10) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()


def test_dashboard_security_and_flow(server):
    port, token = server
    status, page = call(port, "/")
    assert status == 200 and "Trung tâm điều khiển SEO" in page and token in page
    assert call(port, "/", host="evil.example:%d" % port)[0] == 403
    assert call(port, "/api/meta")[0] == 403
    assert call(port, "/api/meta", token="wrong")[0] == 403
    status, meta = call(port, "/api/meta", token=token)
    assert status == 200 and json.loads(meta)["overview"]["total"] == 1
    status, res = call(port, "/api/find", token, {"where": ["current_traffic>=100"]})
    assert json.loads(res)["matched"] == 1
    status, res = call(port, "/api/find", token, {"where": ["bogus>1"]})
    assert status == 400
    status, prev = call(port, "/api/bulk/preview", token, {"action": "shortlist", "targets": ["live.com"]})
    prev = json.loads(prev)
    status, res = call(port, "/api/bulk/confirm", token, {"token": prev["token"]})
    assert status == 200 and json.loads(res)["done"] == 1
    status, res = call(port, "/api/find", token, {"where": ["readiness=shortlisted"]})
    assert json.loads(res)["matched"] == 1  # cache invalidated after confirm


def test_buyable_now_low_cost(conn):
    add_check(conn, "free.com", "rdap", {"registered": False})               # register ~ $12
    add_check(conn, "redeem.com", "rdap", {"registered": True, "status": ["pending delete"]})
    for d, ltype, price in (("cheap.com", "buy_now", 30), ("pricey.com", "buy_now", 900),
                            ("bid.com", "auction", 5), ("seller.com", "seller_list", 40)):
        di.ensure_domain(conn, d)
        conn.execute("UPDATE intel_domains SET listing_type = ?, asking_price = ?, listing_ends = ? "
                     "WHERE domain = ?", (ltype, price, (TODAY + timedelta(days=2)).isoformat(), d))
    conn.commit()
    res = di.find(conn, preset="buyable-low-cost")
    got = [(r["domain"], r["buy_route"], r["buy_cost"]) for r in res["domains"]]
    assert got == [("free.com", "register", 12.0), ("cheap.com", "buy_now", 30), ("seller.com", "seller_list", 40)]
    for r in res["domains"]:
        assert r["readiness"] == "needs_review"  # buyable is not "usable"
    assert prof(conn, "bid.com")["buyable_now"] is False
    assert prof(conn, "redeem.com")["buyable_now"] is False
    di.set_setting(conn, "registration_cost", "60")
    assert "free.com" not in [r["domain"] for r in di.find(conn, preset="buyable-low-cost")["domains"]]


def test_stale_availability_warns(conn):
    conn.execute("INSERT INTO intel_checks (domain, kind, checked_at, data) VALUES "
                 "('old.com', 'rdap', ?, ?)", (ago(10) + "T00:00:00Z", json.dumps({"registered": False})))
    conn.commit()
    p = prof(conn, "old.com")
    assert p["buyable_now"] and p["availability_age_days"] == 10
    assert any("tra lại RDAP" in w for w in p["warnings"])


def test_buyable_quality_requires_tool_rd_and_clean_history(conn):
    enr = {"wayback": {"first_capture": "20120101", "last_capture": "20220101", "captured_months": 40,
                       "titles": [{"date": "20120101", "title": "Garden tips"}], "error": None,
                       "cdx_status": 200}, "whois": {"registered": False}}
    for d in ("goodgarden.com", "slotgarden.com", "claimonly.com"):
        conn.execute("INSERT INTO candidates (domain, source, imported_at, enrichment, enriched_at) "
                     "VALUES (?, 'list', ?, ?, ?)", (d, di._now(), json.dumps(enr), di._now()))
        add_check(conn, d, "rdap", {"registered": False})
    di.add_metric(conn, "goodgarden.com", "rd", 25, kind="estimated", source="ahrefs")
    di.add_metric(conn, "slotgarden.com", "rd", 25, kind="estimated", source="ahrefs")
    di.add_metric(conn, "claimonly.com", "rd", 90, kind="seller_claimed", source="seller")
    conn.commit()
    got = [r["domain"] for r in di.find(conn, preset="buyable-quality")["domains"]]
    assert got == ["goodgarden.com"]
    assert prof(conn, "slotgarden.com")["name_clean"] is False


def test_partner_inventory(conn, tmp_path):
    sheet = tmp_path / "kho.csv"
    sheet.write_text(
        '"KHO WEBSITE PBN banner Tên miền","Nhóm website","Demo DR","DA","Guest Post Chủ đề"\n'
        '"TravelNotes.com","General .COM","70","40","Travel | Hotels"\n'
        '"BestCasino.com","Casino .COM","75","40","Casino"\n', encoding="utf-8")
    ph.import_candidates(conn, str(sheet), source="Kho PBN")
    di.add_partner(conn, "Kho PBN", label="Đối tác A")
    p = prof(conn, "travelnotes.com")
    assert p["listing_type"] == "partner" and p["marketplace"] == "Đối tác A"
    assert p["partner_group"] == "General .COM" and p["niche"] == "Travel"
    assert p["buyable_now"] is False and p["buy_route"] == "partner"
    assert p["authority_source"] == "seller" and p["readiness"] == "needs_review"
    assert any("kho đối tác" in w for w in p["warnings"])
    assert [r["domain"] for r in di.find(conn, where=["partner_group~casino"])["domains"]] == ["bestcasino.com"]
    assert di.find(conn, preset="partner-needs-check")["matched"] == 1  # casino name is not clean
    # resale preset needs a live site AND tool-measured numbers, never the partner's own figures
    assert di.find(conn, preset="partner-resell-quality")["matched"] == 0
    conn.execute("UPDATE candidates SET enrichment = ?, enriched_at = ? WHERE domain = 'travelnotes.com'",
                 (json.dumps({"wayback": {"captured_months": 30, "titles": [{"date": "2019", "title": "Travel"}],
                                          "error": None, "cdx_status": 200}}), di._now()))
    add_check(conn, "travelnotes.com", "site", {"http_status": 200})
    di.add_metric(conn, "travelnotes.com", "organic_traffic", 400, kind="estimated", source="ahrefs")
    di.add_metric(conn, "travelnotes.com", "dr", 22, kind="estimated", source="ahrefs")
    conn.commit()
    hit = di.find(conn, preset="partner-resell-quality")["domains"]
    assert [r["domain"] for r in hit] == ["travelnotes.com"] and hit[0]["dr"] == 22
    di.remove_partner(conn, "Kho PBN")
    assert prof(conn, "travelnotes.com")["listing_type"] is None
    with pytest.raises(ValueError):
        di.remove_partner(conn, "Kho PBN")


def test_migration_adds_partner_columns(tmp_path):
    import sqlite3
    path = str(tmp_path / "old.db")
    old = sqlite3.connect(path)
    old.executescript("CREATE TABLE intel_domains (domain TEXT PRIMARY KEY, niche TEXT, language TEXT, "
                      "listing_type TEXT, marketplace TEXT, asking_price REAL, currency TEXT, listing_url TEXT, "
                      "listing_ends TEXT, listing_at TEXT, user_status TEXT NOT NULL DEFAULT 'none', user_note TEXT, "
                      "first_seen TEXT NOT NULL, updated_at TEXT NOT NULL);"
                      "INSERT INTO intel_domains (domain, first_seen, updated_at) VALUES ('keep.com', 'x', 'x');")
    old.close()
    c = di.connect(path)
    assert prof(c, "keep.com")["partner_group"] is None
    c.close()


def test_builtin_presets_follow_new_versions_but_keep_user_overrides(tmp_path):
    path = str(tmp_path / "p.db")
    c = di.connect(path)
    c.execute("UPDATE filter_presets SET spec = '{\"where\": [], \"sort\": null}' WHERE name = 'active-traffic'")
    di.save_preset(c, "buyable-quality", ["buy_cost<=10"])  # user override of a built-in name
    c.commit()
    c.close()
    c = di.connect(path)
    assert di.get_preset(c, "active-traffic")["where"] == di.BUILTIN_PRESETS["active-traffic"]["where"]
    assert di.get_preset(c, "buyable-quality")["where"] == ["buy_cost<=10"]
    c.close()


# ---------------------------------------------------------------- footprint / nameservers

def test_ns_classify():
    assert di.ns_classify(["ns01.domaincontrol.com", "ns02.domaincontrol.com"], "a.com")[0] == "common"
    assert di.ns_classify(["anna.ns.cloudflare.com", "bob.ns.cloudflare.com"], "a.com") == ("cloudflare", "cloudflare")
    assert di.ns_classify(["ns1.a.com", "ns2.a.com"], "a.com") == ("self", "a.com")
    assert di.ns_classify(["ns1.mynet.xyz", "ns2.mynet.xyz"], "a.com") == ("private", "mynet.xyz")
    assert di.ns_classify([], "a.com") == (None, None)


def test_partner_nameserver_exposure(conn):
    di.add_partner(conn, "Kho PBN")
    ns_priv = ["ns1.pbnhost.xyz", "ns2.pbnhost.xyz"]
    cf = ["anna.ns.cloudflare.com", "bob.ns.cloudflare.com"]
    plan = {"p1.com": ns_priv, "p2.com": ns_priv, "c1.com": cf, "c2.com": cf, "c3.com": cf,
            "c4.com": ["x.ns.cloudflare.com", "y.ns.cloudflare.com"], "g1.com": ["ns01.domaincontrol.com", "ns02.domaincontrol.com"],
            "g2.com": ["ns01.domaincontrol.com", "ns02.domaincontrol.com"]}
    for d, ns in plan.items():
        di.ensure_domain(conn, d)
        conn.execute("UPDATE intel_domains SET listing_type = 'partner' WHERE domain = ?", (d,))
        add_check(conn, d, "rdap", {"registered": True, "nameservers": ns, "status": []})
    di.ensure_domain(conn, "unchecked.com")
    conn.execute("UPDATE intel_domains SET listing_type = 'partner' WHERE domain = 'unchecked.com'")
    conn.commit()
    p = {r["domain"]: r for r in di.profiles(conn)}
    assert p["p1.com"]["ns_exposed"] is True and p["p1.com"]["ns_shared"] == 1
    assert p["p1.com"]["footprint_risk"] == "cao"
    assert any("Lộ nameserver" in w for w in p["p1.com"]["warnings"])
    assert p["c1.com"]["ns_exposed"] is True and p["c1.com"]["ns_shared"] == 2  # 3 sites, same Cloudflare pair
    assert p["c4.com"]["ns_exposed"] is False and p["c4.com"]["footprint_risk"] == "thấp"
    assert p["g1.com"]["ns_exposed"] is False and p["g1.com"]["ns_type"] == "common"  # shared registrar DNS is normal
    assert p["unchecked.com"]["ns_exposed"] is None and p["unchecked.com"]["footprint_risk"] is None
    exposed = di.find(conn, preset="partner-ns-exposed")
    assert [d["domain"] for d in exposed["domains"]][:3] == ["c1.com", "c2.com", "c3.com"]
    assert {d["domain"] for d in di.find(conn, preset="partner-ns-unchecked")["domains"]} == {"unchecked.com"}
    assert {d["domain"] for d in di.find(conn, preset="partner-footprint-clean")["domains"]} == {"c4.com", "g1.com", "g2.com"}
    cl = di.footprint_clusters(di.profiles(conn))
    assert cl["clusters"][0]["count"] == 3 and cl["ns_exposed"] == 5


def test_shared_tracking_id_and_ip_but_not_cdn(conn):
    add_check(conn, "a.com", "site", {"ip": "1.2.3.4", "server": "nginx", "ga_id": ["G-ABC"], "http_status": 200})
    add_check(conn, "b.com", "site", {"ip": "1.2.3.4", "server": "nginx", "ga_id": ["G-ABC"], "http_status": 200})
    add_check(conn, "c.com", "site", {"ip": "104.21.1.1", "server": "cloudflare", "http_status": 200})
    add_check(conn, "d.com", "site", {"ip": "104.21.1.1", "server": "cloudflare", "http_status": 200})
    p = {r["domain"]: r for r in di.profiles(conn)}
    assert p["a.com"]["ids_shared"] == 1 and p["a.com"]["ip_shared"] == 1 and p["a.com"]["footprint_risk"] == "cao"
    assert p["c.com"]["ip_shared"] == 0 and p["c.com"]["footprint_risk"] == "thấp"


def test_ns_check_skips_fresh_and_records(conn, monkeypatch):
    calls = []
    monkeypatch.setattr(pm, "rdap_lookup", lambda d: calls.append(d) or (
        None if d == "fail.com" else {"registered": True, "nameservers": ["ns1.x.net"], "status": []}))
    res = di.ns_check(conn, ["a.com", "fail.com"], pause=0)
    assert res["checked"] == 1 and res["failed"] == ["fail.com"]
    res = di.ns_check(conn, ["a.com", "fail.com"], pause=0)
    assert res["skipped_fresh"] == 1 and calls == ["a.com", "fail.com", "fail.com"]


def test_repair_of_old_rdap_404_answers(tmp_path):
    path = str(tmp_path / "p.db")
    c = di.connect(path)
    c.execute("DELETE FROM intel_settings WHERE key = 'repair_rdap_404_v1'")  # simulate an old database
    add_check(c, "spiegel.de", "rdap", {"registered": False, "nameservers": [], "status": []})
    add_check(c, "ok.com", "rdap", {"registered": True, "nameservers": ["ns1.x.net"], "status": []})
    c.execute("INSERT INTO candidates (domain, source, imported_at, metrics, enrichment, enriched_at) VALUES "
              "('google.se', 'x', ?, '{}', ?, ?)",
              (di._now(), json.dumps({"wayback": {}, "whois": {"registered": False, "created": None, "source": "rdap"}}),
               di._now()))
    c.commit()
    c.close()
    c = di.connect(path)
    assert prof(c, "spiegel.de")["lifecycle"] != "dropped"
    assert prof(c, "google.se")["lifecycle"] != "dropped" and prof(c, "google.se")["buyable_now"] is False
    assert prof(c, "ok.com")["registered"] is True
    assert "repair_rdap_404_v1" not in di.get_settings(c)
    c.close()
