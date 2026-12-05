/**
 * Caption generation & translation.
 *
 *  - mode "ai"   (live): Anthropic Messages API via the official SDK, structured JSON output,
 *                        server-side refusal fallback. Requires AI_PROVIDER=anthropic + ANTHROPIC_API_KEY.
 *  - mode "mock" (offline): human-written trilingual templates (templates.ts) filled with the brief
 *                        and brand voice. Labelled "Template draft - not AI generated".
 *
 * Translation has no mock: without a live provider it fails with 503 rather than faking output.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { CONTENT_LANGUAGES, PILLAR_LABELS, type ContentLanguage, type ContentPillar } from "../../shared/constants";
import type { Env } from "../env";
import { HttpError, businessRule, notConfigured, upstreamError } from "../lib/errors";
import type { Settings } from "../domain/settings";
import { PILLAR_HASHTAGS, PILLAR_TEMPLATES, ctaText } from "./templates";

export const DEFAULT_AI_MODEL = "claude-opus-5-5";

export interface GenerateInput {
  pillar: ContentPillar;
  brief: string;
  languages: ContentLanguage[];
  format: string;
  campaign?: { name: string; disclosure_text: string } | null;
  tone?: string;
}

export interface GenerateResult {
  mode: "ai" | "mock";
  provider: "anthropic" | "template";
  model?: string;
  captions: Partial<Record<ContentLanguage, string>>;
  hashtags: string[];
  call_to_action: string;
  notes: string[];
}

export function aiStatus(env: Env): { mode: "live" | "mock"; provider: "anthropic" | "template"; model?: string; detail: string } {
  if (env.AI_PROVIDER === "anthropic" && env.ANTHROPIC_API_KEY) {
    return { mode: "live", provider: "anthropic", model: env.AI_MODEL || DEFAULT_AI_MODEL, detail: "Claude via the Anthropic Messages API. Drafts still require human approval." };
  }
  return {
    mode: "mock",
    provider: "template",
    detail:
      env.AI_PROVIDER === "anthropic"
        ? "AI_PROVIDER is anthropic but ANTHROPIC_API_KEY is missing - using offline templates. Translation is unavailable."
        : "Offline template generator (not AI). Set AI_PROVIDER=anthropic and ANTHROPIC_API_KEY for AI drafts and translation.",
  };
}

const EMOJI = /\p{Extended_Pictographic}️?/gu;

function applyEmojiPolicy(text: string, policy: Settings["brand_voice"]["emoji_policy"]): string {
  if (policy === "none") return text.replace(EMOJI, "").replace(/ {2,}/g, " ").replace(/ +\n/g, "\n").trim();
  return text;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function mergeHashtags(...lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of lists.flat()) {
    const t = tag.trim();
    if (!t) continue;
    const norm = (t.startsWith("#") ? t : `#${t}`).replace(/\s+/g, "");
    if (!seen.has(norm.toLowerCase())) {
      seen.add(norm.toLowerCase());
      out.push(norm);
    }
  }
  return out.slice(0, 12);
}

export function voiceWarnings(texts: string[], voice: Settings["brand_voice"]): string[] {
  const warnings: string[] = [];
  const joined = texts.join("\n").toLowerCase();
  for (const w of voice.avoid_words) if (w && joined.includes(w.toLowerCase())) warnings.push(`Contains a word the brand voice avoids: "${w}"`);
  for (const t of texts) if (t.length > voice.max_caption_length) warnings.push(`A caption exceeds ${voice.max_caption_length} characters`);
  return warnings;
}

/** MOCK: deterministic template draft. */
export function generateFromTemplate(input: GenerateInput, voice: Settings["brand_voice"], business: Settings["business"]): GenerateResult {
  const variants = PILLAR_TEMPLATES[input.pillar];
  const variant = variants[hashString(`${input.pillar}|${input.brief}`) % variants.length];
  const topic = input.brief.trim().replace(/[.。!！]+$/u, "");
  const captions: Partial<Record<ContentLanguage, string>> = {};
  for (const lang of input.languages) {
    let text = variant[lang].replace("{topic}", topic).replace("{campaign}", input.campaign?.name ?? "Celie");
    text = `${text}\n\n${ctaText(lang, business.booking_url)}\n${voice.signature[lang]}`;
    if (input.campaign?.disclosure_text) text = `${text}\n\n${input.campaign.disclosure_text}`;
    captions[lang] = applyEmojiPolicy(text, voice.emoji_policy);
  }
  const notes = [
    "Template draft - not AI generated. Rewrite the wording, check every fact and price, then submit for review.",
    ...voiceWarnings([input.brief], voice),
  ];
  return {
    mode: "mock",
    provider: "template",
    captions,
    hashtags: mergeHashtags(voice.default_hashtags, PILLAR_HASHTAGS[input.pillar]),
    call_to_action: ctaText(input.languages[0] ?? "vi", business.booking_url),
    notes,
  };
}

