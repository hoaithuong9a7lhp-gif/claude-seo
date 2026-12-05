import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/data/PageHeader";
import { Notice } from "@/components/data/Notice";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ApprovalForm, BrandVoiceForm, BusinessForm, OperationsForms, SETTINGS_KEY, type AllSettings } from "./SettingsForms";
import { BranchesPanel, IntegrationsPanel, ServicesPanel } from "./Panels";

const TABS = [
  { value: "studio", label: "Studio" },
  { value: "voice", label: "Brand voice" },
  { value: "approval", label: "Approval" },
  { value: "operations", label: "Tasks & CRM" },
  { value: "services", label: "Service menu" },
  { value: "branches", label: "Branches" },
  { value: "integrations", label: "Integrations" },
] as const;

export default function SettingsPage() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = TABS.some((t) => t.value === sp.get("tab")) ? (sp.get("tab") as (typeof TABS)[number]["value"]) : "studio";
  const canWrite = can("settings:write");
  const { data, isLoading, error } = useQuery({ queryKey: SETTINGS_KEY, queryFn: () => apiGet<AllSettings>("/settings") });
  const needsSettings = tab === "studio" || tab === "voice" || tab === "approval" || tab === "operations";

  return (
    <>
      <PageHeader eyebrow="Administration" title="Settings" description="Studio details, brand voice, approval rules, daily operations and integrations." />
      <Tabs value={tab} onValueChange={(v) => setSp(v === "studio" ? {} : { tab: v }, { replace: true })} className="mb-5">
        <TabsList className="flex-wrap">
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {!canWrite && (
        <Notice tone="info" className="mb-4">
          You can view settings but not change them.
        </Notice>
      )}
      <div className="max-w-5xl">
        {needsSettings && error ? (
          <Notice tone="danger" title="Settings could not load">
            {error instanceof Error ? error.message : "Unexpected error"}
          </Notice>
        ) : needsSettings && (isLoading || !data) ? (
          <Skeleton className="h-96 w-full" />
        ) : (
          <>
            {tab === "studio" && data && <BusinessForm value={data.business} readOnly={!canWrite} />}
            {tab === "voice" && data && <BrandVoiceForm value={data.brand_voice} readOnly={!canWrite} />}
            {tab === "approval" && data && <ApprovalForm value={data.approval} readOnly={!canWrite} />}
            {tab === "operations" && data && <OperationsForms tasks={data.tasks} crm={data.crm} readOnly={!canWrite} />}
            {tab === "services" && <ServicesPanel canWrite={canWrite} />}
            {tab === "branches" && <BranchesPanel canWrite={canWrite} />}
            {tab === "integrations" && <IntegrationsPanel />}
          </>
        )}
      </div>
    </>
  );
}
