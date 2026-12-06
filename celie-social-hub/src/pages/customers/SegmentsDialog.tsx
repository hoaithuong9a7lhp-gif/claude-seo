import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ACQUISITION_SOURCES, CONSENT_CHANNELS, CUSTOMER_LANGUAGES, LEAD_STATUSES } from "@shared/constants";
import { LANGUAGE_LABELS, humanize, t } from "@/lib/i18n";
import { ChipInput, ConfirmDialog, EmptyState, FormField, FormGrid, Notice } from "@/components/data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { enumOptions } from "@/hooks/useListQuery";
import { apiDelete, apiGet, apiPatch, apiPost, apiSend } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { notifyError, notifySuccess } from "@/lib/notify";
import { pluralize } from "@/lib/utils";
import { ACQUISITION_LABELS, CONSENT_CHANNEL_LABELS, type CustomerRow, type CustomerType, type Segment, type SegmentFilters } from "./types";

export function useSegments() {
  return useQuery({ queryKey: ["/segments"], queryFn: () => apiGet<Segment[]>("/segments"), staleTime: 30_000 });
}

/** Plain-language summary of a segment's filters. */
export function describeFilters(f: SegmentFilters): string {
  const parts: string[] = [];
  if (f.lead_statuses?.length) parts.push(f.lead_statuses.map(humanize).join("/"));
  if (f.acquisition_sources?.length) parts.push(t("from {sources}", { sources: f.acquisition_sources.map((s) => ACQUISITION_LABELS[s] ?? s).join("/") }));
  if (f.languages?.length) parts.push(f.languages.map((l) => LANGUAGE_LABELS[l as keyof typeof LANGUAGE_LABELS] ?? l).join("/"));
  if (f.marketing_consent !== undefined) parts.push(f.marketing_consent ? t("consented") : t("no consent"));
  if (f.consent_channel) parts.push(t("consented on {channel}", { channel: CONSENT_CHANNEL_LABELS[f.consent_channel] ?? f.consent_channel }));
  if (f.tags?.length) parts.push(t("tagged {tags}", { tags: f.tags.join(", ") }));
  if (f.areas?.length) parts.push(t("in {areas}", { areas: f.areas.join(", ") }));
  if (f.has_completed_booking !== undefined) parts.push(f.has_completed_booking ? t("has visited") : t("never visited"));
  if (f.follow_up_due) parts.push(t("follow-up due"));
  if (f.created_after) parts.push(t("added from {date}", { date: f.created_after }));
  if (f.created_before) parts.push(t("added until {date}", { date: f.created_before }));
  return parts.join(" · ") || t("Everyone");
}

function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setV(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return v;
}

