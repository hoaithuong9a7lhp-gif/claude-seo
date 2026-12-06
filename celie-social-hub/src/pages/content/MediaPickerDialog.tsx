import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { apiList } from "@/lib/api";
import { t } from "@/lib/i18n";
import { MediaThumb } from "@/components/data/MediaThumb";
import { cn } from "@/lib/utils";
import type { MediaAsset } from "../media/types";

const MAX = 10;

export function MediaPickerDialog({
  open,
  onOpenChange,
  initial,
  onSave,
  saving,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initial: string[];
  onSave: (ids: string[]) => void;
  saving?: boolean;
}) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [selected, setSelected] = useState<string[]>(initial);

  useEffect(() => {
    if (open) setSelected(initial);
  }, [open]);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);

  const media = useQuery({
    queryKey: ["/media", { q: debounced, page_size: "40", purpose: "picker" }],
    queryFn: () => apiList<MediaAsset>("/media", { q: debounced || undefined, page_size: 40 }),
    enabled: open,
  });

  const toggle = (m: MediaAsset) =>
    setSelected((s) => (s.includes(m.id) ? s.filter((x) => x !== m.id) : s.length >= MAX ? s : [...s, m.id]));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{t("Attach media")}</DialogTitle>
          <DialogDescription>{t("Choose up to {max} items, in posting order. Media still waiting for consent cannot be attached.", { max: MAX })}</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search file name, alt text, tags…")} className="pl-8" />
        </div>
        <div className="max-h-[52vh] overflow-y-auto scrollbar-thin">
          {media.isLoading ? (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <Skeleton key={i} className="aspect-square" />
              ))}
            </div>
          ) : (media.data?.data ?? []).length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">{t("No media found. Upload files in the Media library.")}</p>
          ) : (
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {(media.data?.data ?? []).map((m) => {
                const idx = selected.indexOf(m.id);
                const blocked = m.usage_rights === "pending_consent";
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      disabled={blocked}
                      onClick={() => toggle(m)}
                      className={cn(
                        "group relative block aspect-square w-full overflow-hidden rounded-md border bg-muted text-left",
                        idx >= 0 ? "border-cherry ring-2 ring-cherry/40" : "border-border hover:border-border-strong",
                        blocked && "cursor-not-allowed opacity-50",
                      )}
                      aria-pressed={idx >= 0}
                      aria-label={blocked ? t("{name} (pending consent)", { name: m.filename }) : m.filename}
                    >
                      <MediaThumb id={m.id} mime={m.mime_type} alt={m.alt_text} />
                      {idx >= 0 && (
                        <span className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-cherry text-[11px] font-semibold text-cream">
                          {idx + 1}
                        </span>
                      )}
                      {blocked && <span className="absolute inset-x-0 bottom-0 bg-espresso/80 px-1 py-0.5 text-center text-[10px] text-cream">{t("Pending consent")}</span>}
                    </button>
                    <p className="mt-1 truncate text-[11px] text-muted-foreground">{m.filename}</p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <DialogFooter className="sm:justify-between">
          <span className="self-center text-xs text-muted-foreground">
            {t("{n} of {max} selected", { n: selected.length, max: MAX })}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("Cancel")}
            </Button>
            <Button onClick={() => onSave(selected)} loading={saving}>
              <Check /> {t("Save attachments")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
