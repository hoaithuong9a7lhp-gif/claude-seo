import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, Check, Download, Eye, MoreHorizontal, Scale, X } from "lucide-react";
import { CASHBACK_STATUSES, PAYMENT_METHODS } from "@shared/constants";
import { formatVND } from "@/lib/format";
import { PageHeader } from "@/components/data/PageHeader";
import { KpiStrip, KpiTile } from "@/components/data/KpiTile";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { Notice } from "@/components/data/Notice";
import { EmptyState } from "@/components/data/EmptyState";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { DateText, Mono, MoneyText } from "@/components/data/Text";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { Hint } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { apiGet, apiList, apiPost, downloadCsv, isApiError, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fromLocalInput, toLocalInput } from "@/lib/dates";
import { t, tn, tx } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { MoneyInput } from "../campaigns/fields";

interface Payout {
  id: string;
  enrollment_id: string;
  campaign_id: string;
  customer_id: string;
  amount: number;
  status: string;
  method: string | null;
  approved_by: string | null;
  approved_at: string | null;
  paid_by: string | null;
  paid_at: string | null;
  rejection_reason: string | null;
  notes: string | null;
  created_at: string;
  has_payment_reference: boolean;
  customer_name: string;
  customer_referral_code: string | null;
  campaign_name: string;
  slot_number: number;
  service_value: number | null;
  enrollment_status: string;
  approved_by_name: string | null;
  paid_by_name: string | null;
}

interface CashbackList extends ListResponse<Payout> {
  totals: Record<string, { count: number; amount: number }>;
  permissions: { can_approve: boolean; can_pay: boolean };
}

const STATUS_OPTIONS = [{ value: "pending,approved", label: t("Open (pending + approved)") }, ...enumOptions(CASHBACK_STATUSES)];
const METHOD_LABELS: Record<string, string> = { bank_transfer: t("Bank transfer"), momo: "MoMo", zalopay: "ZaloPay", cash: t("Cash"), other: t("Other") };
const METHOD_OPTIONS = enumOptions(PAYMENT_METHODS, METHOD_LABELS);

