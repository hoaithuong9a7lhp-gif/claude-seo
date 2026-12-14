/** Pure link helpers (no runtime bindings) so they can be unit-tested in plain Node. */
const TAG_RE = /^[a-z0-9][a-z0-9-]{1,60}-2\d$/i;
export const isValidTag = (tag?: string | null) => !!tag && TAG_RE.test(tag);

export function withTag(url: string, tag?: string | null): string {
  if (!isValidTag(tag)) return url;
  let u: URL;
  try { u = new URL(url); } catch { return url; }
  if (!/(^|\.)amazon\.(com|co\.uk|ca|com\.au)$/.test(u.hostname)) return url;
  u.searchParams.set('tag', tag!);
  return u.toString();
}

export const searchUrl = (template: string, title: string, year?: number) =>
  template.replace('{q}', encodeURIComponent(year ? `${title} ${year}` : title).replace(/%20/g, '+'));
