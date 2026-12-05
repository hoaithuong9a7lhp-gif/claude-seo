/** System settings: typed, validated, with defaults applied on read. */
import { z } from "zod";
import type { Env } from "../env";
import { all, first, run } from "../lib/db";
import { nowIso } from "../lib/time";

export const brandVoiceSchema = z.object({
  persona: z.string().max(1000),
  tone: z.string().max(300),
  keywords: z.array(z.string().max(60)).max(40),
  avoid_words: z.array(z.string().max(60)).max(40),
  emoji_policy: z.enum(["none", "light", "expressive"]),
  default_hashtags: z.array(z.string().regex(/^#[\p{L}\p{N}_]+$/u, "Hashtags start with # and contain no spaces")).max(15),
  signature: z.object({ vi: z.string().max(300), en: z.string().max(300), zh: z.string().max(300) }),
  max_caption_length: z.number().int().min(100).max(2200),
});

export const approvalSchema = z.object({
  require_distinct_approver: z.boolean(),
  require_disclosure_for_campaign_content: z.boolean(),
  duplicate_warn_threshold: z.number().min(0.3).max(0.95),
  duplicate_block_threshold: z.number().min(0.5).max(1),
});

export const businessSchema = z.object({
  studio_name: z.string().max(120),
  address: z.string().max(300),
  district: z.string().max(80),
  city: z.string().max(80),
  public_phone: z.string().max(40),
  opening_hours: z.string().max(200),
  booking_url: z.string().max(300),
  instagram_handle: z.string().max(60),
  facebook_url: z.string().max(300),
});

export const tasksSettingsSchema = z.object({
  generate_daily: z.boolean(),
  verification_due_soon_hours: z.number().int().min(1).max(168),
  follow_up_batch_limit: z.number().int().min(1).max(200),
});

export const crmSettingsSchema = z.object({
  default_follow_up_days: z.number().int().min(1).max(90),
  require_consent_evidence: z.boolean(),
});

export const SETTINGS_SCHEMAS = {
  brand_voice: brandVoiceSchema,
  approval: approvalSchema,
  business: businessSchema,
  tasks: tasksSettingsSchema,
  crm: crmSettingsSchema,
} as const;

export type SettingKey = keyof typeof SETTINGS_SCHEMAS;
export type Settings = { [K in SettingKey]: z.infer<(typeof SETTINGS_SCHEMAS)[K]> };

export const DEFAULT_SETTINGS: Settings = {
  brand_voice: {
    persona:
      "Celie is a boutique nail studio in Tan Phu with an American Retro editorial style: diner-red lacquer, butter-cream walls, vintage magazine typography. We talk like a warm, stylish neighbour - never pushy, never fake.",
    tone: "Warm, playful, confident; editorial rather than salesy",
    keywords: ["retro", "handcrafted", "neighbourhood", "Tan Phu", "clean & safe", "gel", "nail art"],
    avoid_words: ["cheapest", "guaranteed", "best in Saigon", "100%", "miracle"],
    emoji_policy: "light",
    default_hashtags: ["#CelieNailStudio", "#CelieGirls", "#NailTanPhu", "#SaigonNails"],
    signature: {
      vi: "Celie Nail Studio - Tân Phú, TP.HCM",
      en: "Celie Nail Studio - Tan Phu, Saigon",
      zh: "Celie Nail Studio - 胡志明市新富郡",
    },
    max_caption_length: 2200,
  },
  approval: {
    require_distinct_approver: true,
    require_disclosure_for_campaign_content: true,
    duplicate_warn_threshold: 0.55,
    duplicate_block_threshold: 0.85,
  },
  business: {
    studio_name: "Celie Nail Studio",
    address: "",
    district: "Tân Phú",
    city: "Hồ Chí Minh",
    public_phone: "",
    opening_hours: "",
    booking_url: "",
    instagram_handle: "@celienailstudio",
    facebook_url: "",
  },
  tasks: { generate_daily: true, verification_due_soon_hours: 48, follow_up_batch_limit: 20 },
  crm: { default_follow_up_days: 3, require_consent_evidence: false },
};

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTINGS_SCHEMAS, key);
}

export async function getSetting<K extends SettingKey>(env: Env, key: K): Promise<Settings[K]> {
  const row = await first<{ value: string }>(env.DB, `SELECT value FROM system_settings WHERE key = ?`, [key]);
  if (!row) return DEFAULT_SETTINGS[key];
  try {
    const merged = { ...DEFAULT_SETTINGS[key], ...JSON.parse(row.value) };
    const parsed = SETTINGS_SCHEMAS[key].safeParse(merged);
    return (parsed.success ? parsed.data : DEFAULT_SETTINGS[key]) as Settings[K];
  } catch {
    return DEFAULT_SETTINGS[key];
  }
}

export async function getAllSettings(env: Env): Promise<Settings> {
  const rows = await all<{ key: string; value: string }>(env.DB, `SELECT key, value FROM system_settings`);
  const out = structuredClone(DEFAULT_SETTINGS) as Record<string, unknown>;
  for (const r of rows) {
    if (!isSettingKey(r.key)) continue;
    try {
      const parsed = SETTINGS_SCHEMAS[r.key].safeParse({ ...DEFAULT_SETTINGS[r.key], ...JSON.parse(r.value) });
      if (parsed.success) out[r.key] = parsed.data;
    } catch {
      /* keep default */
    }
  }
  return out as Settings;
}

export async function putSetting<K extends SettingKey>(env: Env, key: K, value: Settings[K], userId: string): Promise<void> {
  await run(
    env.DB,
    `INSERT INTO system_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), userId, nowIso()],
  );
}
