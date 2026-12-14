/**
 * A/B engine. Assignment is deterministic: hash(visitor_hash + experiment key) mod variants.
 * No cookie is needed; a visitor keeps their variant for the day their hash is valid.
 * Only experiments with status='running' split traffic; everything else serves control.
 */
import { all } from './db';

import { pickVariant } from './variant';
export { pickVariant };

export async function assignVariants(visitor: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const rows = await all<{ key: string; variants: string }>("SELECT key, variants FROM experiments WHERE status = 'running'");
  for (const r of rows) {
    try {
      const v = JSON.parse(r.variants);
      if (Array.isArray(v) && v.length > 1) out[r.key] = pickVariant(visitor, r.key, v);
    } catch { /* malformed experiment rows are ignored */ }
  }
  return out;
}

/** Copy for the cta_text experiment. Neither variant claims the film is available. */
export const CTA_TEXT: Record<string, string> = {
  check: 'Check availability on Prime Video',
  search: 'Search Prime Video for this movie',
};
