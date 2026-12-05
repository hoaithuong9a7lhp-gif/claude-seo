/** Media Library on R2. Uploads are type-checked by magic bytes, not just the declared MIME type. */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { ALLOWED_MEDIA_TYPES, MAX_MEDIA_BYTES, MEDIA_SOURCES, USAGE_RIGHTS } from "../../shared/constants";
import type { AppEnv } from "../env";
import { audit, changedFields } from "../lib/audit";
import { Where, first, hydrate, insert, paginate, parsePaging, parseSort, run, update } from "../lib/db";
import { HttpError, badRequest, businessRule, notConfigured, notFound } from "../lib/errors";
import { newId } from "../lib/ids";
import { assertInScope, branchForWrite, requirePermission } from "../lib/rbac";
import { nowIso } from "../lib/time";
import { parseBody, parseWith } from "../lib/validation";
import { verifyMediaSignature } from "../domain/content";

export const mediaRoutes = new Hono<AppEnv>();
export const publicMediaRoutes = new Hono<AppEnv>();

/** Detects the real file type from its first bytes. */
export function sniffMime(bytes: Uint8Array): string | null {
  const b = bytes;
  const ascii = (start: number, len: number) => String.fromCharCode(...b.slice(start, start + len));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 3) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  if (ascii(4, 4) === "ftyp") return ascii(8, 2) === "qt" ? "video/quicktime" : "video/mp4";
  return null;
}

function sanitizeFilename(name: string): string {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-");
  return base.slice(-80) || "file";
}

async function loadMedia(c: Context<AppEnv>, id: string) {
  const row = await first<Record<string, unknown>>(c.env.DB, `SELECT m.*, u.display_name AS uploaded_by_name FROM media_assets m LEFT JOIN users u ON u.id = m.uploaded_by WHERE m.id = ?`, [id]);
  return hydrate(assertInScope(c.get("user"), row, "Media"), { json: ["tags"] });
}

mediaRoutes.get("/", requirePermission("media:read"), async (c) => {
  const q = c.req.query();
  const where = new Where()
    .branch(c.get("user"), "m.branch_id")
    .eq("m.source", q.source)
    .eq("m.usage_rights", q.usage_rights)
    .search(["m.filename", "m.alt_text", "m.caption", "m.tags"], q.q);
  if (q.mime) where.add("m.mime_type LIKE ?", `${q.mime.replace(/[%_]/g, "")}%`);
  if (q.tag) where.add("m.tags LIKE ?", `%"${q.tag.replace(/[%_"]/g, "")}"%`);
  const result = await paginate<Record<string, unknown>>(c.env.DB, {
    select: "m.*, u.display_name AS uploaded_by_name",
    from: "media_assets m LEFT JOIN users u ON u.id = m.uploaded_by",
    where,
    orderBy: parseSort(q, { created_at: "m.created_at", filename: "m.filename", size_bytes: "m.size_bytes" }, "m.created_at DESC"),
    paging: parsePaging(q, 40),
  });
  return c.json({ ...result, data: result.data.map((r) => hydrate(r, { json: ["tags"] })) });
});

const metaSchema = z.object({
  alt_text: z.string().trim().max(500).nullable().optional(),
  caption: z.string().trim().max(1000).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  source: z.enum(MEDIA_SOURCES).optional(),
  usage_rights: z.enum(USAGE_RIGHTS).optional(),
  rights_note: z.string().trim().max(500).nullable().optional(),
  width: z.number().int().positive().max(20000).nullable().optional(),
  height: z.number().int().positive().max(20000).nullable().optional(),
});

