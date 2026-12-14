/**
 * POST /api/event - first-party analytics beacon.
 * Accepts a small JSON body (sent as text/plain by navigator.sendBeacon), validates every
 * field against a whitelist / length cap, drops bots, and writes one row to traffic_events.
 * Always answers 204 so the client never blocks on analytics.
 */
import type { APIRoute } from 'astro';
import { run } from '../../lib/db';
import { EVENTS, clip, deviceOf, inAppBrowserOf, isBot, visitorHash } from '../../lib/analytics';
import { isValidTag } from '../../lib/affiliate';

const done = () => new Response(null, { status: 204 });

export const POST: APIRoute = async ({ request }) => {
  const ua = request.headers.get('user-agent') || '';
  if (isBot(ua)) return done();
  let body: any;
  try {
    const raw = await request.text();
    if (raw.length > 2000) return done();
    body = JSON.parse(raw);
  } catch { return done(); }
  if (!body || !EVENTS.includes(body.event)) return done();
  const path = clip(body.path, 200);
  if (!path || !path.startsWith('/')) return done();

  const movieId = Number.isInteger(Number(body.movie)) && Number(body.movie) > 0 ? Number(body.movie) : null;
  const linkId = Number.isInteger(Number(body.link)) && Number(body.link) > 0 ? Number(body.link) : null;
  const value = Number.isFinite(Number(body.value)) ? Math.round(Number(body.value)) : null;
  const tag = isValidTag(body.tag) ? body.tag : null;
  let variants: string | null = null;
  if (body.variants && typeof body.variants === 'object') {
    const v = JSON.stringify(body.variants);
    if (v.length <= 200 && v !== '{}') variants = v;
  }
  const country = ((request as any).cf?.country as string | undefined) ?? null;

  try {
    await run(
      `INSERT INTO traffic_events (event, path, movie_id, visitor_hash, session_id, country, device, in_app_browser, referrer_host,
         utm_source, utm_medium, utm_campaign, utm_content, label, value, affiliate_link_id, tracking_id, variants)
       VALUES (?,?,(SELECT id FROM movies WHERE id = ?),?,?,?,?,?,?,?,?,?,?,?,?,(SELECT id FROM affiliate_links WHERE id = ?),?,?)`,
      body.event, path, movieId, await visitorHash(request), clip(body.sid, 40), country, deviceOf(ua), inAppBrowserOf(ua),
      clip(body.ref, 100), clip(body.utm_source, 80), clip(body.utm_medium, 80), clip(body.utm_campaign, 80), clip(body.utm_content, 80),
      clip(body.label, 80), value, linkId, tag, variants,
    );
  } catch (err) {
    console.error('event insert failed', err);
  }
  return done();
};