const LANGUAGE_NAMES: Record<ContentLanguage, string> = { vi: "Vietnamese", en: "English", zh: "Simplified Chinese" };

function systemPrompt(voice: Settings["brand_voice"], business: Settings["business"]): string {
  return [
    `You write social media captions for ${business.studio_name}, a boutique nail studio in ${business.district}, ${business.city}, Vietnam.`,
    `Brand persona: ${voice.persona}`,
    `Tone: ${voice.tone}. Preferred vocabulary: ${voice.keywords.join(", ")}. Never use: ${voice.avoid_words.join(", ")}.`,
    `Emoji use: ${voice.emoji_policy}. Keep each caption under ${voice.max_caption_length} characters.`,
    "Write natively in each requested language (do not translate word-for-word): Vietnamese for local Saigon customers, English for expats and visitors, Simplified Chinese for Chinese-speaking customers.",
    "Rules: do not invent prices, promotions, opening dates, addresses or claims that are not in the brief; do not promise results; never ask people to leave reviews or ratings; if the post is sponsored or part of a campaign, keep the provided disclosure text verbatim.",
    "Return JSON only, matching the provided schema. `notes` lists facts the human editor must verify.",
  ].join("\n");
}

function anthropicClient(env: Env, fetchImpl?: typeof fetch): Anthropic {
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 60_000, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
}

function mapAnthropicError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  if (e instanceof Anthropic.AuthenticationError) throw upstreamError("Anthropic API", "the API key was rejected", { status: 401 });
  if (e instanceof Anthropic.RateLimitError) throw upstreamError("Anthropic API", "rate limited, try again shortly", { status: 429 });
  if (e instanceof Anthropic.BadRequestError) throw upstreamError("Anthropic API", e.message, { status: 400 });
  if (e instanceof Anthropic.APIError) throw upstreamError("Anthropic API", e.message, { status: e.status });
  throw upstreamError("Anthropic API", e instanceof Error ? e.message : String(e));
}

async function structuredCall<T>(env: Env, system: string, user: string, schema: Record<string, unknown>, validator: z.ZodType<T>, fetchImpl?: typeof fetch): Promise<{ data: T; model: string }> {
  const client = anthropicClient(env, fetchImpl);
  const model = env.AI_MODEL || DEFAULT_AI_MODEL;
  let response;
  try {
    response = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema } },
      system,
      messages: [{ role: "user", content: user }],
    });
  } catch (e) {
    mapAnthropicError(e);
  }
  if (response.stop_reason === "refusal") throw businessRule("The AI provider declined this brief. Rephrase it or write the caption manually.");
  if (response.stop_reason === "max_tokens") throw upstreamError("Anthropic API", "response was truncated (max_tokens)");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw upstreamError("Anthropic API", "response was not valid JSON");
  }
  const result = validator.safeParse(parsed);
  if (!result.success) throw upstreamError("Anthropic API", "response did not match the expected schema");
  return { data: result.data, model: response.model };
}

