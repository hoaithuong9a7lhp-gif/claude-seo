import { useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/data/PageHeader";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { addDaysToDate, todayStudio } from "@/lib/dates";
import { OverviewTab } from "./OverviewTab";
import { CampaignsTab } from "./CampaignsTab";
import { ContentTab } from "./ContentTab";
import { SocialTab } from "./SocialTab";
import type { DateRange } from "./parts";

const TABS = [
  { value: "overview", label: "Customers & bookings" },
  { value: "campaigns", label: "Campaigns" },
  { value: "content", label: "Content" },
  { value: "social", label: "Social profiles" },
];

const PRESETS = [
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "180", label: "Last 6 months" },
  { value: "365", label: "Last 12 months" },
];

export default function AnalyticsPage() {
  const [sp, setSp] = useSearchParams();
  const today = todayStudio();
  const tab = TABS.some((t) => t.value === sp.get("tab")) ? sp.get("tab")! : "overview";
  const to = sp.get("to") || today;
  const from = sp.get("from") || addDaysToDate(to, -89);
  const range: DateRange = { from, to };
  const preset = to === today ? PRESETS.find((p) => addDaysToDate(today, -(Number(p.value) - 1)) === from)?.value : undefined;

  const set = (values: Record<string, string | undefined>) =>
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(values)) {
          if (!v) next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );

  const rangeControls = tab !== "campaigns" && (
    <div className="flex flex-wrap items-center gap-2">
      <SelectField
        aria-label="Date range"
        value={preset}
        onValueChange={(v) => v && set({ from: v === "90" ? undefined : addDaysToDate(today, -(Number(v) - 1)), to: undefined })}
        options={PRESETS}
        placeholder="Custom range"
        className="w-40"
      />
      <div className="flex items-center gap-1.5">
        <Input type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && set({ from: e.target.value })} className="w-[9.5rem]" />
        <span className="text-xs text-muted-foreground">to</span>
        <Input type="date" aria-label="To" value={to} min={from} max={today} onChange={(e) => e.target.value && set({ to: e.target.value === today ? undefined : e.target.value })} className="w-[9.5rem]" />
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        eyebrow="Insights"
        title="Analytics"
        description="Acquisition, campaign, content and social performance. Every figure comes from records your team entered or from connected official APIs. Nothing is estimated."
        actions={rangeControls}
      />
      <Tabs value={tab} onValueChange={(v) => set({ tab: v === "overview" ? undefined : v })} className="mb-5">
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {tab === "overview" && <OverviewTab range={range} />}
      {tab === "campaigns" && <CampaignsTab />}
      {tab === "content" && <ContentTab range={range} />}
      {tab === "social" && <SocialTab range={range} />}
    </>
  );
}
