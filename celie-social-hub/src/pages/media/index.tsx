import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Images, Trash2, Upload } from "lucide-react";
import { MEDIA_SOURCES, USAGE_RIGHTS } from "@shared/constants";
import { humanize } from "@/lib/i18n";
import { PageHeader } from "@/components/data/PageHeader";
import { FilterBar } from "@/components/data/FilterBar";
import { Pagination } from "@/components/data/Pagination";
import { StatusBadge } from "@/components/data/StatusBadge";
import { Notice } from "@/components/data/Notice";
import { EmptyState } from "@/components/data/EmptyState";
import { ConfirmDialog } from "@/components/data/ConfirmDialog";
import { ChipInput } from "@/components/data/ChipInput";
import { MediaThumb } from "@/components/data/MediaThumb";
import { DateText } from "@/components/data/Text";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { enumOptions, useListQuery } from "@/hooks/useListQuery";
import { apiDelete, apiGet, apiPatch, mediaFileUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useIntegrationStatus } from "@/lib/integrations";
import { notifyError, notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { UploadDialog } from "./UploadDialog";
import { formatBytes, type MediaAsset } from "./types";

const RIGHTS_LABEL: Record<string, string> = {
  owned: "Owned",
  licensed: "Licensed",
  consent_obtained: "Consent obtained",
  pending_consent: "Pending consent",
};

export default function MediaPage() {
  const { can } = useAuth();
  const status = useIntegrationStatus();
  const storageLive = status.data?.storage.mode === "live";
  const list = useListQuery<MediaAsset>("/media", { pageSize: 40 });
  const p = list.params;
  const [uploading, setUploading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const filtersActive = ["q", "mime", "source", "usage_rights", "tag"].some((k) => !!p[k]);

  return (
    <>
      <PageHeader
        eyebrow="Social"
        title="Media library"
        description="Photos and videos with their source and usage rights. Customer photos are only used with recorded consent."
        actions={
          can("media:write") ? (
            <Button onClick={() => setUploading(true)} disabled={!storageLive} title={!storageLive ? "R2 storage is not configured" : undefined}>
              <Upload /> Upload
            </Button>
          ) : undefined
        }
      />
      <div className="space-y-4">
        {status.data && !storageLive && (
          <Notice tone="warning" title="Storage not configured">
            Uploads are disabled until an R2 bucket is bound as MEDIA. {status.data.storage.detail}
          </Notice>
        )}
        <FilterBar
          q={p.q}
          onQueryChange={(v) => list.setParam("q", v)}
          searchPlaceholder="Search file name, alt text, tags…"
          onReset={filtersActive ? list.reset : undefined}
          filters={[
            {
              key: "mime",
              label: "types",
              value: p.mime,
              options: [
                { value: "image/", label: "Images" },
                { value: "video/", label: "Videos" },
              ],
              onChange: (v) => list.setParam("mime", v),
            },
            { key: "source", label: "sources", value: p.source, options: enumOptions(MEDIA_SOURCES), onChange: (v) => list.setParam("source", v) },
            { key: "usage_rights", label: "rights", value: p.usage_rights, options: enumOptions(USAGE_RIGHTS, RIGHTS_LABEL), onChange: (v) => list.setParam("usage_rights", v) },
          ]}
        >
          {p.tag && (
            <Button variant="subtle" size="sm" onClick={() => list.setParam("tag", undefined)}>
              Tag: {p.tag} ×
            </Button>
          )}
        </FilterBar>

        {list.isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6">
            {Array.from({ length: 10 }).map((_, i) => (
              <Skeleton key={i} className="aspect-[4/5]" />
            ))}
          </div>
        ) : list.rows.length === 0 ? (
          <EmptyState
            icon={<Images />}
            title={filtersActive ? "No media matches these filters" : "The library is empty"}
            description={filtersActive ? "Clear the filters to see everything." : "Upload studio photos, designs and consented customer photos to use in posts."}
            action={
              !filtersActive && can("media:write") && storageLive ? (
                <Button onClick={() => setUploading(true)}>
                  <Upload /> Upload
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className={cn("grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-6", list.isFetching && "opacity-70")}>
            {list.rows.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => setSelected(m.id)}
                  className="group block w-full text-left focus-visible:outline-offset-2"
                  aria-label={`Open ${m.filename}`}
                >
                  <span className="relative block aspect-square overflow-hidden rounded-md border border-border bg-muted">
                    <MediaThumb id={m.id} mime={m.mime_type} alt={m.alt_text} className="transition-transform duration-300 group-hover:scale-[1.02]" />
                    {m.usage_rights === "pending_consent" && (
                      <span className="absolute left-1.5 top-1.5 rounded-xs bg-espresso/85 px-1.5 py-px text-[10px] font-medium text-cream">Pending consent</span>
                    )}
                  </span>
                  <span className="mt-1.5 block truncate text-[12.5px] font-medium text-foreground">{m.filename}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {humanize(m.source)} · {formatBytes(m.size_bytes)}
                    {!m.alt_text && " · no alt text"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.meta && <Pagination meta={list.meta} onPageChange={(n) => list.setParam("page", String(n))} />}
      </div>

      <UploadDialog open={uploading} onOpenChange={setUploading} />
      <MediaSheet id={selected} onClose={() => setSelected(null)} onTag={(t) => list.setParam("tag", t)} />
    </>
  );
}

function MediaSheet({ id, onClose, onTag }: { id: string | null; onClose: () => void; onTag: (tag: string) => void }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const writable = can("media:write");
  const { data: m, isLoading } = useQuery({ queryKey: ["media", id], queryFn: () => apiGet<MediaAsset>(`/media/${id}`), enabled: !!id });
  const [f, setF] = useState({ alt_text: "", caption: "", tags: [] as string[], source: "studio", usage_rights: "owned", rights_note: "" });
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (m) setF({ alt_text: m.alt_text ?? "", caption: m.caption ?? "", tags: m.tags, source: m.source, usage_rights: m.usage_rights, rights_note: m.rights_note ?? "" });
  }, [m]);

  const save = useMutation({
    mutationFn: () =>
      apiPatch<MediaAsset>(`/media/${id}`, {
        alt_text: f.alt_text.trim() || null,
        caption: f.caption.trim() || null,
        tags: f.tags,
        source: f.source,
        usage_rights: f.usage_rights,
        rights_note: f.rights_note.trim() || null,
      }),
    onSuccess: (u) => {
      qc.setQueryData(["media", id], { ...m, ...u });
      void qc.invalidateQueries({ queryKey: ["/media"] });
      notifySuccess("Media details saved");
    },
    onError: (e) => notifyError(e, "Could not save"),
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/media/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["/media"] });
      notifySuccess("Media deleted");
      onClose();
    },
    onError: (e) => notifyError(e, "Could not delete"),
  });

  const customer = f.source === "customer_submitted";
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent width="lg">
        {isLoading || !m ? (
          <div className="space-y-3 p-5">
            <SheetTitle className="sr-only">Loading media</SheetTitle>
            <Skeleton className="aspect-video" />
            <Skeleton className="h-5 w-48" />
          </div>
        ) : (
          <>
            <SheetHeader>
              <SheetTitle className="truncate text-lg">{m.filename}</SheetTitle>
              <SheetDescription>
                {m.mime_type} · {formatBytes(m.size_bytes)}
                {m.width && m.height ? ` · ${m.width}×${m.height}` : ""} · uploaded by {m.uploaded_by_name ?? "unknown"} <DateText value={m.created_at} relative />
              </SheetDescription>
            </SheetHeader>
            <SheetBody className="space-y-5">
              <div className="overflow-hidden rounded-md border border-border bg-muted">
                {m.mime_type.startsWith("image/") ? (
                  <img src={mediaFileUrl(m.id)} alt={m.alt_text ?? ""} className="max-h-[46vh] w-full object-contain" />
                ) : (
                  <video src={mediaFileUrl(m.id)} controls preload="metadata" className="max-h-[46vh] w-full" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <StatusBadge status={m.usage_rights} label={RIGHTS_LABEL[m.usage_rights]} />
                <span className="text-muted-foreground">Used in {m.used_in_content ?? 0} content item{m.used_in_content === 1 ? "" : "s"}</span>
                {m.tags.map((t) => (
                  <button key={t} type="button" onClick={() => { onTag(t); onClose(); }} className="rounded-xs bg-muted px-1.5 py-px text-muted-foreground hover:text-foreground">
                    #{t}
                  </button>
                ))}
              </div>
              {m.usage_rights === "pending_consent" && (
                <Notice tone="warning" title="Waiting for consent">
                  This file cannot be attached to content until consent is recorded. Change usage rights to “Consent obtained” and note where the consent is kept.
                </Notice>
              )}
              <FormGrid>
                <FormField label="Alt text" htmlFor="md-alt" className="sm:col-span-2" hint="Describe what is in the image for people using screen readers.">
                  <Textarea id="md-alt" rows={2} value={f.alt_text} onChange={(e) => setF({ ...f, alt_text: e.target.value })} maxLength={500} disabled={!writable} />
                </FormField>
                <FormField label="Caption / credit" htmlFor="md-cap" className="sm:col-span-2">
                  <Input id="md-cap" value={f.caption} onChange={(e) => setF({ ...f, caption: e.target.value })} maxLength={1000} disabled={!writable} />
                </FormField>
                <FormField label="Source" htmlFor="md-src">
                  <SelectField
                    id="md-src"
                    value={f.source}
                    disabled={!writable}
                    onValueChange={(v) =>
                      setF((x) => ({
                        ...x,
                        source: v ?? "studio",
                        usage_rights: v === "customer_submitted" && !["consent_obtained", "pending_consent"].includes(x.usage_rights) ? "pending_consent" : x.usage_rights,
                      }))
                    }
                    options={enumOptions(MEDIA_SOURCES)}
                  />
                </FormField>
                <FormField label="Usage rights" htmlFor="md-rights">
                  <SelectField
                    id="md-rights"
                    value={f.usage_rights}
                    disabled={!writable}
                    onValueChange={(v) => setF({ ...f, usage_rights: v ?? "owned" })}
                    options={enumOptions(USAGE_RIGHTS, RIGHTS_LABEL).filter((o) => !customer || o.value === "consent_obtained" || o.value === "pending_consent")}
                  />
                </FormField>
                <FormField label="Rights note" htmlFor="md-note" className="sm:col-span-2">
                  <Input id="md-note" value={f.rights_note} onChange={(e) => setF({ ...f, rights_note: e.target.value })} maxLength={500} disabled={!writable} />
                </FormField>
                <FormField label="Tags" htmlFor="md-tags" className="sm:col-span-2">
                  <ChipInput id="md-tags" value={f.tags} onChange={(t) => setF({ ...f, tags: t })} max={20} disabled={!writable} />
                </FormField>
              </FormGrid>
            </SheetBody>
            {writable && (
              <SheetFooter className="justify-between">
                <Button variant="ghost" className="text-danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 /> Delete
                </Button>
                <Button onClick={() => save.mutate()} loading={save.isPending}>
                  Save details
                </Button>
              </SheetFooter>
            )}
            <ConfirmDialog
              open={confirmDelete}
              onOpenChange={setConfirmDelete}
              title="Delete this file?"
              description="It is removed from storage. Files used by scheduled or published content cannot be deleted."
              confirmLabel="Delete"
              destructive
              onConfirm={() => remove.mutateAsync()}
            />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