export function SegmentsDialog({
  open,
  onOpenChange,
  customerType,
  activeId,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerType: CustomerType;
  activeId?: string;
  onApply: (id: string | undefined) => void;
}) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const segments = useSegments();
  const [editing, setEditing] = useState<Segment | "new" | null>(null);
  const [deleting, setDeleting] = useState<Segment | null>(null);

  useEffect(() => {
    if (!open) setEditing(null);
  }, [open]);

  const remove = useMutation({
    mutationFn: (s: Segment) => apiDelete(`/segments/${s.id}`),
    onSuccess: (_r, s) => {
      void qc.invalidateQueries({ queryKey: ["/segments"] });
      if (activeId === s.id) onApply(undefined);
      notifySuccess(t("Segment deleted"));
    },
    onError: (e) => notifyError(e, t("Could not delete the segment")),
  });

  const visible = (segments.data ?? []).filter((s) => !s.customer_type || s.customer_type === customerType);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        {editing ? (
          <SegmentEditor segment={editing === "new" ? null : editing} customerType={customerType} onDone={() => setEditing(null)} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t("Segments")}</DialogTitle>
              <DialogDescription>{t("Saved filters for planning follow-ups and campaigns. A segment is a list for people to work through, never a bulk send.")}</DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] overflow-y-auto scrollbar-thin">
              {segments.isLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-12" />
                  ))}
                </div>
              ) : visible.length === 0 ? (
                <EmptyState title={t("No segments yet")} description={t("Save a filter such as “consented, Korean-speaking, never visited” to reuse it.")} />
              ) : (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {visible.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium text-foreground">{s.name}</span>
                          {!s.customer_type && <Badge tone="muted">{t("All customers")}</Badge>}
                          {activeId === s.id && <Badge tone="info">{t("Applied")}</Badge>}
                        </div>
                        <div className="truncate text-[11.5px] text-muted-foreground">{s.description || describeFilters(s.filters)}</div>
                      </div>
                      <span className="num whitespace-nowrap text-[12px] text-muted-foreground">{pluralize(s.customer_count ?? 0, "customer")}</span>
                      <Button size="sm" variant={activeId === s.id ? "subtle" : "outline"} onClick={() => (onApply(activeId === s.id ? undefined : s.id), onOpenChange(false))}>
                        {activeId === s.id ? t("Remove") : t("Apply")}
                      </Button>
                      {can("customers:write") && (
                        <>
                          <Button size="icon-sm" variant="ghost" aria-label={t("Edit {name}", { name: s.name })} onClick={() => setEditing(s)}>
                            <Pencil />
                          </Button>
                          <Button size="icon-sm" variant="ghost" aria-label={t("Delete {name}", { name: s.name })} onClick={() => setDeleting(s)}>
                            <Trash2 />
                          </Button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>
                {t("Close")}
              </Button>
              {can("customers:write") && (
                <Button onClick={() => setEditing("new")}>
                  <Plus /> {t("New segment")}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
        <ConfirmDialog
          open={!!deleting}
          onOpenChange={(o) => !o && setDeleting(null)}
          title={t("Delete “{name}”?", { name: deleting?.name ?? "" })}
          description={t("Customers are not affected; only the saved filter is removed.")}
          confirmLabel={t("Delete segment")}
          destructive
          onConfirm={async () => {
            if (deleting) await remove.mutateAsync(deleting);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

type TriState = "any" | "yes" | "no";
const tri = (v?: boolean): TriState => (v === undefined ? "any" : v ? "yes" : "no");
const fromTri = (v: TriState): boolean | undefined => (v === "any" ? undefined : v === "yes");
const TRI_OPTIONS = [
  { value: "any", label: t("Any") },
  { value: "yes", label: t("Yes") },
  { value: "no", label: t("No") },
];

function MultiCheck({ values, options, onChange }: { values: string[]; options: { value: string; label: string }[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-x-3.5 gap-y-1.5">
      {options.map((o) => (
        <label key={o.value} className="flex items-center gap-1.5 text-[12.5px]">
          <Checkbox checked={values.includes(o.value)} onCheckedChange={(on) => onChange(on === true ? [...values, o.value] : values.filter((x) => x !== o.value))} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

function SegmentEditor({ segment, customerType, onDone }: { segment: Segment | null; customerType: CustomerType; onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(segment?.name ?? "");
  const [description, setDescription] = useState(segment?.description ?? "");
  const [scope, setScope] = useState<"this" | "all">(segment && !segment.customer_type ? "all" : "this");
  const [f, setF] = useState<SegmentFilters>(() => {
    const { customer_type: _t, ...rest } = segment?.filters ?? {};
    return rest;
  });
  const type: CustomerType | null = scope === "this" ? (segment?.customer_type ?? customerType) : null;
  const set = <K extends keyof SegmentFilters>(k: K, v: SegmentFilters[K]) =>
    setF((prev) => {
      const next = { ...prev, [k]: v };
      if (v === undefined || (Array.isArray(v) && v.length === 0) || v === "") delete next[k];
      return next;
    });

  const debounced = useDebounced(useMemo(() => ({ f, type }), [f, type]));
  // Live count from POST /segments/preview ({ data: first 10, total }).
  const preview = useQuery({
    queryKey: ["segment-preview", debounced],
    queryFn: () => apiSend<CustomerRow[], { total: number }>("POST", "/segments/preview", { filters: debounced.f, customer_type: debounced.type }),
    placeholderData: (prev) => prev,
  });
  const total = preview.data?.total;
  const sample = preview.data?.data ?? [];

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), description: description.trim() || null, customer_type: type, filters: f };
      return segment ? apiPatch<Segment>(`/segments/${segment.id}`, body) : apiPost<Segment>("/segments", body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["/segments"] });
      notifySuccess(segment ? t("Segment updated") : t("Segment saved"));
      onDone();
    },
    onError: (e) => notifyError(e, t("Could not save the segment")),
  });

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <DialogHeader>
        <DialogTitle>{segment ? t("Edit “{name}”", { name: segment.name }) : t("New segment")}</DialogTitle>
        <DialogDescription>{t("The count updates as you change filters.")}</DialogDescription>
      </DialogHeader>
      <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1 scrollbar-thin">
        <FormGrid cols={2}>
          <FormField label={t("Name")} htmlFor="sg-name" required>
            <Input id="sg-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus />
          </FormField>
          <FormField label={t("Applies to")}>
            <SelectField
              value={scope}
              onValueChange={(v) => setScope((v as "this" | "all") ?? "this")}
              options={[
                { value: "this", label: (segment?.customer_type ?? customerType) === "international" ? t("International customers") : t("Local customers") },
                { value: "all", label: t("All customers") },
              ]}
              aria-label={t("Segment scope")}
            />
          </FormField>
        </FormGrid>
        <FormField label={t("Description")} htmlFor="sg-desc">
          <Textarea id="sg-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
        </FormField>
        <FormField label={t("Lead status")}>
          <MultiCheck values={f.lead_statuses ?? []} options={enumOptions(LEAD_STATUSES)} onChange={(v) => set("lead_statuses", v)} />
        </FormField>
        <FormField label={t("Found us via")}>
          <MultiCheck values={f.acquisition_sources ?? []} options={enumOptions(ACQUISITION_SOURCES, ACQUISITION_LABELS)} onChange={(v) => set("acquisition_sources", v)} />
        </FormField>
        <FormField label={t("Language")}>
          <MultiCheck values={f.languages ?? []} options={enumOptions(CUSTOMER_LANGUAGES, LANGUAGE_LABELS)} onChange={(v) => set("languages", v)} />
        </FormField>
        <FormGrid cols={3}>
          <FormField label={t("Marketing consent")}>
            <SelectField value={tri(f.marketing_consent)} onValueChange={(v) => set("marketing_consent", fromTri((v as TriState) ?? "any"))} options={TRI_OPTIONS} aria-label={t("Marketing consent")} />
          </FormField>
          <FormField label={t("Consented on channel")}>
            <SelectField
              value={f.consent_channel}
              onValueChange={(v) => set("consent_channel", v)}
              options={enumOptions(CONSENT_CHANNELS, CONSENT_CHANNEL_LABELS)}
              emptyLabel={t("Any channel")}
              aria-label={t("Consent channel")}
            />
          </FormField>
          <FormField label={t("Has visited")}>
            <SelectField value={tri(f.has_completed_booking)} onValueChange={(v) => set("has_completed_booking", fromTri((v as TriState) ?? "any"))} options={TRI_OPTIONS} aria-label={t("Has a completed booking")} />
          </FormField>
          <FormField label={t("Added from")} htmlFor="sg-after">
            <Input id="sg-after" type="date" value={f.created_after ?? ""} onChange={(e) => set("created_after", e.target.value || undefined)} />
          </FormField>
          <FormField label={t("Added until")} htmlFor="sg-before">
            <Input id="sg-before" type="date" value={f.created_before ?? ""} onChange={(e) => set("created_before", e.target.value || undefined)} />
          </FormField>
          <FormField label={t("Follow-up")}>
            <label className="flex h-8 items-center gap-2 text-[13px]">
              <Checkbox checked={!!f.follow_up_due} onCheckedChange={(v) => set("follow_up_due", v === true ? true : undefined)} /> {t("Due now")}
            </label>
          </FormField>
        </FormGrid>
        <FormGrid cols={2}>
          <FormField label={t("Tags (any of)")}>
            <ChipInput value={f.tags ?? []} onChange={(v) => set("tags", v)} placeholder={t("Add tag")} max={20} />
          </FormField>
          <FormField label={t("Areas (any of)")}>
            <ChipInput value={f.areas ?? []} onChange={(v) => set("areas", v)} placeholder={t("e.g. Tân Phú")} max={30} />
          </FormField>
        </FormGrid>

        <div className="rounded-md border border-border bg-cream/40 px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[12.5px] text-muted-foreground">{describeFilters({ ...f, customer_type: type ?? undefined })}</span>
            <span className="display num text-xl text-foreground">
              {preview.isLoading ? "…" : total !== undefined ? pluralize(total, "customer") : "—"}
            </span>
          </div>
          {sample.length > 0 && (
            <p className="mt-1 truncate text-[11.5px] text-muted-foreground">
              {t("e.g. {names}", {
                names: sample
                  .slice(0, 6)
                  .map((c) => c.display_name)
                  .join(", "),
              })}
              {(total ?? 0) > 6 ? "…" : ""}
            </p>
          )}
          {preview.error && <p className="mt-1 text-[11.5px] text-danger">{t("Preview unavailable — check the filters.")}</p>}
        </div>
        <Notice tone="policy">{t("Segments organise one-to-one work. Messages to a segment are still sent by a person, only on channels each customer consented to.")}</Notice>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t("Back")}
        </Button>
        <Button type="submit" loading={save.isPending} disabled={!name.trim()}>
          {segment ? t("Save segment") : t("Create segment")}
        </Button>
      </DialogFooter>
    </form>
  );
}
