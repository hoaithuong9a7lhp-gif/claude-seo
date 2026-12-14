/**
 * Cookieless first-party analytics.
 * visitor_hash = SHA-256(secret salt + UTC date + IP + user agent): stable for one day,
 * cannot be linked across days, raw IP is never stored. This means "returning visitors"
 * across days are NOT measurable by design (documented trade-off).
 */
import { env } from 'cloudflare:workers';

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function visitorHash(request: Request): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '0.0.0.0';
  const ua = request.headers.get('user-agent') || '';
  const day = new Date().toISOString().slice(0, 10);
  const salt = env.ANALYTICS_SALT || 'dev-salt-change-me';
  const data = new TextEncoder().encode(`${salt}|${day}|${ip}|${ua}`);
  return hex(await crypto.subtle.digest('SHA-256', data)).slice(0, 32);
}

export const isBot = (ua: string) => !ua || /bot|crawl|spider|slurp|facebookexternalhit|preview|headless|lighthouse|pingdom|monitor|curl|wget|python-requests/i.test(ua);

export const deviceOf = (ua: string) => (/ipad|tablet/i.test(ua) ? 'tablet' : /mobi|iphone|android/i.test(ua) ? 'mobile' : 'desktop');

export const inAppBrowserOf = (ua: string) =>
  /FBAN|FBAV|FB_IAB/i.test(ua) ? 'facebook' : /Instagram/i.test(ua) ? 'instagram' : /TikTok|musical_ly/i.test(ua) ? 'tiktok' : null;

export const EVENTS = ['pageview', 'engaged', 'scroll', 'provider_click', 'affiliate_click', 'internal_cta', 'watchlist_add', 'search'] as const;
export type EventName = (typeof EVENTS)[number];

export const clip = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
