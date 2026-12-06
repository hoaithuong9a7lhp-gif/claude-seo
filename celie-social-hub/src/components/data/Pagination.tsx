import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ListMeta } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select";
import { formatInt, t } from "@/lib/i18n";

export interface PaginationProps {
  meta: ListMeta | undefined;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
}

export function Pagination({ meta, onPageChange, onPageSizeChange }: PaginationProps) {
  if (!meta) return null;
  const from = meta.total === 0 ? 0 : (meta.page - 1) * meta.page_size + 1;
  const to = Math.min(meta.total, meta.page * meta.page_size);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
      <span className="num">
        {t("{from}–{to} of {total}", { from: formatInt(from), to: formatInt(to), total: formatInt(meta.total) })}
      </span>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5">
            <span>{t("Rows")}</span>
            <SelectField
              className="h-7 w-[68px] text-xs"
              aria-label={t("Rows per page")}
              value={String(meta.page_size)}
              onValueChange={(v) => v && onPageSizeChange(Number(v))}
              options={["10", "25", "50", "100"].map((v) => ({ value: v, label: v }))}
            />
          </div>
        )}
        <Button variant="outline" size="icon-sm" disabled={meta.page <= 1} onClick={() => onPageChange(meta.page - 1)} aria-label={t("Previous page")}>
          <ChevronLeft />
        </Button>
        <span className="num min-w-16 text-center">
          {meta.page} / {meta.total_pages}
        </span>
        <Button variant="outline" size="icon-sm" disabled={meta.page >= meta.total_pages} onClick={() => onPageChange(meta.page + 1)} aria-label={t("Next page")}>
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
