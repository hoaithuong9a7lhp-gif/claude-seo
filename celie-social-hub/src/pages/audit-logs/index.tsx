import { useState } from "react";
import { Download, ScrollText } from "lucide-react";
import { humanize, t, tServer, tx } from "@/lib/i18n";
import { PageHeader } from "@/components/data/PageHeader";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { Notice } from "@/components/data/Notice";
import { EmptyState } from "@/components/data/EmptyState";
import { DateText, Mono } from "@/components/data/Text";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { downloadCsv } from "@/lib/api";
import { useUserOptions } from "@/lib/integrations";
import { notifyError } from "@/lib/notify";

interface AuditEntry {
  id: string;
  actor_user_id: string | null;
  actor_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  summary: string | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}

const ENTITY_TYPES = [
  "auth",
  "user",
  "role",
  "customer",
  "segment",
  "campaign",
  "enrollment",
  "cashback",
  "creator",
  "collaboration",
  "content",
  "media",
  "social_profile",
  "integration",
  "integration_account",
  "inquiry",
  "booking",
  "service",
  "task",
  "task_template",
  "calendar_event",
  "branch",
  "setting",
  "audit_log",
  "system",
] as const;

/** Record types without a shared enum label (the others come from humanize). */
const ENTITY_LABELS: Partial<Record<(typeof ENTITY_TYPES)[number], string>> = {
  auth: t("Auth"),
  role: t("Role"),
  segment: t("Segment"),
  enrollment: t("Enrollment"),
  cashback: t("Cashback"),
  collaboration: t("Collaboration"),
  content: t("Content"),
  media: t("Media"),
  social_profile: t("Social profile"),
  integration: t("Integration"),
  integration_account: t("Integration account"),
  inquiry: t("Inquiry"),
  booking: t("Booking"),
  service: t("Service"),
  task: t("Task"),
  task_template: t("Task template"),
  calendar_event: t("Calendar event"),
  branch: t("Branch"),
  setting: t("Setting"),
  audit_log: t("Audit log"),
  system: t("System"),
};
const entityLabel = (type: string) => ENTITY_LABELS[type as (typeof ENTITY_TYPES)[number]] ?? humanize(type);

const ACTION_GROUPS = [
  { value: "auth.", label: t("Sign-in & sessions") },
  { value: "customer", label: t("Customers & consent") },
  { value: "customer.contact_revealed", label: t("Contact details revealed") },
  { value: "cashback.", label: t("Cashback") },
  { value: "campaign", label: t("Campaigns") },
  { value: "content.", label: t("Content") },
  { value: "publish", label: t("Publishing") },
  { value: "creator", label: t("Creators") },
  { value: "user.", label: t("Users") },
  { value: "role.", label: t("Roles") },
  { value: "settings.", label: t("Settings") },
  { value: "integration", label: t("Integrations") },
  { value: "system.", label: t("System & keys") },
] as const;

