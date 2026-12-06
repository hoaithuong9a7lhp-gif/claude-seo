import { useState } from "react";
import { Download, Plus, Sparkles } from "lucide-react";
import { CREATOR_PLATFORMS, CREATOR_STATUSES, CUSTOMER_LANGUAGES, type CustomerLanguage } from "@shared/constants";
import { LANGUAGE_LABELS, t } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { DateText } from "@/components/data/Text";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { downloadCsv } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { notifyError } from "@/lib/notify";
import { PLATFORM_NAMES, type Creator } from "./types";

const STATUS_OPTIONS = [{ value: "applied,reviewing", label: t("Needs review (applied + reviewing)") }, { value: "approved,active", label: t("Approved or active") }, ...enumOptions(CREATOR_STATUSES)];

export function CreatorsTab({ selectedId, onSelect, onAdd }: { selectedId: string | null; onSelect: (id: string) => void; onAdd: () => void }) {
  const { can } = useAuth();
  const list = useListQuery<Creator>("/creators", { mapParams: ({ tab: _tab, id: _id, ...rest }) => rest });
  const p = list.params;
  const [exporting, setExporting] = useState(false);

  async function exportCsv() {
    setExporting(true);
    try {
      const { page: _page, page_size: _size, sort: _sort, order: _order, ...filters } = list.requestParams;
      await downloadCsv("/creators/export.csv", filters, "celie-creators.csv");
    } catch (e) {
      notifyError(e, t("Export failed"));
    } finally {
      setExporting(false);
    }
  }

  const columns: Column<Creator>[] = [
    {
      key: "creator",
      header: t("Creator"),
      sortKey: "display_name",
      cell: (c) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-foreground">{c.display_name}</div>
          <div className="truncate text-[11.5px] text-muted-foreground">
            {PLATFORM_NAMES[c.primary_platform] ?? c.primary_platform} · @{c.handle}
          </div>
        </div>
      ),
    },
    {
      key: "followers",
      header: t("Followers"),
      sortKey: "follower_count",
      className: "text-right",
      headerClassName: "text-right",
      cell: (c) =>
        c.follower_count !== null ? (
          <span title={c.follower_count_source === "self_reported" ? t("Self-reported") : c.follower_count_source === "manual_check" ? t("Checked by hand") : t("From an official API")}>
            <span className="num">{formatNumber(c.follower_count)}</span>
            <span className="ml-1 text-[11px] text-subtle">{c.follower_count_source === "self_reported" ? t("self") : c.follower_count_source === "manual_check" ? t("checked") : "api"}</span>
          </span>
        ) : (
          <span className="text-subtle">—</span>
        ),
    },
    { key: "area", header: t("Audience area"), className: "hidden lg:table-cell", headerClassName: "hidden lg:table-cell", cell: (c) => <span className="text-muted-foreground">{c.audience_area ?? "—"}</span> },
    {
      key: "languages",
      header: t("Languages"),
      className: "hidden xl:table-cell",
      headerClassName: "hidden xl:table-cell",
      cell: (c) => <span className="text-muted-foreground">{c.languages.map((l) => LANGUAGE_LABELS[l as CustomerLanguage] ?? l).join(", ") || "—"}</span>,
    },
    {
      key: "disclosure",
      header: t("Disclosure"),
      className: "hidden md:table-cell",
      headerClassName: "hidden md:table-cell",
      cell: (c) => (c.disclosure_agreed ? <Badge tone="success">{t("Agreed")}</Badge> : <Badge tone="warning">{t("Not yet")}</Badge>),
    },
    {
      key: "collabs",
      header: t("Collaborations"),
      className: "hidden md:table-cell text-right",
      headerClassName: "hidden md:table-cell text-right",
      cell: (c) => (
        <span className="num">
          {c.collaborations_verified}
          <span className="text-muted-foreground">{t("/{total} verified", { total: c.collaborations_total })}</span>
        </span>
      ),
    },
    { key: "status", header: t("Status"), sortKey: "status", cell: (c) => <StatusBadge status={c.status} /> },
    { key: "created", header: t("Added"), sortKey: "created_at", className: "hidden lg:table-cell", headerClassName: "hidden lg:table-cell", cell: (c) => <DateText value={c.created_at} relative className="text-muted-foreground" /> },
  ];

  return (
    <>
      <FilterBar
        q={p.q}
        onQueryChange={(v) => list.setParam("q", v)}
        searchPlaceholder={t("Name, handle or area")}
        filters={[
          { key: "status", label: t("Status"), value: p.status, options: STATUS_OPTIONS, onChange: (v) => list.setParam("status", v) },
          { key: "platform", label: t("Platform"), value: p.platform, options: enumOptions(CREATOR_PLATFORMS, PLATFORM_NAMES), onChange: (v) => list.setParam("platform", v) },
          { key: "language", label: t("Language"), value: p.language, options: enumOptions(CUSTOMER_LANGUAGES, LANGUAGE_LABELS), onChange: (v) => list.setParam("language", v) },
        ]}
        onReset={() => list.setParams({ q: undefined, status: undefined, platform: undefined, language: undefined })}
      >
        <Button variant="outline" onClick={exportCsv} loading={exporting}>
          <Download /> {t("Export CSV")}
        </Button>
        {can("creators:write") && (
          <Button onClick={onAdd}>
            <Plus /> {t("Add creator")}
          </Button>
        )}
      </FilterBar>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        loading={list.isLoading}
        onRowClick={(r) => onSelect(r.id)}
        selectedKey={selectedId}
        sort={p.sort}
        order={p.order as "asc" | "desc" | undefined}
        onSortChange={(sort, order) => list.setParams({ sort, order })}
        empty={
          <EmptyState
            icon={<Sparkles />}
            title={p.q || p.status || p.platform || p.language ? t("No creators match these filters") : t("No creators yet")}
            description={t("Add local creators who applied or agreed to be contacted. Follower counts are self-reported or checked by hand — never scraped.")}
          />
        }
      />
      {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}

    </>
  );
}
