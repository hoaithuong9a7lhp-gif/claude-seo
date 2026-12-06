import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Megaphone } from "lucide-react";
import { humanize, t } from "@/lib/i18n";
import { formatNumber, formatVND } from "@/lib/format";
import { Notice } from "@/components/data/Notice";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { apiGet } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { MeterList, StatGrid, pctOf } from "./parts";
import { TabSkeleton } from "./OverviewTab";

interface CampaignAnalytics {
  id: string;
  name: string;
  status: string;
  total_slots: number;
  max_cashback: number;
  effective_price: number;
  max_service_value: number;
  starts_at: string | null;
  ends_at: string | null;
  stats: {
    slots_used: number;
    total_enrollments: number;
    cancelled: number;
    verified: number;
    rejected: number;
    pending_verification: number;
    cashback_pending_amount: number;
    cashback_approved_amount: number;
    cashback_paid_amount: number;
    cashback_paid_count: number;
    referrals: number;
    referrals_qualified: number;
  };
  funnel: { stage: string; count: number }[];
  enrollments_by_source: { source: string; count: number }[];
  enrollments_by_type: { customer_type: string; count: number }[];
  average_service_value: number | null;
  total_service_value: number;
}

const STAGE_LABELS: Record<string, string> = {
  enrolled: t("Enrolled"),
  service_completed: t("Service done"),
  verified: t("Verified"),
  cashback_paid: t("Cashback paid"),
};

export function CampaignsTab() {
  const { data, isLoading, error } = useQuery({ queryKey: ["/analytics/campaigns"], queryFn: () => apiGet<CampaignAnalytics[]>("/analytics/campaigns") });
  if (error)
    return (
      <Notice tone="danger" title={t("Campaign analytics could not load")}>
        {error instanceof Error ? error.message : t("Unexpected error")}
      </Notice>
    );
  if (isLoading || !data) return <TabSkeleton />;
  if (data.length === 0)
    return (
      <Card>
        <EmptyState icon={<Megaphone />} title={t("No campaigns yet")} description={t("Campaign funnels appear here once a campaign has been created.")} className="py-12" />
      </Card>
    );

  return (
    <div className="space-y-6">
      <Notice tone="policy">
        {t("All campaign figures cover the whole campaign, whatever the date range. Cashback is approved and paid by people after manual verification. It never depends on a review or rating.")}
      </Notice>
      {data.map((k) => (
        <CampaignCard key={k.id} k={k} />
      ))}
    </div>
  );
}

function CampaignCard({ k }: { k: CampaignAnalytics }) {
  const s = k.stats;
  const enrolled = k.funnel[0]?.count ?? 0;
  const committed = s.cashback_pending_amount + s.cashback_approved_amount;
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="display truncate text-xl">{k.name}</h2>
            <StatusBadge status={k.status} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {k.starts_at ? formatDate(k.starts_at) : t("No start date")} – {k.ends_at ? formatDate(k.ends_at) : t("open-ended")} ·{" "}
            {t("service up to {max}, customer pays {price}, cashback up to {cashback}", {
              max: formatVND(k.max_service_value),
              price: formatVND(k.effective_price),
              cashback: formatVND(k.max_cashback),
            })}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to={`/campaigns/${k.id}`}>
            {t("Open campaign")} <ArrowRight />
          </Link>
        </Button>
      </div>
      <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-5">
          <StatGrid
            items={[
              { label: t("Slots used"), value: `${formatNumber(s.slots_used)} / ${formatNumber(k.total_slots)}`, hint: t("{pct} of slots", { pct: pctOf(s.slots_used, k.total_slots) }) },
              { label: t("Verified"), value: formatNumber(s.verified), hint: s.pending_verification ? t("{count} awaiting verification", { count: formatNumber(s.pending_verification) }) : undefined },
              { label: t("Cashback paid"), value: formatVND(s.cashback_paid_amount), hint: t("{count} payouts", { count: formatNumber(s.cashback_paid_count) }) },
              { label: t("Cashback committed"), value: formatVND(committed), hint: t("Pending or approved, not yet paid") },
              { label: t("Average service value"), value: k.average_service_value ? formatVND(k.average_service_value) : "–" },
              { label: t("Referrals"), value: formatNumber(s.referrals), hint: t("{count} qualified", { count: formatNumber(s.referrals_qualified) }) },
            ]}
          />
          <div>
            <h3 className="eyebrow mb-2">{t("Participant funnel")}</h3>
            <MeterList
              ariaLabel={t("{name} participant funnel", { name: k.name })}
              labelWidth="7.5rem"
              max={Math.max(enrolled, 1)}
              rows={k.funnel.map((f) => ({ key: f.stage, label: STAGE_LABELS[f.stage] ?? humanize(f.stage), value: f.count, display: `${formatNumber(f.count)} · ${pctOf(f.count, enrolled)}` }))}
              empty={t("No enrollments yet")}
            />
            {s.rejected > 0 && <p className="mt-2 text-xs text-muted-foreground">{t("{count} enrollments were rejected at verification.", { count: formatNumber(s.rejected) })}</p>}
          </div>
        </div>
        <div className="space-y-5">
          <div>
            <h3 className="eyebrow mb-2">{t("Participants by type")}</h3>
            <MeterList
              ariaLabel={t("Enrollments by customer type")}
              labelWidth="6.5rem"
              rows={k.enrollments_by_type.map((r) => ({ key: r.customer_type, label: humanize(r.customer_type), value: r.count }))}
              empty={t("No enrollments yet")}
            />
          </div>
          <div>
            <h3 className="eyebrow mb-2">{t("Participants by source")}</h3>
            <MeterList
              ariaLabel={t("Enrollments by acquisition source")}
              labelWidth="6.5rem"
              rows={k.enrollments_by_source.slice(0, 8).map((r) => ({ key: r.source, label: humanize(r.source), value: r.count }))}
              empty={t("No enrollments yet")}
            />
          </div>
        </div>
      </div>
    </Card>
  );
}
