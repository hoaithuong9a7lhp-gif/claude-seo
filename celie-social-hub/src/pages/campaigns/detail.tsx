import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Calculator, MoreHorizontal, Pencil, ShieldCheck, UserPlus } from "lucide-react";
import { ENROLLMENT_STATUSES } from "@shared/constants";
import type { CashbackQuote } from "@shared/campaign";
import { formatVND } from "@/lib/format";
import { PageHeader, SectionHeading } from "@/components/data/PageHeader";
import { KpiStrip, KpiTile } from "@/components/data/KpiTile";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { Notice } from "@/components/data/Notice";
import { EmptyState } from "@/components/data/EmptyState";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { DateText, MoneyText } from "@/components/data/Text";
import { FormField } from "@/components/data/FormField";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, formatRelative } from "@/lib/dates";
import { humanize, t, tn, tx } from "@/lib/i18n";
import { notifyError, notifySuccess } from "@/lib/notify";
import { CampaignFormDialog } from "./CampaignFormDialog";
import { EnrollDialog } from "./EnrollDialog";
import { CancelEnrollmentDialog, CompleteServiceDialog, VerifyEnrollmentDialog } from "./EnrollmentDialogs";
import { MoneyInput } from "./fields";
import { CAMPAIGN_TRANSITIONS, type Campaign, type Enrollment, type ReferralLeader } from "./types";

const STATUS_COPY: Record<string, string> = {
  active: t("Activating opens enrollment. The economics and disclosure are checked first."),
  paused: t("Pausing stops new enrollments. Existing enrollments continue through verification."),
  ended: t("Ending closes the campaign for good. Ended campaigns can no longer be edited or reactivated."),
};

