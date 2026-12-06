/**
 * Vietnamese for messages the Worker sends in error responses ({ error: { message, details } }).
 * Exact messages go in VI_ERRORS; messages with variable parts go in VI_ERROR_PATTERNS.
 * VI_FIELDS names request fields shown in validation details ("display_name: Required").
 */
import type { ServerPattern } from "@/lib/i18n";

export const VI_ERRORS: Record<string, string> = {
};

export const VI_ERROR_PATTERNS: readonly ServerPattern[] = [
];

export const VI_FIELDS: Record<string, string> = {
};
