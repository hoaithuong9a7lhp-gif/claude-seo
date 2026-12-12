/**
 * SEO Control Center on Cloudflare Workers + D1.
 *
 * Same JSON API as scripts/seo_dashboard.py, so the same Vietnamese UI
 * (scripts/seo_dashboard.html) runs unchanged. Profiles are computed on
 * the user's machine and pushed by scripts/cf_sync.py; this Worker stores
 * the user's decisions (shortlist, notes, approvals, presets, settings)
 * and never buys, deploys or publishes anything.
 *
 * Access control: every request must carry a valid Cloudflare Access JWT
 * (Cf-Access-Jwt-Assertion) for ACCESS_AUD issued by ACCESS_TEAM_DOMAIN.
 * Without that configuration the Worker refuses everything (fail closed).
 */
import PAGE from "../../scripts/seo_dashboard.html";
import { verifyAccess } from "./auth.js";

const PAGE_MAX = 500;
const TOKEN_TTL_MIN_DEFAULT = 30;
const USER_FIELDS = new Set(["user_status", "niche", "language", "user_note"]);
const DOMAIN_ACTIONS = {
  shortlist: { user_status: "shortlisted" }, watch: { user_status: "watching" },
  reject: { user_status: "rejected" }, clear: { user_status: "none" },
};

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------- helpers

const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const SEC_HEADERS = {
  "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", ...SEC_HEADERS } });
class UserError extends Error {}

async function getMeta(env) {
  let row;
  try { row = await env.DB.prepare("SELECT value FROM meta WHERE key = 'meta'").first(); } catch { row = null; }
  if (!row) throw new UserError("Chưa có dữ liệu trên Cloudflare. Trên máy, chạy: python scripts/cf_sync.py init");
  const meta = JSON.parse(row.value);
  meta.fieldMap = Object.fromEntries(meta.fields.map((f) => [f.name, f]));
  return meta;
}

