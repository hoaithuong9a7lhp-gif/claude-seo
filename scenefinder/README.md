# SceneFinder

**Saw a scene? Find the movie.** — Movie Discovery & Streaming Guide nhận traffic từ Facebook, giữ chân người xem và chuyển đổi qua link streaming / Amazon Associates.

> Không host phim, không player giả, không giá/đánh giá/availability bịa. Mọi dữ liệu chưa xác minh đều được ghi rõ.

## Trạng thái MVP

| Hạng mục | Trạng thái |
|---|---|
| Movie landing page (mobile-first, SSR, không cần JS để đọc) | ✅ |
| Homepage, Movies A–Z, Search / Scene finder, Mood, Collections, Actor, Roulette, Watchlist | ✅ |
| Where-to-watch theo quốc gia (US/GB/CA/AU), chỉ hiện dữ liệu đã xác minh ≤ 30 ngày | ✅ |
| Affiliate engine (Tracking ID theo từng Facebook page, link Amazon trực tiếp, nhãn *(paid link)*) | ✅ |
| UTM tracking + analytics first-party không cookie | ✅ |
| A/B testing (gán biến thể theo hash, không cookie) | ✅ |
| Admin dashboard: traffic, availability, affiliate, Facebook/UTM export, doanh thu & P&L, experiments | ✅ |
| Trang pháp lý (About, Contact, Privacy, Terms, Affiliate Disclosure, Copyright) — **bản mẫu, cần rà soát** | ✅ |
| TV show / Episode pages, Quiz, Screenshot finder, AI finder bằng LLM, tài khoản người dùng | ⏳ Phase sau (schema đã có sẵn) |

Dữ liệu khởi tạo: **40 phim hài, 21 phân cảnh, 4 collection** — biên soạn thủ công, gắn cờ `is_demo = 1` (metadata chưa đối chiếu nguồn có license). **Không seed** streaming availability, giá, rating hay doanh thu.

## Chạy local

```bash
cd scenefinder
npm install
cp .dev.vars.example .dev.vars      # mật khẩu admin local
npm run setup                        # migrate + seed D1 local (.cloudflare/state)
npm run dev                          # http://localhost:4321  (admin: /admin)
```

Kiểm thử:

```bash
npm test                                   # unit test logic thuần (7 test)
npm run build && npx astro preview --port 4322 --background
BASE=http://localhost:4322 node tests/e2e.mjs      # 46 kiểm tra luồng người dùng + admin + tracking
BASE=http://localhost:4322 node tests/audit.mjs    # LCP/CLS lab + axe WCAG 2.2 AA
```

> `tests/e2e.mjs` ghi dữ liệu test (page `e2e…`, tracking ID `sf-…-20`) vào DB đang chạy — chỉ chạy với DB local.

## Stack

Astro 7 (SSR) · `@astrojs/cloudflare` 15 · Cloudflare Workers + D1 · Tailwind CSS 4 · TypeScript · CLI `cf` (thay cho wrangler.jsonc → `cloudflare.config.ts`). Lý do chọn: xem `docs/01-product-architecture.md`.

## Cấu trúc

```
scenefinder/
  cloudflare.config.ts        # Worker, bindings (D1, secrets, vars)
  db/migrations/0001_init.sql # 26 bảng, FK, unique, CHECK
  scripts/seed-data.mjs       # dữ liệu seed (ghi rõ là chưa xác minh)
  scripts/db.mjs              # migrate / seed / sql (local hoặc --remote)
  src/lib/                    # db, affiliate, links, analytics, experiments, finder, similar, seo
  src/components/             # WhereToWatch, Poster, MovieCard, SaveButton…
  src/pages/                  # trang công khai, /api/event, /admin/*
  public/sf.js                # ~5 KB: beacon, watchlist, theme, giữ tracking tag
  tests/                      # unit, e2e (Playwright), audit (perf + a11y)
  docs/                       # research, kiến trúc, deploy, vận hành, audit
```

## Tài liệu

1. `docs/research/01-user-insights.md` — insight người dùng (có nguồn / giả thuyết)
2. `docs/research/02-competitor-audit.md` — audit JustWatch, IMDb, Letterboxd, RT, Screen Rant, Collider
3. `docs/research/03-compliance-data-sources.md` — Amazon Associates, TMDB, Meta, FTC
4. `docs/01-product-architecture.md` — IA, user journey, design system, quyết định kỹ thuật
5. `docs/02-deploy-cloudflare.md` — hướng dẫn deploy
6. `docs/03-operations.md` — SOP vận hành, checklist trước khi bật affiliate
7. `docs/04-audit-report.md` — kết quả test responsive, flow, tracking, SEO, performance
