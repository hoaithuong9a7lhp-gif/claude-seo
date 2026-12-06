import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/data/PageHeader";
import { Notice } from "@/components/data/Notice";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { ApprovalForm, BrandVoiceForm, BusinessForm, OperationsForms, SETTINGS_KEY, type AllSettings } from "./SettingsForms";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BranchesPanel, EncryptionKeysPanel, IntegrationsPanel } from "./Panels";

const TABS = [
  { value: "studio", label: t("Studio") },
  { value: "voice", label: t("Brand voice") },
  { value: "approval", label: t("Approval") },
  { value: "operations", label: t("Tasks & CRM") },
  { value: "services", label: t("Service menu") },
  { value: "branches", label: t("Branches") },
  { value: "integrations", label: t("Integrations") },
] as const;

export default function SettingsPage() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = TABS.some((item) => item.value === sp.get("tab")) ? (sp.get("tab") as (typeof TABS)[number]["value"]) : "studio";
  const canWrite = can("settings:write");
  const { data, isLoading, error } = useQuery({ queryKey: SETTINGS_KEY, queryFn: () => apiGet<AllSettings>("/settings") });
  const needsSettings = tab === "studio" || tab === "voice" || tab === "approval" || tab === "operations";

  return (
    <>
      <PageHeader eyebrow={t("Administration")} title={t("Settings")} description={t("Studio details, brand voice, approval rules, daily operations and integrations.")} />
      <Tabs value={tab} onValueChange={(v) => setSp(v === "studio" ? {} : { tab: v }, { replace: true })} className="mb-5">
        <TabsList className="flex-wrap">
          {TABS.map((item) => (
            <TabsTrigger key={item.value} value={item.value}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {!canWrite && (
        <Notice tone="info" className="mb-4">
          {t("You can view settings but not change them.")}
        </Notice>
      )}
      <div className="max-w-5xl">
        {needsSettings && error ? (
          <Notice tone="danger" title={t("Settings could not load")}>
            {error instanceof Error ? error.message : t("Unexpected error")}
          </Notice>
        ) : needsSettings && (isLoading || !data) ? (
          <Skeleton className="h-96 w-full" />
        ) : (
          <>
            {tab === "studio" && data && <BusinessForm value={data.business} readOnly={!canWrite} />}
            {tab === "voice" && data && <BrandVoiceForm value={data.brand_voice} readOnly={!canWrite} />}
            {tab === "approval" && data && <ApprovalForm value={data.approval} readOnly={!canWrite} />}
            {tab === "operations" && data && <OperationsForms tasks={data.tasks} crm={data.crm} readOnly={!canWrite} />}
            {tab === "services" && (
              <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
                <p className="max-w-xl text-sm text-muted-foreground">
                  {t("Services, durations and prices are managed next to the appointment book. Prices are used to quote bookings and to calculate campaign cashback from the actual service value.")}
                </p>
                <Button asChild variant="outline">
                  <Link to="/bookings?tab=services">
                    {t("Open the service menu")} <ArrowRight />
                  </Link>
                </Button>
              </Card>
            )}
            {tab === "branches" && <BranchesPanel canWrite={canWrite} />}
            {tab === "integrations" && (
              <div className="space-y-4">
                <IntegrationsPanel />
                {canWrite && <EncryptionKeysPanel />}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