export default function CashbackPage() {
  const { can, me } = useAuth();
  const qc = useQueryClient();
  const list = useListQuery<Payout>("/cashback");
  // Same cache entry as the list; read the extra `totals` and `permissions` fields of the response.
  const full = useQuery({
    queryKey: list.queryKey,
    queryFn: ({ signal }) => apiList<Payout>("/cashback", list.requestParams, signal) as Promise<CashbackList>,
    placeholderData: keepPreviousData,
  });
  const extra = full.data as CashbackList | undefined;
  const totals = extra?.totals ?? {};
  const perms = extra?.permissions ?? { can_approve: can("cashback:approve"), can_pay: can("cashback:pay") };
  const p = list.params;

  const campaigns = useQuery({
    queryKey: ["/campaigns", { purpose: "options" }],
    queryFn: () => apiGet<{ id: string; name: string }[]>("/campaigns"),
    enabled: can("campaigns:read"),
  });

  const [approving, setApproving] = useState<Payout | null>(null);
  const [rejecting, setRejecting] = useState<Payout | null>(null);
  const [paying, setPaying] = useState<Payout | null>(null);
  const [revealed, setRevealed] = useState<{ payout: Payout; reference: string | null } | null>(null);
  const [exporting, setExporting] = useState(false);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["/cashback"] });
    void qc.invalidateQueries({ queryKey: ["/campaigns"] });
    void qc.invalidateQueries({ queryKey: ["campaign"] });
  };

  const approve = useMutation({
    mutationFn: (id: string) => apiPost<Payout>(`/cashback/${id}/approve`),
    onSuccess: (r) => {
      invalidate();
      notifySuccess(t("Cashback approved"), t("{amount} for {name}. A different person records the payment.", { amount: formatVND(r.amount), name: r.customer_name }));
    },
  });

  const reveal = useMutation({
    mutationFn: (payout: Payout) => apiPost<{ payment_reference: string | null }>(`/cashback/${payout.id}/reveal-reference`).then((r) => ({ payout, reference: r.payment_reference })),
    onSuccess: setRevealed,
    onError: (e) => notifyError(e, t("Could not reveal the reference")),
  });

  async function exportCsv() {
    setExporting(true);
    try {
      const { page: _page, page_size: _size, sort: _sort, order: _order, ...filters } = list.requestParams;
      await downloadCsv("/cashback/export.csv", filters, "celie-cashback.csv");
    } catch (e) {
      notifyError(e, t("Export failed"));
    } finally {
      setExporting(false);
    }
  }

  const myId = me?.user.id;

  const columns: Column<Payout>[] = [
    {
      key: "customer",
      header: t("Customer"),
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/customers/${r.customer_id}`} className="font-medium text-foreground hover:text-cherry hover:underline" onClick={(e) => e.stopPropagation()}>
            {r.customer_name}
          </Link>
          <div className="truncate text-[11.5px] text-muted-foreground">
            <Link to={`/campaigns/${r.campaign_id}`} className="hover:text-cherry hover:underline" onClick={(e) => e.stopPropagation()}>
              {r.campaign_name}
            </Link>{" "}
            · {t("slot #{n}", { n: r.slot_number })}
          </div>
        </div>
      ),
    },
    {
      key: "service",
      header: t("Service"),
      className: "hidden text-right md:table-cell",
      headerClassName: "hidden text-right md:table-cell",
      cell: (r) => <MoneyText value={r.service_value} className="text-muted-foreground" />,
    },
    { key: "amount", header: t("Cashback"), sortKey: "amount", className: "text-right", headerClassName: "text-right", cell: (r) => <MoneyText value={r.amount} className="font-semibold" /> },
    {
      key: "status",
      header: t("Status"),
      sortKey: "status",
      cell: (r) => (
        <div className="flex flex-col items-start gap-0.5">
          <StatusBadge status={r.status} />
          {r.rejection_reason && r.status === "rejected" && <span className="line-clamp-1 max-w-48 text-[11.5px] text-muted-foreground" title={r.rejection_reason}>{r.rejection_reason}</span>}
        </div>
      ),
    },
    {
      key: "approved",
      header: t("Approved"),
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
      cell: (r) =>
        r.approved_at ? (
          <div className="text-[12.5px]">
            <div>{r.approved_by_name ?? "—"}</div>
            <DateText value={r.approved_at} className="text-[11.5px] text-muted-foreground" />
          </div>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    {
      key: "paid",
      header: t("Paid"),
      sortKey: "paid_at",
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
      cell: (r) =>
        r.paid_at ? (
          <div className="text-[12.5px]">
            <div>
              {r.paid_by_name ?? "—"}
              {r.method && <span className="text-muted-foreground"> · {METHOD_LABELS[r.method] ?? r.method}</span>}
            </div>
            <DateText value={r.paid_at} className="text-[11.5px] text-muted-foreground" />
          </div>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    {
      key: "reference",
      header: t("Reference"),
      className: "hidden xl:table-cell",
      headerClassName: "hidden xl:table-cell",
      cell: (r) =>
        r.has_payment_reference ? (
          perms.can_pay ? (
            <Button
              variant="link"
              size="sm"
              className="text-xs"
              onClick={(e) => {
                e.stopPropagation();
                reveal.mutate(r);
              }}
            >
              <Eye /> {t("Reveal")}
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">{t("Recorded")}</span>
          )
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    {
      key: "actions",
      header: <span className="sr-only">{t("Actions")}</span>,
      className: "w-10 text-right",
      cell: (r) => {
        const canApprove = perms.can_approve && r.status === "pending";
        const canReject = perms.can_approve && (r.status === "pending" || r.status === "approved");
        const canPay = perms.can_pay && r.status === "approved";
        const selfApproved = !!myId && r.approved_by === myId;
        if (!canApprove && !canReject && !canPay) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("Actions for {name}", { name: r.customer_name })} onClick={(e) => e.stopPropagation()}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent onClick={(e) => e.stopPropagation()}>
              {canApprove && (
                <DropdownMenuItem onSelect={() => setApproving(r)} disabled={r.enrollment_status !== "verified"}>
                  <Check /> {r.enrollment_status !== "verified" ? t("Approve (enrollment not verified)") : t("Approve")}
                </DropdownMenuItem>
              )}
              {canPay && (
                <DropdownMenuItem onSelect={() => setPaying(r)} disabled={selfApproved}>
                  <Banknote /> {selfApproved ? t("Mark paid (you approved this)") : t("Mark paid…")}
                </DropdownMenuItem>
              )}
              {canReject && (
                <>
                  {(canApprove || canPay) && <DropdownMenuSeparator />}
                  <DropdownMenuItem destructive onSelect={() => setRejecting(r)}>
                    <X /> {t("Reject…")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  const tot = (s: string) => totals[s] ?? { count: 0, amount: 0 };

  return (
    <>
      <PageHeader
        eyebrow={t("Campaigns")}
        title={t("Cashback")}
        description={t("Payouts for verified campaign enrollments: approved by one person, recorded as paid by another.")}
        actions={
          <Button variant="outline" onClick={exportCsv} loading={exporting}>
            <Download /> {t("Export CSV")}
          </Button>
        }
      />

      <Notice tone="policy" icon={<Scale />} title={t("Separation of duties")} className="mb-5">
        {tx(
          "A payout is created only when a person verifies an enrollment. Someone with approval rights approves or rejects it; a {different} person with payment rights records the payment after making the transfer outside the hub. The approver can never record the payment of a payout they approved, and the hub never moves money itself. Payment references are encrypted and every reveal is audited.",
          { different: <em>{t("different")}</em> },
        )}
      </Notice>

      <KpiStrip className="mb-6">
        <KpiTile label={t("Pending approval")} value={formatVND(tot("pending").amount)} hint={tn(tot("pending").count, "{n} payout", "{n} payouts")} />
        <KpiTile label={t("Approved, unpaid")} value={formatVND(tot("approved").amount)} hint={tn(tot("approved").count, "{n} payout", "{n} payouts")} />
        <KpiTile label={t("Paid")} value={formatVND(tot("paid").amount)} hint={tn(tot("paid").count, "{n} payout", "{n} payouts")} />
        <KpiTile label={t("Rejected")} value={formatVND(tot("rejected").amount)} hint={tn(tot("rejected").count, "{n} payout", "{n} payouts")} />
        <KpiTile label={t("Cancelled")} value={formatVND(tot("cancelled").amount)} hint={tn(tot("cancelled").count, "{n} payout", "{n} payouts")} />
        <KpiTile
          label={t("Your role")}
          value={perms.can_approve && perms.can_pay ? t("Both") : perms.can_approve ? t("Approver") : perms.can_pay ? t("Payer") : t("Read-only")}
          hint={p.campaign_id ? t("totals for this campaign") : t("totals for all campaigns")}
        />
      </KpiStrip>

      <FilterBar
        q={p.q}
        onQueryChange={(v) => list.setParam("q", v)}
        searchPlaceholder={t("Customer or referral code")}
        filters={[
          { key: "status", label: t("Status"), value: p.status, options: STATUS_OPTIONS, onChange: (v) => list.setParam("status", v) },
          {
            key: "campaign_id",
            label: t("Campaign"),
            value: p.campaign_id,
            options: (campaigns.data ?? []).map((c) => ({ value: c.id, label: c.name })),
            onChange: (v) => list.setParam("campaign_id", v),
          },
          { key: "method", label: t("Method"), value: p.method, options: METHOD_OPTIONS, onChange: (v) => list.setParam("method", v) },
        ]}
        onReset={list.reset}
      />
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        loading={list.isLoading}
        sort={p.sort}
        order={p.order as "asc" | "desc" | undefined}
        onSortChange={(sort, order) => list.setParams({ sort, order })}
        empty={<EmptyState icon={<Banknote />} title={t("No payouts")} description={t("Payouts appear here after a person verifies a campaign enrollment with cashback due.")} />}
      />
      {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}

      <ConfirmDialog
        open={!!approving}
        onOpenChange={(o) => !o && setApproving(null)}
        title={t("Approve cashback?")}
        description={
          approving
            ? t("{amount} for {name} ({campaign}, slot #{slot}). After approval, a different person with payment rights records the transfer.", {
                amount: formatVND(approving.amount),
                name: approving.customer_name,
                campaign: approving.campaign_name,
                slot: approving.slot_number,
              })
            : undefined
        }
        confirmLabel={t("Approve")}
        onConfirm={async () => {
          try {
            await approve.mutateAsync(approving!.id);
          } catch (e) {
            notifyError(e, t("Could not approve the cashback"));
            throw e;
          }
        }}
      />
      <RejectDialog payout={rejecting} onOpenChange={(o) => !o && setRejecting(null)} onDone={invalidate} />
      <MarkPaidDialog payout={paying} onOpenChange={(o) => !o && setPaying(null)} onDone={invalidate} />

      <Dialog open={!!revealed} onOpenChange={(o) => !o && setRevealed(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{t("Payment reference")}</DialogTitle>
            <DialogDescription>
              {t("{name} · {amount}. This reveal was recorded in the audit log.", {
                name: revealed?.payout.customer_name ?? "",
                amount: formatVND(revealed?.payout.amount),
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-border bg-muted/40 px-3 py-2">
            {revealed?.reference ? <Mono className="text-sm text-foreground">{revealed.reference}</Mono> : <span className="text-sm text-muted-foreground">{t("No reference stored.")}</span>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevealed(null)}>
              {t("Close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RejectDialog({ payout, onOpenChange, onDone }: { payout: Payout | null; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (payout) setReason("");
  }, [payout]);
  const save = useMutation({
    mutationFn: () => apiPost<Payout>(`/cashback/${payout!.id}/reject`, { reason: reason.trim() }),
    onSuccess: () => {
      onDone();
      notifySuccess(t("Cashback rejected"), t("The enrollment stays verified; nothing will be paid for this payout."));
      onOpenChange(false);
    },
    onError: (e) => notifyError(e, t("Could not reject the cashback")),
  });
  return (
    <Dialog open={!!payout} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t("Reject cashback")}</DialogTitle>
          <DialogDescription>
            {t("{name} · {amount}. The reason is kept on the payout and in the audit log.", { name: payout?.customer_name ?? "", amount: formatVND(payout?.amount) })}
          </DialogDescription>
        </DialogHeader>
        <FormField label={t("Reason")} htmlFor="rj-reason" required>
          <Textarea id="rj-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </FormField>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Button variant="destructive" disabled={reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>
            {t("Reject")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MarkPaidDialog({ payout, onOpenChange, onDone }: { payout: Payout | null; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [method, setMethod] = useState<string | undefined>("bank_transfer");
  const [reference, setReference] = useState("");
  const [paidAt, setPaidAt] = useState("");
  const [confirmAmount, setConfirmAmount] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (payout) {
      setMethod("bank_transfer");
      setReference("");
      setPaidAt(toLocalInput(new Date().toISOString()));
      setConfirmAmount(null);
      setNotes("");
      setError(null);
    }
  }, [payout]);

  const amountMatches = !!payout && confirmAmount === payout.amount;
  const paidAtIso = paidAt ? fromLocalInput(paidAt) : null;
  const inFuture = !!paidAtIso && Date.parse(paidAtIso) > Date.now() + 5 * 60_000;

  const save = useMutation({
    mutationFn: () =>
      apiPost<Payout>(`/cashback/${payout!.id}/mark-paid`, {
        method,
        payment_reference: reference.trim(),
        paid_at: paidAtIso ?? undefined,
        confirm_amount: confirmAmount,
        notes: notes.trim() || null,
      }),
    onSuccess: (r) => {
      onDone();
      notifySuccess(t("Payment recorded"), t("{amount} to {name} marked as paid.", { amount: formatVND(r.amount), name: r.customer_name }));
      onOpenChange(false);
    },
    onError: (e) => {
      if (isApiError(e) && (e.status === 400 || e.status === 409 || e.status === 422)) setError([e.message, ...e.detailLines].join(" — "));
      else notifyError(e, t("Could not record the payment"));
    },
  });

  return (
    <Dialog open={!!payout} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t("Record payment")}</DialogTitle>
          <DialogDescription>
            {t("Make the transfer first, outside the hub. Then record it here for {name} ({campaign}, slot #{slot}).", {
              name: payout?.customer_name ?? "",
              campaign: payout?.campaign_name ?? "",
              slot: payout?.slot_number ?? "",
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-baseline justify-between rounded-md border border-border bg-muted/40 px-3 py-2">
          <span className="text-sm text-muted-foreground">{t("Approved amount")}</span>
          <MoneyText value={payout?.amount} className="display text-xl text-cherry" />
        </div>
        <FormGrid>
          <FormField label={t("Method")} htmlFor="mp-method" required>
            <SelectField id="mp-method" value={method} onValueChange={setMethod} options={METHOD_OPTIONS} />
          </FormField>
          <FormField label={t("Paid at")} htmlFor="mp-at" required error={inFuture ? t("Cannot be in the future.") : null} hint={t("Studio time.")}>
            <Input id="mp-at" type="datetime-local" value={paidAt} max={toLocalInput(new Date().toISOString())} onChange={(e) => setPaidAt(e.target.value)} required />
          </FormField>
          <FormField label={t("Payment reference")} htmlFor="mp-ref" required className="sm:col-span-2" hint={t("Bank or wallet transaction ID. Stored encrypted.")}>
            <Input id="mp-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} autoComplete="off" />
          </FormField>
          <FormField
            label={t("Confirm amount")}
            htmlFor="mp-confirm"
            required
            className="sm:col-span-2"
            error={confirmAmount !== null && !amountMatches ? t("Must equal {amount} exactly.", { amount: formatVND(payout?.amount) }) : null}
            hint={t("Type the amount you transferred; it must match the approved amount.")}
          >
            <MoneyInput id="mp-confirm" value={confirmAmount} onChange={setConfirmAmount} />
          </FormField>
          <FormField label={t("Notes")} htmlFor="mp-notes" className="sm:col-span-2">
            <Textarea id="mp-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </FormField>
        </FormGrid>
        {error && <Notice tone="danger">{error}</Notice>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("Cancel")}
          </Button>
          <Hint label={amountMatches ? t("Records the payment; the hub does not transfer money") : t("Confirm the exact amount first")}>
            <span>
              <Button disabled={!method || reference.trim().length < 2 || !amountMatches || !paidAt || inFuture} loading={save.isPending} onClick={() => save.mutate()}>
                <Banknote /> {t("Record payment")}
              </Button>
            </span>
          </Hint>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
