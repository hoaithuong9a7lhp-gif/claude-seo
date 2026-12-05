/** Typed HTTP errors rendered as { error: { code, message, details? } }. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new HttpError(400, "validation_error", message, details);
export const unauthenticated = (message = "Sign in required") => new HttpError(401, "unauthenticated", message);
export const forbidden = (message = "You do not have permission to do this") => new HttpError(403, "forbidden", message);
export const notFound = (what = "Record") => new HttpError(404, "not_found", `${what} not found`);
export const conflict = (message: string, details?: unknown) => new HttpError(409, "conflict", message, details);
export const invalidTransition = (from: string, to: string) =>
  new HttpError(409, "invalid_transition", `Cannot change status from "${from}" to "${to}"`);
export const businessRule = (message: string, details?: unknown) => new HttpError(422, "business_rule", message, details);
export const notConfigured = (integration: string, hint: string) =>
  new HttpError(503, "integration_not_configured", `${integration} is not configured. ${hint}`, { integration });
export const upstreamError = (integration: string, message: string, details?: unknown) =>
  new HttpError(502, "upstream_error", `${integration}: ${message}`, details);
