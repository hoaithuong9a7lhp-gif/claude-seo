import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CONTENT_STATUSES, type ContentPillar, type CustomerLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, PILLAR_LABELS, humanize, t } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { KpiStrip, KpiTile } from "@/components/data/KpiTile";
import { Notice } from "@/components/data/Notice";
import { EmptyState } from "@/components/data/EmptyState";
import { ChartTooltip, axisProps } from "@/components/viz/ChartParts";
import { apiGet } from "@/lib/api";
import { CHART, SERIES, compactTick } from "@/lib/chart";
import { formatShortDate } from "@/lib/dates";
import { ChartCard, MeterList, pctOf, type DateRange } from "./parts";
import { TabSkeleton } from "./OverviewTab";

interface ContentAnalytics {
  range: DateRange;
  published_by_pillar: { pillar: string; count: number }[];
  status_counts: { status: string; count: number }[];
  published_weekly: { week_start: string; count: number }[];
  publish_jobs: { status: string; count: number }[];
  by_language: { language: string; count: number }[];
  by_generation_mode: { mode: string | null; count: number }[];
}

const MODE_LABELS: Record<string, string> = {
  human: t("Written by a person"),
  template: t("Template draft"),
  ai: t("AI-assisted draft"),
};

const JOB_LABELS: Record<string, string> = {
  queued: t("Queued"),
  running: t("Running"),
  succeeded: t("Published by API"),
  failed: t("Failed"),
  blocked: t("Blocked (integration not configured)"),
  cancelled: t("Cancelled"),
};

export function ContentTab({ range }: { range: DateRange }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["/analytics/content", range], queryFn: () => apiGet<ContentAnalytics>("/analytics/content", { ...range }) });
  if (error)
    return (
      <Notice tone="danger" title={t("Content analytics could not load")}>
        {error instanceof Error ? error.message : t("Unexpected error")}
      </Notice>
    );
  if (isLoading || !data) return <TabSkeleton />;

  const status = new Map(data.status_counts.map((r) => [r.status, r.count]));
  const jobs = new Map(data.publish_jobs.map((r) => [r.status, r.count]));
  const published = data.published_weekly.reduce((s, w) => s + w.count, 0);
  const created = data.by_generation_mode.reduce((s, r) => s + r.count, 0);
  const aiDrafts = data.by_generation_mode.find((r) => r.mode === "ai")?.count ?? 0;
  const problemJobs = (jobs.get("failed") ?? 0) + (jobs.get("blocked") ?? 0);

  return (
    <div className="space-y-6">
      <KpiStrip>
        <KpiTile label={t("Published in range")} value={formatNumber(published)} />
        <KpiTile label={t("Created in range")} value={formatNumber(created)} />
        <KpiTile label={t("In review now")} value={formatNumber(status.get("in_review") ?? 0)} href="/content?status=in_review" />
        <KpiTile label={t("Scheduled now")} value={formatNumber(status.get("scheduled") ?? 0)} href="/content?status=scheduled" />
        <KpiTile label={t("AI-assisted drafts")} value={pctOf(aiDrafts, created)} hint={t("{count} of {total}, all approved by a person", { count: formatNumber(aiDrafts), total: formatNumber(created) })} />
        <KpiTile
          label={t("Failed or blocked publishes")}
          value={<span className={problemJobs ? "text-danger" : undefined}>{formatNumber(problemJobs)}</span>}
          hint={problemJobs ? t("See the content items for the reason") : t("No publishing problems")}
          href={problemJobs ? "/content?status=failed" : undefined}
        />
      </KpiStrip>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ChartCard index="01" title={t("Published per week")} description={t("Posts marked published: by the Graph API, or by hand when a person completed the manual posting task.")}>
          {published === 0 ? (
            <EmptyState title={t("Nothing published in this range")} className="py-10" />
          ) : (
            <div className="h-64" role="img" aria-label={t("Bar chart of content published per week")}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.published_weekly} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="week_start" {...axisProps} tickFormatter={(v: string) => formatShortDate(v)} minTickGap={16} />
                  <YAxis {...axisProps} allowDecimals={false} tickFormatter={compactTick} width={44} />
                  <Tooltip cursor={{ fill: "rgba(57,41,35,0.04)" }} content={<ChartTooltip labelFormatter={(l) => t("Week of {date}", { date: formatShortDate(String(l)) })} />} />
                  <Bar dataKey="count" name={t("Published")} fill={SERIES[0]} maxBarSize={24} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
        <ChartCard index="02" title={t("Published by pillar")} description={t("Balance of the content mix.")}>
          <MeterList
            ariaLabel={t("Published content by pillar")}
            rows={data.published_by_pillar.map((r) => ({ key: r.pillar, label: PILLAR_LABELS[r.pillar as ContentPillar] ?? humanize(r.pillar), value: r.count }))}
            empty={t("Nothing published in this range")}
          />
        </ChartCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <ChartCard index="03" title={t("Pipeline now")} description={t("All active content by status.")}>
          <MeterList
            ariaLabel={t("Content by status")}
            labelWidth="8rem"
            rows={CONTENT_STATUSES.filter((s) => s !== "archived").map((s) => ({ key: s, label: humanize(s), value: status.get(s) ?? 0 }))}
            empty={t("No content yet")}
          />
        </ChartCard>
        <ChartCard index="04" title={t("How drafts were written")} description={t("Content created in this range.")}>
          <MeterList
            ariaLabel={t("Content by drafting method")}
            labelWidth="9.5rem"
            rows={data.by_generation_mode.map((r) => ({ key: r.mode ?? "unknown", label: MODE_LABELS[r.mode ?? ""] ?? t("Not recorded"), value: r.count }))}
            empty={t("No content created in this range")}
          />
          <p className="mt-3 text-[11.5px] text-muted-foreground">{t("Template drafts come from offline templates and are not AI generated. Every draft needs human approval before it is published.")}</p>
        </ChartCard>
        <ChartCard index="05" title={t("Language and publishing")} description={t("Primary caption language; publish attempts by result.")}>
          <MeterList
            ariaLabel={t("Content by primary language")}
            labelWidth="6rem"
            rows={data.by_language.map((r) => ({ key: r.language, label: LANGUAGE_LABELS[r.language as CustomerLanguage] ?? humanize(r.language), value: r.count }))}
            empty={t("No content created in this range")}
          />
          <h3 className="eyebrow mb-2 mt-5">{t("Publish attempts")}</h3>
          <MeterList
            ariaLabel={t("Publish attempts by result")}
            labelWidth="9.5rem"
            rows={data.publish_jobs.map((r) => ({ key: r.status, label: JOB_LABELS[r.status] ?? humanize(r.status), value: r.count }))}
            empty={t("No API publish attempts in this range")}
          />
        </ChartCard>
      </div>
    </div>
  );
}
