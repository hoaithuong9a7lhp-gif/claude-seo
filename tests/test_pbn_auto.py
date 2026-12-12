"""Offline tests for scripts/pbn_auto.py (network mocked)."""

import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))

import pbn_auto as pa  # noqa: E402
import pbn_hunter as ph  # noqa: E402

SHEET = (
    '"KHO WEBSITE PBN banner Tên miền","Nhóm website","Demo DR","DA"\n'
    '"TravelNotes.com","General .COM","70","40"\n'
    '"BestCasino.com","Casino .COM","75","40"\n'
    '"birraclub.it.com","Italy .IT","92","40"\n'
)


class Resp:
    def __init__(self, status, text):
        self.status_code, self.text, self.content = status, text, text.encode("utf-8")


def test_download_tab(monkeypatch, tmp_path):
    import requests
    calls = []
    monkeypatch.setattr(requests, "get", lambda url, params=None, **k: calls.append(params) or Resp(200, SHEET))
    path = pa.download_tab("1EUrS55KFp-xMMU1XzYqezwqcTznB-N3s-hQMKOB3AXI", "Kho PBN", str(tmp_path))
    assert calls == [{"tqx": "out:csv", "sheet": "Kho PBN"}]
    assert path.endswith("1EUrS55K_Kho_PBN.csv")
    assert "TravelNotes.com" in open(path, encoding="utf-8").read()

    monkeypatch.setattr(requests, "get", lambda *a, **k: Resp(200, "<html>sign in</html>"))
    with pytest.raises(ValueError, match="anyone with the link"):
        pa.download_tab("1EUrS55KFp-xMMU1XzYqezwqcTznB-N3s-hQMKOB3AXI", "Kho PBN", str(tmp_path))
    with pytest.raises(ValueError, match="not a Google Sheet id"):
        pa.download_tab("../etc", "x", str(tmp_path))


def test_full_run(monkeypatch, tmp_path, capsys):
    import requests
    monkeypatch.setattr(requests, "get", lambda *a, **k: Resp(200, SHEET))
    monkeypatch.setattr(pa, "DATA_DIR", str(tmp_path / "sheets"))
    monkeypatch.setattr(pa.download_tab, "__defaults__", (str(tmp_path / "sheets"),))
    history = {"travelnotes.com": {"first_capture": "20090601", "last_capture": "20240101",
                                   "captured_months": 120, "error": None,
                                   "titles": [{"date": "2010", "title": "Travel Notes"}]}}
    enriched = []

    def fake_wb(domain, samples=5):
        enriched.append(domain)
        return history.get(domain, {"titles": [], "error": None, "captured_months": 0})

    monkeypatch.setattr(ph, "wayback_history", fake_wb)
    monkeypatch.setattr(ph, "whois_status", lambda d: {"registered": True, "created": None})
    db, out = str(tmp_path / "p.db"), str(tmp_path / "short.csv")

    code = pa.main(["--db", db, "--sheet-id", "1EUrS55KFp-xMMU1XzYqezwqcTznB-N3s-hQMKOB3AXI",
                    "--tab", "Kho PBN", "--niche", "travel", "--batch", "1", "--out", out])
    assert code == 0
    summary = json.loads(capsys.readouterr().out)
    assert summary["imported"] == 3
    assert enriched == ["travelnotes.com"]          # casino + pseudo-ccTLD skipped
    assert summary["enriched"] == 1
    assert summary["shortlist"]["rows"] == 1
    assert summary["top"][0]["domain"] == "travelnotes.com"
    assert "note" in summary                       # no RD column → cannot reach buy

    # second run resumes: nothing left to enrich, scores again
    enriched.clear()
    assert pa.main(["--db", db, "--niche", "travel", "--out", out]) == 0
    assert enriched == []


def test_tab_requires_sheet_id(capsys):
    assert pa.main(["--tab", "Kho PBN"]) == 1
    assert "needs --sheet-id" in capsys.readouterr().out