async function getSettings(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM intel_settings").all();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

function toNum(v) {
  if (v === null || v === undefined) return null;
  let t = String(v).replace(/[,\s$€£%]/g, "");
  let mult = 1;
  if (/[km]$/i.test(t)) { mult = /k$/i.test(t) ? 1000 : 1e6; t = t.slice(0, -1); }
  const n = Number(t);
  return t !== "" && Number.isFinite(n) ? n * mult : null;
}
function toDate(v) {
  const t = String(v || "").trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t) || /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// ---------------------------------------------------------------- filters → SQL

const EXPR = /^\s*(!?)([a-z0-9_]+)\s*(>=|<=|!=|>|<|=|~|\?)\s*(.*?)\s*$/;

function parseExpr(expr, meta) {
  const m = EXPR.exec(expr || "");
  if (!m) throw new UserError(`Không đọc được điều kiện "${expr}" (ví dụ: current_traffic>=100)`);
  const [, neg, field, op, raw] = m;
  const f = meta.fieldMap[field];
  if (!f) throw new UserError(`Không có trường "${field}"`);
  if (op === "?") return { field, op: neg ? "missing" : "exists" };
  if (neg) throw new UserError("'!' chỉ dùng với '?'");
  if ([">=", "<=", ">", "<"].includes(op)) {
    const value = f.type === "number" ? toNum(raw) : f.type === "date" ? toDate(raw) : null;
    if (value === null) throw new UserError(`${field}: "${raw}" không phải ${f.type}`);
    return { field, op, value, type: f.type };
  }
  if (f.type === "bool") {
    const v = raw.toLowerCase();
    if (!["true", "false", "1", "0", "yes", "no", "có", "không"].includes(v)) throw new UserError(`${field}: dùng true hoặc false`);
    return { field, op: op === "!=" ? "!=" : "=", value: ["true", "1", "yes", "có"].includes(v) ? 1 : 0, type: "bool" };
  }
  const values = raw.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (!values.length) throw new UserError(`${field}: thiếu giá trị`);
  if (f.type === "number" && (op === "=" || op === "!=")) {
    const nums = values.map(toNum);
    if (nums.includes(null)) throw new UserError(`${field}: "${raw}" không phải số`);
    return { field, op: op === "=" ? "in" : "not_in", value: nums, type: "number" };
  }
  return { field, op: { "=": "in", "!=": "not_in", "~": "contains" }[op], value: values, type: f.type };
}

function condSql(c) {
  const col = c.field; // validated against meta.fields: safe identifier
  switch (c.op) {
    case "exists": return [`(${col} IS NOT NULL AND ${col} != '')`, []];
    case "missing": return [`(${col} IS NULL OR ${col} = '')`, []];
    case ">=": case "<=": case ">": case "<":
      return c.type === "date" ? [`substr(${col},1,10) ${c.op} ?`, [c.value]] : [`${col} ${c.op} ?`, [c.value]];
    case "=": return [`${col} = ?`, [c.value]];
    case "!=": return [`(${col} IS NOT NULL AND ${col} != ?)`, [c.value]];
    case "in": case "not_in": {
      const qs = c.value.map(() => "?").join(",");
      const expr = c.type === "number" ? col : `lower(${col})`;
      return [`(${col} IS NOT NULL AND ${expr} ${c.op === "in" ? "IN" : "NOT IN"} (${qs}))`, c.value];
    }
    case "contains":
      return [`(${col} IS NOT NULL AND (${c.value.map(() => `instr(lower(${col}), ?) > 0`).join(" OR ")}))`, c.value];
  }
  throw new UserError("Phép so sánh không hợp lệ");
}

function whereSql(exprs, meta) {
  const parts = [], args = [];
  for (const e of exprs) {
    if (!String(e).trim()) continue;
    const [s, a] = condSql(parseExpr(String(e), meta));
    parts.push(s); args.push(...a);
  }
  return [parts.length ? "WHERE " + parts.join(" AND ") : "", args];
}

function orderSql(sort, meta) {
  if (!sort) return "ORDER BY domain";
  const s = String(sort).trim();
  const desc = s.startsWith("-") || /:desc$/i.test(s);
  const key = s.replace(/^[-+]/, "").replace(/:(asc|desc)$/i, "");
  const f = meta.fieldMap[key];
  if (!f) throw new UserError(`Không sắp xếp được theo "${key}"`);
  const expr = f.type === "text" ? `lower(${key})` : key;
  return `ORDER BY ${key} IS NULL, ${expr} ${desc ? "DESC" : "ASC"}, domain`;
}

async function getPreset(env, name) {
  const row = await env.DB.prepare("SELECT * FROM filter_presets WHERE name = ?").bind(name).first();
  if (!row) throw new UserError(`Không có bộ lọc "${name}"`);
  const spec = JSON.parse(row.spec);
  return { name: row.name, description: row.description, builtin: !!row.builtin,
    where: spec.where || [], sort: spec.sort || null, columns: spec.columns || null };
}

// ---------------------------------------------------------------- API

async function overview(env) {
  const count = async (col) => Object.fromEntries((await env.DB.prepare(
    `SELECT ${col} AS k, COUNT(*) AS n FROM profiles GROUP BY ${col}`).all()).results.map((r) => [r.k, r.n]));
  const one = async (sql) => (await env.DB.prepare(sql).first()).n;
  return {
    total: await one("SELECT COUNT(*) AS n FROM profiles"),
    by_lifecycle: await count("lifecycle"),
    by_verification: await count("traffic_verification"),
    by_readiness: await count("readiness"),
    with_current_traffic: await one("SELECT COUNT(*) AS n FROM profiles WHERE current_traffic > 0"),
    with_verified_traffic: await one("SELECT COUNT(*) AS n FROM profiles WHERE verified_traffic > 0"),
    pending_approvals: await one("SELECT COUNT(*) AS n FROM approvals WHERE status = 'pending'"),
    approved_waiting: await one("SELECT COUNT(*) AS n FROM approvals WHERE status = 'approved'"),
    workspaces: 0,
  };
}

async function apiMeta(env) {
  const meta = await getMeta(env);
  const { results } = await env.DB.prepare("SELECT name FROM filter_presets ORDER BY builtin DESC, name").all();
  const presets = [];
  for (const r of results) presets.push(await getPreset(env, r.name));
  const ov = await overview(env);
  ov.workspaces = meta.workspaces || 0;
  const { fieldMap, ...rest } = meta;
  return { ...rest, presets, settings: await getSettings(env), overview: ov, cloudflare: true };
}

async function apiFind(env, body) {
  const meta = await getMeta(env);
  let where = (body.where || []).map(String), sort = body.sort || null;
  if (body.preset) { const p = await getPreset(env, body.preset); where = [...p.where, ...where]; sort = sort || p.sort; }
  const [w, args] = whereSql(where, meta);
  const offset = Math.max(parseInt(body.offset || 0, 10) || 0, 0);
  const limit = Math.min(Math.max(parseInt(body.limit || 100, 10) || 100, 1), PAGE_MAX);
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM profiles ${w}`).bind(...args).first()).n;
  const by = Object.fromEntries((await env.DB.prepare(
    `SELECT lifecycle AS k, COUNT(*) AS n FROM profiles ${w} GROUP BY lifecycle`).bind(...args).all()).results.map((r) => [r.k, r.n]));
  const rows = (await env.DB.prepare(`SELECT data FROM profiles ${w} ${orderSql(sort, meta)} LIMIT ? OFFSET ?`)
    .bind(...args, limit, offset).all()).results.map((r) => JSON.parse(r.data));
  const out = { where, sort, matched: total, offset, by_lifecycle: by, rows };
  if (body.all_domains) {
    out.all_domains = (await env.DB.prepare(`SELECT domain FROM profiles ${w}`).bind(...args).all()).results.map((r) => r.domain);
  }
  return out;
}

async function listApprovals(env, meta, { status, domain } = {}) {
  let sql = "SELECT * FROM approvals WHERE 1=1"; const args = [];
  if (status) { sql += " AND status = ?"; args.push(status); }
  if (domain) { sql += " AND domain = ?"; args.push(domain); }
  sql += " ORDER BY id DESC LIMIT 500";
  return (await env.DB.prepare(sql).bind(...args).all()).results.map((a) => {
    const act = meta.approval_actions[a.action] || { label: a.action, auto: false };
    return { ...a, payload: JSON.parse(a.payload || "{}"), result: a.result ? JSON.parse(a.result) : null,
      action_label: act.label, auto_executable: act.auto };
  });
}

async function apiDomain(env, name) {
  const meta = await getMeta(env);
  const d = String(name || "").trim().toLowerCase();
  const row = await env.DB.prepare("SELECT data, detail FROM profiles WHERE domain = ?").bind(d).first();
  if (!row) throw new UserError(`Không có domain ${d}`);
  const p = { ...JSON.parse(row.data), ...JSON.parse(row.detail) };
  p.approvals = await listApprovals(env, meta, { domain: d });
  p.workspace = p.workspace || null;
  return p;
}

async function audit(env, actor, action, target, detail) {
  await env.DB.prepare("INSERT INTO audit_log (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)")
    .bind(now(), actor, action, target, JSON.stringify(detail || {})).run();
}

async function apiPresetSave(env, body, user) {
  const meta = await getMeta(env);
  const name = String(body.name || "").trim();
  if (!/^[\w.\- ]{1,60}$/u.test(name)) throw new UserError("Tên bộ lọc: 1–60 ký tự chữ, số, dấu cách, - _ .");
  const where = (body.where || []).map(String);
  where.forEach((e) => parseExpr(e, meta));
  if (body.sort) orderSql(body.sort, meta);
  const columns = body.columns || null;
  for (const c of columns || []) if (!meta.fieldMap[c]) throw new UserError(`Không có cột "${c}"`);
  await env.DB.prepare("INSERT OR REPLACE INTO filter_presets (name, description, spec, builtin, updated_at) VALUES (?, ?, ?, 0, ?)")
    .bind(name, body.description || null, JSON.stringify({ where, sort: body.sort || null, columns }), now()).run();
  await audit(env, user, "preset_save", name, { where });
  return getPreset(env, name);
}

async function apiPresetDelete(env, body, user) {
  await getPreset(env, String(body.name || ""));
  await env.DB.prepare("DELETE FROM filter_presets WHERE name = ?").bind(String(body.name)).run();
  await audit(env, user, "preset_delete", String(body.name));
  return { deleted: body.name };
}

async function apiSettings(env, body, user) {
  const meta = await getMeta(env);
  const key = String(body.key), value = String(body.value);
  if (!meta.setting_keys.includes(key)) throw new UserError(`Không có cài đặt "${key}"`);
  if (!/^\d+$/.test(value)) throw new UserError(`${key} phải là số nguyên ≥ 0`);
  await env.DB.prepare("INSERT OR REPLACE INTO intel_settings (key, value) VALUES (?, ?)").bind(key, value).run();
  await audit(env, user, "setting", key, { value });
  return { ...(await getSettings(env)), note: "Áp dụng cho số liệu ở lần đồng bộ tiếp theo từ máy (cf_sync.py)." };
}

// ---------------------------------------------------------------- bulk

function cleanDomain(t) {
  let h = String(t).trim().toLowerCase();
  if (h.includes("://")) { try { h = new URL(h).hostname; } catch { return null; } }
  h = h.replace(/^www\./, "").replace(/\.$/, "");
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(h) ? h : null;
}

async function bulkChanges(env, meta, action, targets, params) {
  const changes = [], problems = [];
  if (meta.bulk_actions[action]) {
    if (action === "propose" && !meta.approval_actions[params.action])
      throw new UserError("Hãy chọn loại yêu cầu duyệt");
    if (["set_niche", "set_language", "set_note"].includes(action) && !String(params.value || "").trim())
      throw new UserError("Hãy nhập giá trị");
    for (const t of targets) {
      const d = cleanDomain(t);
      if (!d) { problems.push({ target: t, reason: "không phải domain hợp lệ" }); continue; }
      const prof = await env.DB.prepare("SELECT owned, data FROM profiles WHERE domain = ?").bind(d).first();
      if (!prof) { problems.push({ target: d, reason: "không có trong CSDL" }); continue; }
      const data = JSON.parse(prof.data);
      if (action === "propose" && meta.owned_only_actions.includes(params.action) && !prof.owned) {
        problems.push({ target: d, reason: "chỉ áp dụng cho domain đã sở hữu" }); continue;
      }
      const after = DOMAIN_ACTIONS[action] || { set_niche: { niche: params.value }, set_language: { language: params.value },
        set_note: { user_note: params.value }, propose: { approval: params.action } }[action];
      const before = {};
      for (const k of Object.keys(after)) if (k in data) before[k] = data[k] ?? null;
      const ch = { target: d, before, after };
      if (action === "propose" && params.action === "purchase") {
        ch.lifecycle = data.lifecycle; ch.traffic_verification = data.traffic_verification; ch.warnings = data.warnings || [];
      }
      changes.push(ch);
    }
    return { changes, problems };
  }
  if (meta.approval_bulk[action]) {
    const wanted = { approve: ["pending"], reject_request: ["pending"], execute: ["approved", "failed"], mark_done: ["approved", "failed"] }[action];
    for (const t of targets) {
      const id = parseInt(t, 10);
      const row = Number.isFinite(id) ? await env.DB.prepare("SELECT * FROM approvals WHERE id = ?").bind(id).first() : null;
      if (!row) { problems.push({ target: t, reason: "không có yêu cầu này" }); continue; }
      if (!wanted.includes(row.status)) { problems.push({ target: t, reason: `trạng thái hiện tại là ${row.status}` }); continue; }
      const act = meta.approval_actions[row.action] || { label: row.action, auto: false };
      if (action === "execute") {
        problems.push({ target: t, reason: act.auto
          ? `'${act.label}' đã duyệt: máy của bạn sẽ chạy ở lần đồng bộ tiếp theo (cf_sync.py sync)`
          : `'${act.label}' phải làm tay rồi đánh dấu đã làm` });
        continue;
      }
      const status = { approve: "approved", reject_request: "rejected", mark_done: "executed" }[action];
      changes.push({ target: id, domain: row.domain, action: row.action, action_label: act.label,
        payload: JSON.parse(row.payload || "{}"), before: { status: row.status }, after: { status } });
    }
    return { changes, problems };
  }
  throw new UserError(`Không có thao tác "${action}"`);
}

const digestOf = (action, targets, params) =>
  sha256Hex(JSON.stringify([action, [...targets].map(String).sort(), params]));

async function apiPreview(env, body) {
  const meta = await getMeta(env);
  const action = String(body.action || "");
  const params = Object.fromEntries(Object.entries(body.params || {}).filter(([, v]) => v !== null && v !== undefined && v !== ""));
  if (!Array.isArray(body.targets) || body.targets.length > 20000) throw new UserError("Danh sách chọn không hợp lệ (tối đa 20000)");
  const targets = [...new Set(body.targets.map((t) => String(t).trim()).filter(Boolean))];
  if (!targets.length) throw new UserError("Chưa chọn domain hoặc yêu cầu nào");
  const { changes, problems } = await bulkChanges(env, meta, action, targets, params);
  const out = { action, label: meta.bulk_actions[action] || meta.approval_bulk[action], params,
    count: changes.length, changes, problems };
  if (changes.length) {
    const settings = await getSettings(env);
    const ttl = parseInt(settings.preview_ttl_minutes || TOKEN_TTL_MIN_DEFAULT, 10);
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const valid = changes.map((c) => c.target);
    await env.DB.prepare("INSERT INTO bulk_previews (token, action, targets, params, digest, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(token, action, JSON.stringify(valid), JSON.stringify(params), await digestOf(action, valid, params), now(),
        new Date(Date.now() + ttl * 60000).toISOString().replace(/\.\d{3}Z$/, "Z")).run();
    Object.assign(out, { token, expires_in_minutes: ttl });
  }
  return out;
}

async function refreshDecisionCols(env, domain) {
  const dec = await env.DB.prepare("SELECT * FROM decisions WHERE domain = ?").bind(domain).first();
  const prof = await env.DB.prepare("SELECT owned, niche, language FROM profiles WHERE domain = ?").bind(domain).first();
  if (!prof) return;
  const aps = (await env.DB.prepare("SELECT action, status FROM approvals WHERE domain = ?").bind(domain).all()).results;
  const us = dec ? dec.user_status : "none";
  let readiness = "needs_review";
  if (prof.owned) readiness = "owned";
  else if (aps.some((a) => a.action === "purchase" && ["approved", "executed"].includes(a.status))) readiness = "purchase_approved";
  else if (["shortlisted", "watching", "rejected"].includes(us)) readiness = us;
  const niche = (dec && dec.niche) || prof.niche, language = (dec && dec.language) || prof.language;
  const pending = aps.filter((a) => a.status === "pending").length;
  await env.DB.prepare(
    "UPDATE profiles SET user_status = ?, niche = ?, language = ?, readiness = ?, pending_approvals = ?, " +
    "data = json_set(data, '$.user_status', ?, '$.niche', ?, '$.language', ?, '$.readiness', ?, '$.pending_approvals', ?, '$.user_note', ?) " +
    "WHERE domain = ?").bind(us, niche, language, readiness, pending, us, niche, language, readiness, pending,
      dec ? dec.user_note : null, domain).run();
}

async function apiConfirm(env, body, user) {
  const meta = await getMeta(env);
  const token = String(body.token || "");
  const row = await env.DB.prepare("SELECT * FROM bulk_previews WHERE token = ?").bind(token).first();
  if (!row) throw new UserError("Mã xác nhận không tồn tại");
  if (row.used_at) throw new UserError("Bản xem trước này đã được xác nhận rồi");
  if (row.expires_at < now()) throw new UserError("Bản xem trước đã hết hạn, hãy xem trước lại");
  const targets = JSON.parse(row.targets), params = JSON.parse(row.params), action = row.action;
  if (await digestOf(action, targets, params) !== row.digest) throw new UserError("Bản xem trước bị sửa, hãy làm lại");
  const claimed = await env.DB.prepare("UPDATE bulk_previews SET used_at = ? WHERE token = ? AND used_at IS NULL").bind(now(), token).run();
  if (!claimed.meta.changes) throw new UserError("Bản xem trước này đã được xác nhận rồi");
  const { changes, problems } = await bulkChanges(env, meta, action, targets, params);
  const done = [], failed = [...problems];
  for (const ch of changes) {
    const t = ch.target;
    try {
      if (DOMAIN_ACTIONS[action] || ["set_niche", "set_language", "set_note"].includes(action)) {
        const [col, value] = Object.entries(ch.after)[0];
        if (!USER_FIELDS.has(col)) throw new Error("bad column");
        await env.DB.prepare(`INSERT INTO decisions (domain, ${col}, updated_at) VALUES (?, ?, ?) ` +
          `ON CONFLICT(domain) DO UPDATE SET ${col} = excluded.${col}, updated_at = excluded.updated_at`).bind(t, value, now()).run();
        await refreshDecisionCols(env, t);
        done.push({ target: t, ...ch.after });
      } else if (action === "propose") {
        const dup = await env.DB.prepare("SELECT id FROM approvals WHERE domain = ? AND action = ? AND status = 'pending'").bind(t, params.action).first();
        if (dup) { done.push({ id: dup.id, domain: t, action: params.action, duplicate: true }); continue; }
        const r = await env.DB.prepare("INSERT INTO approvals (domain, action, payload, requested_by, requested_at) VALUES (?, ?, ?, ?, ?)")
          .bind(t, params.action, JSON.stringify(params.payload || {}), user, now()).run();
        await refreshDecisionCols(env, t);
        done.push({ id: r.meta.last_row_id, domain: t, action: params.action });
      } else if (action === "approve" || action === "reject_request") {
        await env.DB.prepare("UPDATE approvals SET status = ?, decided_at = ?, decision_note = ? WHERE id = ?")
          .bind(ch.after.status, now(), params.note || null, t).run();
        await refreshDecisionCols(env, ch.domain);
        done.push({ target: t, status: ch.after.status });
      } else if (action === "mark_done") {
        await env.DB.prepare("UPDATE approvals SET status = 'executed', executed_at = ?, result = ? WHERE id = ?")
          .bind(now(), JSON.stringify({ manual: true, note: params.note || null, by: user }), t).run();
        await refreshDecisionCols(env, ch.domain);
        done.push({ target: t, status: "executed" });
      }
      await audit(env, user, `bulk:${action}`, String(t), { params });
    } catch (e) {
      failed.push({ target: t, reason: String(e.message || e).slice(0, 300) });
    }
  }
  return { action, done: done.length, results: done.slice(0, 500), failed };
}

// ---------------------------------------------------------------- router

export default {
  async fetch(request, env) {
    const auth = await verifyAccess(request, env);
    if (auth.error) return new Response(auth.error, { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", ...SEC_HEADERS } });
    const user = `user:${auth.email}`;
    const csrf = await sha256Hex(`${auth.email}|${env.ACCESS_AUD || "dev"}`);
    const url = new URL(request.url);
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return new Response(PAGE.replace("__API_TOKEN__", csrf), { headers: { "Content-Type": "text/html; charset=utf-8", ...SEC_HEADERS } });
    }
    if (!url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    if (request.headers.get("X-Token") !== csrf) return json({ error: "bad token" }, 403);
    try {
      if (request.method === "GET") {
        if (url.pathname === "/api/meta") return json(await apiMeta(env));
        if (url.pathname === "/api/domain") return json(await apiDomain(env, url.searchParams.get("d")));
        if (url.pathname === "/api/approvals") {
          return json({ approvals: await listApprovals(env, await getMeta(env), { status: url.searchParams.get("status") || null }) });
        }
        return json({ error: "not found" }, 404);
      }
      if (request.method !== "POST") return json({ error: "method not allowed" }, 405);
      if ((request.headers.get("Content-Type") || "").split(";")[0].trim() !== "application/json") return json({ error: "JSON only" }, 415);
      const text = await request.text();
      if (text.length > 2_000_000) return json({ error: "request too large" }, 413);
      const body = JSON.parse(text || "{}");
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new UserError("JSON object expected");
      const routes = {
        "/api/find": () => apiFind(env, body),
        "/api/presets/save": () => apiPresetSave(env, body, user),
        "/api/presets/delete": () => apiPresetDelete(env, body, user),
        "/api/settings": () => apiSettings(env, body, user),
        "/api/bulk/preview": () => apiPreview(env, body),
        "/api/bulk/confirm": () => apiConfirm(env, body, user),
        "/api/sync": () => { throw new UserError("Trên Cloudflare: chạy 'python scripts/cf_sync.py sync' trên máy để đồng bộ dữ liệu mới."); },
      };
      const fn = routes[url.pathname];
      if (!fn) return json({ error: "not found" }, 404);
      return json(await fn());
    } catch (e) {
      if (e instanceof UserError || e instanceof SyntaxError) return json({ error: e.message }, 400);
      return json({ error: `${e.name}: ${e.message}` }, 500);
    }
  },
};