export default function AuditLogsPage() {
  const list = useListQuery<AuditEntry>("/audit-logs", { pageSize: 50 });
  const users = useUserOptions();
  const p = list.params;
  const [open, setOpen] = useState<AuditEntry | null>(null);
  const [exporting, setExporting] = useState(false);
  const filterKeys = ["q", "action", "entity_type", "actor_user_id", "from", "to", "entity_id"];
  const filtersActive = filterKeys.some((k) => !!p[k]);
  const exportParams = Object.fromEntries(filterKeys.filter((k) => p[k]).map((k) => [k, p[k]]));

  const columns: Column<AuditEntry>[] = [
    { key: "time", header: t("Time"), cell: (r) => <DateText value={r.created_at} className="text-muted-foreground" /> },
    {
      key: "actor",
      header: t("Actor"),
      cell: (r) => (r.actor_email ? <span className="truncate">{r.actor_email}</span> : <span className="text-muted-foreground">{r.actor_user_id ? t("Unknown user") : t("System")}</span>),
      className: "max-w-[14rem]",
    },
    { key: "action", header: t("Action"), cell: (r) => <Mono className="text-foreground">{r.action}</Mono> },
    {
      key: "entity",
      header: t("Record"),
      cell: (r) => (
        <div className="min-w-0">
          <div className="text-[12.5px]">{entityLabel(r.entity_type)}</div>
          {r.entity_id && <Mono className="block truncate">{r.entity_id}</Mono>}
        </div>
      ),
      className: "hidden md:table-cell",
      headerClassName: "hidden md:table-cell",
    },
    { key: "summary", header: t("Summary"), cell: (r) => <span className="line-clamp-1 text-muted-foreground">{r.summary !== null ? tServer(r.summary) : "—"}</span>, className: "hidden lg:table-cell", headerClassName: "hidden lg:table-cell" },
  ];

  return (
    <>
      <PageHeader
        eyebrow={t("Administration")}
        title={t("Audit log")}
        description={t("Append-only record of sign-ins, data access, approvals, payouts and configuration changes.")}
        actions={
          <Button
            variant="outline"
            loading={exporting}
            onClick={async () => {
              setExporting(true);
              try {
                await downloadCsv("/audit-logs/export.csv", exportParams, "audit-logs.csv");
              } catch (e) {
                notifyError(e, t("Export failed"));
              } finally {
                setExporting(false);
              }
            }}
          >
            <Download /> {t("Export CSV")}
          </Button>
        }
      />
      <div className="space-y-4">
        <Notice tone="policy">
          {t("Entries cannot be edited or deleted from the hub. Contact details, tokens and passwords are removed from metadata before it is stored. Exports are logged too.")}
        </Notice>
        <FilterBar
          q={p.q}
          onQueryChange={(v) => list.setParam("q", v)}
          searchPlaceholder={t("Search action, actor or summary…")}
          onReset={filtersActive ? () => list.setParams(Object.fromEntries(filterKeys.map((k) => [k, undefined]))) : undefined}
          filters={[
            { key: "action", label: t("actions"), value: p.action, options: ACTION_GROUPS, onChange: (v) => list.setParam("action", v) },
            { key: "entity_type", label: t("record types"), value: p.entity_type, options: enumOptions(ENTITY_TYPES, ENTITY_LABELS), onChange: (v) => list.setParam("entity_type", v) },
            {
              key: "actor_user_id",
              label: t("people"),
              value: p.actor_user_id,
              options: (users.data ?? []).map((u) => ({ value: u.id, label: u.display_name })),
              onChange: (v) => list.setParam("actor_user_id", v),
            },
          ]}
        >
          <div className="flex items-center gap-1.5">
            <Input type="date" aria-label={t("From date")} value={p.from ?? ""} max={p.to} onChange={(e) => list.setParam("from", e.target.value || undefined)} className="w-[9.5rem]" />
            <span className="text-xs text-muted-foreground">{t("to")}</span>
            <Input type="date" aria-label={t("To date")} value={p.to ?? ""} min={p.from} onChange={(e) => list.setParam("to", e.target.value || undefined)} className="w-[9.5rem]" />
          </div>
        </FilterBar>
        {p.entity_id && (
          <Notice tone="info">
            {tx("Showing entries for record {id}.", { id: <Mono>{p.entity_id}</Mono> })}{" "}
            <button type="button" className="text-cherry underline" onClick={() => list.setParam("entity_id", undefined)}>
              {t("Show all")}
            </button>
          </Notice>
        )}
        <DataTable
          columns={columns}
          rows={list.rows}
          rowKey={(r) => r.id}
          loading={list.isLoading}
          onRowClick={setOpen}
          empty={<EmptyState icon={<ScrollText />} title={filtersActive ? t("No entries match") : t("No audit entries yet")} />}
        />
        {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}
      </div>

      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent>
          {open && (
            <>
              <SheetHeader>
                <SheetTitle className="font-mono text-base">{open.action}</SheetTitle>
                <SheetDescription>
                  <DateText value={open.created_at} />
                </SheetDescription>
              </SheetHeader>
              <SheetBody className="space-y-4 text-sm">
                <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2">
                  <dt className="text-muted-foreground">{t("Actor")}</dt>
                  <dd>{open.actor_email ?? t("System")}</dd>
                  <dt className="text-muted-foreground">{t("Record")}</dt>
                  <dd>
                    {entityLabel(open.entity_type)}
                    {open.entity_id && (
                      <button type="button" className="ml-2 font-mono text-[11.5px] text-cherry underline" onClick={() => { list.setParams({ entity_id: open.entity_id ?? undefined, entity_type: open.entity_type }); setOpen(null); }}>
                        {open.entity_id}
                      </button>
                    )}
                  </dd>
                  {open.summary && (
                    <>
                      <dt className="text-muted-foreground">{t("Summary")}</dt>
                      <dd>{tServer(open.summary)}</dd>
                    </>
                  )}
                  <dt className="text-muted-foreground">{t("IP address")}</dt>
                  <dd className="font-mono text-[12px]">{open.ip ?? "—"}</dd>
                  <dt className="text-muted-foreground">{t("Browser")}</dt>
                  <dd className="break-words text-[12px] text-muted-foreground">{open.user_agent ?? "—"}</dd>
                </dl>
                <div>
                  <h3 className="eyebrow mb-1.5">{t("Metadata")}</h3>
                  {open.metadata && Object.keys(open.metadata).length > 0 ? (
                    <pre className="max-h-80 overflow-auto rounded-md border border-border bg-cream px-3 py-2 font-mono text-[11.5px] leading-relaxed scrollbar-thin">
                      {JSON.stringify(open.metadata, null, 2)}
                    </pre>
                  ) : (
                    <p className="text-muted-foreground">{t("No metadata recorded.")}</p>
                  )}
                </div>
              </SheetBody>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
