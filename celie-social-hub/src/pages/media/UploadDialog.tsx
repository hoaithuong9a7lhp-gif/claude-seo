import { useEffect, useRef, useState, type DragEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileImage, Film, UploadCloud, X } from "lucide-react";
import { ALLOWED_MEDIA_TYPES, MAX_MEDIA_BYTES, MEDIA_SOURCES, USAGE_RIGHTS } from "@shared/constants";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select";
import { ChipInput } from "@/components/data/ChipInput";
import { FormField, FormGrid } from "@/components/data/FormField";
import { Notice } from "@/components/data/Notice";
import { enumOptions } from "@/hooks/useListQuery";
import { apiUpload, isApiError } from "@/lib/api";
import { t, tn, tx } from "@/lib/i18n";
import { notifySuccess } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { formatBytes } from "./types";

interface Pending {
  key: string;
  file: File;
  alt: string;
  width: number | null;
  height: number | null;
  preview: string | null;
  state: "ready" | "uploading" | "done" | "error";
  error?: string;
}

const ACCEPT = ALLOWED_MEDIA_TYPES.join(",");

function readDimensions(file: File, url: string): Promise<{ width: number | null; height: number | null }> {
  if (!file.type.startsWith("image/")) return Promise.resolve({ width: null, height: null });
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || null, height: img.naturalHeight || null });
    img.onerror = () => resolve({ width: null, height: null });
    img.src = url;
  });
}

