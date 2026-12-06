import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatNumber } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Notice } from "@/components/data/Notice";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { DataTable, type Column } from "@/components/data/DataTable";
import { Badge } from "@/components/ui/badge";
import { ChartLegend, ChartTooltip, axisProps } from "@/components/viz/ChartParts";
import { PlatformMark, platformLabel } from "@/components/social/PlatformMark";
import { apiGet } from "@/lib/api";
import { CHART, SERIES, compactTick } from "@/lib/chart";
import { formatShortDate } from "@/lib/dates";
import { useIntegrationStatus } from "@/lib/integrations";
import { ChartCard, type DateRange } from "./parts";
import { TabSkeleton } from "./OverviewTab";

interface MetricPoint {
  metric_date: string;
  followers: number | null;
  reach: number | null;
  impressions: number | null;
  engagements: number | null;
  source: "manual_entry" | "meta_insights";
}

interface ProfileAnalytics {
  id: string;
  display_name: string;
  platform: string;
  connection_status: string;
  sources: string[];
  latest_followers: number | null;
  follower_change: number | null;
  total_reach: number;
  series: MetricPoint[];
}

const SOURCE_LABELS: Record<string, string> = { manual_entry: t("Entered by hand"), meta_insights: "Meta Insights" };
const MAX_LINES = SERIES.length;

export function SocialTab({ range }: { range: DateRange }) {
  const integrations = useIntegrationStatus();
  const { data, isLoading, error } = useQuery({
    queryKey: ["/analytics/social", range],
    queryFn: () => apiGet<{ range: DateRange; profiles: ProfileAnalytics[] }>("/analytics/social", { ...range }),
  });

  // Colour follows the profile: assigned in the stable (alphabetical) order of profiles that have follower data.
  const charted = useMemo(() => (data?.profiles ?? []).filter((p) => p.series.some((s) => s.followers !== null)).slice(0, MAX_LINES), [data]);
  const colorOf = useMemo(() => new Map(charted.map((p, i) => [p.id, SERIES[i]])), [charted]);
  const lineData = useMemo(() => {
    const byDate = new Map<string, Record<string, number | string | null>>();
    for (const p of charted) {
      for (const s of p.series) {
        if (s.followers === null) continue;
        const row = byDate.get(s.metric_date) ?? { metric_date: s.metric_date };
        row[p.id] = s.followers;
        byDate.set(s.metric_date, row);
      }
    }
    return [...byDate.values()].sort((a, b) => String(a.metric_date).localeCompare(String(b.metric_date)));
  }, [charted]);

  if (error)
    return (
      <Notice tone="danger" title={t("Social analytics could not load")}>
        {error instanceof Error ? error.message : t("Unexpected error")}
      </Notice>
    );
  if (isLoading || !data) return <TabSkeleton />;

  const metaLive = integrations.data?.meta.mode === "live";
  const withData = data.profiles.filter((p) => p.series.length > 0).length;

  const columns: Column<ProfileAnalytics>[] = [
    {
      key: "profile",
      header: t("Profile"),
      cell: (p) => (
        <div className="flex min-w-0 items-center gap-2">
          {colorOf.has(p.id) && <span className="size-2.5 shrink-0 rounded-[2px]" style={{ background: colorOf.get(p.id) }} aria-hidden />}
          <PlatformMark platform={p.platform} />
          <div className="min-w-0">
            <div className="truncate font-medium">{p.display_name}</div>
            <div className="truncate text-[11.5px] text-muted-foreground">{platformLabel(p.platform)}</div>
          </div>
        </div>
      ),
    },
    { key: "connection", header: t("Connection"), cell: (p) => <StatusBadge status={p.connection_status} />, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    { key: "followers", header: t("Followers"), cell: (p) => <span className="num">{p.latest_followers === null ? "–" : formatNumber(p.latest_followers)}</span>, className: "text-right", headerClassName: "text-right" },
    {
      key: "change",
      header: t("Change"),
      cell: (p) =>
        p.follower_change === null ? (
          <span className="text-subtle">–</span>
        ) : (
          <span className={p.follower_change > 0 ? "num text-success" : p.follower_change < 0 ? "num text-danger" : "num text-muted-foreground"}>
            {p.follower_change > 0 ? "+" : ""}
            {formatNumber(p.follower_change)}
          </span>
        ),
      className: "text-right",
      headerClassName: "text-right",
    },
    { key: "reach", header: t("Reach in range"), cell: (p) => <span className="num">{p.series.length ? formatNumber(p.total_reach) : "–"}</span>, className: "hidden sm:table-cell text-right", headerClassName: "hidden sm:table-cell text-right" },
    {
      key: "source",
      header: t("Data source"),
      cell: (p) =>
        p.sources.length === 0 ? (
          <span className="text-xs text-subtle">{t("No metrics recorded")}</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {p.sources.map((s) => (
              <Badge key={s} tone={s === "meta_insights" ? "info" : "muted"}>
                {SOURCE_LABELS[s] ?? s}
              </Badge>
            ))}
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      {!metaLive && (
        <Notice tone="info" title={t("Meta Insights is not connected")}>
          {t('These figures are entered by hand on each profile\'s Metrics tab. Once the Meta integration is configured and a Page or Instagram business account is connected, a daily sync adds Insights data, labelled "Meta Insights".')}
        </Notice>
      )}
      <ChartCard
        index="01"
        title={t("Followers over time")}
        description={charted.length < withData ? t("Daily follower counts per profile (first {count} profiles).", { count: MAX_LINES }) : t("Daily follower counts per profile.")}
      >
        {charted.length === 0 ? (
          <EmptyState title={t("No follower counts recorded in this range")} description={t("Record metrics on a profile to start this chart.")} className="py-10" />
        ) : (
          <>
            {charted.length > 1 && <ChartLegend className="mb-3" items={charted.map((p) => ({ label: p.display_name, color: colorOf.get(p.id)! }))} />}
            <div className="h-72" role="img" aria-label={t("Line chart of followers per social profile over time")}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={lineData} margin={{ top: 8, right: 8, bottom: 0, left: -4 }}>
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="metric_date" {...axisProps} tickFormatter={(v: string) => formatShortDate(v)} minTickGap={24} />
                  <YAxis {...axisProps} tickFormatter={compactTick} width={52} domain={["auto", "auto"]} />
                  <Tooltip content={<ChartTooltip labelFormatter={(l) => formatShortDate(String(l))} />} />
                  {charted.map((p) => (
                    <Line
                      key={p.id}
                      type="monotone"
                      dataKey={p.id}
                      name={p.display_name}
                      stroke={colorOf.get(p.id)}
                      strokeWidth={CHART.lineWidth}
                      dot={lineData.length < 20 ? { r: 3, strokeWidth: 0, fill: colorOf.get(p.id) } : false}
                      activeDot={{ r: 4, stroke: CHART.surface, strokeWidth: 2 }}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </ChartCard>
      <DataTable
        columns={columns}
        rows={data.profiles}
        rowKey={(p) => p.id}
        loading={false}
        empty={<EmptyState title={t("No social profiles")} description={t("Add profiles in Social profiles to track them here.")} />}
      />
    </div>
  );
}
