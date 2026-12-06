import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { EmptyState } from "./EmptyState";

export interface Column<T> {
  /** Stable key for React. */
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** API sort key; makes the header clickable. */
  sortKey?: string;
  className?: string;
  headerClassName?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  onRowClick?: (row: T) => void;
  /** Current sort key / order (from useListQuery params). */
  sort?: string;
  order?: "asc" | "desc";
  onSortChange?: (sort: string, order: "asc" | "desc") => void;
  empty?: ReactNode;
  skeletonRows?: number;
  className?: string;
  rowClassName?: (row: T) => string | undefined;
  /** Optional selected row id (highlighted). */
  selectedKey?: string | null;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  onRowClick,
  sort,
  order,
  onSortChange,
  empty,
  skeletonRows = 6,
  className,
  rowClassName,
  selectedKey,
}: DataTableProps<T>) {
  const showSkeleton = loading && !rows?.length;
  return (
    <div className={cn("overflow-hidden rounded-md border border-border bg-surface", className)}>
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((col) => {
              const active = col.sortKey && sort === col.sortKey;
              return (
                <TableHead key={col.key} className={col.headerClassName} aria-sort={active ? (order === "asc" ? "ascending" : "descending") : undefined}>
                  {col.sortKey && onSortChange ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 uppercase hover:text-foreground"
                      onClick={() => onSortChange(col.sortKey!, active && order === "desc" ? "asc" : "desc")}
                    >
                      {col.header}
                      {active ? order === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-40" />}
                    </button>
                  ) : (
                    col.header
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {showSkeleton &&
            Array.from({ length: skeletonRows }).map((_, i) => (
              <TableRow key={`sk-${i}`}>
                {columns.map((col) => (
                  <TableCell key={col.key}>
                    <Skeleton className="h-3.5 w-full max-w-40" />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          {!showSkeleton &&
            rows?.map((row) => {
              const key = rowKey(row);
              return (
                <TableRow
                  key={key}
                  data-state={selectedKey === key ? "selected" : undefined}
                  className={cn(onRowClick && "cursor-pointer hover:bg-accent/50", rowClassName?.(row))}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          if (e.key === "Enter") onRowClick(row);
                        }
                      : undefined
                  }
                  tabIndex={onRowClick ? 0 : undefined}
                >
                  {columns.map((col) => (
                    <TableCell key={col.key} className={col.className}>
                      {col.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
              );
            })}
          {!showSkeleton && !rows?.length && (
            <TableRow>
              <TableCell colSpan={columns.length} className="p-0">
                {empty ?? <EmptyState title={t("Nothing here yet")} description={t("Try changing the filters.")} />}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
