import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { visitorHash } from './lib/analytics';
import { assignVariants } from './lib/experiments';
import { isSupportedCountry } from './lib/db';

const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

export const onRequest = defineMiddleware(async (ctx, next) => {
  const { pathname } = ctx.url;

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    // Basic auth is the MVP gate. In production put Cloudflare Access in front as well (see docs).
    if (!env.ADMIN_PASSWORD) return new Response('Admin is disabled: ADMIN_PASSWORD is not configured.', { status: 503 });
    const header = ctx.request.headers.get('authorization') || '';
    let ok = false;
    if (header.startsWith('Basic ')) {
      try {
        const [user, ...rest] = atob(header.slice(6)).split(':');
        ok = safeEqual(user, env.ADMIN_USER || 'admin') && safeEqual(rest.join(':'), env.ADMIN_PASSWORD);
      } catch { ok = false; }
    }
    if (!ok) return new Response('Authentication required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="SceneFinder admin", charset="UTF-8"' } });
    const res = await next();
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  const isAsset = pathname.startsWith('/_astro/') || /\.(css|js|svg|png|ico|woff2|txt|xml|webmanifest)$/.test(pathname);
  if (!isAsset && !pathname.startsWith('/api/')) {
    ctx.locals.visitorHash = await visitorHash(ctx.request);
    ctx.locals.variants = await assignVariants(ctx.locals.visitorHash);
    const requested = ctx.url.searchParams.get('country')?.toUpperCase();
    const geo = (ctx.request as any).cf?.country as string | undefined;
    ctx.locals.country = isSupportedCountry(requested) ? requested! : isSupportedCountry(geo) ? geo! : env.DEFAULT_COUNTRY || 'US';
  }

  const res = await next();
  if (res.headers.get('content-type')?.includes('text/html')) {
    res.headers.set('X-Content-Type-Options', 'nosniff');
    res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
    res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  }
  return res;
});
