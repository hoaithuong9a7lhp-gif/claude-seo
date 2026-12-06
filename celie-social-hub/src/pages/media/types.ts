import { INTL_LOCALE } from "@/lib/i18n";

export interface MediaAsset {
  id: string;
  branch_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  alt_text: string | null;
  caption: string | null;
  tags: string[];
  source: string;
  usage_rights: string;
  rights_note: string | null;
  uploaded_by: string | null;
  uploaded_by_name: string | null;
  created_at: string;
  updated_at: string;
  used_in_content?: number;
}

const kbFmt = new Intl.NumberFormat(INTL_LOCALE, { maximumFractionDigits: 0, useGrouping: false });
const mbFmt = new Intl.NumberFormat(INTL_LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${kbFmt.format(n / 1024)} KB`;
  return `${mbFmt.format(n / 1024 / 1024)} MB`;
}
