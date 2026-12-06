/**
 * API client for the Celie Worker. Every request carries the CSRF header the Worker requires
 * (X-Celie-Client: web) and the same-origin session cookie.
 */
import { fieldLabel, t, translateServerMessage } from "./i18n";
import { toQueryString } from "./utils";

export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || "/api";

export interface ListMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface ListResponse<T> {
  data: T[];
  meta: ListMeta;
}

export type QueryParams = Record<string, string | number | boolean | null | undefined>;

export class ApiError extends Error {
  /** The message exactly as the server sent it (English); `message` is in the interface language. */
  readonly serverMessage: string;

  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(translateServerMessage(message));
    this.serverMessage = message;
    this.name = "ApiError";
  }

  /** Validation detail lines, if the server sent any. */
  get detailLines(): string[] {
    if (!Array.isArray(this.details)) return [];
    return this.details.map((d) => {
      if (typeof d === "string") return translateServerMessage(d);
      if (d && typeof d === "object" && "message" in d) {
        const o = d as { path?: string; message: string };
        const message = translateServerMessage(o.message);
        return o.path ? `${fieldLabel(o.path)}: ${message}` : message;
      }
      // Eligibility checks and similar: { label, detail? }.
      if (d && typeof d === "object" && "label" in d) {
        const o = d as { label: string; detail?: string | null };
        return `${translateServerMessage(o.label)}${o.detail ? ` — ${translateServerMessage(o.detail)}` : ""}`;
      }
      return JSON.stringify(d);
    });
  }
}

interface RequestOptions {
  params?: QueryParams;
  body?: unknown;
  /** Do not redirect to /login on 401 (used by the session probe). */
  noAuthRedirect?: boolean;
  signal?: AbortSignal;
}

function redirect(path: string) {
  if (typeof window === "undefined") return;
  if (window.location.pathname === path) return;
  const next = window.location.pathname + window.location.search;
  window.location.assign(path === "/login" ? `/login?next=${encodeURIComponent(next)}` : path);
}

async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
  const url = `${API_BASE}${path}${opts.params ? toQueryString(opts.params) : ""}`;
  const headers: Record<string, string> = { "X-Celie-Client": "web", Accept: "application/json" };
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body, credentials: "same-origin", signal: opts.signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "network_error", t("Could not reach the server. Check your connection and try again."));
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    const apiErr = new ApiError(res.status, err?.code ?? "http_error", err?.message ?? t("Request failed ({status})", { status: res.status }), err?.details);
    if (res.status === 401 && !opts.noAuthRedirect) redirect("/login");
    if (res.status === 403 && apiErr.code === "password_change_required") redirect("/change-password");
    throw apiErr;
  }
  return json as T;
}

export async function apiGet<T>(path: string, params?: QueryParams, opts: Omit<RequestOptions, "params" | "body"> = {}): Promise<T> {
  const r = await request<{ data: T }>("GET", path, { ...opts, params });
  return r.data;
}

export function apiList<T>(path: string, params?: QueryParams, signal?: AbortSignal): Promise<ListResponse<T>> {
  return request<ListResponse<T>>("GET", path, { params, signal });
}

export async function apiPost<T = unknown>(path: string, body: unknown = {}): Promise<T> {
  const r = await request<{ data: T }>("POST", path, { body });
  return r?.data as T;
}

export async function apiPatch<T = unknown>(path: string, body: unknown): Promise<T> {
  const r = await request<{ data: T }>("PATCH", path, { body });
  return r?.data as T;
}

export async function apiPut<T = unknown>(path: string, body: unknown): Promise<T> {
  const r = await request<{ data: T }>("PUT", path, { body });
  return r?.data as T;
}

export async function apiDelete<T = unknown>(path: string, body?: unknown): Promise<T> {
  const r = await request<{ data: T }>("DELETE", path, { body });
  return r?.data as T;
}

/**
 * POST/PATCH/PUT returning the whole response envelope. Use it for the few endpoints that send
 * useful fields next to `data`: `warnings` (booking overlaps), `hint` (booking completed), `total`
 * (segment preview) and `possible_duplicates` (customer created).
 */
export function apiSend<T, Extra extends object = Record<string, never>>(method: "POST" | "PATCH" | "PUT", path: string, body: unknown = {}): Promise<{ data: T } & Partial<Extra>> {
  return request<{ data: T } & Partial<Extra>>(method, path, { body });
}

export async function apiUpload<T = unknown>(path: string, form: FormData): Promise<T> {
  const r = await request<{ data: T }>("POST", path, { body: form });
  return r?.data as T;
}

/** Downloads a CSV export (the browser saves the file). */
export async function downloadCsv(path: string, params?: QueryParams, fallbackName = "export.csv"): Promise<void> {
  const res = await fetch(`${API_BASE}${path}${params ? toQueryString(params) : ""}`, {
    headers: { "X-Celie-Client": "web" },
    credentials: "same-origin",
  });
  if (!res.ok) {
    let message = t("Export failed ({status})", { status: res.status });
    let code = "http_error";
    try {
      const j = (await res.json()) as { error?: { code?: string; message?: string } };
      message = j.error?.message ?? message;
      code = j.error?.code ?? code;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, code, message);
  }
  const blob = await res.blob();
  const disposition = res.headers.get("content-disposition") ?? "";
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function isApiError(e: unknown, code?: string): e is ApiError {
  return e instanceof ApiError && (!code || e.code === code);
}

export function mediaFileUrl(id: string): string {
  return `${API_BASE}/media/${encodeURIComponent(id)}/file`;
}
