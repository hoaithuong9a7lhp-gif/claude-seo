"""Offline tests for scripts/cf_sync.py (no wrangler; the SQL runs in sqlite3, D1's engine)."""

import json
import os
import sqlite3
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))

import cf_sync as cs  # noqa: E402
import domain_intel as di  # noqa: E402
import pbn_manager as pm  # noqa: E402


@pytest.fixture
def conn(tmp_path):
    c = di.connect(str(tmp_path / "p.db"))
    yield c
    c.close()


def test_literal_escaping():
    assert cs.lit(None) == "NULL"
    assert cs.lit(True) == "1"
    assert cs.lit(3) == "3"
    assert cs.lit("it's") == "'it''s'"
    assert cs.lit("a\x00b") == "'ab'"
    assert json.loads(cs.lit({"t": "x'y"})[1:-1].replace("''", "'")) == {"t": "x'y"}


def test_push_sql_loads_in_sqlite_and_matches_profiles(conn):
    evil = "evil'); DROP TABLE decisions; --"
    di.add_metric(conn, "a.com", "organic_traffic", 700, kind="estimated", source=evil)
    di.ensure_domain(conn, "b.com")
    conn.execute("UPDATE intel_domains SET user_status = 'shortlisted', user_note = ? WHERE domain = 'b.com'", (evil,))
    di.propose(conn, "b.com", "purchase")
    conn.commit()
    sql, n = cs.build_push_sql(conn, init=True)
    d1 = sqlite3.connect(":memory:")
    d1.executescript(sql)
    assert n == 2
    assert d1.execute("SELECT COUNT(*) FROM profiles").fetchone()[0] == 2
    row = d1.execute("SELECT current_traffic, data FROM profiles WHERE domain = 'a.com'").fetchone()
    assert row[0] == 700 and json.loads(row[1])["current_traffic_source"] == evil
    assert d1.execute("SELECT user_note FROM decisions WHERE domain = 'b.com'").fetchone()[0] == evil
    assert d1.execute("SELECT COUNT(*) FROM approvals").fetchone()[0] == 1
    meta = json.loads(d1.execute("SELECT value FROM meta").fetchone()[0])
    assert {f["name"] for f in meta["fields"]} == set(di.FIELDS)
    # a second (non-init) push keeps D1's decisions and approvals
    d1.execute("UPDATE decisions SET user_status = 'rejected'")
    sql2, _ = cs.build_push_sql(conn)
    d1.executescript(sql2)
    assert d1.execute("SELECT user_status FROM decisions").fetchone()[0] == "rejected"
    assert d1.execute("SELECT COUNT(*) FROM approvals").fetchone()[0] == 1


def test_apply_pulled_and_execute_only_auto_tasks(conn):
    pm.add_domain(conn, "mine.com")
    pulled = cs.apply_pulled(
        conn,
        decisions=[{"domain": "x.com", "user_status": "shortlisted", "niche": "travel", "language": None,
                    "user_note": "cf", "updated_at": "2026-12-12T00:00:00Z"}],
        approvals=[
            {"id": 7, "domain": "mine.com", "action": "create_workspace", "payload": "{}", "status": "approved",
             "requested_by": "user:me", "requested_at": "2026-12-12T00:00:00Z"},
            {"id": 8, "domain": "x.com", "action": "purchase", "payload": "{}", "status": "approved",
             "requested_by": "user:me", "requested_at": "2026-12-12T00:00:00Z"},
        ],
        presets=[], settings=[{"key": "current_window_days", "value": "60"}, {"key": "evil", "value": "1"}])
    assert pulled["approvals"] == 2
    prof = di.profiles(conn, ["x.com"])[0]
    assert prof["user_status"] == "shortlisted" and prof["niche"] == "travel"
    assert prof["readiness"] == "purchase_approved"
    assert di.get_settings(conn)["current_window_days"] == "60" and "evil" not in di.get_settings(conn)
    updates = cs.execute_approved(conn)
    assert [u["id"] for u in updates] == [7]  # purchase is never executed by the system
    assert di.workspace_info(conn, "mine.com")
    sql, _ = cs.build_push_sql(conn, approval_updates=updates)
    assert "UPDATE approvals SET status = 'executed'" in sql and "WHERE id = 7 AND status = 'approved'" in sql


def test_wrangler_missing_config(monkeypatch, tmp_path):
    monkeypatch.setattr(cs, "CF_DIR", str(tmp_path))
    with pytest.raises(ValueError, match="wrangler.toml"):
        cs.d1_query("SELECT 1", local=True)
