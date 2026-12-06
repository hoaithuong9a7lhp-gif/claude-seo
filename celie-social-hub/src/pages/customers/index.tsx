import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Download, Filter, GitMerge, Plus, Users } from "lucide-react";
import { ACQUISITION_SOURCES, CUSTOMER_LANGUAGES, LEAD_STATUSES } from "@shared/constants";
import { LANGUAGE_LABELS, formatInt, humanize, t, tn, tx } from "@/lib/i18n";
import { ConfirmDialog, DataTable, DateText, EmptyState, FilterBar, Mono, Notice, PageHeader, Pagination, StatusBadge, type Column } from "@/components/data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { apiGet, apiPost, downloadCsv } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { todayStudio } from "@/lib/dates";
import { notifyError, notifySuccess } from "@/lib/notify";
import { CustomerFormDialog } from "./CustomerFormDialog";
import { SegmentsDialog, useSegments } from "./SegmentsDialog";
import { ACQUISITION_LABELS, MATCH_LABELS, channelLabel, languageLabel, stayState, stayWindow, type CustomerRow, type CustomerType } from "./types";

const FILTER_KEYS = ["q", "lead_status", "source", "language", "consent", "follow_up", "tag", "segment_id"];

export default function CustomersPage({ customerType }: { customerType: CustomerType }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const intl = customerType === "international";
  const list = useListQuery<CustomerRow>("/customers", {
    fixed: { type: customerType },
    pageSize: 25,
    mapParams: ({ view: _view, ...rest }) => rest,
  });
  const p = list.params;
  const view = p.view === "duplicates" ? "duplicates" : "list";
  const segments = useSegments();
  const [creating, setCreating] = useState(false);
  const [segmentsOpen, setSegmentsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [includeContact, setIncludeContact] = useState(false);
  const today = todayStudio();

  const filtersActive = FILTER_KEYS.some((k) => !!p[k]);
  const activeSegment = segments.data?.find((s) => s.id === p.segment_id);

  const columns: Column<CustomerRow>[] = [
    {
      key: "name",
      header: t("Customer"),
      sortKey: "display_name",
      cell: (c) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-foreground">{c.display_name}</div>
          <div className="truncate text-[11.5px] text-muted-foreground">
            {[c.social_handle, c.phone_hint, c.email_hint].filter(Boolean).join(" · ") || t("No contact on file")}
          </div>
        </div>
      ),
    },
    { key: "status", header: t("Lead"), sortKey: "lead_status", cell: (c) => <StatusBadge status={c.lead_status} /> },
    ...(intl
      ? ([
          { key: "country", header: t("Country"), cell: (c) => (c.country ? <Mono>{c.country}</Mono> : <span className="text-subtle">—</span>), className: "hidden sm:table-cell", headerClassName: "hidden sm:table-cell" },
          {
            key: "stay",
            header: t("Stay"),
            cell: (c) => {
              const w = stayWindow(c.stay_start, c.stay_end);
              if (!w) return <span className="text-subtle">—</span>;
              const state = stayState(c.stay_start, c.stay_end, today);
              return (
                <span className="flex items-center gap-1.5 whitespace-nowrap">
                  <span className="num">{w}</span>
                  {state === "in_town" && <Badge tone="success">{t("In town")}</Badge>}
                  {state === "left" && <Badge tone="muted">{t("Left")}</Badge>}
                </span>
              );
            },
            className: "hidden md:table-cell",
            headerClassName: "hidden md:table-cell",
          },
        ] satisfies Column<CustomerRow>[])
      : ([
          {
            key: "area",
            header: t("Area"),
            cell: (c) => <span className="line-clamp-1 max-w-40 text-muted-foreground">{c.self_reported_area ?? "—"}</span>,
            className: "hidden md:table-cell",
            headerClassName: "hidden md:table-cell",
          },
        ] satisfies Column<CustomerRow>[])),
    { key: "lang", header: t("Language"), cell: (c) => languageLabel(c.preferred_language), className: "hidden lg:table-cell", headerClassName: "hidden lg:table-cell" },
    {
      key: "source",
      header: t("Source"),
      cell: (c) => <span className="text-muted-foreground">{ACQUISITION_LABELS[c.acquisition_source] ?? humanize(c.acquisition_source)}</span>,
      className: "hidden lg:table-cell",
      headerClassName: "hidden lg:table-cell",
    },
    {
      key: "consent",
      header: t("Consent"),
      cell: (c) =>
        c.marketing_consent ? (
          <span title={c.consent_channels.map(channelLabel).join(", ")}>
            <Badge tone="success">{c.consent_channels.length ? c.consent_channels.map(channelLabel).join(", ") : humanize("granted")}</Badge>
          </span>
        ) : (
          <Badge tone="muted">{t("Service only")}</Badge>
        ),
    },
    {
      key: "visits",
      header: t("Visits"),
      cell: (c) => <span className="num">{c.completed_bookings ?? 0}</span>,
      className: "hidden sm:table-cell text-right",
      headerClassName: "hidden sm:table-cell text-right",
    },
    {
      key: "follow",
      header: t("Follow-up"),
      sortKey: "next_follow_up_at",
      cell: (c) =>
        c.next_follow_up_at ? (
          <DateText value={c.next_follow_up_at} relative className={new Date(c.next_follow_up_at) <= new Date() ? "font-medium text-warning" : "text-muted-foreground"} />
        ) : (
          <span className="text-subtle">—</span>
        ),
      className: "hidden md:table-cell",
      headerClassName: "hidden md:table-cell",
    },
    {
      key: "contacted",
      header: t("Last contact"),
      sortKey: "last_contacted_at",
      cell: (c) => <DateText value={c.last_contacted_at} relative className="text-muted-foreground" />,
      className: "hidden xl:table-cell",
      headerClassName: "hidden xl:table-cell",
    },
    { key: "code", header: t("Referral"), cell: (c) => <Mono>{c.referral_code}</Mono>, className: "hidden xl:table-cell", headerClassName: "hidden xl:table-cell" },
  ];

  const setView = (v: string) => list.setParams({ view: v === "duplicates" ? "duplicates" : undefined });

  return (
    <>
      <PageHeader
        eyebrow={t("Customers")}
        title={intl ? t("International CRM") : t("Local CRM")}
        description={
          intl
            ? t("Visitors and expats, with their stay window so follow-ups happen while they are in town.")
            : t("Neighbours and regulars in Tân Phú and nearby districts, with consent recorded per channel.")
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setSegmentsOpen(true)}>
              <Filter /> {t("Segments")}
            </Button>
            {can("customers:export") && (
              <Button variant="outline" onClick={() => (setIncludeContact(false), setExportOpen(true))}>
                <Download /> {t("Export CSV")}
              </Button>
            )}
            {can("customers:write") && (
              <Button onClick={() => setCreating(true)}>
                <Plus /> {t("New customer")}
              </Button>
            )}
          </>
        }
      />

      <div className="space-y-4">
        <Notice tone="policy">
          {t(
            "Customers enter the CRM only by staff entry or their own submission. Marketing contact needs recorded consent for that channel, and every message is written and sent one-to-one by a person. Contact details stay masked unless revealed for a stated reason, which is audited.",
          )}
        </Notice>

        <Tabs value={view} onValueChange={setView}>
          <TabsList className="gap-4">
            <TabsTrigger value="list">{t("All records")}</TabsTrigger>
            <TabsTrigger value="duplicates">
              <Copy className="size-3.5" /> {t("Possible duplicates")}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {view === "duplicates" ? (
          <DuplicatesView customerType={customerType} />
        ) : (
          <>
            <FilterBar
              q={p.q}
              onQueryChange={(v) => list.setParam("q", v)}
              searchPlaceholder={t("Name, handle, referral code, or exact phone / email…")}
              onReset={filtersActive ? list.reset : undefined}
              filters={[
                { key: "lead_status", label: t("lead statuses"), value: p.lead_status, options: enumOptions(LEAD_STATUSES), onChange: (v) => list.setParam("lead_status", v) },
                { key: "source", label: t("sources"), value: p.source, options: enumOptions(ACQUISITION_SOURCES, ACQUISITION_LABELS), onChange: (v) => list.setParam("source", v) },
                { key: "language", label: t("languages"), value: p.language, options: enumOptions(CUSTOMER_LANGUAGES, LANGUAGE_LABELS), onChange: (v) => list.setParam("language", v) },
                {
                  key: "consent",
                  label: t("consent"),
                  value: p.consent,
                  options: [
                    { value: "true", label: t("Marketing consent") },
                    { value: "false", label: t("No consent (service only)") },
                  ],
                  onChange: (v) => list.setParam("consent", v),
                },
                { key: "follow_up", label: t("follow-ups"), value: p.follow_up, options: [{ value: "due", label: t("Follow-up due") }], onChange: (v) => list.setParam("follow_up", v) },
                {
                  key: "segment_id",
                  label: t("segments"),
                  value: p.segment_id,
                  options: (segments.data ?? []).filter((s) => !s.customer_type || s.customer_type === customerType).map((s) => ({ value: s.id, label: s.name })),
                  onChange: (v) => list.setParam("segment_id", v),
                },
              ]}
            >
              <TagFilter value={p.tag} onChange={(v) => list.setParam("tag", v)} />
            </FilterBar>

            {p.follow_up === "due" && (
              <Notice tone="info" title={t("Follow-ups due")}>
                {t(
                  "Contact each person yourself on a channel they consented to, then use “Log contact” on their record. Customers without consent can only receive service messages.",
                )}
              </Notice>
            )}
            {activeSegment && (
              <p className="text-[12.5px] text-muted-foreground">
                {tx("Segment {name} applied on top of the filters above.", { name: <span className="font-medium text-foreground">{activeSegment.name}</span> })}
              </p>
            )}

            <DataTable
              columns={columns}
              rows={list.rows}
              rowKey={(r) => r.id}
              loading={list.isLoading}
              onRowClick={(r) => navigate(`/customers/${r.id}`)}
              sort={p.sort}
              order={p.order as "asc" | "desc" | undefined}
              onSortChange={(sort, order) => list.setParams({ sort, order })}
              empty={
                <EmptyState
                  icon={<Users />}
                  title={filtersActive ? t("No customers match") : intl ? t("No international customers yet") : t("No local customers yet")}
                  description={
                    filtersActive
                      ? t("Phone and email search is exact: type the full number or address. Clear the filters to see everyone.")
                      : t("Add customers as they visit, book or ask to hear from the studio.")
                  }
                  action={
                    !filtersActive && can("customers:write") ? (
                      <Button onClick={() => setCreating(true)}>
                        <Plus /> {t("New customer")}
                      </Button>
                    ) : undefined
                  }
                />
              }
            />
            {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} onPageSizeChange={(n) => list.setParams({ page_size: String(n) })} />}
          </>
        )}
      </div>

      <CustomerFormDialog open={creating} onOpenChange={setCreating} customerType={customerType} onSaved={(row) => navigate(`/customers/${row.id}`)} />
      <SegmentsDialog open={segmentsOpen} onOpenChange={setSegmentsOpen} customerType={customerType} activeId={p.segment_id} onApply={(id) => list.setParam("segment_id", id)} />
      <ConfirmDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title={t("Export customers")}
        description={
          intl
            ? t("Exports up to {max} international customers matching the current filters. The export is recorded in the audit log.", { max: formatInt(10000) })
            : t("Exports up to {max} local customers matching the current filters. The export is recorded in the audit log.", { max: formatInt(10000) })
        }
        confirmLabel={t("Download CSV")}
        destructive={includeContact}
        onConfirm={async () => {
          const { page: _p, page_size: _s, view: _v, sort: _so, order: _o, ...filters } = list.requestParams;
          try {
            await downloadCsv("/customers/export.csv", { ...filters, include_contact: includeContact ? "1" : undefined }, `celie-customers-${customerType}.csv`);
          } catch (e) {
            notifyError(e, t("Export failed"));
            throw e;
          }
        }}
      >
        {can("customers:pii") ? (
          <div className="space-y-2">
            <label className="flex items-start gap-2 text-[13px]">
              <Checkbox checked={includeContact} onCheckedChange={(v) => setIncludeContact(v === true)} className="mt-0.5" />
              <span>
                {t("Include full phone, email and Zalo")}
                <span className="block text-[11.5px] text-muted-foreground">{t("Otherwise only masked contact hints are exported.")}</span>
              </span>
            </label>
            {includeContact && (
              <Notice tone="danger">
                {t(
                  "This file will contain personal contact details in plain text. Store it securely, share it with no one outside the studio, delete it when done, and never use it for bulk or unsolicited messaging.",
                )}
              </Notice>
            )}
          </div>
        ) : (
          <p className="text-[12.5px] text-muted-foreground">{t("Contact details are exported masked.")}</p>
        )}
      </ConfirmDialog>
    </>
  );
}

