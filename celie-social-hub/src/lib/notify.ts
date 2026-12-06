import { toast } from "sonner";
import { ApiError } from "./api";
import { t } from "./i18n";

/** Shows an API (or unexpected) error as a toast, including validation details. */
export function notifyError(err: unknown, fallback = t("Something went wrong")) {
  if (err instanceof ApiError) {
    const lines = err.detailLines;
    toast.error(err.message || fallback, lines.length ? { description: lines.slice(0, 4).join("\n") } : undefined);
    return;
  }
  toast.error(err instanceof Error ? err.message : fallback);
}

export function notifySuccess(message: string, description?: string) {
  toast.success(message, description ? { description } : undefined);
}