mediaRoutes.post("/", requirePermission("media:write"), async (c) => {
  if (!c.env.MEDIA) throw notConfigured("R2 media storage", "Bind an R2 bucket as MEDIA in wrangler.toml.");
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw badRequest("Send the upload as multipart/form-data");
  }
  const file = form.get("file");
  if (!file || typeof file === "string") throw badRequest("Missing file");
  if (file.size === 0) throw badRequest("The file is empty");
  if (file.size > MAX_MEDIA_BYTES) throw new HttpError(413, "payload_too_large", `Files are limited to ${MAX_MEDIA_BYTES / 1024 / 1024} MB`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffMime(bytes.slice(0, 16));
  if (!sniffed || !(ALLOWED_MEDIA_TYPES as readonly string[]).includes(sniffed)) throw badRequest("Unsupported file type. Upload JPEG, PNG, WebP, GIF, MP4 or MOV.");
  const tagsRaw = String(form.get("tags") ?? "");
  const meta = parseWith(metaSchema, {
    alt_text: form.get("alt_text") ? String(form.get("alt_text")) : null,
    caption: form.get("caption") ? String(form.get("caption")) : null,
    tags: tagsRaw ? tagsRaw.split(",").map((t) => t.trim()).filter(Boolean) : [],
    source: form.get("source") ? String(form.get("source")) : undefined,
    usage_rights: form.get("usage_rights") ? String(form.get("usage_rights")) : undefined,
    rights_note: form.get("rights_note") ? String(form.get("rights_note")) : null,
    width: form.get("width") ? Number(form.get("width")) : null,
    height: form.get("height") ? Number(form.get("height")) : null,
  });
  if (meta.source === "customer_submitted" && meta.usage_rights !== "consent_obtained" && meta.usage_rights !== "pending_consent") {
    throw businessRule("Customer-submitted media must be marked 'consent obtained' or 'pending consent'");
  }
  const id = newId("med");
  const now = new Date();
  const key = `media/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}-${sanitizeFilename(file.name)}`;
  await c.env.MEDIA.put(key, bytes, { httpMetadata: { contentType: sniffed } });
  await insert(c.env.DB, "media_assets", {
    id,
    branch_id: branchForWrite(c.get("user"), null),
    r2_key: key,
    filename: file.name.slice(0, 200),
    mime_type: sniffed,
    size_bytes: file.size,
    width: meta.width ?? null,
    height: meta.height ?? null,
    alt_text: meta.alt_text ?? null,
    caption: meta.caption ?? null,
    tags: meta.tags ?? [],
    source: meta.source ?? "studio",
    usage_rights: meta.usage_rights ?? "owned",
    rights_note: meta.rights_note ?? null,
    uploaded_by: c.get("user").id,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  });
  await audit(c, { action: "media.uploaded", entity_type: "media", entity_id: id, metadata: { mime_type: sniffed, size_bytes: file.size } });
  return c.json({ data: await loadMedia(c, id) }, 201);
});

mediaRoutes.get("/:id", requirePermission("media:read"), async (c) => {
  const id = c.req.param("id");
  const item = await loadMedia(c, id);
  const usage = await first<{ n: number }>(c.env.DB, `SELECT COUNT(*) AS n FROM content_media WHERE media_id = ?`, [id]);
  return c.json({ data: { ...item, used_in_content: usage?.n ?? 0 } });
});

mediaRoutes.patch("/:id", requirePermission("media:write"), async (c) => {
  const id = c.req.param("id");
  const before = await loadMedia(c, id);
  const body = await parseBody(c, metaSchema);
  const fields = changedFields(before, body as Record<string, unknown>);
  await update(c.env.DB, "media_assets", id, { ...body, updated_at: nowIso() });
  await audit(c, { action: "media.updated", entity_type: "media", entity_id: id, metadata: { fields } });
  return c.json({ data: await loadMedia(c, id) });
});

mediaRoutes.delete("/:id", requirePermission("media:write"), async (c) => {
  const id = c.req.param("id");
  const item = await loadMedia(c, id);
  const usage = await first<{ n: number }>(
    c.env.DB,
    `SELECT COUNT(*) AS n FROM content_media cm JOIN content_items ci ON ci.id = cm.content_id WHERE cm.media_id = ? AND ci.status IN ('scheduled','publishing','published')`,
    [id],
  );
  if ((usage?.n ?? 0) > 0) throw businessRule("This media is used by scheduled or published content");
  if (c.env.MEDIA) await c.env.MEDIA.delete(String(item.r2_key));
  await run(c.env.DB, `DELETE FROM media_assets WHERE id = ?`, [id]);
  await audit(c, { action: "media.deleted", entity_type: "media", entity_id: id });
  return c.json({ data: { deleted: true } });
});

async function streamObject(c: Context<AppEnv>, key: string, mime: string, cacheControl: string) {
  if (!c.env.MEDIA) throw notConfigured("R2 media storage", "Bind an R2 bucket as MEDIA.");
  const obj = await c.env.MEDIA.get(key);
  if (!obj) throw notFound("File");
  return new Response(obj.body, {
    headers: {
      "content-type": mime,
      "content-length": String(obj.size),
      "cache-control": cacheControl,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "content-disposition": "inline",
    },
  });
}

mediaRoutes.get("/:id/file", requirePermission("media:read"), async (c) => {
  const item = await loadMedia(c, c.req.param("id"));
  return streamObject(c, String(item.r2_key), String(item.mime_type), "private, max-age=300");
});

publicMediaRoutes.get("/public/media/:id", async (c) => {
  const id = c.req.param("id");
  const { exp, sig } = c.req.query();
  if (!exp || !sig || !(await verifyMediaSignature(c.env, id, exp, sig))) throw new HttpError(403, "forbidden", "Invalid or expired media link");
  const item = await first<{ r2_key: string; mime_type: string }>(c.env.DB, `SELECT r2_key, mime_type FROM media_assets WHERE id = ?`, [id]);
  if (!item) throw notFound("Media");
  return streamObject(c, item.r2_key, item.mime_type, "private, max-age=600");
});
