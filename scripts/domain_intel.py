#!/usr/bin/env python3
"""
Domain Intelligence: the central domain database of the SEO Control Center.

Human-in-the-loop by design. The system collects data, reports and runs
tasks the user has approved; the user makes every decision that matters
(buying, deploying, templates, content recovery, publishing, backlinks,
traffic campaigns).

What it adds on top of the existing ``portfolio.db`` (``pbn_manager`` +
``pbn_hunter`` tables are read, never dropped or rewritten):

* ``intel_domains``   one row per domain: listing, niche, language, user decision
* ``intel_metrics``   every observation with metric, value, KIND, source, date:
                      ``first_party`` (GSC/GA4), ``estimated`` (Ahrefs, Semrush…),
                      ``seller_claimed`` (marketplace / seller sheet),
                      ``historical`` (explicitly past figures)
* ``intel_checks``    HTTP site checks and RDAP lookups with timestamps
* ``intel_top_urls`` / ``intel_geo``  top ranking URLs and country split
* ``filter_presets``  user-defined filters (expressions, sort, columns)
* ``approvals``       manual approval queue; only approved tasks execute
* ``bulk_previews``   preview → confirm tokens for every bulk action
* ``workspaces``      one independent folder per owned domain
* ``audit_log``       who changed what, when

Rules enforced in code
======================
* Current traffic = newest ``first_party`` / ``estimated`` value measured
  within ``current_window_days`` (default 45). Older values and ``historical``
  rows are historical traffic. Seller claims are never current traffic.
* Lifecycle: owned · active_site · auction · expired · dropped · parked ·
  registered_unknown · unknown. RDAP alone only says "registered or not".
* No domain is ever labelled usable automatically. ``readiness`` starts at
  ``needs_review`` and only a user decision moves it.

CLI::

    python scripts/domain_intel.py sync
    python scripts/domain_intel.py fields
    python scripts/domain_intel.py find --preset active-traffic
    python scripts/domain_intel.py find --preset buyable-low-cost      # mua được ngay ≤ $50
    python scripts/domain_intel.py find --where "current_traffic>=100" --where "lifecycle=active_site,auction" --sort current_traffic:desc
    python scripts/domain_intel.py show example.com
    python scripts/domain_intel.py import-metrics ahrefs.csv --source ahrefs --kind estimated [--measured-at 2026-12-01]
    python scripts/domain_intel.py import-listings godaddy.csv --marketplace godaddy --type auction
    python scripts/domain_intel.py import-top-urls top_pages.csv --source ahrefs
    python scripts/domain_intel.py import-geo countries.csv --source ahrefs
    python scripts/domain_intel.py record example.com --metric organic_traffic --value 850 --kind first_party --source ga4
    python scripts/domain_intel.py preset save my-filter --where "dr>=20" --sort dr:desc
    python scripts/domain_intel.py preset list | delete NAME
    python scripts/domain_intel.py settings [--set current_window_days=60]
    python scripts/domain_intel.py bulk shortlist --preset active-traffic     # preview + token
    python scripts/domain_intel.py bulk propose --action purchase --domains a.com,b.com
    python scripts/domain_intel.py confirm TOKEN                               # execute a preview
    python scripts/domain_intel.py approvals list [--status pending]
    python scripts/domain_intel.py approvals decide 3 4 --approve | --reject [--note ...]
    python scripts/domain_intel.py approvals execute 3 4
    python scripts/domain_intel.py approvals done 5 --note "bought at Dynadot, $120"
    python scripts/domain_intel.py workspace list | show example.com
    python scripts/domain_intel.py partner add "Kho PBN" --label "Đối tác"   # kho của đối tác

Storage: the ``pbn_manager`` database (``--db`` / ``CLAUDE_SEO_PBN_DB``).
Output: JSON on stdout. Exit code 1 on error.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
import secrets
import sys
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Optional

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPTS_DIR)

import pbn_hunter as ph  # noqa: E402
import pbn_manager as pm  # noqa: E402

SCHEMA = """
CREATE TABLE IF NOT EXISTS intel_domains (
    domain          TEXT PRIMARY KEY,
    niche           TEXT,
    language        TEXT,
    listing_type    TEXT,
    marketplace     TEXT,
    asking_price    REAL,
    currency        TEXT,
    listing_url     TEXT,
    listing_ends    TEXT,
    listing_at      TEXT,
    user_status     TEXT NOT NULL DEFAULT 'none',
    user_note       TEXT,
    partner_group   TEXT,
    partner_topics  TEXT,
    first_seen      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS intel_metrics (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    domain      TEXT NOT NULL,
    metric      TEXT NOT NULL,
    value       REAL NOT NULL,
    kind        TEXT NOT NULL,
    source      TEXT NOT NULL,
    measured_at TEXT NOT NULL,
    imported_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS intel_metrics_uniq
    ON intel_metrics (domain, metric, kind, source, measured_at);
CREATE TABLE IF NOT EXISTS intel_checks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    domain      TEXT NOT NULL,
    kind        TEXT NOT NULL,
    checked_at  TEXT NOT NULL,
    data        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS intel_checks_domain ON intel_checks (domain, kind, checked_at);
CREATE TABLE IF NOT EXISTS intel_top_urls (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    domain      TEXT NOT NULL,
    url         TEXT NOT NULL,
    traffic     REAL,
    keyword     TEXT,
    position    REAL,
    source      TEXT NOT NULL,
    measured_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS intel_geo (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    domain      TEXT NOT NULL,
    country     TEXT NOT NULL,
    share       REAL,
    traffic     REAL,
    source      TEXT NOT NULL,
    measured_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS intel_settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS filter_presets (
    name        TEXT PRIMARY KEY,
    description TEXT,
    spec        TEXT NOT NULL,
    builtin     INTEGER NOT NULL DEFAULT 0,
    updated_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS approvals (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    domain        TEXT NOT NULL,
    action        TEXT NOT NULL,
    payload       TEXT NOT NULL DEFAULT '{}',
    status        TEXT NOT NULL DEFAULT 'pending',
    requested_by  TEXT NOT NULL DEFAULT 'user',
    requested_at  TEXT NOT NULL,
    decided_at    TEXT,
    decision_note TEXT,
    executed_at   TEXT,
    result        TEXT
);
CREATE TABLE IF NOT EXISTS bulk_previews (
    token       TEXT PRIMARY KEY,
    action      TEXT NOT NULL,
    targets     TEXT NOT NULL,
    params      TEXT NOT NULL,
    digest      TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    expires_at  TEXT NOT NULL,
    used_at     TEXT
);
CREATE TABLE IF NOT EXISTS intel_partners (
    source      TEXT PRIMARY KEY,
    label       TEXT,
    added_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspaces (
    domain      TEXT PRIMARY KEY,
    path        TEXT NOT NULL,
    created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    at      TEXT NOT NULL,
    actor   TEXT NOT NULL,
    action  TEXT NOT NULL,
    target  TEXT,
    detail  TEXT
);
"""

KINDS = ("first_party", "estimated", "seller_claimed", "historical")
CURRENT_KINDS = ("first_party", "estimated")
METRICS = ("organic_traffic", "organic_keywords", "dr", "rd", "tf", "cf", "da",
           "backlinks", "impressions", "avg_position")
DEFAULT_SETTINGS = {"current_window_days": "45", "preview_ttl_minutes": "30",
                    # typical hand-registration price (USD) of an unregistered name
                    "registration_cost": "12",
                    # an "available" RDAP answer older than this must be re-checked before buying
                    "availability_max_age_days": "3"}
USER_STATUSES = ("none", "shortlisted", "watching", "rejected")

LIFECYCLES = {
    "owned": "Đã sở hữu",
    "active_site": "Website đang hoạt động",
    "auction": "Đang đấu giá / rao bán",
    "expired": "Hết hạn (đang chờ xoá)",
    "dropped": "Đã rơi (đăng ký được)",
    "parked": "Parking / chưa có nội dung",
    "registered_unknown": "Đã đăng ký, chưa kiểm tra site",
    "unknown": "Chưa đủ dữ liệu",
}
VERIFICATION = {
    "first_party": "Đã xác minh (GSC/GA4)",
    "tool_estimate": "Ước tính từ công cụ SEO",
    "seller_claim": "Chỉ có số người bán / đối tác tự khai",
    "historical_only": "Chỉ có số liệu lịch sử",
    "none": "Chưa có dữ liệu traffic",
}
READINESS = {
    "needs_review": "Cần người duyệt",
    "shortlisted": "Đã chọn vào danh sách",
    "watching": "Đang theo dõi",
    "rejected": "Đã loại",
    "purchase_approved": "Đã duyệt mua (chờ bạn mua tay)",
    "owned": "Đã sở hữu",
}

# Actions that need an approval. Only those with an executor run automatically
# after approval; every other approved action is done by the user, who then
# marks it done (`approvals done`).
APPROVAL_ACTIONS = {
    "purchase": ("Mua domain", False),
    "deploy_site": ("Triển khai website", False),
    "select_template": ("Chọn template", True),
    "recover_content": ("Khôi phục nội dung lịch sử", False),
    "publish_article": ("Duyệt & đăng bài viết", False),
    "publish_schedule": ("Lịch đăng bài", True),
    "backlink": ("Đặt backlink", False),
    "traffic_campaign": ("Chiến dịch traffic", False),
    "collect_data": ("Thu thập dữ liệu (HTTP + RDAP)", True),
    "create_workspace": ("Tạo workspace", True),
}
# Bulk actions on domains (all need preview → confirm).
BULK_ACTIONS = {
    "shortlist": "Đưa vào danh sách chọn",
    "watch": "Theo dõi",
    "reject": "Loại",
    "clear": "Bỏ trạng thái",
    "set_niche": "Gán niche",
    "set_language": "Gán ngôn ngữ",
    "set_note": "Ghi chú",
    "propose": "Tạo yêu cầu duyệt",
}
# Bulk actions on approval ids.
APPROVAL_BULK = {
    "approve": "Duyệt",
    "reject_request": "Từ chối",
    "execute": "Thực thi việc đã duyệt",
    "mark_done": "Đánh dấu đã làm tay",
}

# name -> (type, Vietnamese label, group)
FIELDS = {
    "domain": ("text", "Domain", "Cơ bản"),
    "tld": ("text", "Đuôi", "Cơ bản"),
    "name_clean": ("bool", "Tên sạch (không spam, không đuôi giả, ít gạch/số)", "Cơ bản"),
    "lifecycle": ("text", "Vòng đời", "Cơ bản"),
    "readiness": ("text", "Mức sẵn sàng", "Cơ bản"),
    "user_status": ("text", "Quyết định của bạn", "Cơ bản"),
    "niche": ("text", "Niche", "Cơ bản"),
    "language": ("text", "Ngôn ngữ", "Cơ bản"),
    "current_traffic": ("number", "Traffic hiện tại (ước tính/đã xác minh)", "Traffic"),
    "current_traffic_kind": ("text", "Loại số traffic hiện tại", "Traffic"),
    "current_traffic_source": ("text", "Nguồn traffic hiện tại", "Traffic"),
    "current_traffic_at": ("date", "Ngày đo traffic hiện tại", "Traffic"),
    "verified_traffic": ("number", "Traffic đã xác minh (GSC/GA4)", "Traffic"),
    "historical_traffic_peak": ("number", "Đỉnh traffic lịch sử", "Traffic"),
    "claimed_traffic": ("number", "Traffic người bán khai", "Traffic"),
    "traffic_verification": ("text", "Mức xác minh traffic", "Traffic"),
    "trend_30d": ("number", "Xu hướng 30 ngày (%)", "Traffic"),
    "trend_90d": ("number", "Xu hướng 90 ngày (%)", "Traffic"),
    "trend_365d": ("number", "Xu hướng 365 ngày (%)", "Traffic"),
    "organic_keywords": ("number", "Từ khoá organic", "SEO"),
    "dr": ("number", "DR", "SEO"),
    "rd": ("number", "RD (referring domains)", "SEO"),
    "tf": ("number", "TF", "SEO"),
    "cf": ("number", "CF", "SEO"),
    "da": ("number", "DA", "SEO"),
    "authority_source": ("text", "Nguồn chỉ số SEO", "SEO"),
    "link_spam": ("bool", "Backlink toàn trang trại spam (top RD Semrush)", "SEO"),
    "clean_referrers": ("number", "Số RD top không phải spam (0–3)", "SEO"),
    "spam_referrers": ("text", "RD top là trang trại spam", "SEO"),
    "top_urls": ("text", "URL xếp hạng cao", "SEO"),
    "top_countries": ("text", "Phân bổ quốc gia", "SEO"),
    "http_status": ("number", "HTTP status", "Kỹ thuật"),
    "site_checked_at": ("date", "Ngày kiểm tra site", "Kỹ thuật"),
    "registered": ("bool", "Đã đăng ký (RDAP)", "Đăng ký"),
    "reg_created": ("date", "Ngày tạo domain", "Đăng ký"),
    "reg_expires": ("date", "Ngày hết hạn", "Đăng ký"),
    "domain_age": ("number", "Tuổi domain (năm, theo sàn)", "Đăng ký"),
    "rdap_checked_at": ("date", "Ngày tra RDAP", "Đăng ký"),
    "listing_type": ("text", "Hình thức (partner = kho đối tác)", "Thị trường"),
    "marketplace": ("text", "Sàn / người bán / đối tác", "Thị trường"),
    "partner_group": ("text", "Nhóm website (theo đối tác)", "Thị trường"),
    "partner_topics": ("text", "Chủ đề GP (theo đối tác)", "Thị trường"),
    "asking_price": ("number", "Giá chào bán", "Thị trường"),
    "listing_ends": ("date", "Kết thúc đấu giá / rao bán", "Thị trường"),
    "listing_url": ("text", "Link trang rao bán", "Thị trường"),
    "listing_bids": ("number", "Số lượt đặt giá", "Thị trường"),
    "valuation": ("number", "Định giá của sàn (USD)", "Thị trường"),
    "buyable_now": ("bool", "Mua được ngay (không cần đấu giá)", "Thị trường"),
    "buy_route": ("text", "Cách mua", "Thị trường"),
    "buy_cost": ("number", "Chi phí mua ước tính (USD)", "Thị trường"),
    "availability_age_days": ("number", "Tuổi thông tin còn trống (ngày)", "Thị trường"),
    "wayback_months": ("number", "Số tháng có lưu trữ Wayback", "Lịch sử"),
    "first_capture": ("date", "Lưu trữ đầu tiên", "Lịch sử"),
    "last_capture": ("date", "Lưu trữ gần nhất", "Lịch sử"),
    "history_checked": ("bool", "Đã kiểm tra lịch sử", "Lịch sử"),
    "history_spam": ("bool", "Lịch sử có dấu hiệu spam", "Lịch sử"),
    "history_titles": ("text", "Tiêu đề trang qua các năm", "Lịch sử"),
    "hunter_verdict": ("text", "Kết quả chấm điểm hunter", "Lịch sử"),
    "hunter_score": ("number", "Điểm hunter", "Lịch sử"),
    "sources": ("text", "Nguồn dữ liệu", "Nguồn"),
    "data_updated_at": ("date", "Dữ liệu cập nhật lần cuối", "Nguồn"),
    "data_age_days": ("number", "Tuổi dữ liệu (ngày)", "Nguồn"),
    "pending_approvals": ("number", "Yêu cầu đang chờ duyệt", "Duyệt"),
    "has_workspace": ("bool", "Có workspace", "Duyệt"),
    "nameservers": ("text", "Nameserver (RDAP)", "Dấu vết mạng"),
    "ns_provider": ("text", "Nhà cung cấp DNS", "Dấu vết mạng"),
    "ns_type": ("text", "Loại NS (common / cloudflare / private / self)", "Dấu vết mạng"),
    "ns_shared": ("number", "Số domain khác dùng cùng bộ NS", "Dấu vết mạng"),
    "ns_exposed": ("bool", "Lộ nameserver (dùng chung NS riêng / cùng cặp Cloudflare)", "Dấu vết mạng"),
    "ip_shared": ("number", "Số domain khác cùng IP (không tính CDN)", "Dấu vết mạng"),
    "ids_shared": ("number", "Số domain khác cùng mã GA / GTM / AdSense", "Dấu vết mạng"),
    "footprint_risk": ("text", "Mức lộ dấu vết (cao / trung bình / thấp)", "Dấu vết mạng"),
}

BUILTIN_PRESETS = {
    "active-traffic": {
        "description": "Ưu tiên: website đang sống có traffic hiện tại (ước tính hoặc đã xác minh)",
        "where": ["lifecycle=active_site,auction,owned", "current_traffic>=100", "http_status<400"],
        "sort": "-current_traffic",
    },
    "verified-traffic": {
        "description": "Có traffic đã xác minh bằng GSC/GA4 trong cửa sổ hiện tại",
        "where": ["verified_traffic>=1"],
        "sort": "-verified_traffic",
    },
    "auction-with-traffic": {
        "description": "Domain đang đấu giá/rao bán có traffic hiện tại",
        "where": ["lifecycle=auction", "current_traffic>=50"],
        "sort": "-current_traffic",
    },
    "dropped-clean-history": {
        "description": "Domain đã rơi, lịch sử dài và sạch (chỉ là lịch sử, không có traffic hiện tại)",
        "where": ["lifecycle=dropped", "history_checked=true", "history_spam=false", "wayback_months>=12"],
        "sort": "-wayback_months",
    },
    "buyable-low-cost": {
        "description": "Mua được ngay, chi phí thấp (≤ $50): đăng ký mới hoặc giá mua ngay. Chưa phải là 'dùng được' — vẫn phải duyệt lịch sử",
        "where": ["buyable_now=true", "buy_cost<=50"],
        "sort": "buy_cost:asc",
        "columns": ["domain", "buy_route", "buy_cost", "lifecycle", "availability_age_days",
                    "wayback_months", "history_checked", "history_spam", "historical_traffic_peak",
                    "dr", "rd", "readiness", "sources"],
    },
    "buyable-low-cost-clean": {
        "description": "Mua được ngay ≤ $50 VÀ lịch sử Wayback ≥ 12 tháng, đã kiểm tra, không dấu hiệu spam",
        "where": ["buyable_now=true", "buy_cost<=50", "history_checked=true", "history_spam=false",
                  "wayback_months>=12"],
        "sort": "buy_cost:asc",
        "columns": ["domain", "buy_route", "buy_cost", "lifecycle", "availability_age_days",
                    "wayback_months", "history_checked", "history_spam", "historical_traffic_peak",
                    "dr", "rd", "readiness", "sources"],
    },
    "buyable-quality": {
        "description": "Mua ngay ≤ $50 + chất lượng để dễ bán lại: tên sạch, .com/.net/.org, "
                       "lịch sử sạch ≥ 24 tháng, RD ≥ 10 theo công cụ SEO (không phải người bán khai)",
        "where": ["buyable_now=true", "buy_cost<=50", "name_clean=true", "tld=com,net,org",
                  "history_checked=true", "history_spam=false", "wayback_months>=24",
                  "authority_source=tool", "rd>=10"],
        "sort": "rd:desc",
        "columns": ["domain", "buy_route", "buy_cost", "rd", "dr", "tf", "wayback_months",
                    "first_capture", "historical_traffic_peak", "current_traffic", "lifecycle",
                    "availability_age_days", "readiness", "sources"],
    },
    "build-new-buy-now": {
        "description": "Mua mới để build: mua ngay ≤ $65 (đã gồm phí đăng ký), .com/.net/.org, tên sạch, "
                       "≥ 5 năm tuổi, lịch sử Wayback ≥ 24 tháng đã kiểm tra và sạch, backlink không phải toàn "
                       "trang trại spam",
        "where": ["buyable_now=true", "buy_cost<=65", "tld=com,net,org", "name_clean=true", "domain_age>=5",
                  "history_checked=true", "history_spam=false", "wayback_months>=24", "link_spam=false"],
        "sort": "wayback_months:desc",
        "columns": ["domain", "buy_route", "buy_cost", "listing_ends", "domain_age", "wayback_months",
                    "first_capture", "history_spam", "clean_referrers", "rd", "valuation",
                    "listing_url", "readiness", "history_titles"],
    },
    "build-new-auction": {
        "description": "Mua mới để build qua đấu giá (giá hiện tại ≤ $100): cùng tiêu chí chất lượng; "
                       "giá cuối thường cao hơn — đặt giá là việc bạn tự làm",
        "where": ["lifecycle=auction", "asking_price<=100", "tld=com,net,org", "name_clean=true",
                  "domain_age>=5", "history_checked=true", "history_spam=false", "wayback_months>=24",
                  "link_spam=false"],
        "sort": "listing_ends:asc",
        "columns": ["domain", "asking_price", "listing_bids", "listing_ends", "domain_age", "wayback_months",
                    "first_capture", "history_spam", "clean_referrers", "rd", "valuation", "listing_url",
                    "readiness", "history_titles"],
    },
    "build-new-needs-history": {
        "description": "Domain từ sàn (GoDaddy…) đã qua lọc sơ bộ nhưng CHƯA kiểm tra lịch sử Wayback — "
                       "chạy pbn_auto hoặc domain_sources --enrich để kiểm tra",
        "where": ["marketplace~godaddy", "history_checked=false", "link_spam=false"],
        "sort": "domain_age:desc",
        "columns": ["domain", "listing_type", "asking_price", "listing_ends", "domain_age", "clean_referrers",
                    "valuation", "marketplace"],
    },
    "partner-resell-quality": {
        "description": "Site trong kho đối tác đủ chất lượng để bán lại GP/textlink: site đang sống, tên sạch, "
                       "lịch sử sạch, traffic hiện tại ≥ 100 và DR/RD đo bằng công cụ SEO (không dùng số đối tác khai)",
        "where": ["listing_type=partner", "http_status<400", "name_clean=true", "history_spam=false",
                  "authority_source=tool", "current_traffic>=100"],
        "sort": "current_traffic:desc",
        "columns": ["domain", "partner_group", "partner_topics", "current_traffic", "current_traffic_source",
                    "dr", "rd", "http_status", "wayback_months", "history_spam", "claimed_traffic",
                    "lifecycle", "readiness", "sources"],
    },
    "partner-needs-check": {
        "description": "Site trong kho đối tác chưa được kiểm tra sống/chết (HTTP) — chọn hết rồi tạo yêu cầu "
                       "'Thu thập dữ liệu' để máy kiểm tra",
        "where": ["listing_type=partner", "name_clean=true", "!site_checked_at?"],
        "sort": "domain",
        "columns": ["domain", "partner_group", "partner_topics", "dr", "da", "wayback_months",
                    "history_checked", "history_spam", "registered", "lifecycle", "sources"],
    },
    "partner-ns-exposed": {
        "description": "Site trong kho đối tác bị lộ nameserver: nhiều site dùng chung bộ NS riêng (hoặc cùng cặp "
                       "NS Cloudflare) — dễ bị nhận ra là cùng một mạng. Sắp theo số site dùng chung",
        "where": ["listing_type=partner", "ns_exposed=true"],
        "sort": "ns_shared:desc",
        "columns": ["domain", "nameservers", "ns_provider", "ns_type", "ns_shared", "ip_shared", "ids_shared",
                    "footprint_risk", "partner_group", "http_status", "dr", "readiness"],
    },
    "partner-footprint-clean": {
        "description": "Site trong kho đối tác đã tra nameserver và không thấy dấu vết dùng chung (NS, IP, mã GA/AdSense)",
        "where": ["listing_type=partner", "nameservers?", "footprint_risk=thấp"],
        "sort": "domain",
        "columns": ["domain", "nameservers", "ns_provider", "ns_type", "ns_shared", "ip_shared", "partner_group",
                    "http_status", "dr", "current_traffic", "readiness"],
    },
    "partner-ns-unchecked": {
        "description": "Site trong kho đối tác chưa tra nameserver — chạy `domain_intel.py ns-check --preset "
                       "partner-ns-unchecked` (chỉ tra RDAP, nhanh) hoặc tạo yêu cầu 'Thu thập dữ liệu'",
        "where": ["listing_type=partner", "!nameservers?"],
        "sort": "domain",
        "columns": ["domain", "partner_group", "partner_topics", "dr", "registered", "lifecycle"],
    },
    "seller-claims-unverified": {
        "description": "Domain chỉ có số liệu người bán tự khai, cần kiểm tra lại",
        "where": ["traffic_verification=seller_claim"],
        "sort": "domain",
    },
}

# Header aliases for metric / listing / top-URL / geo CSV imports.
_METRIC_ALIASES = {
    "domain": "domain", "target": "domain", "url": "domain", "site": "domain", "tên miền": "domain",
    "organic traffic": "organic_traffic", "traffic": "organic_traffic", "organic_traffic": "organic_traffic",
    "est. traffic": "organic_traffic", "clicks": "organic_traffic", "monthly visits": "organic_traffic",
    "visits": "organic_traffic",
    "organic keywords": "organic_keywords", "keywords": "organic_keywords",
    "organic_keywords": "organic_keywords",
    "dr": "dr", "domain rating": "dr", "rd": "rd", "referring domains": "rd", "ref domains": "rd",
    "refdomains": "rd", "tf": "tf", "trust flow": "tf", "cf": "cf", "citation flow": "cf",
    "da": "da", "domain authority": "da", "backlinks": "backlinks",
    "impressions": "impressions", "position": "avg_position", "avg position": "avg_position",
    "date": "measured_at", "measured at": "measured_at", "measured_at": "measured_at",
}
_LISTING_ALIASES = {
    "domain": "domain", "domain name": "domain", "tên miền": "domain", "name": "domain",
    "price": "asking_price", "current bid": "asking_price", "bid": "asking_price",
    "buy now": "asking_price", "buy now price": "asking_price", "asking price": "asking_price",
    "giá": "asking_price", "currency": "currency",
    "end date": "listing_ends", "auction end": "listing_ends", "ends": "listing_ends",
    "end time": "listing_ends", "url": "listing_url", "listing url": "listing_url",
    "type": "listing_type", "niche": "niche", "language": "language",
}
_TOPURL_ALIASES = {
    "domain": "domain", "url": "url", "page": "url", "top page": "url",
    "traffic": "traffic", "organic traffic": "traffic",
    "keyword": "keyword", "top keyword": "keyword",
    "position": "position", "top keyword: position": "position",
}
_GEO_ALIASES = {
    "domain": "domain", "country": "country", "location": "country", "quốc gia": "country",
    "share": "share", "traffic share": "share", "%": "share",
    "traffic": "traffic", "organic traffic": "traffic",
}
# Hunter candidate sources that are SEO tools (their numbers are tool
# estimates). Anything else (seller sheets, marketplaces) is a seller claim.
_TOOL_SOURCES = re.compile(r"ahrefs|semrush|majestic|moz|similarweb|expireddomains|dataforseo", re.I)
_VI_CHARS = re.compile(r"[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]", re.I)
_EXPIRED_EPP = ("redemption period", "pending delete", "auto renew period", "pending restore")


# ---------------------------------------------------------------------------
# Basics
# ---------------------------------------------------------------------------

def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _today() -> date:
    return datetime.now(timezone.utc).date()


def _date(value) -> Optional[date]:
    """Parse '2026-12-01', '2026-12-01T…', '20261201' or '12/01/2026' to a date."""
    if not value:
        return None
    text = str(value).strip()
    for fmt, size in (("%Y-%m-%d", 10), ("%Y%m%d", 8)):
        try:
            return datetime.strptime(text[:size], fmt).date()
        except ValueError:
            pass
    for fmt in ("%m/%d/%Y", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(text[:10], fmt).date()
        except ValueError:
            pass
    return None


def _num(value) -> Optional[float]:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = re.sub(r"[,\s$€£%]", "", str(value))
    mult = 1.0
    if text[-1:].lower() in ("k", "m"):
        mult = 1000.0 if text[-1].lower() == "k" else 1_000_000.0
        text = text[:-1]
    try:
        return float(text) * mult
    except ValueError:
        return None


def _migrate(conn) -> None:
    """Add columns introduced after a database was created (never drops anything)."""
    have = {r[1] for r in conn.execute("PRAGMA table_info(intel_domains)")}
    for col in ("partner_group", "partner_topics"):
        if col not in have:
            conn.execute(f"ALTER TABLE intel_domains ADD COLUMN {col} TEXT")


def _repair_rdap_404(conn) -> None:
    """
    One-time repair. Older versions read rdap.org's own 404 ("no RDAP service for
    this TLD", e.g. .de .se .it .pl .fr) as "domain not registered", which made
    registered names look dropped and buyable. Forget every stored "not
    registered" RDAP answer; ``ns-check`` / ``collect`` look them up again.
    """
    if conn.execute("SELECT 1 FROM intel_settings WHERE key = 'repair_rdap_404_v1'").fetchone():
        return
    removed = conn.execute("DELETE FROM intel_checks WHERE kind = 'rdap' AND "
                           "json_extract(data, '$.registered') = 0").rowcount
    fixed = 0
    for row in conn.execute("SELECT domain, enrichment FROM candidates WHERE enrichment LIKE '%\"whois\"%'").fetchall():
        data = json.loads(row["enrichment"])
        whois = data.get("whois") or {}
        if whois.get("registered") is False and whois.get("source") == "rdap":
            data["whois"] = {"registered": None, "created": None, "note": "re-check: old RDAP 404 bug"}
            conn.execute("UPDATE candidates SET enrichment = ? WHERE domain = ?", (json.dumps(data), row["domain"]))
            fixed += 1
    conn.execute("INSERT INTO intel_settings (key, value) VALUES ('repair_rdap_404_v1', ?)",
                 (json.dumps({"rdap_rows_removed": removed, "hunter_rows_fixed": fixed, "at": _now()}),))
    conn.commit()


def connect(db_path: str):
    conn = ph.connect(db_path)  # creates pbn_manager + hunter tables too
    conn.executescript(SCHEMA)
    _migrate(conn)
    _repair_rdap_404(conn)
    for key, value in DEFAULT_SETTINGS.items():
        conn.execute("INSERT OR IGNORE INTO intel_settings (key, value) VALUES (?, ?)", (key, value))
    for name, spec in BUILTIN_PRESETS.items():
        # new built-ins are added; untouched built-ins follow the current version;
        # a preset the user saved under the same name (builtin = 0) is left alone
        body = json.dumps({"where": spec["where"], "sort": spec["sort"], "columns": spec.get("columns")})
        conn.execute("INSERT INTO filter_presets (name, description, spec, builtin, updated_at) "
                     "VALUES (?, ?, ?, 1, ?) ON CONFLICT(name) DO UPDATE SET description = excluded.description, "
                     "spec = excluded.spec WHERE filter_presets.builtin = 1 AND "
                     "(filter_presets.spec != excluded.spec OR filter_presets.description IS NOT excluded.description)",
                     (name, spec["description"], body, _now()))
    conn.commit()
    return conn


def get_settings(conn) -> dict:
    return {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM intel_settings") if not r["key"].startswith("repair_")}


def set_setting(conn, key: str, value: str) -> dict:
    if key not in DEFAULT_SETTINGS:
        raise ValueError(f"unknown setting {key!r}; known: {', '.join(DEFAULT_SETTINGS)}")
    if not str(value).isdigit() or int(value) < 0:
        raise ValueError(f"{key} must be a whole number ≥ 0")
    conn.execute("INSERT OR REPLACE INTO intel_settings (key, value) VALUES (?, ?)", (key, str(value)))
    audit(conn, "setting", key, {"value": value})
    conn.commit()
    return get_settings(conn)


def audit(conn, action: str, target: Optional[str], detail=None, actor: str = "user") -> None:
    conn.execute("INSERT INTO audit_log (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)",
                 (_now(), actor, action, target, json.dumps(detail or {}, ensure_ascii=False)))


def ensure_domain(conn, domain: str) -> str:
    domain = pm.clean_domain(domain)
    now = _now()
    conn.execute("INSERT OR IGNORE INTO intel_domains (domain, first_seen, updated_at) VALUES (?, ?, ?)",
                 (domain, now, now))
    return domain


def add_metric(conn, domain: str, metric: str, value, *, kind: str, source: str,
               measured_at: Optional[str] = None) -> bool:
    """Store one observation. Returns False for duplicates or empty values."""
    if metric not in METRICS:
        raise ValueError(f"unknown metric {metric!r}; known: {', '.join(METRICS)}")
    if kind not in KINDS:
        raise ValueError(f"kind must be one of {', '.join(KINDS)}")
    num = _num(value)
    if num is None:
        return False
    day = _date(measured_at) if measured_at else _today()
    if day is None:
        raise ValueError(f"bad date {measured_at!r}")
    if day > _today():
        raise ValueError(f"{domain}: measured date {day} is in the future")
    domain = ensure_domain(conn, domain)
    cur = conn.execute(
        "INSERT OR IGNORE INTO intel_metrics (domain, metric, value, kind, source, measured_at, imported_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (domain, metric, num, kind, source.strip()[:80] or "unknown", day.isoformat(), _now()))
    return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Sync from the existing tables (non-destructive, idempotent)
# ---------------------------------------------------------------------------

_HUNTER_METRIC = {"traffic": "organic_traffic", "rd": "rd", "dr": "dr", "tf": "tf", "cf": "cf",
                  "da": "da", "backlinks": "backlinks"}


def _traffic_kind(source: str) -> str:
    src = (source or "").lower()
    if src.startswith(("gsc", "ga4", "first_party")):
        return "first_party"
    if src.startswith("hunter:") and not _TOOL_SOURCES.search(src):
        return "seller_claimed"
    return "estimated"


def _first_topic(topics: Optional[str]) -> Optional[str]:
    if not topics:
        return None
    first = re.split(r"\s*\|\s*", str(topics).strip())[0].strip()
    return first[:60] or None


def add_partner(conn, source: str, label: Optional[str] = None) -> dict:
    source = (source or "").strip()
    if not source:
        raise ValueError("partner source name is empty (use the import source / sheet tab name)")
    conn.execute("INSERT OR REPLACE INTO intel_partners (source, label, added_at) VALUES (?, ?, ?)",
                 (source, (label or "").strip() or None, _now()))
    audit(conn, "partner_add", source, {"label": label})
    conn.commit()
    return {"partner_source": source, "label": label, "synced": sync(conn)}


def remove_partner(conn, source: str) -> dict:
    row = conn.execute("SELECT label FROM intel_partners WHERE source = ?", (source,)).fetchone()
    if not row:
        raise ValueError(f"{source!r} is not a partner source")
    conn.execute("DELETE FROM intel_partners WHERE source = ?", (source,))
    conn.execute("UPDATE intel_domains SET listing_type = NULL WHERE listing_type = 'partner' AND marketplace = ?",
                 (row["label"] or source,))
    audit(conn, "partner_remove", source)
    conn.commit()
    return {"removed": source}


def sync(conn) -> dict:
    """Pull hunter candidates, owned domains and recorded traffic into Domain Intelligence."""
    stats = {"domains": 0, "metrics_added": 0, "listings": 0, "partner_domains": 0}
    partners = {r["source"]: (r["label"] or r["source"]) for r in conn.execute("SELECT * FROM intel_partners")}
    before = conn.execute("SELECT COUNT(*) FROM intel_domains").fetchone()[0]
    for row in conn.execute("SELECT domain, source, imported_at, metrics FROM candidates").fetchall():
        domain = row["domain"]
        try:
            domain = ensure_domain(conn, domain)
        except ValueError:
            continue
        metrics = json.loads(row["metrics"] or "{}")
        source = row["source"] or "import"
        kind = "estimated" if _TOOL_SOURCES.search(source) else "seller_claimed"
        day = (row["imported_at"] or _now())[:10]
        for key, metric in _HUNTER_METRIC.items():
            if metrics.get(key) is not None:
                stats["metrics_added"] += add_metric(conn, domain, metric, metrics[key], kind=kind,
                                                     source=source, measured_at=day)
        if source in partners:
            conn.execute("UPDATE intel_domains SET listing_type = 'partner', marketplace = ?, "
                         "partner_group = COALESCE(?, partner_group), partner_topics = COALESCE(?, partner_topics), "
                         "niche = COALESCE(niche, ?) WHERE domain = ?",
                         (partners[source], metrics.get("group"), metrics.get("topics"),
                          _first_topic(metrics.get("topics")), domain))
            stats["partner_domains"] += 1
        elif metrics.get("price") is not None or metrics.get("ends"):
            cur = conn.execute(
                "UPDATE intel_domains SET asking_price = COALESCE(asking_price, ?), "
                "listing_ends = COALESCE(listing_ends, ?), marketplace = COALESCE(marketplace, ?), "
                "listing_type = COALESCE(listing_type, ?), listing_at = COALESCE(listing_at, ?) "
                "WHERE domain = ?",
                (metrics.get("price"), metrics.get("ends"), source,
                 "auction" if metrics.get("ends") else "seller_list", day, domain))
            stats["listings"] += cur.rowcount
        elif kind == "seller_claimed":
            conn.execute("UPDATE intel_domains SET marketplace = COALESCE(marketplace, ?), "
                         "listing_type = COALESCE(listing_type, 'seller_list') WHERE domain = ?",
                         (source, domain))
    for row in conn.execute("SELECT domain, niche FROM domains").fetchall():
        domain = ensure_domain(conn, row["domain"])
        if row["niche"]:
            conn.execute("UPDATE intel_domains SET niche = COALESCE(niche, ?) WHERE domain = ?",
                         (row["niche"], domain))
    for row in conn.execute("SELECT * FROM traffic").fetchall():
        kind = _traffic_kind(row["source"])
        day = row["recorded_at"][:10]
        for col, metric in (("traffic", "organic_traffic"), ("keywords", "organic_keywords"),
                            ("referring_domains", "rd"), ("impressions", "impressions"),
                            ("avg_position", "avg_position")):
            if row[col] is not None:
                stats["metrics_added"] += add_metric(conn, row["domain"], metric, row[col], kind=kind,
                                                     source=row["source"], measured_at=day)
    stats["domains"] = conn.execute("SELECT COUNT(*) FROM intel_domains").fetchone()[0] - before
    stats["total_domains"] = before + stats["domains"]
    audit(conn, "sync", None, stats, actor="system")
    conn.commit()
    return stats


# ---------------------------------------------------------------------------
# CSV imports (data collection — no decisions)
# ---------------------------------------------------------------------------

def _read_csv(path: str, aliases: dict) -> list[dict]:
    rows = []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        for line in csv.DictReader(fh):
            mapped = {}
            for key, value in line.items():
                col = aliases.get(re.sub(r"\s+", " ", (key or "")).strip().lower())
                if col and col not in mapped and (value or "").strip():
                    mapped[col] = value.strip()
            if mapped.get("domain"):
                rows.append(mapped)
    return rows


def import_metrics(conn, path: str, *, source: str, kind: str, measured_at: Optional[str] = None) -> dict:
    added, skipped = 0, []
    for row in _read_csv(path, _METRIC_ALIASES):
        try:
            day = row.get("measured_at") or measured_at
            for metric in METRICS:
                if metric in row:
                    added += add_metric(conn, row["domain"], metric, row[metric], kind=kind,
                                        source=source, measured_at=day)
        except ValueError as exc:
            skipped.append({"domain": row.get("domain"), "reason": str(exc)})
    audit(conn, "import_metrics", path, {"source": source, "kind": kind, "added": added})
    conn.commit()
    return {"added": added, "skipped": skipped, "kind": kind, "source": source}


def import_listings(conn, path: str, *, marketplace: str, listing_type: str = "auction") -> dict:
    updated, skipped = 0, []
    for row in _read_csv(path, _LISTING_ALIASES):
        try:
            domain = ensure_domain(conn, row["domain"])
        except ValueError as exc:
            skipped.append({"domain": row["domain"], "reason": str(exc)})
            continue
        conn.execute(
            "UPDATE intel_domains SET listing_type = ?, marketplace = ?, asking_price = ?, currency = ?, "
            "listing_url = ?, listing_ends = ?, listing_at = ?, niche = COALESCE(?, niche), "
            "language = COALESCE(?, language), updated_at = ? WHERE domain = ?",
            (row.get("listing_type") or listing_type, marketplace, _num(row.get("asking_price")),
             row.get("currency") or "USD", row.get("listing_url"), row.get("listing_ends"),
             _today().isoformat(), row.get("niche"), row.get("language"), _now(), domain))
        updated += 1
    audit(conn, "import_listings", path, {"marketplace": marketplace, "rows": updated})
    conn.commit()
    return {"updated": updated, "skipped": skipped}


def _import_rows(conn, path: str, aliases: dict, table: str, cols: tuple, *, source: str,
                 measured_at: Optional[str]) -> dict:
    day = (_date(measured_at) or _today()).isoformat()
    added, skipped = 0, []
    for row in _read_csv(path, aliases):
        try:
            domain = ensure_domain(conn, row["domain"])
        except ValueError as exc:
            skipped.append({"domain": row["domain"], "reason": str(exc)})
            continue
        if not row.get(cols[0]):
            continue
        values = [row.get(cols[0])[:500]] + [
            _num(row.get(c)) if c in ("traffic", "position", "share") else (row.get(c) or None)
            for c in cols[1:]]
        conn.execute(f"INSERT INTO {table} (domain, {', '.join(cols)}, source, measured_at) "
                     f"VALUES (?, {', '.join('?' * len(cols))}, ?, ?)",
                     (domain, *values, source, day))
        added += 1
    audit(conn, f"import_{table}", path, {"source": source, "rows": added})
    conn.commit()
    return {"added": added, "skipped": skipped}


def import_top_urls(conn, path: str, *, source: str, measured_at: Optional[str] = None) -> dict:
    return _import_rows(conn, path, _TOPURL_ALIASES, "intel_top_urls",
                        ("url", "traffic", "keyword", "position"), source=source, measured_at=measured_at)


def import_geo(conn, path: str, *, source: str, measured_at: Optional[str] = None) -> dict:
    return _import_rows(conn, path, _GEO_ALIASES, "intel_geo", ("country", "share", "traffic"),
                        source=source, measured_at=measured_at)


# ---------------------------------------------------------------------------
# Data collection: live HTTP + RDAP (runs only via approved / confirmed tasks)
# ---------------------------------------------------------------------------

def collect(conn, domains: list[str], *, progress=None) -> dict:
    done = []
    for i, domain in enumerate(domains, 1):
        domain = ensure_domain(conn, domain)
        site = pm.check_domain(domain, whois=False)
        conn.execute("INSERT INTO intel_checks (domain, kind, checked_at, data) VALUES (?, 'site', ?, ?)",
                     (domain, _now(), json.dumps(site)))
        rdap = pm.rdap_lookup(domain)
        if rdap is not None:
            conn.execute("INSERT INTO intel_checks (domain, kind, checked_at, data) VALUES (?, 'rdap', ?, ?)",
                         (domain, _now(), json.dumps(rdap)))
        conn.commit()
        done.append({"domain": domain, "http_status": site.get("http_status"),
                     "registered": rdap.get("registered") if rdap else None})
        if progress:
            progress(f"[{i}/{len(domains)}] {domain}")
    return {"collected": len(done), "results": done[:200]}


# ---------------------------------------------------------------------------
# Profiles: one computed row per domain (what filters and the dashboard see)
# ---------------------------------------------------------------------------

def _trend(series: list[tuple[date, float]], days: int) -> Optional[float]:
    """% change from the point nearest (latest − days) to the latest point."""
    if len(series) < 2:
        return None
    last_day, last_val = series[-1]
    target = last_day - timedelta(days=days)
    older = [(d, v) for d, v in series[:-1] if d <= target + timedelta(days=max(3, days // 6))]
    if not older:
        return None
    base_day, base = min(older, key=lambda p: abs((p[0] - target).days))
    if base == 0:
        return None
    return round((last_val - base) / base * 100, 1)


def _metric_view(rows: list[dict], window: int, today: date) -> dict:
    """Split one domain's observations into current / verified / claimed / historical."""
    by_metric = defaultdict(list)
    for r in rows:
        by_metric[r["metric"]].append(r)
    out: dict = {}
    for metric, obs in by_metric.items():
        obs.sort(key=lambda r: r["measured_at"])
        fresh = [r for r in obs if r["kind"] in CURRENT_KINDS
                 and (today - _date(r["measured_at"])).days <= window]
        stale = [r for r in obs if r["kind"] == "historical"
                 or (r["kind"] in CURRENT_KINDS and r not in fresh)]
        claimed = [r for r in obs if r["kind"] == "seller_claimed"]
        out[metric] = {
            # prefer first-party over estimates when both are fresh
            "current": (sorted(fresh, key=lambda r: (r["kind"] == "first_party", r["measured_at"]))[-1]
                        if fresh else None),
            "verified": ([r for r in fresh if r["kind"] == "first_party"] or [None])[-1],
            "historical_peak": max(stale, key=lambda r: r["value"]) if stale else None,
            "claimed": claimed[-1] if claimed else None,
            "latest_tool": ([r for r in obs if r["kind"] in CURRENT_KINDS] or [None])[-1],
            "series": obs,
        }
    return out


def _lifecycle(*, owned: bool, listing_type: Optional[str], listing_ends: Optional[str],
               rdap: Optional[dict], hunter_whois: Optional[dict], site: Optional[dict],
               today: date) -> tuple[str, list[str]]:
    why = []
    if owned:
        return "owned", ["có trong danh mục domain bạn sở hữu"]
    registered = None
    statuses: list = []
    expires = None
    if rdap:
        registered, statuses, expires = rdap.get("registered"), rdap.get("status") or [], _date(rdap.get("expires"))
    elif hunter_whois:
        registered = hunter_whois.get("registered")
    if registered is False:
        return "dropped", ["RDAP: domain chưa được ai đăng ký"]
    if any(s in st for st in statuses for s in _EXPIRED_EPP):
        return "expired", [f"RDAP status: {', '.join(statuses)}"]
    if expires and expires < today:
        return "expired", [f"RDAP: hết hạn ngày {expires}"]
    ends = _date(listing_ends)
    if listing_type == "auction" and (ends is None or ends >= today):
        why.append("đang có phiên đấu giá")
        return "auction", why
    if site:
        status = site.get("http_status")
        if site.get("parked"):
            return "parked", ["trang chủ là trang parking"]
        if status and status < 400 and not site.get("redirected_offsite"):
            return "active_site", [f"HTTP {status}"]
        if status:
            why.append(f"HTTP {status}")
        elif site.get("issues"):
            why.append(", ".join(site["issues"]))
    if registered:
        return "registered_unknown", why or ["đã đăng ký nhưng chưa kiểm tra được site"]
    return "unknown", why or ["chưa có dữ liệu RDAP hay kiểm tra site"]


_REJECT_VI = (
    ("is a private pseudo-ccTLD, not the country domain", "là đuôi giả quốc gia (của công ty tư nhân), không phải tên miền quốc gia"),
    ("spam word in domain name", "tên miền chứa từ spam"),
    ("low-quality name (many hyphens/digits)", "tên kém chất lượng (nhiều gạch nối/chữ số)"),
    ("not in allowed TLDs", "không nằm trong danh sách đuôi cho phép"),
)


def _vi_reject(text: str) -> str:
    for en, vi in _REJECT_VI:
        text = text.replace(en, vi)
    return text


def _language(titles: list[str]) -> Optional[str]:
    text = " ".join(t for t in titles if t)
    if not text:
        return None
    if _VI_CHARS.search(text):
        return "vi"
    if ph._CJK.search(text):
        return "zh/ja"
    return None


def _load(conn) -> dict:
    data = {
        "intel": {r["domain"]: dict(r) for r in conn.execute("SELECT * FROM intel_domains")},
        "owned": {r["domain"]: dict(r) for r in conn.execute("SELECT * FROM domains")},
        "cands": {},
        "metrics": defaultdict(list),
        "checks": {},
        "top_urls": defaultdict(list),
        "geo": defaultdict(list),
        "approvals": defaultdict(list),
        "workspaces": {r["domain"] for r in conn.execute("SELECT domain FROM workspaces")},
    }
    for r in conn.execute("SELECT domain, source, verdict, score, enrichment, enriched_at FROM candidates"):
        data["cands"][r["domain"]] = dict(r)
    for r in conn.execute("SELECT domain, metric, value, kind, source, measured_at FROM intel_metrics"):
        data["metrics"][r["domain"]].append(dict(r))
    for r in conn.execute("SELECT domain, kind, checked_at, data FROM intel_checks ORDER BY checked_at"):
        data["checks"][(r["domain"], r["kind"])] = (r["checked_at"], json.loads(r["data"]))
    for r in conn.execute("SELECT * FROM intel_top_urls ORDER BY measured_at DESC, traffic DESC"):
        data["top_urls"][r["domain"]].append(dict(r))
    for r in conn.execute("SELECT * FROM intel_geo ORDER BY measured_at DESC, share DESC, traffic DESC"):
        data["geo"][r["domain"]].append(dict(r))
    for r in conn.execute("SELECT domain, action, status FROM approvals"):
        data["approvals"][r["domain"]].append(dict(r))
    # pbn_manager health checks of owned domains count as site checks too
    for r in conn.execute("SELECT domain, checked_at, data FROM checks ORDER BY checked_at"):
        key = (r["domain"], "site")
        if key not in data["checks"] or data["checks"][key][0] < r["checked_at"]:
            data["checks"][key] = (r["checked_at"], json.loads(r["data"]))
    return data


def _buy_option(lifecycle: str, intel: dict, settings: dict, market: Optional[dict] = None,
                today: Optional[date] = None):
    """(buyable_now, route, cost). Auctions and redemption-period names are never 'now'."""
    if lifecycle == "dropped":
        return True, "register", float(settings.get("registration_cost", 12))
    ltype, price = intel.get("listing_type"), intel.get("asking_price")
    if ltype == "buy_now" and lifecycle != "owned" and (market or {}).get("source"):
        # marketplace "buy now" of an expired name (GoDaddy closeout): the registrar
        # sells it although RDAP shows it expired; one year's registration is added.
        ends = _date(intel.get("listing_ends"))
        if ends and today and ends < today:
            return False, "ended", price
        if price is not None:
            return True, "buy_now", round(price + float(market.get("fee") or 0), 2)
    if lifecycle in ("owned", "expired", "auction"):
        return False, ("auction" if lifecycle == "auction" else None), intel.get("asking_price")
    if ltype == "partner":
        # partner keeps the domain; you only buy placements on it (GP / textlink / sidebar)
        return False, "partner", None
    if price is not None and ltype in ("buy_now", "seller_list"):
        return True, ltype, price
    return False, None, price


# Shared DNS that millions of unrelated sites use: sharing it says nothing.
_COMMON_NS = re.compile(
    r"(^|\.)(domaincontrol\.com|registrar-servers\.com|awsdns-\d+\.(com|net|org|co\.uk)|googledomains\.com|"
    r"google\.com|azure-dns\.(com|net|org|info)|nsone\.net|ultradns\.(com|net|org|biz)|dnsmadeeasy\.com|"
    r"digitalocean\.com|linode\.com|vultr\.com|hetzner\.(com|de)|first-ns\.de|ovh\.net|anycast\.me|"
    r"dns-parking\.com|dnsowl\.com|name\.com|dynadot\.com|porkbun\.com|cloudns\.net|he\.net|wixdns\.net|"
    r"squarespacedns\.com|shopify\.com|myshopify\.com|parkingcrew\.net|sedoparking\.com|bodis\.com|"
    r"above\.com|afternic\.com|dan\.com|hostgator\.com|bluehost\.com|siteground\.net|wordpress\.com|"
    r"wpengine\.com|vercel-dns\.com|netlify\.com|github\.com|gandi\.net|namebrightdns\.com|"
    r"worldnic\.com|register\.com|ui-dns\.(com|de|org|biz)|hostinger\.com|dnspod\.net|hichina\.com|"
    r"alidns\.com|pavietnam\.vn|matbao\.(com|net|vn)|inet\.vn|tenten\.vn|nhanhoa\.com|azdigi\.com|"
    r"zonedns\.vn|dns\.com|akam\.net|edgedns\.net|dnsimple\.com|cloudflare\.net|"
    # registrar / marketplace default DNS (seen on partner inventory)
    r"spaceship\.net|regery\.net|dyna-ns\.net|openprovider\.(nl|eu|be)|namecheaphosting\.com|"
    r"verify\.hn|atom\.com|gcorelabs\.net|gcdn\.services|inwx\.(com|eu|de)|simply\.com|ovh\.(ca|com)|"
    r"gransy\.com|gname-dns\.com|share-dns\.(com|net)|namemartns\.com|dns-redirect\.com|"
    r"op\.(nl|eu|be)|site\.(be|de|eu|nl)|domainnameshop\.com|one\.com|loopia\.se|"
    r"transip\.(net|nl|eu)|hostnet\.nl|strato\.de|ionos\.(com|de)|hosteurope\.de|"
    r"aruba\.it|register\.it|home\.pl|nazwa\.pl|epik\.com|"
    r"name-services\.com|sav\.com|hover\.com|tucows\.com|systemdns\.com)$")
_CDN_SERVER = re.compile(r"cloudflare|akamai|fastly|cloudfront|sucuri|bunny|incapsula", re.I)


def _registrable(host: str) -> str:
    sld, suffix = ph.split_suffix(host)
    return f"{sld}.{suffix}"


def ns_classify(nameservers: list, domain: str) -> tuple[Optional[str], Optional[str]]:
    """(type, provider) of a nameserver set: common / cloudflare / self / private."""
    ns = [n for n in (nameservers or []) if n]
    if not ns:
        return None, None
    if all(n.endswith(".ns.cloudflare.com") for n in ns):
        return "cloudflare", "cloudflare"
    owners = sorted({_registrable(n) for n in ns})
    if all(_COMMON_NS.search(n) for n in ns):
        return "common", ", ".join(owners)
    if owners == [domain]:
        return "self", domain
    return "private", ", ".join(owners)


def _footprint_index(data: dict) -> dict:
    """How many domains share each NS set, IP and tracking ID (whole database)."""
    ns_sets, ips, ids = defaultdict(set), defaultdict(set), defaultdict(set)
    for (domain, kind), (_at, chk) in data["checks"].items():
        if kind == "rdap" and chk.get("nameservers"):
            ns_sets[",".join(sorted(chk["nameservers"]))].add(domain)
        elif kind == "site":
            if chk.get("ip") and not _CDN_SERVER.search(str(chk.get("server") or "")):
                ips[chk["ip"]].add(domain)
            for key in ("ga_id", "gtm_id", "adsense_id"):
                vals = chk.get(key) or []
                for v in (vals if isinstance(vals, list) else [vals]):
                    ids[f"{key}:{str(v).lower()}"].add(domain)
            if chk.get("nameservers"):  # owned-domain health checks carry WHOIS nameservers
                ns_sets.setdefault(",".join(sorted(chk["nameservers"])), set()).add(domain)
    return {"ns": ns_sets, "ip": ips, "ids": ids}


def _footprint(domain: str, data: dict, rdap: Optional[dict], site: Optional[dict]) -> dict:
    idx = data.get("footprint") or {"ns": {}, "ip": {}, "ids": {}}
    ns = sorted((rdap or {}).get("nameservers") or (site or {}).get("nameservers") or [])
    ns_type, provider = ns_classify(ns, domain)
    ns_shared = len(idx["ns"].get(",".join(ns), set()) - {domain}) if ns else None
    exposed = None
    if ns_type:
        exposed = bool((ns_type == "private" and ns_shared >= 1) or (ns_type == "cloudflare" and ns_shared >= 2))
    ip_shared = ids_shared = None
    if site:
        ip = site.get("ip")
        ip_shared = len(idx["ip"].get(ip, set()) - {domain}) if ip and ip in idx["ip"] else 0
        others = set()
        for key in ("ga_id", "gtm_id", "adsense_id"):
            vals = site.get(key) or []
            for v in (vals if isinstance(vals, list) else [vals]):
                others |= idx["ids"].get(f"{key}:{str(v).lower()}", set())
        ids_shared = len(others - {domain})
    if ns_type is None and site is None:
        risk = None
    elif exposed or (ids_shared or 0) >= 1:
        risk = "cao"
    elif (ip_shared or 0) >= 1 or (ns_type in ("private", "cloudflare") and (ns_shared or 0) >= 1):
        risk = "trung bình"
    else:
        risk = "thấp"
    return {"nameservers": ", ".join(ns) or None, "ns_provider": provider, "ns_type": ns_type,
            "ns_shared": ns_shared, "ns_exposed": exposed, "ip_shared": ip_shared, "ids_shared": ids_shared,
            "footprint_risk": risk}


def build_profile(domain: str, data: dict, *, window: int, today: date,
                  settings: Optional[dict] = None) -> dict:
    settings = settings or DEFAULT_SETTINGS
    intel = data["intel"].get(domain, {})
    cand = data["cands"].get(domain) or {}
    enrichment = json.loads(cand["enrichment"]) if cand.get("enrichment") else {}
    wb = enrichment.get("wayback") or {}
    site_at, site = data["checks"].get((domain, "site"), (None, None))
    rdap_at, rdap = data["checks"].get((domain, "rdap"), (None, None))
    _market_at, market = data["checks"].get((domain, "marketplace"), (None, None))
    foot = _footprint(domain, data, rdap, site)
    market = market or {}
    owned = domain in data["owned"]
    view = _metric_view(data["metrics"].get(domain, []), window, today)
    traffic = view.get("organic_traffic", {})
    warnings: list[str] = []

    def val(rec):
        return rec["value"] if rec else None

    cur = traffic.get("current")
    if cur:
        verification = "first_party" if cur["kind"] == "first_party" else "tool_estimate"
    elif traffic.get("historical_peak"):
        verification = "historical_only"
        warnings.append("Chỉ có traffic cũ hơn cửa sổ hiện tại → tính là lịch sử, không phải traffic hiện tại")
    elif traffic.get("claimed"):
        verification = "seller_claim"
    else:
        verification = "none"
    if traffic.get("claimed") and not cur:
        warnings.append("Traffic chỉ do người bán khai, chưa được công cụ hay GSC/GA4 xác nhận")

    # Trend: one consistent series (same kind AND same source) — first-party
    # when it has ≥ 2 points, otherwise the newest tool's estimates.
    series = []
    for kind in ("first_party", "estimated"):
        pts = [r for r in traffic.get("series", []) if r["kind"] == kind]
        if pts:
            src = pts[-1]["source"]
            series = [(_date(r["measured_at"]), r["value"]) for r in pts if r["source"] == src]
            if len(series) >= 2:
                break

    authority, auth_src = {}, set()
    for m in ("organic_keywords", "dr", "rd", "tf", "cf", "da"):
        mv = view.get(m, {})
        rec = mv.get("current") or mv.get("latest_tool") or mv.get("claimed")
        authority[m] = val(rec)
        if rec:
            auth_src.add("seller" if rec["kind"] == "seller_claimed" else "tool")
    if auth_src == {"seller"}:
        warnings.append("DR/RD/TF/DA chỉ do người bán / đối tác khai")

    name_issues = ph.name_rejects(domain)
    warnings.extend(_vi_reject(r) for r in name_issues)
    titles = [t.get("title") or "" for t in wb.get("titles", [])]
    history_checked = bool(cand.get("enriched_at")) and not wb.get("error") and "cdx_status" in wb
    spam = bool(ph._spam_hits(" ".join(titles))) or any(ph._CJK.search(t) for t in titles)
    if wb.get("error"):
        warnings.append(f"Tra Wayback lỗi ({wb['error']}) — lịch sử chưa được kiểm tra")
    lifecycle, why = _lifecycle(owned=owned, listing_type=intel.get("listing_type"),
                                listing_ends=intel.get("listing_ends"), rdap=rdap,
                                hunter_whois=enrichment.get("whois"), site=site, today=today)
    if lifecycle in ("dropped", "expired") and cur:
        warnings.append("Domain không còn website sống: số traffic là của chủ cũ, không chuyển sang bạn")
    if (rdap or enrichment.get("whois")) and lifecycle in ("dropped", "registered_unknown"):
        warnings.append("RDAP chỉ cho biết trạng thái đăng ký, không chứng minh domain dùng được")

    avail_at = _date(rdap_at) if rdap else (_date(cand.get("enriched_at")) if enrichment.get("whois") else None)
    avail_age = (today - avail_at).days if avail_at else None
    buyable, route, cost = _buy_option(lifecycle, intel, settings, market, today)
    if route == "ended":
        warnings.append("Tin rao bán đã kết thúc — tải lại feed của sàn để biết domain còn bán không")
    if market.get("link_spam"):
        warnings.append("Top referring domains (Semrush) đều là trang trại spam/thống kê tự động: số RD của "
                        "sàn không phản ánh backlink thật nên không được dùng")
    if foot["ns_exposed"]:
        warnings.append(f"Lộ nameserver: {foot['ns_shared']} domain khác dùng cùng bộ NS {foot['nameservers']} "
                        "— dễ bị nhận ra là cùng một mạng site")
    if foot["ids_shared"]:
        warnings.append(f"{foot['ids_shared']} domain khác dùng chung mã GA / GTM / AdSense với site này")
    if market.get("fee") and route == "buy_now":
        warnings.append(f"Chi phí đã cộng phí đăng ký 1 năm ${market['fee']:g} mà sàn tính thêm")
    if route == "register" and (avail_age is None or avail_age > int(settings.get("availability_max_age_days", 3))):
        warnings.append(f"Thông tin 'chưa đăng ký' đã cũ {avail_age} ngày — tra lại RDAP trước khi mua "
                        "(domain có thể đã bị người khác đăng ký)")
    if route == "partner":
        warnings.append("Domain thuộc kho đối tác: bạn chỉ đặt link, không sở hữu domain — đối tác có thể gỡ link "
                        "hoặc đổi site; chỉ số trong kho là đối tác tự khai, chưa kiểm tra lại")
    if route in ("buy_now", "seller_list"):
        warnings.append("Giá do sàn/người bán đưa ra — kiểm tra lại trên trang rao bán trước khi mua")
    pend = [a for a in data["approvals"].get(domain, []) if a["status"] == "pending"]
    if owned:
        readiness = "owned"
    elif any(a["action"] == "purchase" and a["status"] in ("approved", "executed")
             for a in data["approvals"].get(domain, [])):
        readiness = "purchase_approved"
    elif intel.get("user_status") in ("shortlisted", "watching", "rejected"):
        readiness = intel["user_status"]
    else:
        readiness = "needs_review"

    dates = [d for d in (site_at, rdap_at, cand.get("enriched_at"),
                         *(r["measured_at"] for r in data["metrics"].get(domain, []))) if d]
    updated = max(dates)[:10] if dates else None
    sources = sorted({r["source"] for r in data["metrics"].get(domain, [])}
                     | ({"wayback"} if cand.get("enriched_at") else set())
                     | ({"rdap"} if rdap or enrichment.get("whois") else set())
                     | ({"http-check"} if site else set())
                     | ({market["source"]} if market.get("source") else set()))
    tops = data["top_urls"].get(domain, [])[:3]
    geo = data["geo"].get(domain, [])[:3]
    owned_niche = (data["owned"].get(domain) or {}).get("niche")
    return {
        "domain": domain,
        "tld": ph.split_suffix(domain)[1],
        "name_clean": not name_issues,
        "lifecycle": lifecycle,
        "lifecycle_reasons": why,
        "readiness": readiness,
        "user_status": intel.get("user_status") or "none",
        "user_note": intel.get("user_note"),
        "niche": intel.get("niche") or owned_niche,
        "language": intel.get("language") or _language(titles),
        "current_traffic": val(cur),
        "current_traffic_kind": cur["kind"] if cur else None,
        "current_traffic_source": cur["source"] if cur else None,
        "current_traffic_at": cur["measured_at"] if cur else None,
        "verified_traffic": val(traffic.get("verified")),
        "historical_traffic_peak": val(traffic.get("historical_peak")),
        "historical_traffic_at": (traffic.get("historical_peak") or {}).get("measured_at"),
        "claimed_traffic": val(traffic.get("claimed")),
        "traffic_verification": verification,
        "trend_30d": _trend(series, 30),
        "trend_90d": _trend(series, 90),
        "trend_365d": _trend(series, 365),
        **authority,
        "authority_source": "tool" if "tool" in auth_src else ("seller" if auth_src else None),
        "link_spam": market.get("link_spam"),
        "clean_referrers": market.get("clean_referrers"),
        "spam_referrers": ", ".join(market.get("spam_referrers") or []) or None,
        "top_urls": " | ".join(t["url"] for t in tops) or None,
        "top_countries": ", ".join(
            f"{g['country']} {g['share']:g}%" if g.get("share") is not None else g["country"]
            for g in geo) or None,
        "http_status": (site or {}).get("http_status"),
        "site_issues": (site or {}).get("issues"),
        "site_checked_at": site_at[:10] if site_at else None,
        "registered": (rdap or enrichment.get("whois") or {}).get("registered"),
        "reg_created": (rdap or enrichment.get("whois") or {}).get("created"),
        "reg_expires": (rdap or {}).get("expires"),
        "domain_age": market.get("domain_age"),
        "rdap_checked_at": (rdap_at or (cand.get("enriched_at") if enrichment.get("whois") else None) or "")[:10] or None,
        "listing_type": intel.get("listing_type"),
        "marketplace": intel.get("marketplace"),
        "asking_price": intel.get("asking_price"),
        "listing_ends": intel.get("listing_ends"),
        "listing_url": intel.get("listing_url"),
        "listing_bids": market.get("bids"),
        "valuation": market.get("valuation"),
        "partner_group": intel.get("partner_group"),
        "partner_topics": intel.get("partner_topics"),
        "buyable_now": buyable,
        "buy_route": route,
        "buy_cost": cost,
        "availability_age_days": avail_age if lifecycle == "dropped" else None,
        "wayback_months": wb.get("captured_months") if cand.get("enriched_at") else None,
        "first_capture": wb.get("first_capture"),
        "last_capture": wb.get("last_capture"),
        "history_checked": history_checked,
        "history_spam": spam if history_checked else None,
        "history_titles": " | ".join(f"{t.get('date', '')[:4]}: {t.get('title') or '∅'}"
                                     for t in wb.get("titles", [])) or None,
        "hunter_verdict": cand.get("verdict"),
        "hunter_score": cand.get("score"),
        "sources": ", ".join(sources) or None,
        "data_updated_at": updated,
        "data_age_days": (today - _date(updated)).days if updated else None,
        "pending_approvals": len(pend),
        "has_workspace": domain in data["workspaces"],
        **foot,
        "warnings": warnings,
    }


def profiles(conn, domains: Optional[list[str]] = None) -> list[dict]:
    data = _load(conn)
    data["footprint"] = _footprint_index(data)
    settings = get_settings(conn)
    window = int(settings["current_window_days"])
    today = _today()
    universe = domains if domains is not None else sorted(
        set(data["intel"]) | set(data["owned"]) | set(data["cands"]) | set(data["metrics"])
        | {d for d, _ in data["checks"]})
    return [build_profile(d, data, window=window, today=today, settings=settings) for d in universe]


# ---------------------------------------------------------------------------
# Filters
# ---------------------------------------------------------------------------

_EXPR = re.compile(r"^\s*(!?)([a-z0-9_]+)\s*(>=|<=|!=|>|<|=|~|\?)\s*(.*?)\s*$")


def parse_expr(expr: str) -> dict:
    """
    ``field>=100`` · ``field<5`` · ``field=a,b`` (any of) · ``field!=x`` ·
    ``field~text`` (contains) · ``field?`` (has a value) · ``!field?`` (empty).
    """
    m = _EXPR.match(expr or "")
    if not m:
        raise ValueError(f"cannot read filter {expr!r}; e.g. current_traffic>=100")
    neg, field, op, raw = m.groups()
    if field not in FIELDS:
        raise ValueError(f"unknown field {field!r}; run `fields` for the list")
    ftype = FIELDS[field][0]
    if op == "?":
        return {"field": field, "op": "missing" if neg else "exists"}
    if neg:
        raise ValueError("'!' is only valid with '?'")
    if op in (">=", "<=", ">", "<"):
        if ftype == "number":
            value = _num(raw)
        elif ftype == "date":
            value = _date(raw)
            value = value.isoformat() if value else None
        else:
            value = None
        if value is None:
            raise ValueError(f"{field}: {raw!r} is not a valid {ftype}")
        return {"field": field, "op": op, "value": value}
    if ftype == "bool":
        if raw.lower() not in ("true", "false", "1", "0", "yes", "no", "có", "không"):
            raise ValueError(f"{field}: use true or false")
        value = raw.lower() in ("true", "1", "yes", "có")
        return {"field": field, "op": "=" if op != "!=" else "!=", "value": value}
    values = [v.strip().lower() for v in raw.split(",") if v.strip()]
    if not values:
        raise ValueError(f"{field}: empty value")
    if ftype == "number" and op in ("=", "!="):
        nums = [_num(v) for v in values]
        if None in nums:
            raise ValueError(f"{field}: {raw!r} is not a number")
        return {"field": field, "op": "in" if op == "=" else "not_in", "value": nums}
    return {"field": field, "op": {"=": "in", "!=": "not_in", "~": "contains"}[op], "value": values}


def _match(profile: dict, cond: dict) -> bool:
    value = profile.get(cond["field"])
    op = cond["op"]
    if op == "exists":
        return value not in (None, "", [])
    if op == "missing":
        return value in (None, "", [])
    if value is None:
        return False  # unknown never passes a numeric/text condition
    if op in (">=", "<=", ">", "<"):
        if isinstance(cond["value"], str):
            value = str(value)[:10]
        return {">=": value >= cond["value"], "<=": value <= cond["value"],
                ">": value > cond["value"], "<": value < cond["value"]}[op]
    if isinstance(value, bool):
        return (value == cond["value"]) if op == "=" else (value != cond["value"])
    if isinstance(value, (int, float)):
        hit = float(value) in cond["value"]
    else:
        text = str(value).lower()
        hit = (any(v in text for v in cond["value"]) if op == "contains"
               else text in cond["value"])
    return not hit if op == "not_in" else hit


def apply_filters(rows: list[dict], exprs: list[str], sort: Optional[str] = None) -> list[dict]:
    conds = [parse_expr(e) for e in exprs if e and e.strip()]
    out = [r for r in rows if all(_match(r, c) for c in conds)]
    if sort:
        sort = sort.strip()
        desc = sort.startswith("-") or sort.lower().endswith(":desc")
        key = re.sub(r":(asc|desc)$", "", sort.lstrip("-+"), flags=re.I)
        if key not in FIELDS:
            raise ValueError(f"unknown sort field {key!r}")
        present = [r for r in out if r.get(key) is not None]
        absent = [r for r in out if r.get(key) is None]
        present.sort(key=lambda r: (r[key] if not isinstance(r[key], str) else r[key].lower()), reverse=desc)
        out = present + absent  # unknown values always last
    return out


def get_preset(conn, name: str) -> dict:
    row = conn.execute("SELECT * FROM filter_presets WHERE name = ?", (name,)).fetchone()
    if not row:
        raise ValueError(f"no preset named {name!r}")
    spec = json.loads(row["spec"])
    return {"name": row["name"], "description": row["description"], "builtin": bool(row["builtin"]),
            "where": spec.get("where", []), "sort": spec.get("sort"), "columns": spec.get("columns")}


def list_presets(conn) -> list[dict]:
    return [get_preset(conn, r["name"]) for r in
            conn.execute("SELECT name FROM filter_presets ORDER BY builtin DESC, name")]


def save_preset(conn, name: str, where: list[str], *, sort: Optional[str] = None,
                columns: Optional[list[str]] = None, description: Optional[str] = None) -> dict:
    if not re.fullmatch(r"[\w.\- ]{1,60}", name or ""):
        raise ValueError("preset name: 1–60 letters, digits, space, - _ .")
    for e in where:
        parse_expr(e)
    if sort:
        apply_filters([], [], sort)
    for c in columns or []:
        if c not in FIELDS:
            raise ValueError(f"unknown column {c!r}")
    conn.execute("INSERT OR REPLACE INTO filter_presets (name, description, spec, builtin, updated_at) "
                 "VALUES (?, ?, ?, 0, ?)",
                 (name, description, json.dumps({"where": where, "sort": sort, "columns": columns}), _now()))
    audit(conn, "preset_save", name, {"where": where, "sort": sort})
    conn.commit()
    return get_preset(conn, name)


def delete_preset(conn, name: str) -> dict:
    get_preset(conn, name)
    conn.execute("DELETE FROM filter_presets WHERE name = ?", (name,))
    audit(conn, "preset_delete", name)
    conn.commit()
    return {"deleted": name}


def find(conn, *, preset: Optional[str] = None, where: Optional[list[str]] = None,
         sort: Optional[str] = None, limit: int = 50, offset: int = 0) -> dict:
    exprs = list(where or [])
    if preset:
        p = get_preset(conn, preset)
        exprs = p["where"] + exprs
        sort = sort or p["sort"]
    rows = profiles(conn)
    matched = apply_filters(rows, exprs, sort)
    counts: dict = defaultdict(int)
    for r in matched:
        counts[r["lifecycle"]] += 1
    return {"filters": exprs, "sort": sort, "total": len(rows), "matched": len(matched),
            "by_lifecycle": dict(counts), "offset": offset,
            "domains": matched[offset:offset + limit]}


def show(conn, domain: str) -> dict:
    domain = pm.clean_domain(domain)
    prof = profiles(conn, [domain])[0]
    prof["metrics"] = [dict(r) for r in conn.execute(
        "SELECT metric, value, kind, source, measured_at FROM intel_metrics WHERE domain = ? "
        "ORDER BY metric, measured_at", (domain,))]
    prof["checks"] = [{"kind": r["kind"], "checked_at": r["checked_at"], "data": json.loads(r["data"])}
                      for r in conn.execute("SELECT kind, checked_at, data FROM intel_checks WHERE domain = ? "
                                            "ORDER BY checked_at DESC LIMIT 6", (domain,))]
    prof["top_url_rows"] = [dict(r) for r in conn.execute(
        "SELECT url, traffic, keyword, position, source, measured_at FROM intel_top_urls WHERE domain = ? "
        "ORDER BY measured_at DESC, traffic DESC LIMIT 20", (domain,))]
    prof["geo_rows"] = [dict(r) for r in conn.execute(
        "SELECT country, share, traffic, source, measured_at FROM intel_geo WHERE domain = ? "
        "ORDER BY measured_at DESC, share DESC LIMIT 20", (domain,))]
    prof["approvals"] = list_approvals(conn, domain=domain)
    prof["workspace"] = workspace_info(conn, domain)
    return prof


def record(conn, domain: str, *, metric: str, value, kind: str, source: str,
           measured_at: Optional[str] = None) -> dict:
    added = add_metric(conn, domain, metric, value, kind=kind, source=source, measured_at=measured_at)
    audit(conn, "record_metric", pm.clean_domain(domain),
          {"metric": metric, "value": value, "kind": kind, "source": source})
    conn.commit()
    return {"domain": pm.clean_domain(domain), "metric": metric, "added": added}


# ---------------------------------------------------------------------------
# Workspaces (one independent folder per owned domain)
# ---------------------------------------------------------------------------

def workspace_root(conn) -> str:
    db_file = conn.execute("PRAGMA database_list").fetchone()["file"] or os.getcwd()
    return os.path.join(os.path.dirname(os.path.abspath(db_file)), "workspaces")


def create_workspace(conn, domain: str) -> dict:
    domain = pm.clean_domain(domain)  # safe as a folder name: [a-z0-9.-] only, no ".."
    if not conn.execute("SELECT 1 FROM domains WHERE domain = ?", (domain,)).fetchone():
        raise ValueError(f"{domain}: workspaces are only for domains you own (pbn_manager add / hunter promote)")
    path = os.path.join(workspace_root(conn), domain)
    for sub in ("drafts", "approved", "published", "recovered", "templates"):
        os.makedirs(os.path.join(path, sub), exist_ok=True)
    meta = os.path.join(path, "workspace.json")
    if not os.path.exists(meta):
        with open(meta, "w", encoding="utf-8") as fh:
            json.dump({"domain": domain, "created_at": _now(), "template": None,
                       "deployment": "not_approved", "publish_schedule": None,
                       "content_recovery": "not_approved"}, fh, indent=2, ensure_ascii=False)
    notes = os.path.join(path, "notes.md")
    if not os.path.exists(notes):
        with open(notes, "w", encoding="utf-8") as fh:
            fh.write(f"# {domain}\n\nGhi chú riêng cho domain này.\n")
    conn.execute("INSERT OR IGNORE INTO workspaces (domain, path, created_at) VALUES (?, ?, ?)",
                 (domain, path, _now()))
    conn.commit()
    return {"domain": domain, "path": path}


def _workspace_update(conn, domain: str, **changes) -> dict:
    info = workspace_info(conn, domain)
    if not info:
        raise ValueError(f"{domain}: no workspace yet (approve a create_workspace request first)")
    meta = os.path.join(info["path"], "workspace.json")
    with open(meta, encoding="utf-8") as fh:
        data = json.load(fh)
    data.update(changes)
    data["updated_at"] = _now()
    with open(meta, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False)
    return data


def workspace_info(conn, domain: str) -> Optional[dict]:
    row = conn.execute("SELECT * FROM workspaces WHERE domain = ?", (domain,)).fetchone()
    if not row:
        return None
    info = dict(row)
    meta = os.path.join(row["path"], "workspace.json")
    if os.path.exists(meta):
        with open(meta, encoding="utf-8") as fh:
            info["meta"] = json.load(fh)
        info["files"] = {sub: sorted(os.listdir(os.path.join(row["path"], sub)))
                         for sub in ("drafts", "approved", "published", "recovered")
                         if os.path.isdir(os.path.join(row["path"], sub))}
    else:
        info["missing"] = True
    return info


# ---------------------------------------------------------------------------
# Approval queue
# ---------------------------------------------------------------------------

def propose(conn, domain: str, action: str, payload: Optional[dict] = None,
            requested_by: str = "user") -> dict:
    if action not in APPROVAL_ACTIONS:
        raise ValueError(f"unknown action {action!r}; known: {', '.join(APPROVAL_ACTIONS)}")
    domain = ensure_domain(conn, domain)
    dup = conn.execute("SELECT id FROM approvals WHERE domain = ? AND action = ? AND status = 'pending'",
                       (domain, action)).fetchone()
    if dup:
        return {"id": dup["id"], "domain": domain, "action": action, "duplicate": True}
    cur = conn.execute("INSERT INTO approvals (domain, action, payload, requested_by, requested_at) "
                       "VALUES (?, ?, ?, ?, ?)",
                       (domain, action, json.dumps(payload or {}, ensure_ascii=False), requested_by, _now()))
    audit(conn, "propose", domain, {"action": action, "id": cur.lastrowid}, actor=requested_by)
    return {"id": cur.lastrowid, "domain": domain, "action": action}


def list_approvals(conn, *, status: Optional[str] = None, domain: Optional[str] = None,
                   limit: int = 500) -> list[dict]:
    sql, args = "SELECT * FROM approvals WHERE 1=1", []
    if status:
        sql += " AND status = ?"
        args.append(status)
    if domain:
        sql += " AND domain = ?"
        args.append(domain)
    sql += " ORDER BY id DESC LIMIT ?"
    args.append(limit)
    out = []
    for r in conn.execute(sql, args):
        item = dict(r)
        item["payload"] = json.loads(item["payload"] or "{}")
        item["result"] = json.loads(item["result"]) if item["result"] else None
        label, auto = APPROVAL_ACTIONS.get(item["action"], (item["action"], False))
        item["action_label"] = label
        item["auto_executable"] = auto
        out.append(item)
    return out


def _execute_one(conn, item: dict, progress=None) -> dict:
    action, domain, payload = item["action"], item["domain"], item["payload"]
    if action == "collect_data":
        return collect(conn, [domain], progress=progress)
    if action == "create_workspace":
        return create_workspace(conn, domain)
    if action == "select_template":
        if not payload.get("template"):
            raise ValueError("payload.template is empty")
        return _workspace_update(conn, domain, template=payload["template"])
    if action == "publish_schedule":
        if not payload.get("schedule"):
            raise ValueError("payload.schedule is empty")
        return _workspace_update(conn, domain, publish_schedule=payload["schedule"])
    raise ValueError(f"{action} is done by you; mark it with `approvals done` afterwards")


# ---------------------------------------------------------------------------
# Bulk: preview → confirm
# ---------------------------------------------------------------------------

def _digest(action: str, targets: list, params: dict) -> str:
    blob = json.dumps([action, sorted(map(str, targets)), params], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def _bulk_changes(conn, action: str, targets: list, params: dict) -> tuple[list, list]:
    """Return (changes, problems) without writing anything."""
    changes, problems = [], []
    if action in BULK_ACTIONS:
        if action == "propose" and params.get("action") not in APPROVAL_ACTIONS:
            raise ValueError(f"propose needs --action, one of {', '.join(APPROVAL_ACTIONS)}")
        if action in ("set_niche", "set_language", "set_note") and not str(params.get("value") or "").strip():
            raise ValueError(f"{action} needs --value")
        owned = {r["domain"] for r in conn.execute("SELECT domain FROM domains")}
        for t in targets:
            try:
                d = pm.clean_domain(t)
            except ValueError as exc:
                problems.append({"target": t, "reason": str(exc)})
                continue
            if action == "propose" and params["action"] in ("create_workspace", "deploy_site",
                                                           "select_template", "publish_schedule",
                                                           "publish_article", "recover_content") \
                    and d not in owned:
                problems.append({"target": d, "reason": "chỉ áp dụng cho domain đã sở hữu"})
                continue
            row = conn.execute("SELECT user_status, niche, language, user_note FROM intel_domains "
                               "WHERE domain = ?", (d,)).fetchone()
            before = dict(row) if row else {}
            after = {"shortlist": {"user_status": "shortlisted"}, "watch": {"user_status": "watching"},
                     "reject": {"user_status": "rejected"}, "clear": {"user_status": "none"},
                     "set_niche": {"niche": params.get("value")},
                     "set_language": {"language": params.get("value")},
                     "set_note": {"user_note": params.get("value")},
                     "propose": {"approval": params.get("action")}}[action]
            changes.append({"target": d, "before": {k: before.get(k) for k in after if k in before},
                            "after": after})
        if action == "propose" and params["action"] == "purchase" and changes:
            # Show the buyer what the data does NOT prove before they approve.
            profs = {p["domain"]: p for p in profiles(conn, [c["target"] for c in changes])}
            for c in changes:
                prof = profs[c["target"]]
                c["lifecycle"] = prof["lifecycle"]
                c["traffic_verification"] = prof["traffic_verification"]
                c["warnings"] = prof["warnings"]
        return changes, problems
    if action in APPROVAL_BULK:
        wanted = {"approve": ("pending",), "reject_request": ("pending",),
                  "execute": ("approved", "failed"), "mark_done": ("approved", "failed")}[action]
        for t in targets:
            try:
                row = conn.execute("SELECT * FROM approvals WHERE id = ?", (int(t),)).fetchone()
            except (TypeError, ValueError):
                row = None
            if not row:
                problems.append({"target": t, "reason": "không có yêu cầu này"})
                continue
            if row["status"] not in wanted:
                problems.append({"target": t, "reason": f"trạng thái hiện tại là {row['status']}"})
                continue
            label, auto = APPROVAL_ACTIONS.get(row["action"], (row["action"], False))
            if action == "execute" and not auto:
                problems.append({"target": t, "reason": f"'{label}' phải làm tay rồi đánh dấu đã làm"})
                continue
            new = {"approve": "approved", "reject_request": "rejected", "execute": "executed",
                   "mark_done": "executed"}[action]
            changes.append({"target": int(t), "domain": row["domain"], "action": row["action"],
                            "action_label": label, "payload": json.loads(row["payload"] or "{}"),
                            "before": {"status": row["status"]}, "after": {"status": new}})
        return changes, problems
    raise ValueError(f"unknown bulk action {action!r}")


def bulk_preview(conn, action: str, targets: list, params: Optional[dict] = None) -> dict:
    params = {k: v for k, v in (params or {}).items() if v not in (None, "")}
    targets = list(dict.fromkeys(str(t).strip() for t in targets if str(t).strip()))
    if not targets:
        raise ValueError("no domains or requests selected")
    changes, problems = _bulk_changes(conn, action, targets, params)
    result = {"action": action, "label": BULK_ACTIONS.get(action) or APPROVAL_BULK.get(action),
              "params": params, "count": len(changes), "changes": changes, "problems": problems}
    if changes:
        token = secrets.token_hex(12)  # hex: never starts with "-" (CLI-safe)
        ttl = int(get_settings(conn)["preview_ttl_minutes"])
        now = datetime.now(timezone.utc)
        valid = [c["target"] for c in changes]
        conn.execute("INSERT INTO bulk_previews (token, action, targets, params, digest, created_at, expires_at) "
                     "VALUES (?, ?, ?, ?, ?, ?, ?)",
                     (token, action, json.dumps(valid), json.dumps(params, ensure_ascii=False),
                      _digest(action, valid, params), _now(),
                      (now + timedelta(minutes=ttl)).strftime("%Y-%m-%dT%H:%M:%SZ")))
        conn.commit()
        result["token"] = token
        result["expires_in_minutes"] = ttl
        result["confirm_with"] = f"python scripts/domain_intel.py confirm {token}"
    return result


def bulk_confirm(conn, token: str, *, actor: str = "user", progress=None) -> dict:
    row = conn.execute("SELECT * FROM bulk_previews WHERE token = ?", (token,)).fetchone()
    if not row:
        raise ValueError("unknown confirmation token")
    if row["used_at"]:
        raise ValueError("this preview was already confirmed")
    if row["expires_at"] < _now():
        raise ValueError("preview expired; run the preview again")
    action, targets, params = row["action"], json.loads(row["targets"]), json.loads(row["params"])
    if _digest(action, targets, params) != row["digest"]:
        raise ValueError("preview was modified; run it again")
    # Re-check against the current state: anything that changed since the
    # preview is reported, not silently applied.
    changes, problems = _bulk_changes(conn, action, targets, params)
    conn.execute("UPDATE bulk_previews SET used_at = ? WHERE token = ?", (_now(), token))
    done, failed = [], list(problems)
    for ch in changes:
        t = ch["target"]
        try:
            if action in ("shortlist", "watch", "reject", "clear", "set_niche", "set_language", "set_note"):
                ensure_domain(conn, t)
                col, value = next(iter(ch["after"].items()))
                conn.execute(f"UPDATE intel_domains SET {col} = ?, updated_at = ? WHERE domain = ?",
                             (value, _now(), t))
                done.append({"target": t, **ch["after"]})
            elif action == "propose":
                payload = params.get("payload") or {}
                done.append(propose(conn, t, params["action"], payload, requested_by=actor))
            elif action in ("approve", "reject_request"):
                conn.execute("UPDATE approvals SET status = ?, decided_at = ?, decision_note = ? WHERE id = ?",
                             (ch["after"]["status"], _now(), params.get("note"), t))
                done.append({"target": t, "status": ch["after"]["status"]})
            elif action == "mark_done":
                conn.execute("UPDATE approvals SET status = 'executed', executed_at = ?, result = ? WHERE id = ?",
                             (_now(), json.dumps({"manual": True, "note": params.get("note")},
                                                 ensure_ascii=False), t))
                done.append({"target": t, "status": "executed"})
            elif action == "execute":
                item = list_approvals(conn, domain=ch["domain"])
                item = next(i for i in item if i["id"] == t)
                try:
                    res = _execute_one(conn, item, progress=progress)
                    conn.execute("UPDATE approvals SET status = 'executed', executed_at = ?, result = ? "
                                 "WHERE id = ?", (_now(), json.dumps(res, ensure_ascii=False)[:20000], t))
                    done.append({"target": t, "status": "executed"})
                except Exception as exc:  # recorded on the request, the batch continues
                    conn.execute("UPDATE approvals SET status = 'failed', result = ? WHERE id = ?",
                                 (json.dumps({"error": str(exc)[:500]}, ensure_ascii=False), t))
                    failed.append({"target": t, "reason": str(exc)[:300]})
            audit(conn, f"bulk:{action}", str(t), {"params": params}, actor=actor)
            conn.commit()
        except Exception as exc:
            conn.rollback()
            failed.append({"target": t, "reason": str(exc)[:300]})
    conn.commit()
    return {"action": action, "done": len(done), "results": done[:500], "failed": failed}


def resolve_targets(conn, *, domains: Optional[str] = None, preset: Optional[str] = None,
                    where: Optional[list[str]] = None, limit: Optional[int] = None) -> list[str]:
    if domains:
        return [d.strip() for d in re.split(r"[,\s]+", domains) if d.strip()]
    if preset or where:
        rows = find(conn, preset=preset, where=where, limit=limit or 100000)["domains"]
        return [r["domain"] for r in rows]
    raise ValueError("choose targets with --domains, --preset or --where")


def ns_check(conn, domains: list[str], *, max_age_days: int = 30, pause: float = 0.3,
             progress=None) -> dict:
    """RDAP-only lookup (registration + nameservers) — much faster than a full collect."""
    fresh = {r["domain"] for r in conn.execute(
        "SELECT domain FROM intel_checks WHERE kind = 'rdap' AND checked_at >= ?",
        ((datetime.now(timezone.utc) - timedelta(days=max_age_days)).strftime("%Y-%m-%dT%H:%M:%SZ"),))}
    todo = [d for d in dict.fromkeys(domains) if d not in fresh]
    done, failed = 0, []
    for i, domain in enumerate(todo, 1):
        domain = ensure_domain(conn, domain)
        rdap = pm.rdap_lookup(domain)
        if rdap is None:
            failed.append(domain)
        else:
            conn.execute("INSERT INTO intel_checks (domain, kind, checked_at, data) VALUES (?, 'rdap', ?, ?)",
                         (domain, _now(), json.dumps(rdap)))
            conn.commit()  # resumable: a re-run skips what is already fresh
            done += 1
        if progress:
            progress(f"[{i}/{len(todo)}] {domain}")
        if pause:
            time.sleep(pause)
    audit(conn, "ns_check", None, {"checked": done, "failed": len(failed)}, actor="system")
    conn.commit()
    return {"checked": done, "skipped_fresh": len(domains) - len(todo), "failed": failed[:100],
            "failed_count": len(failed)}


def footprint_clusters(rows: list[dict], *, min_size: int = 2, limit: int = 50) -> dict:
    """Group profiles by shared nameserver set (only private / Cloudflare sets are informative)."""
    groups = defaultdict(list)
    for r in rows:
        if r.get("nameservers") and r.get("ns_type") in ("private", "cloudflare"):
            groups[(r["nameservers"], r["ns_type"], r["ns_provider"])].append(r["domain"])
    clusters = [{"nameservers": ns, "type": t, "provider": prov, "count": len(ds), "domains": sorted(ds)[:30]}
                for (ns, t, prov), ds in groups.items() if len(ds) >= min_size]
    clusters.sort(key=lambda c: -c["count"])
    checked = [r for r in rows if r.get("nameservers")]
    exposed = [r for r in rows if r.get("ns_exposed")]
    by_type = defaultdict(int)
    for r in checked:
        by_type[r["ns_type"]] += 1
    return {"domains": len(rows), "with_nameservers": len(checked), "ns_exposed": len(exposed),
            "by_ns_type": dict(by_type),
            "by_risk": {k: sum(1 for r in rows if r.get("footprint_risk") == k)
                        for k in ("cao", "trung bình", "thấp")},
            "clusters": clusters[:limit], "cluster_count": len(clusters)}


def overview(conn) -> dict:
    rows = profiles(conn)
    by = lambda key: dict(sorted(  # noqa: E731
        defaultdict(int, {k: sum(1 for r in rows if r[key] == k) for k in {r[key] for r in rows}}).items()))
    return {
        "total": len(rows),
        "by_lifecycle": by("lifecycle"),
        "by_traffic_verification": by("traffic_verification"),
        "by_readiness": by("readiness"),
        "with_current_traffic": sum(1 for r in rows if r["current_traffic"]),
        "with_verified_traffic": sum(1 for r in rows if r["verified_traffic"]),
        "pending_approvals": conn.execute("SELECT COUNT(*) FROM approvals WHERE status = 'pending'").fetchone()[0],
        "approved_waiting": conn.execute("SELECT COUNT(*) FROM approvals WHERE status = 'approved'").fetchone()[0],
        "workspaces": conn.execute("SELECT COUNT(*) FROM workspaces").fetchone()[0],
        "settings": get_settings(conn),
    }


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def _targets_args(p):
    p.add_argument("--domains", help="comma/space separated domains")
    p.add_argument("--preset")
    p.add_argument("--where", action="append", default=[])
    p.add_argument("--limit", type=int)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Domain Intelligence — central domain database")
    p.add_argument("--db", default=os.environ.get("CLAUDE_SEO_PBN_DB", pm.DEFAULT_DB))
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("sync", help="pull hunter/portfolio data into Domain Intelligence")
    sub.add_parser("overview")

    s = sub.add_parser("ns-check", help="RDAP lookup (nameservers, registration) for many domains")
    _targets_args(s)
    s.add_argument("--max-age-days", type=int, default=30, help="skip domains looked up more recently")
    s.add_argument("--pause", type=float, default=0.3, help="seconds between lookups")

    s = sub.add_parser("footprint", help="clusters of domains sharing a nameserver set")
    s.add_argument("--preset")
    s.add_argument("--where", action="append", default=[])
    s.add_argument("--min-size", type=int, default=2)
    s.add_argument("--limit", type=int, default=50)
    sub.add_parser("fields")

    s = sub.add_parser("find")
    s.add_argument("--preset")
    s.add_argument("--where", action="append", default=[])
    s.add_argument("--sort")
    s.add_argument("--limit", type=int, default=50)
    s.add_argument("--offset", type=int, default=0)

    s = sub.add_parser("show")
    s.add_argument("domain")

    s = sub.add_parser("import-metrics")
    s.add_argument("file")
    s.add_argument("--source", required=True)
    s.add_argument("--kind", required=True, choices=KINDS)
    s.add_argument("--measured-at")
    s = sub.add_parser("import-listings")
    s.add_argument("file")
    s.add_argument("--marketplace", required=True)
    s.add_argument("--type", default="auction", choices=("auction", "buy_now", "backorder", "seller_list"))
    for name in ("import-top-urls", "import-geo"):
        s = sub.add_parser(name)
        s.add_argument("file")
        s.add_argument("--source", required=True)
        s.add_argument("--measured-at")

    s = sub.add_parser("record")
    s.add_argument("domain")
    s.add_argument("--metric", required=True, choices=METRICS)
    s.add_argument("--value", required=True)
    s.add_argument("--kind", required=True, choices=KINDS)
    s.add_argument("--source", required=True)
    s.add_argument("--measured-at")

    s = sub.add_parser("preset")
    psub = s.add_subparsers(dest="preset_cmd", required=True)
    psub.add_parser("list")
    ps = psub.add_parser("save")
    ps.add_argument("name")
    ps.add_argument("--where", action="append", default=[])
    ps.add_argument("--sort")
    ps.add_argument("--columns")
    ps.add_argument("--description")
    ps = psub.add_parser("delete")
    ps.add_argument("name")

    s = sub.add_parser("settings")
    s.add_argument("--set", action="append", default=[], metavar="KEY=VALUE")

    s = sub.add_parser("bulk", help="preview a bulk action (returns a confirm token)")
    s.add_argument("bulk_action", choices=list(BULK_ACTIONS))
    _targets_args(s)
    s.add_argument("--value")
    s.add_argument("--action", dest="approval_action", choices=list(APPROVAL_ACTIONS))
    s.add_argument("--payload", help="JSON for the approval request, e.g. '{\"template\":\"news\"}'")

    s = sub.add_parser("confirm", help="execute a previewed bulk action")
    s.add_argument("token")

    s = sub.add_parser("approvals")
    asub = s.add_subparsers(dest="approvals_cmd", required=True)
    a = asub.add_parser("list")
    a.add_argument("--status", choices=("pending", "approved", "rejected", "executed", "failed"))
    a.add_argument("--domain")
    a = asub.add_parser("decide")
    a.add_argument("ids", nargs="+")
    g = a.add_mutually_exclusive_group(required=True)
    g.add_argument("--approve", action="store_true")
    g.add_argument("--reject", action="store_true")
    a.add_argument("--note")
    a = asub.add_parser("execute")
    a.add_argument("ids", nargs="+")
    a = asub.add_parser("done")
    a.add_argument("ids", nargs="+")
    a.add_argument("--note")

    s = sub.add_parser("partner", help="mark an import source (sheet tab) as a partner's inventory")
    prs = s.add_subparsers(dest="partner_cmd", required=True)
    pa = prs.add_parser("add")
    pa.add_argument("source", help="import source name, e.g. the sheet tab 'Kho PBN'")
    pa.add_argument("--label", help="how to show it, e.g. 'Đối tác A'")
    pa = prs.add_parser("remove")
    pa.add_argument("source")
    prs.add_parser("list")

    s = sub.add_parser("workspace")
    wsub = s.add_subparsers(dest="ws_cmd", required=True)
    wsub.add_parser("list")
    w = wsub.add_parser("show")
    w.add_argument("domain")
    return p


def _log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def dispatch(args, conn):
    cmd = args.cmd
    if cmd == "sync":
        return sync(conn)
    if cmd == "overview":
        return overview(conn)
    if cmd == "ns-check":
        targets = resolve_targets(conn, domains=args.domains, preset=args.preset, where=args.where,
                                  limit=args.limit)
        return ns_check(conn, targets, max_age_days=args.max_age_days, pause=args.pause, progress=_log)
    if cmd == "footprint":
        rows = profiles(conn)
        if args.preset or args.where:
            spec = get_preset(conn, args.preset) if args.preset else {"where": []}
            rows = apply_filters(rows, list(spec["where"]) + list(args.where))
        return footprint_clusters(rows, min_size=args.min_size, limit=args.limit)
    if cmd == "fields":
        return {"fields": [{"name": k, "type": t, "label": lbl, "group": g} for k, (t, lbl, g) in FIELDS.items()],
                "lifecycles": LIFECYCLES, "traffic_verification": VERIFICATION, "readiness": READINESS,
                "operators": [">=", "<=", ">", "<", "=a,b", "!=", "~text", "?", "!field?"]}
    if cmd == "find":
        return find(conn, preset=args.preset, where=args.where, sort=args.sort,
                    limit=args.limit, offset=args.offset)
    if cmd == "show":
        return show(conn, args.domain)
    if cmd == "import-metrics":
        return import_metrics(conn, args.file, source=args.source, kind=args.kind, measured_at=args.measured_at)
    if cmd == "import-listings":
        return import_listings(conn, args.file, marketplace=args.marketplace, listing_type=args.type)
    if cmd == "import-top-urls":
        return import_top_urls(conn, args.file, source=args.source, measured_at=args.measured_at)
    if cmd == "import-geo":
        return import_geo(conn, args.file, source=args.source, measured_at=args.measured_at)
    if cmd == "record":
        return record(conn, args.domain, metric=args.metric, value=args.value, kind=args.kind,
                      source=args.source, measured_at=args.measured_at)
    if cmd == "preset":
        if args.preset_cmd == "list":
            return {"presets": list_presets(conn)}
        if args.preset_cmd == "save":
            cols = [c.strip() for c in args.columns.split(",")] if args.columns else None
            return save_preset(conn, args.name, args.where, sort=args.sort, columns=cols,
                               description=args.description)
        return delete_preset(conn, args.name)
    if cmd == "settings":
        for item in args.set:
            key, _, value = item.partition("=")
            set_setting(conn, key.strip(), value.strip())
        return get_settings(conn)
    if cmd == "bulk":
        targets = resolve_targets(conn, domains=args.domains, preset=args.preset, where=args.where,
                                  limit=args.limit)
        params = {"value": args.value, "action": args.approval_action,
                  "payload": json.loads(args.payload) if args.payload else None}
        return bulk_preview(conn, args.bulk_action, targets, params)
    if cmd == "confirm":
        return bulk_confirm(conn, args.token, progress=_log)
    if cmd == "approvals":
        sc = args.approvals_cmd
        if sc == "list":
            return {"approvals": list_approvals(conn, status=args.status,
                                                domain=pm.clean_domain(args.domain) if args.domain else None)}
        action = {"decide": "approve" if getattr(args, "approve", False) else "reject_request",
                  "execute": "execute", "done": "mark_done"}[sc]
        return bulk_preview(conn, action, args.ids, {"note": getattr(args, "note", None)})
    if cmd == "partner":
        if args.partner_cmd == "add":
            return add_partner(conn, args.source, args.label)
        if args.partner_cmd == "remove":
            return remove_partner(conn, args.source)
        return {"partners": [dict(r) for r in conn.execute("SELECT * FROM intel_partners ORDER BY source")]}
    if cmd == "workspace":
        if args.ws_cmd == "list":
            return {"workspaces": [workspace_info(conn, r["domain"]) for r in
                                   conn.execute("SELECT domain FROM workspaces ORDER BY domain")]}
        return workspace_info(conn, pm.clean_domain(args.domain)) or {"workspace": None}
    raise ValueError(f"unknown command {cmd}")


def main(argv: Optional[list[str]] = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    args = build_parser().parse_args(argv)
    conn = connect(args.db)
    try:
        out = dispatch(args, conn)
    except (ValueError, OSError, json.JSONDecodeError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    finally:
        conn.close()
    print(json.dumps(out, indent=2, ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())
