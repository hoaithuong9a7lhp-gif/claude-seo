import { useQuery } from "@tanstack/react-query";
import { Handshake, MoreHorizontal } from "lucide-react";
import { COLLABORATION_STATUSES } from "@shared/constants";
import { DataTable, type Column } from "@/components/data/DataTable";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { EmptyState } from "@/components/data/EmptyState";
import { Notice } from "@/components/data/Notice";
import { DateText } from "@/components/data/Text";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useCollaborationActions } from "./CollaborationDialogs";
import { PLATFORM_NAMES, VERIFICATION_STATE_LABELS, deliverablesSummary, type Collaboration } from "./types";

const DUE_OPTIONS = [
  { value: "open", label: "Open (not yet verified)" },
  { value: "due_soon", label: "Due soon" },
  { value: "overdue", label: "Overdue" },
];

export function CollaborationsTab({ onOpenCreator }: { onOpenCreator: (creatorId: string) => void }) {
  const { can } = useAuth();
  const list = useListQuery<Collaboration>("/collaborations", { mapParams: ({ tab: _tab, id: _id, ...rest }) => rest });
  const p = list.params;
  const actions = useCollaborationActions();

  const campaigns = useQuery({
    queryKey: ["/campaigns", { purpose: "options" }],
    queryFn: () => apiGet<{ id: string; name: string }[]>("/campaigns"),
    enabled: can("campaigns:read"),
  });

  const columns: Column<Collaboration>[] = [
    {
      key: "creator",
      header: "Creator",
      cell: (c) => (
        <button
          type="button"
          className="min-w-0 text-left"
          onClick={(e) => {
            e.stopPropagation();
            onOpenCreator(c.creator_id);
          }}
        >
          <div className="truncate font-medium text-foreground hover:text-cherry hover:underline">{c.creator_name}</div>
          <div className="truncate text-[11.5px] text-muted-foreground">
            {PLATFORM_NAMES[c.primary_platform ?? ""] ?? c.primary_platform} · @{c.creator_handle}
          </div>
        </button>
      ),
    },
    { key: "campaign", header: "Campaign", className: "hidden md:table-cell", headerClassName: "hidden md:table-cell", cell: (c) => <span className="text-muted-foreground">{c.campaign_name ?? "—"}</span> },
    { key: "deliverables", header: "Agreed deliverables", className: "hidden lg:table-cell", headerClassName: "hidden lg:table-cell", cell: (c) => <span className="line-clamp-2 max-w-64">{deliverablesSummary(c.agreed_deliverables)}</span> },
    { key: "status", header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
    {
      key: "window",
      header: "Verification window",
      sortKey: "verification_due_at",
      cell: (c) =>
        c.verification_state === "closed" ? (
          c.verified_at ? (
            <span className="text-[12.5px] text-muted-foreground">
              {c.verified_by_name ?? "—"} · <DateText value={c.verified_at} withTime={false} />
            </span>
          ) : (
            <span className="text-subtle">Closed</span>
          )
        ) : c.verification_state === "not_started" ? (
          <span className="text-[12.5px] text-muted-foreground">Starts at the service date</span>
        ) : (
          <div className="flex flex-col items-start gap-0.5">
            <StatusBadge status={c.verification_state} label={VERIFICATION_STATE_LABELS[c.verification_state]} />
            {c.verification_due_at && (
              <span className={cn("text-[11.5px]", c.verification_state === "overdue" ? "text-danger" : "text-muted-foreground")}>
                due {formatRelative(c.verification_due_at)} · <DateText value={c.verification_due_at} withTime={false} />
              </span>
            )}
          </div>
        ),
    },
    {
      key: "links",
      header: "Links",
      className: "hidden md:table-cell text-right",
      headerClassName: "hidden md:table-cell text-right",
      cell: (c) => <span className="num">{c.deliverable_links?.length ?? 0}</span>,
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      className: "w-10 text-right",
      cell: (c) => {
        const items = actions.menuItems(c);
        if (!items) return null;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${c.creator_name ?? "collaboration"}`} onClick={(e) => e.stopPropagation()}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent onClick={(e) => e.stopPropagation()}>{items}</DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  return (
    <>
      <Notice tone="policy" className="mb-4" title="Manual verification">
        After the service, the creator has the campaign's verification window (7 days by default) to publish what was agreed. A reviewer opens every link and confirms a
        clear sponsorship disclosure. Nothing is fetched or scraped, and reviews or ratings are never part of a deliverable.
      </Notice>
      <FilterBar
        q={p.q}
        onQueryChange={(v) => list.setParam("q", v)}
        searchPlaceholder="Creator name or handle"
        filters={[
          { key: "due", label: "Verification windows", value: p.due, options: DUE_OPTIONS, onChange: (v) => list.setParam("due", v) },
          { key: "status", label: "Status", value: p.status, options: enumOptions(COLLABORATION_STATUSES), onChange: (v) => list.setParam("status", v) },
          {
            key: "campaign_id",
            label: "Campaign",
            value: p.campaign_id,
            options: (campaigns.data ?? []).map((c) => ({ value: c.id, label: c.name })),
            onChange: (v) => list.setParam("campaign_id", v),
          },
        ]}
        onReset={() => list.setParams({ q: undefined, due: undefined, status: undefined, campaign_id: undefined })}
      />
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        loading={list.isLoading}
        rowClassName={(r) => (r.verification_state === "overdue" ? "bg-danger-50/40" : undefined)}
        sort={p.sort}
        order={p.order as "asc" | "desc" | undefined}
        onSortChange={(sort, order) => list.setParams({ sort, order })}
        empty={
          <EmptyState
            icon={<Handshake />}
            title={p.q || p.due || p.status || p.campaign_id ? "No collaborations match these filters" : "No collaborations yet"}
            description="Collaborations are agreed separately with approved creators, from the creator's detail panel."
          />
        }
      />
      {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}
      {actions.dialogs}
    </>
  );
}
