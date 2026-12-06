import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { LEAD_STATUSES, type CustomerLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, humanize } from "@/lib/i18n";
import { formatNumber, formatVND } from "@/lib/format";
import { KpiStrip, KpiTile } from "@/components/data/KpiTile";
import { Notice } from "@/components/data/Notice";
import { EmptyState } from "@/components/data/EmptyState";
import { Skeleton } from "@/components/ui/skeleton";
import { ChartLegend, ChartTooltip, axisProps } from "@/components/viz/ChartParts";
import { apiGet } from "@/lib/api";
import { CHART, SERIES, compactTick } from "@/lib/chart";
import { formatShortDate } from "@/lib/dates";
import { ChartCard, MeterList, pctOf, type DateRange } from "./parts";

interface Overview {
  range: DateRange;
  totals: {
    customers_new: number;
    bookings_completed: number;
    revenue: number;
    inquiries: number;
    referrals: number;
    consenting_new: number;
    consent_rate: number | null;
  };
  acquisition_weekly: { week_start: string; local: number; international: number }[];
  leads_by_source: { source: string; count: number }[];
  lead_funnel: { status: string; count: number }[];
  language_mix: { language: string; count: number }[];
  bookings_weekly: { week_start: string; completed: number; cancelled: number; no_show: number; revenue: number }[];
  inquiries_by_channel: { channel: string; count: number }[];
}

const weekLabel = (l: unknown) => `Week of ${formatShortDate(String(l))}`;
const cursor = { fill: "rgba(57,41,35,0.04)" };

