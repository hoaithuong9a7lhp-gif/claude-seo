/**
 * Cashback Management. Payouts are created when a person verifies an enrollment, approved by a
 * person with `cashback:approve`, and marked paid by a *different* person with `cashback:pay`
 * after the transfer is made outside the hub. The hub never moves money itself.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { PAYMENT_METHODS } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit } from "../lib/audit";
import { decrypt, encrypt } from "../lib/crypto";
import { csvResponse, toCsv } from "../lib/csv";
import { Where, all, first, paginate, parsePaging, parseSort, run, type Row } from "../lib/db";
import { badRequest, businessRule, invalidTransition } from "../lib/errors";
import { assertInScope, can, requirePermission } from "../lib/rbac";
import { nowIso } from "../lib/time";
import { parseBody, zIsoDateTime } from "../lib/validation";

export const cashbackRoutes = new Hono<AppEnv>();

const SELECT = `p.id, p.enrollment_id, p.campaign_id, p.customer_id, p.amount, p.status, p.method, p.approved_by, p.approved_at, p.paid_by, p.paid_at, p.rejection_reason, p.notes, p.created_at, p.updated_at,
  (p.payment_reference_enc IS NOT NULL) AS has_payment_reference,
  cu.display_name AS customer_name, cu.referral_code AS customer_referral_code, k.name AS campaign_name, k.branch_id, e.slot_number, e.service_value, e.status AS enrollment_status,
  au.display_name AS approved_by_name, pu.display_name AS paid_by_name`;
const FROM = `cashback_payouts p JOIN customers cu ON cu.id = p.customer_id JOIN campaigns k ON k.id = p.campaign_id JOIN campaign_enrollments e ON e.id = p.enrollment_id
  LEFT JOIN users au ON au.id = p.approved_by LEFT JOIN users pu ON pu.id = p.paid_by`;

const view = (r: Row): Row => ({ ...r, has_payment_reference: r.has_payment_reference === 1 });

async function loadPayout(c: Context<AppEnv>, id: string) {
  return view(assertInScope(c.get("user"), await first<Row>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} WHERE p.id = ?`, [id]), "Payout"));
}

function listWhere(c: Context<AppEnv>, q: Record<string, string>) {
  const where = new Where().branch(c.get("user"), "k.branch_id").eq("p.campaign_id", q.campaign_id).eq("p.method", q.method).search(["cu.display_name", "cu.referral_code"], q.q);
  if (q.status) where.in("p.status", q.status.split(","));
  return where;
}

cashbackRoutes.get("/", requirePermission("cashback:read"), async (c) => {
  const q = c.req.query();
  const where = listWhere(c, q);
  const result = await paginate<Row>(c.env.DB, {
    select: SELECT,
    from: FROM,
    where,
    orderBy: parseSort(q, { created_at: "p.created_at", amount: "p.amount", status: "p.status", paid_at: "p.paid_at" }, "CASE p.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, p.created_at DESC"),
    paging: parsePaging(q),
  });
  const scope = new Where().branch(c.get("user"), "k.branch_id").eq("p.campaign_id", q.campaign_id);
  const totals = await all<{ status: string; n: number; amount: number }>(
    c.env.DB,
    `SELECT p.status, COUNT(*) AS n, COALESCE(SUM(p.amount), 0) AS amount FROM cashback_payouts p JOIN campaigns k ON k.id = p.campaign_id ${scope.sql} GROUP BY p.status`,
    scope.params,
  );
  const user = c.get("user");
  return c.json({
    ...result,
    data: result.data.map(view),
    totals: Object.fromEntries(totals.map((t) => [t.status, { count: t.n, amount: t.amount }])),
    permissions: { can_approve: can(user, "cashback:approve"), can_pay: can(user, "cashback:pay") },
  });
});

cashbackRoutes.get("/export.csv", requirePermission("cashback:read"), async (c) => {
  const where = listWhere(c, c.req.query());
  const rows = (await all<Row>(c.env.DB, `SELECT ${SELECT} FROM ${FROM} ${where.sql} ORDER BY p.created_at DESC LIMIT 10000`, where.params)).map(view);
  await audit(c, { action: "cashback.exported", entity_type: "cashback", metadata: { rows: rows.length } });
  return csvResponse(
    `celie-cashback-${new Date().toISOString().slice(0, 10)}.csv`,
    toCsv(
      [
        { header: "Payout ID", value: (r: Row) => r.id },
        { header: "Campaign", value: (r: Row) => r.campaign_name },
        { header: "Slot", value: (r: Row) => r.slot_number },
        { header: "Customer", value: (r: Row) => r.customer_name },
        { header: "Service value (VND)", value: (r: Row) => r.service_value },
        { header: "Cashback (VND)", value: (r: Row) => r.amount },
        { header: "Status", value: (r: Row) => r.status },
        { header: "Approved by", value: (r: Row) => r.approved_by_name },
        { header: "Approved at", value: (r: Row) => r.approved_at },
        { header: "Paid by", value: (r: Row) => r.paid_by_name },
        { header: "Paid at", value: (r: Row) => r.paid_at },
        { header: "Method", value: (r: Row) => r.method },
        { header: "Payment reference recorded", value: (r: Row) => (r.has_payment_reference ? "yes" : "no") },
      ],
      rows,
    ),
  );
});

cashbackRoutes.get("/:id", requirePermission("cashback:read"), async (c) => c.json({ data: await loadPayout(c, c.req.param("id")) }));

async function setStatus(c: Context<AppEnv>, payout: Row, from: string[], to: string, patch: Row, enrollmentStatus?: { from: string[]; to: string }) {
  if (!from.includes(String(payout.status))) throw invalidTransition(String(payout.status), to);
  const now = nowIso();
  const cols = Object.keys(patch);
  const res = await run(
    c.env.DB,
    `UPDATE cashback_payouts SET status = ?, ${cols.map((k) => `${k} = ?`).join(", ")}${cols.length ? ", " : ""}updated_at = ? WHERE id = ? AND status = ?`,
    [to, ...cols.map((k) => patch[k]), now, payout.id, payout.status],
  );
  if (!(res.meta?.changes ?? 0)) throw invalidTransition(String(payout.status), to);
  if (enrollmentStatus) {
    await run(
      c.env.DB,
      `UPDATE campaign_enrollments SET status = ?, updated_at = ? WHERE id = ? AND status IN (${enrollmentStatus.from.map(() => "?").join(",")})`,
      [enrollmentStatus.to, now, payout.enrollment_id, ...enrollmentStatus.from],
    );
  }
}

cashbackRoutes.post("/:id/approve", requirePermission("cashback:approve"), async (c) => {
  const payout = await loadPayout(c, c.req.param("id"));
  if (payout.enrollment_status !== "verified") throw businessRule("The enrollment must be verified before cashback can be approved");
  await setStatus(c, payout, ["pending"], "approved", { approved_by: c.get("user").id, approved_at: nowIso() }, { from: ["verified"], to: "cashback_approved" });
  await audit(c, { action: "cashback.approved", entity_type: "cashback", entity_id: String(payout.id), metadata: { amount: payout.amount, campaign_id: payout.campaign_id } });
  return c.json({ data: await loadPayout(c, String(payout.id)) });
});

cashbackRoutes.post("/:id/reject", requirePermission("cashback:approve"), async (c) => {
  const payout = await loadPayout(c, c.req.param("id"));
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  await setStatus(c, payout, ["pending", "approved"], "rejected", { rejection_reason: reason }, { from: ["cashback_approved"], to: "verified" });
  await audit(c, { action: "cashback.rejected", entity_type: "cashback", entity_id: String(payout.id), metadata: { amount: payout.amount } });
  return c.json({ data: await loadPayout(c, String(payout.id)) });
});

const paidSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  payment_reference: z.string().trim().min(2).max(120),
  paid_at: zIsoDateTime.optional(),
  confirm_amount: z.number().int().min(0),
  notes: z.string().trim().max(500).nullable().optional(),
});

/** Records a payment made outside the hub. Separation of duties: the payer cannot be the approver. */
cashbackRoutes.post("/:id/mark-paid", requirePermission("cashback:pay"), async (c) => {
  const payout = await loadPayout(c, c.req.param("id"));
  const body = await parseBody(c, paidSchema);
  const user = c.get("user");
  if (payout.approved_by === user.id) throw businessRule("The person who approved this cashback cannot also record its payment");
  if (body.confirm_amount !== payout.amount) throw badRequest("The confirmed amount does not match the approved cashback amount");
  if (body.paid_at && Date.parse(body.paid_at) > Date.now() + 5 * 60_000) throw badRequest("Payment date cannot be in the future");
  await setStatus(
    c,
    payout,
    ["approved"],
    "paid",
    { method: body.method, payment_reference_enc: await encrypt(c.env, body.payment_reference), paid_by: user.id, paid_at: body.paid_at ?? nowIso(), notes: body.notes ?? payout.notes ?? null },
    { from: ["cashback_approved"], to: "cashback_paid" },
  );
  await audit(c, { action: "cashback.paid", entity_type: "cashback", entity_id: String(payout.id), metadata: { amount: payout.amount, method: body.method } });
  return c.json({ data: await loadPayout(c, String(payout.id)) });
});

cashbackRoutes.post("/:id/reveal-reference", requirePermission("cashback:pay"), async (c) => {
  const payout = await loadPayout(c, c.req.param("id"));
  const row = await first<{ payment_reference_enc: string | null }>(c.env.DB, `SELECT payment_reference_enc FROM cashback_payouts WHERE id = ?`, [payout.id]);
  await audit(c, { action: "cashback.reference_revealed", entity_type: "cashback", entity_id: String(payout.id) });
  return c.json({ data: { payment_reference: await decrypt(c.env, row?.payment_reference_enc) } });
});
