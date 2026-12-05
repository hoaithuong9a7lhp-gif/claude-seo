import type { ContentLanguage } from "@shared/constants";

export interface ContentItem {
  id: string;
  title: string;
  pillar: string;
  format: string;
  primary_language: ContentLanguage;
  caption_vi: string | null;
  caption_en: string | null;
  caption_zh: string | null;
  hashtags: string[];
  call_to_action: string | null;
  status: string;
  campaign_id: string | null;
  campaign_name: string | null;
  target_profile_ids: string[];
  scheduled_at: string | null;
  published_at: string | null;
  requires_disclosure: boolean;
  sponsorship_disclosure: string | null;
  generation_mode: "human" | "template" | "ai" | null;
  ai_provider: string | null;
  ai_model: string | null;
  generation_brief: string | null;
  duplicate_score: number | null;
  duplicate_of_id: string | null;
  created_by: string | null;
  created_by_name: string | null;
  approved_by: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContentMediaRef {
  id: string;
  filename: string;
  mime_type: string;
  alt_text: string | null;
  usage_rights: string;
  position: number;
}

export interface ContentReview {
  id: string;
  decision: string;
  comment: string | null;
  created_at: string;
  reviewer_name: string | null;
}

export interface PublishJob {
  id: string;
  social_profile_id: string;
  profile_name: string;
  platform: string;
  status: string;
  attempts: number;
  external_post_id: string | null;
  error: string | null;
  scheduled_for: string;
  finished_at: string | null;
}

export interface DuplicateMatch {
  id: string;
  title: string;
  score: number;
}

export interface ContentDetail extends ContentItem {
  media: ContentMediaRef[];
  reviews: ContentReview[];
  jobs: PublishJob[];
  duplicates: DuplicateMatch[];
  approval_rules?: { require_distinct_approver: boolean; duplicate_block_threshold: number };
  permissions: { can_edit: boolean; can_approve: boolean; can_publish: boolean };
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

export interface DuplicateCheck {
  matches: DuplicateMatch[];
  warn_threshold: number;
  block_threshold: number;
}

export interface BrandVoice {
  max_caption_length: number;
  default_hashtags: string[];
  signature: Record<ContentLanguage, string>;
  emoji_policy: string;
  tone: string;
}

export interface CampaignOption {
  id: string;
  name: string;
  status: string;
  disclosure_text?: string | null;
}

export const LANG_SHORT: Record<ContentLanguage, string> = { vi: "Tiếng Việt", en: "English", zh: "中文" };

export function pct(score: number | null | undefined): string {
  return `${Math.round((score ?? 0) * 100)}%`;
}