export function UploadDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Pending[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [source, setSource] = useState("studio");
  const [rights, setRights] = useState("owned");
  const [rightsNote, setRightsNote] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (open) return;
    items.forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
    setItems([]);
    setRejected([]);
    setTags([]);
    setRightsNote("");
    setSource("studio");
    setRights("owned");
  }, [open]);

  async function addFiles(list: FileList | File[]) {
    const bad: string[] = [];
    const next: Pending[] = [];
    for (const file of Array.from(list)) {
      if (!(ALLOWED_MEDIA_TYPES as readonly string[]).includes(file.type)) {
        bad.push(t("{name}: unsupported type", { name: file.name }));
        continue;
      }
      if (file.size > MAX_MEDIA_BYTES) {
        bad.push(t("{name}: larger than {size}", { name: file.name, size: formatBytes(MAX_MEDIA_BYTES) }));
        continue;
      }
      const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
      const dims = preview ? await readDimensions(file, preview) : { width: null, height: null };
      next.push({ key: `${file.name}-${file.size}-${file.lastModified}`, file, alt: "", preview, state: "ready", ...dims });
    }
    setRejected(bad);
    setItems((prev) => [...prev, ...next.filter((n) => !prev.some((p) => p.key === n.key))].slice(0, 20));
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
  }

  function onSourceChange(v: string | undefined) {
    const s = v ?? "studio";
    setSource(s);
    if (s === "customer_submitted" && rights !== "consent_obtained" && rights !== "pending_consent") setRights("pending_consent");
  }

  async function uploadAll() {
    setBusy(true);
    let ok = 0;
    for (const item of items) {
      if (item.state === "done") continue;
      setItems((prev) => prev.map((p) => (p.key === item.key ? { ...p, state: "uploading", error: undefined } : p)));
      const form = new FormData();
      form.set("file", item.file);
      if (item.alt.trim()) form.set("alt_text", item.alt.trim());
      form.set("source", source);
      form.set("usage_rights", rights);
      if (rightsNote.trim()) form.set("rights_note", rightsNote.trim());
      if (tags.length) form.set("tags", tags.join(","));
      if (item.width) form.set("width", String(item.width));
      if (item.height) form.set("height", String(item.height));
      try {
        await apiUpload("/media", form);
        ok++;
        setItems((prev) => prev.map((p) => (p.key === item.key ? { ...p, state: "done" } : p)));
      } catch (e) {
        const message = isApiError(e) ? e.message : t("Upload failed");
        setItems((prev) => prev.map((p) => (p.key === item.key ? { ...p, state: "error", error: message } : p)));
      }
    }
    setBusy(false);
    void qc.invalidateQueries({ queryKey: ["/media"] });
    if (ok > 0) notifySuccess(tn(ok, "{n} file uploaded", "{n} files uploaded"));
    setItems((prev) => {
      const remaining = prev.filter((p) => p.state !== "done");
      if (remaining.length === 0) onOpenChange(false);
      return remaining;
    });
  }

  const customer = source === "customer_submitted";
  const rightsOptions = enumOptions(USAGE_RIGHTS).filter((o) => !customer || o.value === "consent_obtained" || o.value === "pending_consent");

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{t("Upload media")}</DialogTitle>
          <DialogDescription>{t("JPEG, PNG, WebP, GIF, MP4 or MOV up to {size} each. Files are checked by their content, not just their name.", { size: formatBytes(MAX_MEDIA_BYTES) })}</DialogDescription>
        </DialogHeader>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-md border border-dashed px-4 py-8 text-center transition-colors",
            dragging ? "border-cherry bg-cherry-50" : "border-border-strong bg-background",
          )}
        >
          <UploadCloud className="size-6 text-subtle" />
          <p className="text-sm">
            {tx("Drop files here or {browse}", {
              browse: (
                <button type="button" className="font-medium text-cherry hover:underline" onClick={() => inputRef.current?.click()}>
                  {t("browse")}
                </button>
              ),
            })}
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="sr-only"
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {rejected.length > 0 && (
          <Notice tone="danger" title={t("Some files were skipped")}>
            <ul>
              {rejected.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </Notice>
        )}

        {items.length > 0 && (
          <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border scrollbar-thin">
            {items.map((i) => (
              <li key={i.key} className="flex items-center gap-3 px-3 py-2">
                <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-muted">
                  {i.preview ? <img src={i.preview} alt="" className="size-full object-cover" /> : i.file.type.startsWith("video/") ? <Film className="size-4 text-muted-foreground" /> : <FileImage className="size-4" />}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium">{i.file.name}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {formatBytes(i.file.size)}
                      {i.width && i.height ? ` · ${i.width}×${i.height}` : ""}
                    </span>
                  </div>
                  <Input
                    value={i.alt}
                    onChange={(e) => setItems((prev) => prev.map((p) => (p.key === i.key ? { ...p, alt: e.target.value } : p)))}
                    placeholder={t("Alt text — describe the image for screen readers")}
                    maxLength={500}
                    className="h-7 text-xs"
                    disabled={i.state === "uploading" || i.state === "done"}
                    aria-label={t("Alt text for {name}", { name: i.file.name })}
                  />
                  {i.state === "error" && <p className="text-[11px] text-danger">{i.error}</p>}
                  {i.state === "uploading" && <p className="text-[11px] text-muted-foreground">{t("Uploading…")}</p>}
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("Remove {item}", { item: i.file.name })}
                  disabled={busy}
                  onClick={() => {
                    if (i.preview) URL.revokeObjectURL(i.preview);
                    setItems((prev) => prev.filter((p) => p.key !== i.key));
                  }}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <FormGrid>
          <FormField label={t("Source")} htmlFor="up-source">
            <SelectField id="up-source" value={source} onValueChange={onSourceChange} options={enumOptions(MEDIA_SOURCES)} />
          </FormField>
          <FormField label={t("Usage rights")} htmlFor="up-rights" hint={customer ? t("Customer photos need recorded consent before they can be posted.") : undefined}>
            <SelectField id="up-rights" value={rights} onValueChange={(v) => setRights(v ?? "owned")} options={rightsOptions} />
          </FormField>
          <FormField label={t("Rights note")} htmlFor="up-note" className="sm:col-span-2" hint={t("e.g. consent form reference, licence, photographer credit")}>
            <Input id="up-note" value={rightsNote} onChange={(e) => setRightsNote(e.target.value)} maxLength={500} />
          </FormField>
          <FormField label={t("Tags")} htmlFor="up-tags" className="sm:col-span-2">
            <ChipInput id="up-tags" value={tags} onChange={setTags} placeholder={t("christmas, french tips")} max={20} />
          </FormField>
        </FormGrid>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {t("Cancel")}
          </Button>
          <Button onClick={() => void uploadAll()} loading={busy} disabled={items.length === 0}>
            {items.length > 0 ? tn(items.length, "Upload {n} file", "Upload {n} files") : t("Upload files")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
