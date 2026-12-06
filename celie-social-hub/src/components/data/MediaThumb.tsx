import { useState } from "react";
import { Film, ImageOff } from "lucide-react";
import { mediaFileUrl } from "@/lib/api";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Thumbnail for a media asset served from /api/media/:id/file. Videos and files that fail to
 * load (e.g. storage not configured) fall back to a labelled placeholder instead of a broken image.
 */
export function MediaThumb({ id, mime, alt, className }: { id: string; mime: string; alt?: string | null; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!mime.startsWith("image/") || failed) {
    return (
      <span className={cn("flex size-full flex-col items-center justify-center gap-1 text-muted-foreground", className)}>
        {failed ? <ImageOff className="size-5" /> : <Film className="size-5" />}
        <span className="text-[10px] uppercase tracking-wide">{failed ? t("Unavailable") : mime.split("/")[1]}</span>
      </span>
    );
  }
  return <img src={mediaFileUrl(id)} alt={alt ?? ""} loading="lazy" onError={() => setFailed(true)} className={cn("size-full object-cover", className)} />;
}
