import { useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, CalendarCheck, ListChecks, Megaphone } from "lucide-react";
import { CONTENT_STATUSES } from "@shared/constants";
import { humanize, t, tn, tServer } from "@/lib/i18n";
import { formatNumber, formatVND } from "@/lib/format";
import { PageHeader } from "@/components/data/PageHeader";
import { KpiStrip, KpiTile } from "@/components/data/KpiTile";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { Notice } from "@/components/data/Notice";
import { ChartLegend, ChartTooltip, axisProps } from "@/components/viz/ChartParts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet, apiPatch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CHART, SERIES, compactTick } from "@/lib/chart";
import { formatLongDay, formatShortDate, formatTime, todayStudio, STUDIO_TZ } from "@/lib/dates";
import type { IntegrationInfo } from "@/lib/integrations";
import { notifyError } from "@/lib/notify";
import { cn } from "@/lib/utils";

interface DashboardTask {
  id: string;
  title: string;
  category: string;
  status: string;
  priority: string;
  assigned_to_name: string | null;
  related_count: number | null;
  link_path: string | null;
}

interface DashboardData {
  kpis: {
    customers_total: number;
    customers_new_7d: number;
    local_customers: number;
    international_customers: number;
    consenting_customers: number;
    upcoming_bookings_7d: number;
    open_inquiries: number;
    content_in_review: number;
    content_scheduled_7d: number;
    cashback_pending_amount: number;
    cashback_pending_count: number;
    active_creators: number;
  };
  campaign: {
    id: string;
    name: string;
    status: string;
    total_slots: number;
    slots_used: number;
    verified: number;
    cashback_paid_amount: number;
  } | null;
  tasks_today: DashboardTask[];
  upcoming_bookings: { id: string; scheduled_at: string; customer_name: string; service_name: string | null; status: string; technician: string | null }[];
  content_pipeline: { status: string; count: number }[];
  acquisition_weekly: { week_start: string; local: number; international: number }[];
  leads_by_source: { source: string; count: number }[];
  integrations?: Record<string, IntegrationInfo>;
}

const DASHBOARD_KEY = ["dashboard"] as const;

function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: STUDIO_TZ }).format(new Date()));
  if (hour < 12) return t("Good morning");
  if (hour < 18) return t("Good afternoon");
  return t("Good evening");
}