function TagFilter({ value, onChange }: { value: string | undefined; onChange: (v: string | undefined) => void }) {
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);
  useEffect(() => {
    if ((value ?? "") === text) return;
    const timer = setTimeout(() => onChange(text.trim() || undefined), 400);
    return () => clearTimeout(timer);
  }, [text, value, onChange]);
  return <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("Tag")} aria-label={t("Filter by tag")} className="w-full sm:w-32" />;
}

interface DuplicateGroup {
  matched_on: string;
  customers: CustomerRow[];
}

function DuplicatesView({ customerType }: { customerType: CustomerType }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const canMerge = can("customers:write") && can("customers:delete");
  const groups = useQuery({ queryKey: ["/customers/duplicates"], queryFn: () => apiGet<DuplicateGroup[]>("/customers/duplicates") });
  const [merging, setMerging] = useState<{ keep: CustomerRow; drop: CustomerRow } | null>(null);
  const [keepByGroup, setKeepByGroup] = useState<Record<string, string>>({});

  const merge = useMutation({
    mutationFn: ({ keep, drop }: { keep: CustomerRow; drop: CustomerRow }) => apiPost<CustomerRow>(`/customers/${keep.id}/merge`, { duplicate_id: drop.id }),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: ["/customers/duplicates"] });
      void qc.invalidateQueries({ queryKey: ["/customers"] });
      notifySuccess(t("Records merged"), t("{duplicate} was merged into {kept}.", { duplicate: v.drop.display_name, kept: v.keep.display_name }));
    },
    onError: (e) => notifyError(e, t("Could not merge")),
  });

  // Show groups that involve this CRM's customer type first; groups can mix types.
  const sorted = useMemo(
    () => [...(groups.data ?? [])].sort((a, b) => Number(b.customers.some((c) => c.customer_type === customerType)) - Number(a.customers.some((c) => c.customer_type === customerType))),
    [groups.data, customerType],
  );

  if (groups.isLoading)
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    );
  if (!sorted.length)
    return <EmptyState icon={<Copy />} title={t("No duplicates found")} description={t("No two records share a phone number or email address.")} className="rounded-md border border-border bg-surface" />;

  return (
    <div className="space-y-3">
      <p className="text-[12.5px] text-muted-foreground">
        {tn(
          sorted.length,
          "{n} group of records share an exact phone or email. Merging moves bookings, consent history, enrollments and conversations onto the record you keep; the most recent consent decision wins.",
          "{n} groups of records share an exact phone or email. Merging moves bookings, consent history, enrollments and conversations onto the record you keep; the most recent consent decision wins.",
        )}
      </p>
      {sorted.map((g, gi) => {
        const groupKey = `${g.matched_on}:${g.customers.map((c) => c.id).join(",")}`;
        const keepId = keepByGroup[groupKey] ?? g.customers[0]?.id;
        const keep = g.customers.find((c) => c.id === keepId) ?? g.customers[0];
        return (
          <section key={groupKey} className="overflow-hidden rounded-md border border-border bg-surface">
            <header className="flex items-center justify-between border-b border-border bg-cream/40 px-3 py-1.5 text-[12px] text-muted-foreground">
              <span>
                {t("Group {n} · same {match}", { n: gi + 1, match: MATCH_LABELS[g.matched_on] ?? g.matched_on })}
              </span>
              {canMerge && <span>{t("Choose the record to keep")}</span>}
            </header>
            <ul className="divide-y divide-border">
              {g.customers.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                  {canMerge && (
                    <input
                      type="radio"
                      name={groupKey}
                      checked={c.id === keep.id}
                      onChange={() => setKeepByGroup((prev) => ({ ...prev, [groupKey]: c.id }))}
                      aria-label={t("Keep {name}", { name: c.display_name })}
                      className="accent-[var(--color-cherry)]"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <Link to={`/customers/${c.id}`} className="font-medium text-foreground hover:text-cherry hover:underline">
                      {c.display_name}
                    </Link>
                    <div className="text-[11.5px] text-muted-foreground">
                      {humanize(c.customer_type)} · {[c.phone_hint, c.email_hint].filter(Boolean).join(" · ")} · {tx("added {date}", { date: <DateText value={c.created_at} withTime={false} /> })}
                    </div>
                  </div>
                  <StatusBadge status={c.lead_status} />
                  {c.marketing_consent ? <Badge tone="success">{t("Consent")}</Badge> : <Badge tone="muted">{t("Service only")}</Badge>}
                  {canMerge && c.id !== keep.id && (
                    <Button size="sm" variant="outline" onClick={() => setMerging({ keep, drop: c })}>
                      <GitMerge /> {t("Merge into kept")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {!canMerge && <p className="text-[12px] text-muted-foreground">{t("Merging needs both edit and delete permission for customers.")}</p>}
      <ConfirmDialog
        open={!!merging}
        onOpenChange={(o) => !o && setMerging(null)}
        title={merging ? t("Merge {duplicate} into {kept}?", { duplicate: merging.drop.display_name, kept: merging.keep.display_name }) : t("Merge")}
        description={t("History moves to the kept record, empty fields are filled from the duplicate, and the duplicate is deleted. This cannot be undone.")}
        confirmLabel={t("Merge records")}
        destructive
        onConfirm={async () => {
          if (merging) await merge.mutateAsync(merging);
        }}
      />
    </div>
  );
}
