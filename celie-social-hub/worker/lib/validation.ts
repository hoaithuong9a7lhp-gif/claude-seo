import type { Context } from "hono";
import { z, type ZodTypeAny } from "zod";
import { badRequest } from "./errors";

function formatIssues(error: z.ZodError) {
  return error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

export async function parseBody<S extends ZodTypeAny>(c: Context, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  const result = schema.safeParse(raw);
  if (!result.success) throw badRequest("Invalid request", formatIssues(result.error));
  return result.data;
}

export function parseWith<S extends ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw badRequest("Invalid request", formatIssues(result.error));
  return result.data;
}

export function parseQuery<S extends ZodTypeAny>(c: Context, schema: S): z.infer<S> {
  return parseWith(schema, c.req.query());
}

// Reusable field schemas
export const zId = z.string().min(3).max(64).regex(/^[a-z]+_[a-z0-9_]+$/, "Invalid id");
export const zIsoDateTime = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date/time").transform((s) => new Date(s).toISOString());
export const zIsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const zUrl = z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), "Only http(s) URLs");
export const zText = (max = 2000) => z.string().trim().max(max);
export const zMoney = z.number().int().min(0).max(1_000_000_000);
