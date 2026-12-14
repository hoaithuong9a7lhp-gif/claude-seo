import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';

// SITE_URL is used for canonical URLs, sitemap and Open Graph tags.
const site = process.env.SITE_URL || 'https://scenefinder.example';

export default defineConfig({
  site,
  output: 'server',
  trailingSlash: 'never',
  adapter: cloudflare({ imageService: 'passthrough' }),
  security: { checkOrigin: true },
  vite: { plugins: [tailwindcss()] },
});