export default function CampaignDetailPage() {
  const { id = "" } = useParams();
  const { can } = useAuth();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<{ to: string; label: string; destructive?: boolean } | null>(null);
  const [completing, setCompleting] = useState<Enrollment | null>(null);
  const [verifying, setVerifying] = useState<Enrollment | null>(null);
  const [cancelling, setCancelling] = useState<Enrollment | null>(null);

  const { data: campaign, isLoading, error } = useQuery({
    queryKey: ["campaign", id],
    queryFn: () => apiGet<Campaign>(`/campaigns/${id}`),
    enabled: !!id,
  });

  const list = useListQuery<Enrollment>(`/campaigns/${id}/enrollments`, {
    pageSize: 50,
    enabled: !!id,
    mapParams: ({ tab: _tab, ...rest }) => rest,
  });
  const tab = list.params.tab ?? "enrollments";

  const referrals = useQuery({
    queryKey: [`/campaigns/${id}/referrals`],
    queryFn: () => apiGet<ReferralLeader[]>(`/campaigns/${id}/referrals`),
    enabled: !!id && tab === "referrals",
  });

  const changeStatus = useMutation({
    mutationFn: (status: string) => apiPost<Campaign>(`/campaigns/${id}/status`, { status }),
    onSuccess: (c) => {
      qc.setQueryData(["campaign", id], c);
      void qc.invalidateQueries({ queryKey: ["/campaigns"] });
      notifySuccess(
        c.status === "active"
          ? t("Campaign activated")
          : c.status === "paused"
            ? t("Campaign paused")
            : c.status === "ended"
              ? t("Campaign ended")
              : t("Campaign {status}", { status: humanize(c.status) }),
      );
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (error || !campaign) {
    return (
      <>
        <BackLink />
        <Notice tone="danger" title={t("Could not load the campaign")}>
          {error instanceof Error ? error.message : t("The campaign was not found.")}
        </Notice>
      </>
    );
  }

  const perms = campaign.permissions ?? { can_edit: can("campaigns:write"), can_verify: can("campaigns:verify"), can_approve_cashback: false, can_pay_cashback: false };
  const s = campaign.stats;
  const transitions = perms.can_edit ? (CAMPAIGN_TRANSITIONS[campaign.status] ?? []) : [];
  const remaining = Math.max(0, campaign.total_slots - s.slots_used);
  const canEnroll = perms.can_edit && can("customers:read") && campaign.status === "active" && remaining > 0;

  const columns: Column<Enrollment>[] = [
    { key: "slot", header: t("Slot"), sortKey: "slot_number", className: "w-16", cell: (e) => <span className="num font-medium">#{e.slot_number}</span> },
    {
      key: "customer",
      header: t("Customer"),
      cell: (e) => (
        <div className="min-w-0">
          <Link to={`/customers/${e.customer_id}`} className="font-medium text-foreground hover:text-cherry hover:underline" onClick={(ev) => ev.stopPropagation()}>
            {e.customer_name}
          </Link>
          <div className="truncate text-[11.5px] text-muted-foreground">
            {humanize(e.customer_type)}
            {e.referrer_name ? ` · ${t("referred by {name}", { name: e.referrer_name })}` : ""}
            {e.creator_name ? ` · ${t("creator {name}", { name: e.creator_name })}` : ""}
          </div>
        </div>
      ),
    },
    { key: "status", header: t("Status"), sortKey: "status", cell: (e) => <StatusBadge status={e.status} /> },
    { key: "service", header: t("Service value"), className: "text-right", headerClassName: "text-right", cell: (e) => <MoneyText value={e.service_value} /> },
    { key: "cashback", header: t("Cashback"), className: "text-right", headerClassName: "text-right", cell: (e) => <MoneyText value={e.cashback_amount} className="font-medium" /> },
    {
      key: "payout",
      header: t("Payout"),
      className: "hidden md:table-cell",
      headerClassName: "hidden md:table-cell",
      cell: (e) => (e.payout_status ? <StatusBadge status={e.payout_status} /> : <span className="text-subtle">—</span>),
    },
    {
      key: "collab",
      header: t("Collaboration"),
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
      cell: (e) =>
        e.collaboration_status ? (
          <div className="flex flex-col items-start gap-0.5">
            <StatusBadge status={e.collaboration_status} />
            {e.verification_due_at && !["verified", "rejected", "cancelled"].includes(e.collaboration_status) && (
              <span className={`text-[11.5px] ${Date.parse(e.verification_due_at) < Date.now() ? "text-danger" : "text-muted-foreground"}`} title={formatDate(e.verification_due_at)}>
                {t("due {when}", { when: formatRelative(e.verification_due_at) })}
              </span>
            )}
          </div>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    {
      key: "actions",
      header: <span className="sr-only">{t("Actions")}</span>,
      className: "w-10 text-right",
      cell: (e) => {
        const canComplete = perms.can_edit && e.status === "enrolled";
        const canVerify = perms.can_verify && ["service_completed", "pending_verification"].includes(e.status);
        const canCancel = perms.can_edit && !["cancelled", "rejected", "cashback_paid"].includes(e.status) && e.payout_status !== "paid";
        if (!canComplete && !canVerify && !canCancel) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("Actions for slot {n}", { n: e.slot_number })} onClick={(ev) => ev.stopPropagation()}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent onClick={(ev) => ev.stopPropagation()}>
              {canComplete && <DropdownMenuItem onSelect={() => setCompleting(e)}>{t("Record completed service…")}</DropdownMenuItem>}
              {canVerify && (
                <DropdownMenuItem onSelect={() => setVerifying(e)}>
                  <ShieldCheck /> {t("Verify or reject…")}
                </DropdownMenuItem>
              )}
              {canCancel && (
                <>
                  {(canComplete || canVerify) && <DropdownMenuSeparator />}
                  <DropdownMenuItem destructive onSelect={() => setCancelling(e)}>
                    {t("Cancel enrollment…")}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  return (
    <>
      <BackLink />
      <PageHeader
        eyebrow={t("Campaign")}
        title={campaign.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={campaign.status} />
            <span>
              {campaign.starts_at || campaign.ends_at ? `${formatDate(campaign.starts_at)} – ${campaign.ends_at ? formatDate(campaign.ends_at) : t("open-ended")}` : t("Dates not set")}
            </span>
          </span>
        }
        actions={
          <>
            {transitions.map((tr) => (
              <Button key={tr.to} variant={tr.destructive ? "outline" : tr.to === "active" ? "default" : "outline"} onClick={() => setPendingStatus(tr)}>
                {tr.label}
              </Button>
            ))}
            {perms.can_edit && campaign.status !== "ended" && (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil /> {t("Edit")}
              </Button>
            )}
          </>
        }
      />

      <Notice tone="policy" title={t("Sponsorship disclosure")} className="mb-6">
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">{campaign.disclosure_text}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("Every sponsored post must carry this disclosure. Reviews and ratings, including Google reviews, are never required.")}
        </p>
      </Notice>

      <KpiStrip className="mb-6">
        <KpiTile label={t("Slots used")} value={`${s.slots_used}/${campaign.total_slots}`} hint={t("{n} remaining", { n: remaining })} />
        <KpiTile label={t("Awaiting service")} value={s.enrolled} />
        <KpiTile label={t("Awaiting verification")} value={s.service_completed + s.pending_verification} />
        <KpiTile label={t("Verified")} value={s.verified} hint={s.rejected ? t("{n} rejected", { n: s.rejected }) : undefined} />
        <KpiTile label={t("Cashback pending")} value={formatVND(s.cashback_pending_amount + s.cashback_approved_amount)} hint={t("{amount} approved", { amount: formatVND(s.cashback_approved_amount) })} href={can("cashback:read") ? `/cashback?campaign_id=${campaign.id}&status=pending,approved` : undefined} />
        <KpiTile label={t("Cashback paid")} value={formatVND(s.cashback_paid_amount)} hint={tn(s.cashback_paid_count, "{n} payout", "{n} payouts")} href={can("cashback:read") ? `/cashback?campaign_id=${campaign.id}&status=paid` : undefined} />
      </KpiStrip>

      <div className="mb-8 grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <EconomicsCard campaign={campaign} />
        <QuoteCard campaign={campaign} />
      </div>

      <Tabs value={tab} onValueChange={(v) => list.setParams({ tab: v === "enrollments" ? undefined : v, status: undefined, q: undefined })}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <TabsList>
            <TabsTrigger value="enrollments">
              {t("Enrollments")} <Badge tone="muted">{s.total_enrollments}</Badge>
            </TabsTrigger>
            <TabsTrigger value="referrals">
              {t("Referrals")} <Badge tone="muted">{s.referrals}</Badge>
            </TabsTrigger>
          </TabsList>
          {perms.can_edit && (
            <Button onClick={() => setEnrolling(true)} disabled={!canEnroll} title={canEnroll ? undefined : campaign.status !== "active" ? t("Activate the campaign to enroll customers") : t("No slots remaining")}>
              <UserPlus /> {t("Enroll customer")}
            </Button>
          )}
        </div>

        <TabsContent value="enrollments">
          {perms.can_edit && campaign.status !== "active" && (
            <p className="mb-3 text-xs text-muted-foreground">{t("Enrollment opens when the campaign is active.")}</p>
          )}
          <FilterBar
            q={list.params.q}
            onQueryChange={(v) => list.setParam("q", v)}
            searchPlaceholder={t("Customer, referral code or creator handle")}
            filters={[{ key: "status", label: t("Status"), value: list.params.status, options: enumOptions(ENROLLMENT_STATUSES), onChange: (v) => list.setParam("status", v) }]}
            onReset={() => list.setParams({ q: undefined, status: undefined })}
          />
          <DataTable
            columns={columns}
            rows={list.rows}
            rowKey={(r) => r.id}
            loading={list.isLoading}
            sort={list.params.sort}
            order={list.params.order as "asc" | "desc" | undefined}
            onSortChange={(sort, order) => list.setParams({ sort, order })}
            empty={
              <EmptyState
                title={list.params.q || list.params.status ? t("No enrollments match these filters") : t("No enrollments yet")}
                description={campaign.status === "active" ? t("Enroll customers after checking their eligibility.") : t("Activate the campaign to start enrolling customers.")}
              />
            }
          />
          {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}
        </TabsContent>

        <TabsContent value="referrals">
          <SectionHeading title={t("Referral leaderboard")} />
          {!campaign.referral_enabled && <Notice className="mb-3">{t("Referral attribution is turned off for this campaign.")}</Notice>}
          {referrals.isLoading ? (
            <Skeleton className="h-40" />
          ) : (referrals.data ?? []).length === 0 ? (
            <EmptyState title={t("No referrals yet")} description={t("Referrals appear when an enrolled customer used another customer's referral code.")} />
          ) : (
            <div className="rounded-md border border-border bg-surface">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">#</TableHead>
                    <TableHead>{t("Referrer")}</TableHead>
                    <TableHead>{t("Code")}</TableHead>
                    <TableHead className="text-right">{t("Referrals")}</TableHead>
                    <TableHead className="text-right">{t("Qualified")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {referrals.data!.map((r, i) => (
                    <TableRow key={r.customer_id}>
                      <TableCell className="num text-muted-foreground">{i + 1}</TableCell>
                      <TableCell>
                        <Link to={`/customers/${r.customer_id}`} className="font-medium hover:text-cherry hover:underline">
                          {r.display_name}
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{r.referral_code ?? "—"}</TableCell>
                      <TableCell className="num text-right">{r.referrals}</TableCell>
                      <TableCell className="num text-right font-medium">{r.qualified}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
                {t("A referral qualifies when the referred customer's enrollment is verified. Referral attribution never depends on reviews or ratings.")}
              </p>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <CampaignFormDialog open={editing} onOpenChange={setEditing} campaign={campaign} />
      <EnrollDialog open={enrolling} onOpenChange={setEnrolling} campaign={campaign} />
      <CompleteServiceDialog enrollment={completing} campaign={campaign} onOpenChange={(o) => !o && setCompleting(null)} />
      <VerifyEnrollmentDialog enrollment={verifying} campaign={campaign} onOpenChange={(o) => !o && setVerifying(null)} />
      <CancelEnrollmentDialog enrollment={cancelling} campaign={campaign} onOpenChange={(o) => !o && setCancelling(null)} />
      <ConfirmDialog
        open={!!pendingStatus}
        onOpenChange={(o) => !o && setPendingStatus(null)}
        title={t("{action} “{name}”?", { action: pendingStatus?.label ?? "", name: campaign.name })}
        description={pendingStatus ? STATUS_COPY[pendingStatus.to] : undefined}
        confirmLabel={pendingStatus?.label}
        destructive={pendingStatus?.destructive}
        onConfirm={async () => {
          try {
            await changeStatus.mutateAsync(pendingStatus!.to);
          } catch (e) {
            notifyError(e, t("Could not change the campaign status"));
            throw e;
          }
        }}
      />
    </>
  );
}

function BackLink() {
  return (
    <Link to="/campaigns" className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-cherry">
      <ArrowLeft className="size-3.5" /> {t("All campaigns")}
    </Link>
  );
}

function EconomicsCard({ campaign: c }: { campaign: Campaign }) {
  const crit = c.eligibility_criteria;
  const rules: string[] = [
    crit.new_customers_only ? t("New customers only (no completed visits)") : t("New and returning customers"),
    crit.customer_types.length ? t("Customer type: {types}", { types: crit.customer_types.map(humanize).join(", ") }) : t("Any customer type"),
    crit.allowed_areas.length ? t("Areas: {areas}", { areas: crit.allowed_areas.join(", ") }) : t("Any area"),
    crit.eligible_service_categories.length ? t("Services: {services}", { services: crit.eligible_service_categories.map(humanize).join(", ") }) : t("Any service"),
    ...(crit.requires_marketing_consent ? [t("Marketing consent required")] : []),
    ...(crit.requires_referral_code ? [t("Referral code required")] : []),
    ...(crit.requires_creator_collaboration ? [t("Agreed creator collaboration required")] : []),
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Economics & eligibility")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="display text-2xl leading-snug">
          {tx("Pay {price} effective; cashback up to {cashback}.", {
            price: <span className="num text-cherry">{formatVND(c.effective_price)}</span>,
            cashback: <span className="num text-cherry">{formatVND(c.max_cashback)}</span>,
          })}
        </p>
        <dl className="grid grid-cols-3 gap-3 border-y border-border py-3 text-sm">
          <Fact label={t("Max eligible service")}>
            <MoneyText value={c.max_service_value} />
          </Fact>
          <Fact label={t("Effective price")}>
            <MoneyText value={c.effective_price} />
          </Fact>
          <Fact label={t("Max cashback")}>
            <MoneyText value={c.max_cashback} />
          </Fact>
        </dl>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {rules.map((r) => (
            <li key={r} className="flex gap-2">
              <span className="mt-2 size-1 shrink-0 rounded-full bg-cherry" />
              {r}
            </li>
          ))}
        </ul>
        <dl className="grid grid-cols-3 gap-3 text-sm">
          <Fact label={t("Verification window")}>{tn(c.verification_window_days, "{n} day", "{n} days")}</Fact>
          <Fact label={t("Creator verification")}>{c.requires_creator_verification ? t("Required") : t("Not required")}</Fact>
          <Fact label={t("Referrals")}>{c.referral_enabled ? t("Tracked") : t("Off")}</Fact>
        </dl>
        {c.description && <p className="text-sm text-muted-foreground">{c.description}</p>}
        {c.terms && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">{t("Terms")}</summary>
            <p className="mt-2 whitespace-pre-wrap">{c.terms}</p>
          </details>
        )}
        <p className="text-[11.5px] text-muted-foreground">
          {tx("Created {created} · updated {updated}", {
            created: <DateText value={c.created_at} withTime={false} />,
            updated: <DateText value={c.updated_at} relative />,
          })}
        </p>
      </CardContent>
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}

function QuoteCard({ campaign }: { campaign: Campaign }) {
  const [value, setValue] = useState<number | null>(campaign.max_service_value);
  const quote = useMutation({
    mutationFn: (service_value: number) => apiPost<CashbackQuote>(`/campaigns/${campaign.id}/cashback-quote`, { service_value }),
    onError: (e) => notifyError(e, t("Could not calculate the cashback")),
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (value !== null) quote.mutate(value);
  }
  const q = quote.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          <Calculator className="size-3.5" /> {t("Cashback calculator")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <form onSubmit={onSubmit} className="flex items-end gap-2">
          <FormField label={t("Service value")} htmlFor="qc-value" className="flex-1">
            <MoneyInput id="qc-value" value={value} onChange={setValue} />
          </FormField>
          <Button type="submit" variant="outline" loading={quote.isPending} disabled={value === null}>
            {t("Calculate")}
          </Button>
        </form>
        {q ? (
          <dl className="divide-y divide-border rounded-md border border-border text-sm">
            <QuoteRow label={t("Service value")} value={q.service_value} />
            <QuoteRow
              label={t("Eligible value")}
              value={q.eligible_value}
              hint={q.over_cap_amount > 0 ? t("{amount} above the cap", { amount: formatVND(q.over_cap_amount) }) : undefined}
            />
            <QuoteRow label={t("Cashback")} value={q.cashback} strong />
            <QuoteRow label={t("Customer pays")} value={q.customer_net_cost} />
          </dl>
        ) : (
          <p className="text-xs text-muted-foreground">
            {t("Enter what a service costs to see the cashback and what the customer pays after it, as the server calculates it.")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function QuoteRow({ label, value, hint, strong }: { label: string; value: number; hint?: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-3 py-1.5">
      <dt className="text-muted-foreground">
        {label}
        {hint && <span className="ml-1.5 text-[11.5px] text-subtle">{hint}</span>}
      </dt>
      <dd>
        <MoneyText value={value} className={strong ? "font-semibold text-cherry" : undefined} />
      </dd>
    </div>
  );
}
