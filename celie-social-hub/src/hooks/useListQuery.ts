import { useCallback, useMemo, useRef } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { apiList, type ListMeta } from "@/lib/api";

export interface UseListQueryOptions {
  /** Default values applied when the URL does not set them (not written to the URL). */
  defaults?: Record<string, string>;
  /** Params always sent and never shown in the URL (e.g. customer_type for the CRM pages). */
  fixed?: Record<string, string>;
  pageSize?: number;
  enabled?: boolean;
  /**
   * Adjusts the params actually sent to the API (e.g. drop a UI-only "id" key or turn a
   * "status=all" tab into no filter). The URL keeps the original values.
   */
  mapParams?: (params: Record<string, string>) => Record<string, string>;
}

export interface UseListQueryResult<T> {
  rows: T[];
  meta: ListMeta | undefined;
  isLoading: boolean;
  isFetching: boolean;
  error: unknown;
  /** Effective params (URL + defaults + fixed). */
  params: Record<string, string>;
  /** Params sent to the API (after mapParams). */
  requestParams: Record<string, string>;
  /** Sets one URL param (undefined/"" removes it); resets to page 1 unless setting `page`. */
  setParam: (key: string, value: string | undefined) => void;
  setParams: (values: Record<string, string | undefined>) => void;
  /** Clears all URL params. */
  reset: () => void;
  refetch: () => void;
  queryKey: readonly unknown[];
}

/**
 * List data bound to the URL: page, page_size, sort, order, q and any filters live in the
 * query string so views are shareable and survive reloads.
 */
export function useListQuery<T>(path: string, opts: UseListQueryOptions = {}): UseListQueryResult<T> {
  const [searchParams, setSearchParams] = useSearchParams();
  const { defaults, fixed, pageSize = 25, enabled = true } = opts;
  const mapRef = useRef(opts.mapParams);
  mapRef.current = opts.mapParams;
  // Callers often pass inline objects; key the memo on their content instead of identity.
  const defaultsKey = JSON.stringify(defaults ?? {});
  const fixedKey = JSON.stringify(fixed ?? {});

  const params = useMemo(() => {
    const p: Record<string, string> = { page_size: String(pageSize), ...(JSON.parse(defaultsKey) as Record<string, string>) };
    searchParams.forEach((v, k) => {
      if (v !== "") p[k] = v;
    });
    return { ...p, ...(JSON.parse(fixedKey) as Record<string, string>) };
  }, [searchParams, defaultsKey, fixedKey, pageSize]);

  const requestParams = useMemo(() => (mapRef.current ? mapRef.current({ ...params }) : params), [params]);
  const queryKey = useMemo(() => [path, requestParams] as const, [path, requestParams]);

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiList<T>(path, requestParams, signal),
    placeholderData: keepPreviousData,
    enabled,
  });

  const setParams = useCallback(
    (values: Record<string, string | undefined>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(values)) {
            if (v === undefined || v === "") next.delete(k);
            else next.set(k, v);
          }
          if (!("page" in values)) next.delete("page");
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setParam = useCallback((key: string, value: string | undefined) => setParams({ [key]: value }), [setParams]);
  const reset = useCallback(() => setSearchParams(new URLSearchParams(), { replace: true }), [setSearchParams]);

  return {
    rows: query.data?.data ?? [],
    meta: query.data?.meta,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    params,
    requestParams,
    setParam,
    setParams,
    reset,
    refetch: () => void query.refetch(),
    queryKey,
  };
}

/** Builds {value,label} options from an enum list using a label map or humanize. */
export function enumOptions<T extends string>(values: readonly T[], labels?: Partial<Record<T, string>>): { value: T; label: string }[] {
  return values.map((v) => ({ value: v, label: labels?.[v] ?? v.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) }));
}
