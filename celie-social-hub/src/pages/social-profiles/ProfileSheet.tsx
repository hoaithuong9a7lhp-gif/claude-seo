import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ExternalLink, Link2, Pencil, RefreshCw, Unlink } from "lucide-react";
import { API_CAPABLE_PLATFORMS, type CustomerLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, humanize, t, tServer } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { SelectField } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/data/StatusBadge";
import { ModeBadge } from "@/components/data/ModeBadge";
import { Notice } from "@/components/data/Notice";
import { DateText } from "@/components/data/Text";
import { EmptyState } from "@/components/data/EmptyState";
import { FormField, FormGrid } from "@/components/data/FormField";
import { ChartTooltip, axisProps } from "@/components/viz/ChartParts";
import { PlatformMark, isHumanOnly, platformLabel } from "@/components/social/PlatformMark";
import { apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CHART, SERIES, compactTick } from "@/lib/chart";
import { formatShortDate, todayStudio } from "@/lib/dates";
import { useIntegrationStatus } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { describeSchedule, type MetaAccount, type ProfileMetric, type SocialProfile } from "./types";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children || <span className="text-subtle">—</span>}</dd>
    </div>
  );
}

export function ProfileSheet({
  profileId,
  onOpenChange,
  onEdit,
  onConnectMeta,
}: {
  profileId: string | null;
  onOpenChange: (open: boolean) => void;
  onEdit: (p: SocialProfile) => void;
  onConnectMeta: () => void;
}) {
  const { can } = useAuth();
  const { data: p, isLoading } = useQuery({
    queryKey: ["social-profile", profileId],
    queryFn: () => apiGet<SocialProfile>(`/social-profiles/${profileId}`),
    enabled: !!profileId,
  });

  return (
    <Sheet open={!!profileId} onOpenChange={onOpenChange}>
      <SheetContent side="right" width="lg">
        {isLoading || !p ? (
          <div className="space-y-3 p-5">
            <SheetTitle className="sr-only">{t("Loading profile")}</SheetTitle>
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-72" />
            <Skeleton className="mt-6 h-64" />
          </div>
        ) : (
          <>
            <SheetHeader>
              <div className="flex items-center gap-3">
                <PlatformMark platform={p.platform} className="size-9 text-sm" />
                <div className="min-w-0">
                  <SheetTitle className="truncate">{p.display_name}</SheetTitle>
                  <SheetDescription>
                    {t("{platform} · {type} account", { platform: platformLabel(p.platform), type: humanize(p.account_type) })}
                  </SheetDescription>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <StatusBadge status={p.connection_status} />
                <StatusBadge status={p.status} />
                {isHumanOnly(p.platform) && <Badge tone="brand">{t("Human-operated only")}</Badge>}
              </div>
            </SheetHeader>
            <Tabs defaultValue="overview" className="flex min-h-0 flex-1 flex-col">
              <TabsList className="px-5 pt-3">
                <TabsTrigger value="overview">{t("Overview")}</TabsTrigger>
                <TabsTrigger value="connection">{t("Connection")}</TabsTrigger>
                <TabsTrigger value="metrics">{t("Metrics")}</TabsTrigger>
              </TabsList>
              <SheetBody>
                <TabsContent value="overview" className="pt-0">
                  <dl className="divide-y divide-border">
                    <Row label={t("Account owner")}>{p.account_owner}</Row>
                    <Row label={t("Owner authorization")}>{p.owner_authorization_at ? <DateText value={p.owner_authorization_at} /> : null}</Row>
                    <Row label={t("Profile URL")}>
                      {p.profile_url ? (
                        <a href={p.profile_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-cherry hover:underline">
                          {p.profile_url.replace(/^https?:\/\//, "")}
                          <ExternalLink className="size-3" />
                        </a>
                      ) : null}
                    </Row>
                    <Row label={t("Language")}>{LANGUAGE_LABELS[p.preferred_language as CustomerLanguage] ?? p.preferred_language}</Row>
                    <Row label={t("Target community")}>{p.target_community}</Row>
                    <Row label={t("Operator")}>{p.assigned_operator_name}</Row>
                    <Row label={t("Posting rhythm")}>{describeSchedule(p.content_schedule)}</Row>
                    <Row label={t("Internal notes")}>{p.internal_notes ? <span className="whitespace-pre-wrap">{p.internal_notes}</span> : null}</Row>
                    <Row label={t("Last updated")}>
                      <DateText value={p.updated_at} />
                    </Row>
                  </dl>
                </TabsContent>
                <TabsContent value="connection" className="pt-0">
                  <ConnectionPanel profile={p} onConnectMeta={onConnectMeta} />
                </TabsContent>
                <TabsContent value="metrics" className="pt-0">
                  <MetricsPanel profile={p} />
                </TabsContent>
              </SheetBody>
            </Tabs>
            {can("profiles:write") && (
              <SheetFooter>
                <Button variant="outline" onClick={() => onEdit(p)}>
                  <Pencil /> {t("Edit profile")}
                </Button>
              </SheetFooter>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function ConnectionPanel({ profile: p, onConnectMeta }: { profile: SocialProfile; onConnectMeta: () => void }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const status = useIntegrationStatus();
  const metaLive = status.data?.meta.mode === "live";
  const apiCapable = (API_CAPABLE_PLATFORMS as readonly string[]).includes(p.platform);
  const [accountId, setAccountId] = useState<string | undefined>();
  const accounts = useQuery({
    queryKey: ["meta-accounts"],
    queryFn: () => apiGet<MetaAccount[]>("/integrations/meta/accounts"),
    enabled: apiCapable,
  });
  const candidates = (accounts.data ?? []).filter((a) => a.asset_type === p.platform && a.status === "active");

  const refresh = (updated: SocialProfile) => {
    qc.setQueryData(["social-profile", p.id], updated);
    void qc.invalidateQueries({ queryKey: ["/social-profiles"] });
    void qc.invalidateQueries({ queryKey: ["meta-accounts"] });
  };
  const link = useMutation({
    mutationFn: () => apiPost<SocialProfile>(`/social-profiles/${p.id}/link`, { integration_account_id: accountId }),
    onSuccess: (u) => {
      refresh(u);
      notifySuccess(t("Profile linked"), t("Approved content can now be published through the Meta API."));
    },
    onError: (e) => notifyError(e, t("Could not link the account")),
  });
  const unlink = useMutation({
    mutationFn: () => apiPost<SocialProfile>(`/social-profiles/${p.id}/unlink`),
    onSuccess: (u) => {
      refresh(u);
      notifySuccess(t("Profile unlinked"), t("Future posts to this profile become manual posting tasks."));
    },
    onError: (e) => notifyError(e, t("Could not unlink")),
  });
  const sync = useMutation({
    mutationFn: () => apiPost<{ metric_date: string; followers: number | null; reach: number | null; warnings: string[] }>(`/social-profiles/${p.id}/sync`),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["social-profile-metrics", p.id] });
      notifySuccess(t("Insights synced from Meta"), r.warnings.length ? r.warnings.map((w) => tServer(w)).join(" ") : t("Followers: {n}", { n: formatNumber(r.followers) }));
    },
    onError: (e) => notifyError(e, t("Sync failed")),
  });

  if (isHumanOnly(p.platform)) {
    return (
      <Notice tone="policy" title={t("Human-operated only")}>
        {t(
          "Personal profiles are never connected to an API. Scheduling content for this profile creates a manual posting task for {operator}; friend requests, messages and interactions stay with the person who owns the profile.",
          { operator: p.assigned_operator_name ?? t("the assigned operator") },
        )}
      </Notice>
    );
  }
  if (!apiCapable) {
    return (
      <Notice tone="info" title={t("Managed manually")}>
        {t(
          "{platform} has no official publishing integration in the hub. Scheduled posts become manual posting tasks, and metrics are entered by hand from the platform's own insights screen.",
          { platform: platformLabel(p.platform) },
        )}
      </Notice>
    );
  }

  return (
    <div className="space-y-5">
      <dl className="divide-y divide-border">
        <Row label={t("Status")}>
          <StatusBadge status={p.connection_status} />
        </Row>
        <Row label={t("Method")}>{p.connection_method === "meta_oauth" ? t("Official Facebook Login (OAuth)") : t("Manual")}</Row>
        <Row label={t("Linked asset")}>{p.integration_account_name}</Row>
        <Row label={t("Permissions granted")}>
          {p.authorized_permissions.length ? (
            <div className="flex flex-wrap gap-1">
              {p.authorized_permissions.map((s) => (
                <code key={s} className="rounded-xs bg-muted px-1.5 py-px text-[11px]">
                  {s}
                </code>
              ))}
            </div>
          ) : null}
        </Row>
        <Row label={t("Last synced")}>{p.last_synced_at ? <DateText value={p.last_synced_at} relative /> : null}</Row>
      </dl>

      {!metaLive && (
        <Notice tone="warning" title={t("Meta app not configured")}>
          {t("Meta app not configured - profiles are managed manually; nothing is posted automatically.")} {tServer(status.data?.meta.detail)}
        </Notice>
      )}

      {can("profiles:connect") && metaLive && (
        <div className="space-y-3 rounded-md border border-border p-4">
          {p.integration_account_id ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => sync.mutate()} loading={sync.isPending}>
                <RefreshCw /> {t("Sync insights now")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => unlink.mutate()} loading={unlink.isPending}>
                <Unlink /> {t("Unlink")}
              </Button>
            </div>
          ) : candidates.length ? (
            <>
              <FormField label={t("Link to a connected asset")} htmlFor="link-acct" hint={t("Only assets you authorized through Facebook Login are listed.")}>
                <SelectField
                  id="link-acct"
                  value={accountId}
                  onValueChange={setAccountId}
                  placeholder={t("Choose a Page or Instagram account")}
                  options={candidates.map((a) => ({ value: a.id, label: a.username ? `${a.name} (@${a.username})` : a.name }))}
                />
              </FormField>
              <div className="flex gap-2">
                <Button size="sm" disabled={!accountId} onClick={() => link.mutate()} loading={link.isPending}>
                  <Link2 /> {t("Link profile")}
                </Button>
                <Button size="sm" variant="ghost" onClick={onConnectMeta}>
                  {t("Connect more assets")}
                </Button>
              </div>
            </>
          ) : (
            <div className="space-y-2 text-sm">
              <p className="text-muted-foreground">
                {t("No matching asset has been authorized yet. Sign in with Facebook to grant the studio access to this Page or Instagram professional account.")}
              </p>
              <Button size="sm" onClick={onConnectMeta}>
                {t("Connect with Facebook Login")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const METRIC_FIELDS = [
  { key: "followers", label: t("Followers") },
  { key: "reach", label: t("Reach") },
  { key: "impressions", label: t("Impressions") },
  { key: "engagements", label: t("Engagements") },
  { key: "profile_views", label: t("Profile views") },
] as const;

function MetricsPanel({ profile: p }: { profile: SocialProfile }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const metrics = useQuery({ queryKey: ["social-profile-metrics", p.id], queryFn: () => apiGet<ProfileMetric[]>(`/social-profiles/${p.id}/metrics`) });
  const [date, setDate] = useState(todayStudio());
  const [values, setValues] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { metric_date: date };
      for (const f of METRIC_FIELDS) {
        const v = values[f.key];
        if (v !== undefined && v !== "") body[f.key] = Math.max(0, Math.round(Number(v)));
      }
      return apiPost(`/social-profiles/${p.id}/metrics`, body);
    },
    onSuccess: () => {
      setValues({});
      void qc.invalidateQueries({ queryKey: ["social-profile-metrics", p.id] });
      notifySuccess(t("Metrics recorded"), t("Saved as a manual entry."));
    },
    onError: (e) => notifyError(e, t("Could not record metrics")),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    save.mutate();
  }

  const rows = metrics.data ?? [];
  const followerSeries = [...rows]
    .filter((r) => r.followers !== null)
    .sort((a, b) => a.metric_date.localeCompare(b.metric_date))
    .reduce<{ date: string; followers: number }[]>((acc, r) => {
      // One point per day: prefer the API value over a manual one.
      const last = acc[acc.length - 1];
      if (last && last.date === r.metric_date) {
        if (r.source === "meta_insights") last.followers = r.followers!;
        return acc;
      }
      acc.push({ date: r.metric_date, followers: r.followers! });
      return acc;
    }, []);

  return (
    <div className="space-y-6">
      {followerSeries.length > 1 && (
        <div>
          <h4 className="eyebrow mb-2">{t("Followers")}</h4>
          <div className="h-40" role="img" aria-label={t("Line chart of followers over time")}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={followerSeries} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} strokeWidth={1} />
                <XAxis dataKey="date" {...axisProps} tickFormatter={(v: string) => formatShortDate(v)} minTickGap={24} />
                <YAxis {...axisProps} width={48} tickFormatter={compactTick} domain={["auto", "auto"]} />
                <Tooltip content={<ChartTooltip labelFormatter={(l) => formatShortDate(String(l))} />} />
                <Line type="monotone" dataKey="followers" name={t("Followers")} stroke={SERIES[0]} strokeWidth={CHART.lineWidth} dot={false} activeDot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {can("profiles:write") && (
        <form onSubmit={onSubmit} className="space-y-3 rounded-md border border-border p-4">
          <div>
            <h4 className="text-[13px] font-semibold">{t("Record metrics manually")}</h4>
            <p className="text-xs text-muted-foreground">{t("Copy the numbers from the platform's own insights screen. Leave a field empty if you don't have it.")}</p>
          </div>
          <FormGrid cols={3}>
            <FormField label={t("Date")} htmlFor="m-date" required>
              <Input id="m-date" type="date" value={date} max={todayStudio()} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            {METRIC_FIELDS.map((f) => (
              <FormField key={f.key} label={f.label} htmlFor={`m-${f.key}`}>
                <Input
                  id={`m-${f.key}`}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  value={values[f.key] ?? ""}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                />
              </FormField>
            ))}
          </FormGrid>
          <Button type="submit" size="sm" loading={save.isPending} disabled={!date || METRIC_FIELDS.every((f) => !values[f.key])}>
            {t("Save entry")}
          </Button>
        </form>
      )}

      {metrics.isLoading ? (
        <Skeleton className="h-32" />
      ) : rows.length === 0 ? (
        <EmptyState title={t("No metrics yet")} description={t("Enter numbers manually, or link the profile through the Meta API and sync insights.")} className="py-8" />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Date")}</TableHead>
              {METRIC_FIELDS.map((f) => (
                <TableHead key={f.key} className="text-right">
                  {f.label}
                </TableHead>
              ))}
              <TableHead>{t("Source")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(0, 30).map((r) => (
              <TableRow key={r.id}>
                <TableCell className="num whitespace-nowrap">{formatShortDate(r.metric_date)}</TableCell>
                {METRIC_FIELDS.map((f) => (
                  <TableCell key={f.key} className="num text-right">
                    {r[f.key] === null ? <span className="text-subtle">—</span> : formatNumber(r[f.key])}
                  </TableCell>
                ))}
                <TableCell>
                  {r.source === "meta_insights" ? (
                    <ModeBadge mode="live" label="Meta" />
                  ) : (
                    <span className="text-xs text-muted-foreground" title={r.recorded_by_name ? t("Entered by {name}", { name: r.recorded_by_name }) : undefined}>
                      {t("Manual")}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