export default function DashboardPage() {
  const { me, can } = useAuth();
  const { data, isLoading, error } = useQuery({ queryKey: DASHBOARD_KEY, queryFn: () => apiGet<DashboardData>("/dashboard"), refetchInterval: 120_000 });
  const firstName = me?.user.display_name.split(" ")[0] ?? "";

  return (
    <>
      <PageHeader
        eyebrow={formatLongDay(todayStudio())}
        title={`${greeting()}${firstName ? `, ${firstName}` : ""}`}
        description={me?.branch ? t("{branch} — here is what needs a human today.", { branch: me.branch.name }) : t("Here is what needs a human today.")}
      />
      {error ? (
        <Notice tone="danger" title={t("The dashboard could not load")}>
          {error instanceof Error ? error.message : t("Unexpected error")}
        </Notice>
      ) : isLoading || !data ? (
        <DashboardSkeleton />
      ) : (
        <div className="space-y-8">
          <KpiStrip>
            <KpiTile
              label={t("Customers")}
              value={formatNumber(data.kpis.customers_total)}
              delta={data.kpis.customers_new_7d > 0 ? { value: `+${formatNumber(data.kpis.customers_new_7d)}`, direction: "up", good: true, period: t("this week") } : undefined}
              hint={data.kpis.customers_new_7d > 0 ? undefined : t("No new customers this week")}
              href={can("customers:read") ? "/customers/local" : undefined}
            />
            <KpiTile label={t("Bookings, next 7 days")} value={formatNumber(data.kpis.upcoming_bookings_7d)} href={can("bookings:read") ? "/bookings" : undefined} />
            <KpiTile
              label={t("Open inquiries")}
              value={formatNumber(data.kpis.open_inquiries)}
              hint={data.kpis.open_inquiries > 0 ? t("Waiting for a reply") : t("Inbox clear")}
              href={can("community:read") ? "/community" : undefined}
            />
            <KpiTile
              label={t("Content in review")}
              value={formatNumber(data.kpis.content_in_review)}
              hint={t("{n} scheduled next 7 days", { n: formatNumber(data.kpis.content_scheduled_7d) })}
              href={can("content:read") ? "/content?status=in_review" : undefined}
            />
            <KpiTile
              label={t("Cashback pending")}
              value={<span className="text-[22px]">{formatVND(data.kpis.cashback_pending_amount)}</span>}
              hint={t("{n} awaiting approval or payment", { n: formatNumber(data.kpis.cashback_pending_count) })}
              href={can("cashback:read") ? "/cashback" : undefined}
            />
            <KpiTile label={t("Active creators")} value={formatNumber(data.kpis.active_creators)} href={can("creators:read") ? "/creators" : undefined} />
          </KpiStrip>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <TodayTasks tasks={data.tasks_today} canWrite={can("tasks:write")} />
            <CampaignPanel campaign={data.campaign} />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <AcquisitionChart data={data.acquisition_weekly} kpis={data.kpis} />
            <LeadsBySource data={data.leads_by_source} />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <ContentPipeline data={data.content_pipeline} />
            <UpcomingBookings data={data.upcoming_bookings} />
          </div>
        </div>
      )}
    </>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-[92px] w-full" />
      <div className="grid gap-6 xl:grid-cols-2">
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
      </div>
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

function TodayTasks({ tasks, canWrite }: { tasks: DashboardTask[]; canWrite: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toggle = useMutation({
    mutationFn: (task: DashboardTask) => apiPatch(`/tasks/${task.id}`, { status: task.status === "done" ? "todo" : "done" }),
    onMutate: async (task) => {
      await qc.cancelQueries({ queryKey: DASHBOARD_KEY });
      const prev = qc.getQueryData<DashboardData>(DASHBOARD_KEY);
      if (prev) {
        qc.setQueryData<DashboardData>(DASHBOARD_KEY, {
          ...prev,
          tasks_today: prev.tasks_today.map((x) => (x.id === task.id ? { ...x, status: task.status === "done" ? "todo" : "done" } : x)),
        });
      }
      return { prev };
    },
    onError: (err, _t, ctx) => {
      if (ctx?.prev) qc.setQueryData(DASHBOARD_KEY, ctx.prev);
      notifyError(err, t("Could not update the task"));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: DASHBOARD_KEY });
      void qc.invalidateQueries({ queryKey: ["/tasks"] });
    },
  });
  const done = tasks.filter((task) => task.status === "done").length;

  return (
    <Card>
      <CardHeader className="items-center">
        <div>
          <CardTitle>{t("Today's work plan")}</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {tasks.length ? t("{done} of {total} done · every task is done by a person", { done, total: tasks.length }) : t("Every task is done by a person")}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link to="/tasks">
            {t("All tasks")} <ArrowRight />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {tasks.length === 0 ? (
          <EmptyState icon={<ListChecks />} title={t("Nothing assigned to you today")} description={t("Tasks for other people are in Daily tasks, where you can also generate today's plan or add a task.")} className="py-10" />
        ) : (
          <ul className="divide-y divide-border">
            {tasks.slice(0, 8).map((task) => (
              <li key={task.id} className="flex items-start gap-3 px-4 py-2.5">
                <Checkbox
                  className="mt-0.5"
                  checked={task.status === "done"}
                  disabled={!canWrite || task.status === "skipped"}
                  onCheckedChange={() => toggle.mutate(task)}
                  aria-label={task.status === "done" ? t('Mark "{title}" as not done', { title: tServer(task.title) }) : t('Mark "{title}" as done', { title: tServer(task.title) })}
                />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={!task.link_path}
                    onClick={() => task.link_path && navigate(task.link_path)}
                    className={cn(
                      "block max-w-full truncate text-left text-sm",
                      task.status === "done" ? "text-muted-foreground line-through" : "text-foreground",
                      task.link_path && "hover:text-cherry hover:underline",
                    )}
                  >
                    {tServer(task.title)}
                  </button>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-muted-foreground">
                    <span>{humanize(task.category)}</span>
                    {task.related_count ? <span className="num">· {t("{n} items", { n: formatNumber(task.related_count) })}</span> : null}
                    {task.assigned_to_name && <span>· {task.assigned_to_name}</span>}
                  </div>
                </div>
                {task.priority === "high" && <StatusBadge status="high" label={humanize("high")} />}
              </li>
            ))}
          </ul>
        )}
        {tasks.length > 8 && <div className="border-t border-border px-4 py-2 text-xs text-muted-foreground">{t("+{n} more in Daily tasks", { n: tasks.length - 8 })}</div>}
      </CardContent>
    </Card>
  );
}

function CampaignPanel({ campaign }: { campaign: DashboardData["campaign"] }) {
  if (!campaign) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("Campaign")}</CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyState icon={<Megaphone />} title={t("No active campaign")} description={t("Activate a campaign to track slots, verification and cashback here.")} className="py-8" />
        </CardContent>
      </Card>
    );
  }
  const pct = campaign.total_slots > 0 ? Math.min(100, Math.round((campaign.slots_used / campaign.total_slots) * 100)) : 0;
  const remaining = Math.max(0, campaign.total_slots - campaign.slots_used);
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div>
          <p className="eyebrow">{t("Current campaign")}</p>
          <CardTitle className="mt-1 text-xl">{campaign.name}</CardTitle>
        </div>
        <StatusBadge status={campaign.status} />
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-5">
        <div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-muted-foreground">{t("Slots used")}</span>
            <span className="num font-medium">
              {formatNumber(campaign.slots_used)} <span className="text-muted-foreground">/ {formatNumber(campaign.total_slots)}</span>
            </span>
          </div>
          <div
            className="mt-2 h-2 overflow-hidden rounded-full bg-cream-dark"
            role="progressbar"
            aria-valuenow={campaign.slots_used}
            aria-valuemin={0}
            aria-valuemax={campaign.total_slots}
            aria-label={t("Campaign slots used")}
          >
            <div className="h-full rounded-full bg-cherry" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">{remaining > 0 ? tn(remaining, "{n} slot remaining", "{n} slots remaining") : t("All slots are taken")}</p>
        </div>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border">
          <div className="bg-surface px-3 py-2.5">
            <dt className="text-xs text-muted-foreground">{t("Verified participants")}</dt>
            <dd className="display num mt-0.5 text-xl">{formatNumber(campaign.verified)}</dd>
          </div>
          <div className="bg-surface px-3 py-2.5">
            <dt className="text-xs text-muted-foreground">{t("Cashback paid")}</dt>
            <dd className="display num mt-0.5 text-xl">{formatVND(campaign.cashback_paid_amount)}</dd>
          </div>
        </dl>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("Cashback is approved and paid by a person after verification. Campaign posts carry a sponsorship disclosure; reviews are never a condition.")}
        </p>
        <div className="mt-auto">
          <Button asChild variant="outline" size="sm">
            <Link to={`/campaigns/${campaign.id}`}>
              {t("Open campaign")} <ArrowRight />
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function AcquisitionChart({ data, kpis }: { data: DashboardData["acquisition_weekly"]; kpis: DashboardData["kpis"] }) {
  const total = kpis.local_customers + kpis.international_customers;
  const consentPct = kpis.customers_total > 0 ? Math.round((kpis.consenting_customers / kpis.customers_total) * 100) : 0;
  return (
    <Card>
      <CardHeader className="block">
        <NumberedTitle index="01">{t("New customers by week")}</NumberedTitle>
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">{t("Local")}</dt>
            <dd className="num font-medium">
              {formatNumber(kpis.local_customers)}
              {total > 0 && <span className="ml-1 text-xs font-normal text-muted-foreground">{Math.round((kpis.local_customers / total) * 100)}%</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("International")}</dt>
            <dd className="num font-medium">
              {formatNumber(kpis.international_customers)}
              {total > 0 && <span className="ml-1 text-xs font-normal text-muted-foreground">{Math.round((kpis.international_customers / total) * 100)}%</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("Opted in to messages")}</dt>
            <dd className="num font-medium">
              {formatNumber(kpis.consenting_customers)}
              <span className="ml-1 text-xs font-normal text-muted-foreground">{consentPct}%</span>
            </dd>
          </div>
        </dl>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <EmptyState title={t("No customers recorded yet")} className="py-10" />
        ) : (
          <>
            <ChartLegend
              className="mb-3"
              items={[
                { label: t("Local"), color: SERIES[0] },
                { label: t("International"), color: SERIES[1] },
              ]}
            />
            <div className="h-60" role="img" aria-label={t("Stacked bar chart of new local and international customers per week")}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
                  <CartesianGrid vertical={false} stroke={CHART.grid} strokeWidth={1} />
                  <XAxis dataKey="week_start" {...axisProps} tickFormatter={(v: string) => formatShortDate(v)} />
                  <YAxis {...axisProps} allowDecimals={false} tickFormatter={compactTick} width={44} />
                  <Tooltip cursor={{ fill: "rgba(57,41,35,0.04)" }} content={<ChartTooltip labelFormatter={(l) => t("Week of {date}", { date: formatShortDate(String(l)) })} showTotal />} />
                  <Bar dataKey="local" name={t("Local")} stackId="a" fill={SERIES[0]} maxBarSize={24} />
                  <Bar dataKey="international" name={t("International")} stackId="a" fill={SERIES[1]} maxBarSize={24} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LeadsBySource({ data }: { data: DashboardData["leads_by_source"] }) {
  const rows = useMemo(() => [...data].sort((a, b) => b.count - a.count).slice(0, 8).map((r) => ({ ...r, label: humanize(r.source) })), [data]);
  return (
    <Card>
      <CardHeader className="block">
        <NumberedTitle index="02">{t("Where leads come from")}</NumberedTitle>
        <p className="mt-1 text-xs text-muted-foreground">{t("Acquisition source recorded on each customer, last 90 days.")}</p>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <EmptyState title={t("No sources recorded yet")} className="py-10" />
        ) : (
          <div style={{ height: Math.max(160, rows.length * 30 + 20) }} role="img" aria-label={t("Bar chart of leads by acquisition source")}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 0 }}>
                <CartesianGrid horizontal={false} stroke={CHART.grid} strokeWidth={1} />
                <XAxis type="number" {...axisProps} allowDecimals={false} tickFormatter={compactTick} />
                <YAxis type="category" dataKey="label" {...axisProps} width={104} tick={{ ...CHART.tick, fill: CHART.text }} />
                <Tooltip cursor={{ fill: "rgba(57,41,35,0.04)" }} content={<ChartTooltip />} />
                <Bar dataKey="count" name={t("Leads")} fill={SERIES[0]} barSize={14} radius={[0, 4, 4, 0]} label={{ position: "right", fill: CHART.text, fontSize: 11 }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ContentPipeline({ data }: { data: DashboardData["content_pipeline"] }) {
  const counts = new Map(data.map((d) => [d.status, d.count]));
  const stages = CONTENT_STATUSES.filter((s) => s !== "archived");
  const max = Math.max(1, ...stages.map((s) => counts.get(s) ?? 0));
  return (
    <Card>
      <CardHeader className="items-center">
        <NumberedTitle index="03">{t("Content pipeline")}</NumberedTitle>
        <Button asChild variant="ghost" size="sm">
          <Link to="/content">
            Studio <ArrowRight />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="pt-0">
        <ul className="space-y-1.5">
          {stages.map((s) => {
            const n = counts.get(s) ?? 0;
            return (
              <li key={s}>
                <Link to={`/content?status=${s}`} className="grid grid-cols-[8.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 rounded-sm px-1 py-1 text-sm hover:bg-accent/60">
                  <span className="truncate text-muted-foreground">{humanize(s)}</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-cream-dark">
                    <span className={cn("block h-full rounded-full", s === "failed" ? "bg-danger" : "bg-espresso/70")} style={{ width: `${(n / max) * 100}%` }} />
                  </span>
                  <span className="num text-right font-medium">{formatNumber(n)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function UpcomingBookings({ data }: { data: DashboardData["upcoming_bookings"] }) {
  return (
    <Card>
      <CardHeader className="items-center">
        <NumberedTitle index="04">{t("Upcoming appointments")}</NumberedTitle>
        <Button asChild variant="ghost" size="sm">
          <Link to="/bookings">
            {t("Bookings")} <ArrowRight />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {data.length === 0 ? (
          <EmptyState icon={<CalendarCheck />} title={t("No upcoming appointments")} className="py-10" />
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {data.slice(0, 8).map((b) => (
              <li key={b.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 text-sm">
                <div className="leading-tight">
                  <div className="num font-medium">{formatTime(b.scheduled_at)}</div>
                  <div className="text-[11.5px] text-muted-foreground">{formatShortDate(b.scheduled_at)}</div>
                </div>
                <div className="min-w-0">
                  <div className="truncate">{b.customer_name}</div>
                  <div className="truncate text-[11.5px] text-muted-foreground">
                    {[b.service_name, b.technician].filter(Boolean).join(" · ") || t("Service not set")}
                  </div>
                </div>
                <StatusBadge status={b.status} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function NumberedTitle({ index, children }: { index: string; children: ReactNode }) {
  return (
    <CardTitle className="flex items-baseline gap-2">
      <span className="display text-[13px] font-normal italic text-cherry">{index}</span>
      {children}
    </CardTitle>
  );
}
