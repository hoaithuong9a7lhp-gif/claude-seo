/** Hono application: middleware chain and route mounting. */
import { Hono } from "hono";
import type { AppEnv } from "./env";
import { HttpError } from "./lib/errors";
import { newId } from "./lib/ids";
import { loadSession, readSessionCookie } from "./lib/session";
import { authRoutes } from "./routes/auth";
import { adminRoutes } from "./routes/admin";
import { integrationRoutes, publicIntegrationRoutes } from "./routes/integrations";
import { profileRoutes } from "./routes/profiles";
import { contentRoutes } from "./routes/content";
import { mediaRoutes, publicMediaRoutes } from "./routes/media";
import { calendarRoutes } from "./routes/calendar";
import { communityRoutes } from "./routes/community";
import { customerRoutes } from "./routes/customers";
import { creatorRoutes } from "./routes/creators";
import { campaignRoutes } from "./routes/campaigns";
import { cashbackRoutes } from "./routes/cashback";
import { bookingRoutes } from "./routes/bookings";
import { taskRoutes } from "./routes/tasks";
import { analyticsRoutes } from "./routes/analytics";

/** Paths reachable without a session (each does its own verification). */
const PUBLIC_PATHS: RegExp[] = [
  /^\/api\/health$/,
  /^\/api\/auth\/login$/,
  /^\/api\/auth\/bootstrap$/,
  /^\/api\/webhooks\/meta$/,
  /^\/api\/public\/media\/[^/]+$/,
];

/** Allowed while a password change is pending. */
const PASSWORD_CHANGE_PATHS = [/^\/api\/auth\/(me|change-password|logout)$/, /^\/api\/integrations\/status$/];

/** Non-GET endpoints that cannot carry the CSRF header (server-to-server callbacks). */
const CSRF_EXEMPT: RegExp[] = [/^\/api\/webhooks\/meta$/];

export function createApp() {
  const app = new Hono<AppEnv>();

  app.onError((err, c) => {
    if (err instanceof HttpError) {
      return c.json({ error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) } }, err.status as 400);
    }
    if (err instanceof Error && /FOREIGN KEY constraint failed/i.test(err.message)) {
      return c.json({ error: { code: "validation_error", message: "A referenced record does not exist" } }, 400);
    }
    if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) {
      return c.json({ error: { code: "conflict", message: "A record with the same unique value already exists" } }, 409);
    }
    console.error(JSON.stringify({ level: "error", requestId: c.get("requestId"), message: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined }));
    return c.json({ error: { code: "internal_error", message: "Unexpected server error", request_id: c.get("requestId") } }, 500);
  });

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Endpoint not found" } }, 404));

  // Request id + security headers
  app.use("/api/*", async (c, next) => {
    c.set("requestId", c.req.header("cf-ray") ?? newId("req"));
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    if (!c.res.headers.get("cache-control")) c.header("Cache-Control", "no-store");
  });

  // CSRF: state-changing requests must come from our SPA (custom header + same origin).
  app.use("/api/*", async (c, next) => {
    const method = c.req.method.toUpperCase();
    const path = new URL(c.req.url).pathname;
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && !CSRF_EXEMPT.some((r) => r.test(path))) {
      if (c.req.header("x-celie-client") !== "web") throw new HttpError(403, "csrf_rejected", "Missing X-Celie-Client header");
      const origin = c.req.header("origin");
      if (origin) {
        const allowed = new Set([new URL(c.req.url).origin, new URL(c.env.APP_BASE_URL || c.req.url).origin]);
        if (!allowed.has(origin)) throw new HttpError(403, "csrf_rejected", "Cross-origin request rejected");
      }
    }
    await next();
  });

  // Session
  app.use("/api/*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (PUBLIC_PATHS.some((r) => r.test(path))) return next();
    const token = readSessionCookie(c);
    const user = token ? await loadSession(c.env, token) : null;
    if (!user) throw new HttpError(401, "unauthenticated", "Sign in required");
    if (user.must_change_password && !PASSWORD_CHANGE_PATHS.some((r) => r.test(path))) {
      throw new HttpError(403, "password_change_required", "Change your temporary password to continue");
    }
    c.set("user", user);
    await next();
  });

  app.get("/api/health", (c) => c.json({ data: { status: "ok", env: c.env.APP_ENV, time: new Date().toISOString() } }));

  app.route("/api/auth", authRoutes);
  app.route("/api", adminRoutes);
  app.route("/api", publicIntegrationRoutes);
  app.route("/api", publicMediaRoutes);
  app.route("/api/integrations", integrationRoutes);
  app.route("/api/social-profiles", profileRoutes);
  app.route("/api/content", contentRoutes);
  app.route("/api/media", mediaRoutes);
  app.route("/api/calendar", calendarRoutes);
  app.route("/api/inquiries", communityRoutes);
  app.route("/api", customerRoutes);
  app.route("/api", creatorRoutes);
  app.route("/api", campaignRoutes);
  app.route("/api/cashback", cashbackRoutes);
  app.route("/api", bookingRoutes);
  app.route("/api", taskRoutes);
  app.route("/api", analyticsRoutes);

  return app;
}
