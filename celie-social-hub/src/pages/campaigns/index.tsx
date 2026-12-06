import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Megaphone, Plus } from "lucide-react";
import { CAMPAIGN_STATUSES } from "@shared/constants";
import { formatVND } from "@/lib/format";
import { PageHeader, SectionHeading } from "@/components/data/PageHeader";
import { KpiStrip, KpiTile } from "@/components/data/KpiTile";
import { FilterBar } from "@/components/data/FilterBar";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { Notice } from "@/components/data/Notice";
import { MoneyText } from "@/components/data/Text";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { enumOptions } from "@/hooks/useListQuery";
import { apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CampaignFormDialog } from "./CampaignFormDialog";
import { economicsLine, type Campaign } from "./types";

export default function CampaignsPage() {
  const { can } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const status = searchParams.get("status") ?? undefined;
  const q = searchParams.get("q") ?? undefined;

  const { data, isLoading, error } = useQuery({
    queryKey: ["/campaigns", { status, q }],
    queryFn: () => apiGet<Campaign[]>("/campaigns", { status, q }),
  });
  const campaigns = data ?? [];

  const setFilter = (key: string, value: string | undefined) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const totals = campaigns.reduce(
    (acc, c) => ({
      active: acc.active + (c.status === "active" ? 1 : 0),
      slotsUsed: acc.slotsUsed + c.stats.slots_used,
      slots: acc.slots + c.total_slots,
      verified: acc.verified + c.stats.verified,
      awaiting: acc.awaiting + c.stats.service_completed + c.stats.pending_verification,
      pending: acc.pending + c.stats.cashback_pending_amount + c.stats.cashback_approved_amount,
      paid: acc.paid + c.stats.cashback_paid_amount,
    }),
    { active: 0, slotsUsed: 0, slots: 0, verified: 0, awaiting: 0, pending: 0, paid: 0 },
  );

  return (
    <>
      <PageHeader
        eyebrow={t("Customers")}
        title={t("Campaigns")}
        description={t("Limited-slot launch offers with configurable eligibility, manual verification and a clear sponsorship disclosure on every one.")}
        actions={
          can("campaigns:write") && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> {t("New campaign")}
            </Button>
          )
        }
      />

      <KpiStrip className="mb-6">
        <KpiTile label={t("Active campaigns")} value={totals.active} />
        <KpiTile label={t("Slots used")} value={`${totals.slotsUsed}/${totals.slots}`} hint={t("across listed campaigns")} />
        <KpiTile label={t("Awaiting verification")} value={totals.awaiting} hint={t("service recorded")} />
        <KpiTile label={t("Verified")} value={totals.verified} />
        <KpiTile label={t("Cashback pending")} value={formatVND(totals.pending)} hint={t("pending + approved")} href={can("cashback:read") ? "/cashback?status=pending,approved" : undefined} />
        <KpiTile label={t("Cashback paid")} value={formatVND(totals.paid)} href={can("cashback:read") ? "/cashback?status=paid" : undefined} />
      </KpiStrip>

      <SectionHeading index="01" title={t("All campaigns")} />
      <FilterBar
        q={q}
        onQueryChange={(v) => setFilter("q", v)}
        searchPlaceholder={t("Search campaigns")}
        filters={[{ key: "status", label: t("Status"), value: status, options: enumOptions(CAMPAIGN_STATUSES), onChange: (v) => setFilter("status", v) }]}
        onReset={() => setSearchParams(new URLSearchParams(), { replace: true })}
      />

      {error ? (
        <Notice tone="danger" title={t("Could not load campaigns")}>
          {error instanceof Error ? error.message : t("Unknown error")}
        </Notice>
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-56" />
          ))}
        </div>
      ) : campaigns.length === 0 ? (
        <EmptyState
          icon={<Megaphone />}
          title={status || q ? t("No campaigns match these filters") : t("No campaigns yet")}
          description={t("Create a draft, check its economics and eligibility, then activate it.")}
          action={
            can("campaigns:write") && !status && !q ? (
              <Button onClick={() => setCreating(true)}>
                <Plus /> {t("New campaign")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {campaigns.map((c) => (
            <CampaignCard key={c.id} campaign={c} />
          ))}
        </div>
      )}

      <CampaignFormDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function CampaignCard({ campaign: c }: { campaign: Campaign }) {
  const pct = c.total_slots ? Math.min(100, Math.round((c.stats.slots_used / c.total_slots) * 100)) : 0;
  const remaining = Math.max(0, c.total_slots - c.stats.slots_used);
  return (
    <Link
      to={`/campaigns/${c.id}`}
      className="group flex flex-col rounded-md border border-border bg-surface transition-colors hover:border-border-strong focus-visible:outline-offset-2"
    >
      <div className="flex items-start justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2">
            <StatusBadge status={c.status} />
            <span className="text-xs text-muted-foreground">
              {c.starts_at || c.ends_at ? `${formatDate(c.starts_at)} – ${c.ends_at ? formatDate(c.ends_at) : t("open-ended")}` : t("Dates not set")}
            </span>
          </div>
          <h3 className="display truncate text-xl font-medium leading-tight group-hover:text-cherry">{c.name}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{economicsLine(c)}</p>
        </div>
        <ArrowUpRight className="size-4 shrink-0 text-subtle group-hover:text-cherry" />
      </div>

      <div className="px-4 pb-3 pt-4">
        <div className="mb-1.5 flex items-baseline justify-between text-xs">
          <span className="text-muted-foreground">{t("Slots")}</span>
          <span className="num">
            <strong className="text-foreground">{c.stats.slots_used}</strong>
            <span className="text-muted-foreground"> / {c.total_slots}</span>
            <span className="ml-2 text-muted-foreground">{t("{n} left", { n: remaining })}</span>
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("Slots used")}>
          <div className={cn("h-full rounded-full", pct >= 100 ? "bg-cherry" : "bg-olive")} style={{ width: `${pct}%` }} />
        </div>
      </div>

      <dl className="mt-auto grid grid-cols-4 divide-x divide-border border-t border-border text-xs">
        <Stat label={t("Enrolled")} value={c.stats.enrolled} />
        <Stat label={t("Verified")} value={c.stats.verified} />
        <Stat label={t("Cashback pending")} value={<MoneyText value={c.stats.cashback_pending_amount + c.stats.cashback_approved_amount} />} />
        <Stat label={t("Paid")} value={<MoneyText value={c.stats.cashback_paid_amount} />} />
      </dl>
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="px-3 py-2">
      <dt className="truncate text-muted-foreground">{label}</dt>
      <dd className="num mt-0.5 text-sm font-medium text-foreground">{value}</dd>
    </div>
  );
}
