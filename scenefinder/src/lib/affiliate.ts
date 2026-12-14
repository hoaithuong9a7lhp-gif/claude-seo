/**
 * Affiliate link engine.
 *
 * Compliance rules encoded here (see docs/research/03-compliance-data-sources.md):
 *  - Links go DIRECTLY to amazon.com with the tag visible in the URL. No redirects, no cloaking.
 *  - A tag is only appended to amazon.* hosts.
 *  - Every tagged link is rendered with rel="sponsored nofollow noopener" and a "(paid link)" label.
 *  - We never output prices or claim availability from a search link.
 */
import { all, first } from './db';
import { env } from 'cloudflare:workers';

import { isValidTag } from './links';
export { isValidTag, withTag, searchUrl } from './links';

/**
 * Resolve the Amazon tracking ID for a request:
 *   utm_campaign (= facebook_pages.code) -> that page's tracking ID -> DB default -> env default -> none.
 */
export async function resolveTrackingId(utmCampaign?: string | null): Promise<string | null> {
  if (utmCampaign) {
    const row = await first<{ tracking_id: string }>(
      `SELECT t.tracking_id FROM affiliate_tracking_ids t JOIN facebook_pages p ON p.id = t.facebook_page_id
       WHERE p.code = ? AND t.is_active = 1 AND t.network = 'amazon' LIMIT 1`, utmCampaign.slice(0, 64));
    if (row && isValidTag(row.tracking_id)) return row.tracking_id;
  }
  const def = await first<{ tracking_id: string }>("SELECT tracking_id FROM affiliate_tracking_ids WHERE is_default = 1 AND is_active = 1 AND network='amazon' LIMIT 1");
  if (def && isValidTag(def.tracking_id)) return def.tracking_id;
  return isValidTag(env.AMAZON_DEFAULT_TAG) ? env.AMAZON_DEFAULT_TAG : null;
}

export const knownTrackingIds = async () =>
  (await all<{ tracking_id: string }>("SELECT tracking_id FROM affiliate_tracking_ids WHERE is_active = 1")).map((r) => r.tracking_id);

export const DISCLOSURE = 'As an Amazon Associate I earn from qualifying purchases.';