export function OverviewTab({ range }: { range: DateRange }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["/analytics/overview", range], queryFn: () => apiGet<Overview>("/analytics/overview", { ...range }) });
  if (error)
    return (
      <Notice tone="danger" title="Analytics could not load">
        {error instanceof Error ? error.message : "Unexpected error"}
      </Notice>
    );
  if (isLoading || !data) return <TabSkeleton />;

  const t = data.totals;
  const funnel = new Map(data.lead_funnel.map((r) => [r.status, r.count]));
  const leadTotal = data.lead_funnel.reduce((s, r) => s + r.count, 0);
  const hasBookings = data.bookings_weekly.some((w) => w.completed + w.cancelled + w.no_show > 0);
  const hasCustomers = data.acquisition_weekly.some((w) => w.local + w.international > 0);

  return (
    <div className="space-y-6">
      <KpiStrip>
        <KpiTile label="New customers" value={formatNumber(t.customers_new)} />
        <KpiTile
          label="Agreed to be contacted"
          value={t.consent_rate === null ? "–" : `${Math.round(t.consent_rate * 100)}%`}
          hint={`${formatNumber(t.consenting_new)} of ${formatNumber(t.customers_new)} new customers`}
        />
        <KpiTile label="Inquiries" value={formatNumber(t.inquiries)} />
        <KpiTile label="Completed bookings" value={formatNumber(t.bookings_completed)} />
        <KpiTile label="Booking revenue" value={<span className="text-[22px]">{formatVND(t.revenue)}</span>} hint="Final or quoted price of completed bookings" />
        <KpiTile label="Referrals" value={formatNumber(t.referrals)} />
      </KpiStrip>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ChartCard index="01" title="New customers by week" description="Customer records created, by customer type.">
          {!hasCustomers ? (
            <EmptyState title="No customers recorded in this range" className="py-10" />
          ) : (
            <>
              <ChartLegend
                className="mb-3"
                items={[
                  { label: "Local", color: SERIES[0] },
                  { label: "International", color: SERIES[1] },
                ]}
              />
              <div className="h-64" role="img" aria-label="Stacked bar chart of new local and international customers per week">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.acquisition_weekly} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
                    <CartesianGrid vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="week_start" {...axisProps} tickFormatter={(v: string) => formatShortDate(v)} minTickGap={16} />
                    <YAxis {...axisProps} allowDecimals={false} tickFormatter={compactTick} width={44} />
                    <Tooltip cursor={cursor} content={<ChartTooltip labelFormatter={weekLabel} showTotal />} />
                    <Bar dataKey="local" name="Local" stackId="a" fill={SERIES[0]} maxBarSize={24} />
                    <Bar dataKey="international" name="International" stackId="a" fill={SERIES[1]} maxBarSize={24} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </ChartCard>
        <ChartCard index="02" title="Lead sources" description="Where new customers in this range first heard of Celie.">
          <MeterList
            ariaLabel="New customers by acquisition source"
            rows={data.leads_by_source.slice(0, 10).map((r) => ({ key: r.source, label: humanize(r.source), value: r.count }))}
          />
        </ChartCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard index="03" title="Bookings by week" description="By appointment date and outcome.">
          {!hasBookings ? (
            <EmptyState title="No bookings in this range" className="py-10" />
          ) : (
            <>
              <ChartLegend
                className="mb-3"
                items={[
                  { label: "Completed", color: SERIES[0] },
                  { label: "Cancelled", color: SERIES[1] },
                  { label: "No-show", color: SERIES[2] },
                ]}
              />
              <div className="h-60" role="img" aria-label="Stacked bar chart of completed, cancelled and no-show bookings per week">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.bookings_weekly} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
                    <CartesianGrid vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="week_start" {...axisProps} tickFormatter={(v: string) => formatShortDate(v)} minTickGap={16} />
                    <YAxis {...axisProps} allowDecimals={false} tickFormatter={compactTick} width={44} />
                    <Tooltip cursor={cursor} content={<ChartTooltip labelFormatter={weekLabel} showTotal />} />
                    <Bar dataKey="completed" name="Completed" stackId="b" fill={SERIES[0]} maxBarSize={24} />
                    <Bar dataKey="cancelled" name="Cancelled" stackId="b" fill={SERIES[1]} maxBarSize={24} />
                    <Bar dataKey="no_show" name="No-show" stackId="b" fill={SERIES[2]} maxBarSize={24} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </ChartCard>
        <ChartCard index="04" title="Revenue from completed bookings" description="Weekly total in VND.">
          {!hasBookings ? (
            <EmptyState title="No completed bookings in this range" className="py-10" />
          ) : (
            <div className="h-[17.5rem]" role="img" aria-label="Line chart of weekly revenue from completed bookings">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.bookings_weekly} margin={{ top: 8, right: 8, bottom: 0, left: -4 }}>
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="week_start" {...axisProps} tickFormatter={(v: string) => formatShortDate(v)} minTickGap={16} />
                  <YAxis {...axisProps} tickFormatter={compactTick} width={56} />
                  <Tooltip content={<ChartTooltip labelFormatter={weekLabel} valueFormatter={(v) => formatVND(Number(v))} />} />
                  <Line type="monotone" dataKey="revenue" name="Revenue" stroke={SERIES[0]} strokeWidth={CHART.lineWidth} dot={false} activeDot={{ r: 4, stroke: CHART.surface, strokeWidth: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <ChartCard index="05" title="Lead status" description="Current status of customers created in this range.">
          <MeterList
            ariaLabel="Customers by lead status"
            labelWidth="6.5rem"
            rows={LEAD_STATUSES.map((s) => {
              const n = funnel.get(s) ?? 0;
              return { key: s, label: humanize(s), value: n, display: `${formatNumber(n)} · ${pctOf(n, leadTotal)}` };
            })}
            empty="No customers in this range"
          />
        </ChartCard>
        <ChartCard index="06" title="Preferred language" description="Language each new customer prefers to be contacted in.">
          <MeterList
            ariaLabel="New customers by preferred language"
            labelWidth="6.5rem"
            rows={data.language_mix.map((r) => ({ key: r.language, label: LANGUAGE_LABELS[r.language as CustomerLanguage] ?? humanize(r.language), value: r.count }))}
            empty="No customers in this range"
          />
        </ChartCard>
        <ChartCard index="07" title="Inquiries by channel" description="Conversations logged in the community inbox.">
          <MeterList
            ariaLabel="Inquiries by channel"
            labelWidth="7.5rem"
            rows={data.inquiries_by_channel.map((r) => ({ key: r.channel, label: humanize(r.channel), value: r.count }))}
            empty="No inquiries in this range"
          />
        </ChartCard>
      </div>
    </div>
  );
}

export function TabSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-[92px] w-full" />
      <div className="grid gap-6 xl:grid-cols-2">
        <Skeleton className="h-80" />
        <Skeleton className="h-80" />
      </div>
    </div>
  );
}
