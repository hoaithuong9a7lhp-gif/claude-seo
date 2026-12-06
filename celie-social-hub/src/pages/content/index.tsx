import { useNavigate } from "react-router-dom";
import { Plus, Sparkles } from "lucide-react";
import { CONTENT_LANGUAGES, CONTENT_PILLARS, type ContentPillar } from "@shared/constants";
import { LANGUAGE_LABELS, PILLAR_LABELS, humanize } from "@/lib/i18n";
import { PageHeader } from "@/components/data/PageHeader";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { ModeBadge } from "@/components/data/ModeBadge";
import { Notice } from "@/components/data/Notice";
import { DateText } from "@/components/data/Text";
import { EmptyState } from "@/components/data/EmptyState";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { useAuth } from "@/lib/auth";
import { useIntegrationStatus } from "@/lib/integrations";
import { pct, type ContentItem } from "./types";

const STATUS_TABS = [
  { value: "all", label: "Active" },
  { value: "draft", label: "Drafts" },
  { value: "in_review", label: "In review" },
  { value: "changes_requested", label: "Changes requested" },
  { value: "approved", label: "Approved" },
  { value: "scheduled", label: "Scheduled" },
  { value: "published", label: "Published" },
  { value: "failed", label: "Failed" },
  { value: "archived", label: "Archived" },
];

const WARN = 0.55;

export default function ContentListPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const status = useIntegrationStatus();
  const list = useListQuery<ContentItem>("/content");
  const p = list.params;
  const aiMode = status.data?.ai.mode;
  const filtersActive = ["q", "pillar", "primary_language", "created_by"].some((k) => !!p[k]);

  const columns: Column<ContentItem>[] = [
    {
      key: "title",
      header: "Title",
      sortKey: "title",
      cell: (c) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-medium text-foreground">{c.title}</span>
            {c.generation_mode === "ai" && <Sparkles className="size-3 shrink-0 text-subtle" aria-label="AI-assisted draft" />}
          </div>
          <div className="truncate text-[11.5px] text-muted-foreground">
            {PILLAR_LABELS[c.pillar as ContentPillar] ?? humanize(c.pillar)} · {humanize(c.format)}
            {c.campaign_name ? ` · ${c.campaign_name}` : ""}
          </div>
        </div>
      ),
    },
    { key: "lang", header: "Language", cell: (c) => <span className="uppercase text-muted-foreground">{c.primary_language}</span>, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
    { key: "status", header: "Status", sortKey: "status", cell: (c) => <StatusBadge status={c.status} /> },
    {
      key: "dup",
      header: "Similarity",
      cell: (c) =>
        (c.duplicate_score ?? 0) >= WARN ? (
          <Badge tone="warning" title="Similar to existing content">
            {pct(c.duplicate_score)} similar
          </Badge>
        ) : (
          <span className="text-subtle">—</span>
        ),
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
    },
    { key: "scheduled", header: "Scheduled", sortKey: "scheduled_at", cell: (c) => (c.scheduled_at ? <DateText value={c.scheduled_at} /> : <span className="text-subtle">—</span>) },
    { key: "author", header: "Author", cell: (c) => <span className="text-muted-foreground">{c.created_by_name ?? "—"}</span>, className: "hidden lg:table-cell", headerClassName: "hidden lg:table-cell" },
    { key: "updated", header: "Updated", sortKey: "updated_at", cell: (c) => <DateText value={c.updated_at} relative className="text-muted-foreground" />, className: "hidden md:table-cell", headerClassName: "hidden md:table-cell" },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Social"
        title="Content studio"
        description="Draft and translate captions, check them against past posts, and send them for approval. Human approval is required before anything is published."
        actions={
          <>
            {status.data && <ModeBadge mode={aiMode} label={aiMode === "live" ? "AI" : "Generator"} title={status.data.ai.detail} />}
            {can("content:write") && (
              <Button onClick={() => navigate("/content/new")}>
                <Plus /> New draft
              </Button>
            )}
          </>
        }
      />
      <div className="space-y-4">
        {aiMode === "mock" && (
          <Notice tone="warning" title="No AI provider configured">
            Drafts come from offline templates and are labelled “Template draft - not AI generated”. Translation is unavailable until a live AI provider is configured.
          </Notice>
        )}

        <Tabs value={p.status ?? "all"} onValueChange={(v) => list.setParam("status", v === "all" ? undefined : v)}>
          <TabsList>
            {STATUS_TABS.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <FilterBar
          q={p.q}
          onQueryChange={(v) => list.setParam("q", v)}
          searchPlaceholder="Search titles and captions…"
          onReset={filtersActive ? () => list.setParams({ q: undefined, pillar: undefined, primary_language: undefined, created_by: undefined }) : undefined}
          filters={[
            { key: "pillar", label: "pillars", value: p.pillar, options: enumOptions(CONTENT_PILLARS, PILLAR_LABELS), onChange: (v) => list.setParam("pillar", v) },
            {
              key: "primary_language",
              label: "languages",
              value: p.primary_language,
              options: enumOptions(CONTENT_LANGUAGES, LANGUAGE_LABELS),
              onChange: (v) => list.setParam("primary_language", v),
            },
            { key: "created_by", label: "authors", value: p.created_by, options: [{ value: "me", label: "Created by me" }], onChange: (v) => list.setParam("created_by", v) },
          ]}
        />

        <DataTable
          columns={columns}
          rows={list.rows}
          rowKey={(r) => r.id}
          loading={list.isLoading}
          onRowClick={(r) => navigate(`/content/${r.id}`)}
          sort={p.sort}
          order={p.order as "asc" | "desc" | undefined}
          onSortChange={(sort, order) => list.setParams({ sort, order })}
          empty={
            <EmptyState
              icon={<Sparkles />}
              title={filtersActive || p.status ? "Nothing matches this view" : "No content yet"}
              description={filtersActive || p.status ? "Try another status tab or clear the filters." : "Start a draft from a short brief — the studio voice and hashtags are applied for you."}
              action={
                can("content:write") && !filtersActive && !p.status ? (
                  <Button onClick={() => navigate("/content/new")}>
                    <Plus /> New draft
                  </Button>
                ) : undefined
              }
            />
          }
        />
        {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}
      </div>
    </>
  );
}