/** LIVE: Claude-generated multilingual captions. */
export async function generateWithClaude(env: Env, input: GenerateInput, voice: Settings["brand_voice"], business: Settings["business"], fetchImpl?: typeof fetch): Promise<GenerateResult> {
  const langs = input.languages;
  const schema = {
    type: "object",
    properties: {
      captions: { type: "object", properties: Object.fromEntries(langs.map((l) => [l, { type: "string" }])), required: langs, additionalProperties: false },
      hashtags: { type: "array", items: { type: "string" } },
      call_to_action: { type: "string" },
      notes: { type: "array", items: { type: "string" } },
    },
    required: ["captions", "hashtags", "call_to_action", "notes"],
    additionalProperties: false,
  };
  const validator = z.object({
    captions: z.object(Object.fromEntries(langs.map((l) => [l, z.string().min(1)])) as Record<string, z.ZodString>),
    hashtags: z.array(z.string()),
    call_to_action: z.string(),
    notes: z.array(z.string()),
  });
  const user = [
    `Content pillar: ${PILLAR_LABELS[input.pillar]}. Format: ${input.format}.`,
    `Languages: ${langs.map((l) => `${l} (${LANGUAGE_NAMES[l]})`).join(", ")}.`,
    input.tone ? `Extra tone guidance for this post: ${input.tone}` : "",
    input.campaign ? `Campaign: ${input.campaign.name}. Append this disclosure verbatim at the end of every caption: "${input.campaign.disclosure_text}"` : "",
    business.booking_url ? `Booking link: ${business.booking_url}` : "No booking link: invite people to send a message instead.",
    `Default hashtags to consider: ${voice.default_hashtags.join(" ")}`,
    `Brief from the content team:\n<brief>\n${input.brief}\n</brief>`,
  ]
    .filter(Boolean)
    .join("\n");
  const { data, model } = await structuredCall(env, systemPrompt(voice, business), user, schema, validator, fetchImpl);
  const captions: Partial<Record<ContentLanguage, string>> = {};
  for (const l of langs) {
    let t = data.captions[l] ?? "";
    if (input.campaign?.disclosure_text && !t.includes(input.campaign.disclosure_text)) t = `${t}\n\n${input.campaign.disclosure_text}`;
    captions[l] = t;
  }
  return {
    mode: "ai",
    provider: "anthropic",
    model,
    captions,
    hashtags: mergeHashtags(data.hashtags, voice.default_hashtags),
    call_to_action: data.call_to_action,
    notes: ["AI draft - a person must review and approve it before publishing.", ...data.notes, ...voiceWarnings(Object.values(captions) as string[], voice)],
  };
}

export async function generateCaptions(env: Env, input: GenerateInput, voice: Settings["brand_voice"], business: Settings["business"], fetchImpl?: typeof fetch): Promise<GenerateResult> {
  return aiStatus(env).mode === "live" ? generateWithClaude(env, input, voice, business, fetchImpl) : generateFromTemplate(input, voice, business);
}

export async function translate(env: Env, text: string, from: ContentLanguage, to: ContentLanguage[], voice: Settings["brand_voice"], fetchImpl?: typeof fetch): Promise<{ translations: Partial<Record<ContentLanguage, string>>; model: string }> {
  if (aiStatus(env).mode !== "live") throw notConfigured("AI translation", "Set AI_PROVIDER=anthropic and ANTHROPIC_API_KEY. Template mode cannot translate.");
  const targets = to.filter((l) => l !== from && (CONTENT_LANGUAGES as readonly string[]).includes(l));
  const schema = {
    type: "object",
    properties: { translations: { type: "object", properties: Object.fromEntries(targets.map((l) => [l, { type: "string" }])), required: targets, additionalProperties: false } },
    required: ["translations"],
    additionalProperties: false,
  };
  const validator = z.object({ translations: z.object(Object.fromEntries(targets.map((l) => [l, z.string()])) as Record<string, z.ZodString>) });
  const system = `You translate social captions for a Vietnamese nail studio. Keep meaning, tone (${voice.tone}), emojis, line breaks, URLs, hashtags and any sponsorship disclosure intact. Adapt idioms naturally rather than word-for-word. Return JSON only.`;
  const user = `Translate from ${LANGUAGE_NAMES[from]} into: ${targets.map((l) => LANGUAGE_NAMES[l]).join(", ")}.\n<text>\n${text}\n</text>`;
  const { data, model } = await structuredCall(env, system, user, schema, validator, fetchImpl);
  return { translations: data.translations as Partial<Record<ContentLanguage, string>>, model };
}
