# Kiến trúc sản phẩm & quyết định thiết kế

North Star Metric: **Net revenue per 1,000 Facebook views** (chỉ tính doanh thu *confirmed* trừ chi phí).

## 1. Những gì nghiên cứu đã thay đổi trong thiết kế

| Phát hiện (nguồn trong `docs/research/`) | Quyết định |
|---|---|
| Phiên từ social rất nông (Chartbeat: Facebook ~1,2 trang, ~38s) | Tên phim + khối *Where to watch* + CTA nằm trọn màn hình đầu tiên; test e2e kiểm tra điều này trên iPhone 14 |
| "Xem ở đâu" là nhu cầu đo được (Gracenote: 66% muốn một nơi chỉ chỗ xem) | Trang phim mở bằng câu trả lời, không mở bằng quảng cáo hay nội dung biên tập |
| Facebook in-app browser: không tin cậy cookie/đăng nhập | Analytics không cookie; watchlist bằng localStorage; UTM giữ trong sessionStorage; không yêu cầu tài khoản |
| Amazon cấm redirect trung gian, cloaking, hiển thị giá ngoài API | Link `amazon.com` trực tiếp, tag hiện trong URL; **không có `/go/`**; không hiển thị giá |
| FTC: disclosure phải ở gần link | Nhãn *(paid link)* cạnh từng link + câu Amazon Associate ngay trong khối |
| JustWatch có dòng "đã kiểm tra ngày…" tạo niềm tin | Dòng "last checked" + link "Something wrong?"; dữ liệu > 30 ngày tự ẩn |
| TMDB/OMDb/IMDb free **không cho phép thương mại** | MVP không gọi API nào; poster = thẻ tiêu đề typographic; metadata seed gắn cờ chưa xác minh |
| Meta giới hạn link post / siết nội dung tái sử dụng | Một canonical URL/phim, đo CTR theo page & video để biết kênh link nào hiệu quả; rủi ro ghi ở `03-operations.md` |

## 2. Information architecture

```
/                               Homepage (tìm phân cảnh, mood, collection)
/movies                         A–Z, phân trang (?page=n, canonical riêng)
/movies/{title-year}            ★ Landing page chính (canonical duy nhất cho mỗi phim)
/search?q=                      Scene/title finder — noindex
/comedy, /comedy/{mood}         Khám phá theo mood (noindex nếu < 4 phim)
/collections, /collections/{slug}  Danh sách biên tập (mỗi phim có lý do)
/actors/{slug}                  noindex nếu < 3 phim
/roulette                       Chọn ngẫu nhiên theo mood (kết quả noindex)
/watchlist                      localStorage — noindex
/about /contact /privacy /terms /affiliate-disclosure /copyright
/admin/*                        Basic auth, noindex, no-store
/api/event                      Beacon analytics
/sitemap.xml /robots.txt
```

Chưa xây ở MVP (có chủ đích): `/tv/…`, `/scenes/…` riêng, `/movies-like/…`, `/quiz/`. Phân cảnh là section có anchor trong trang phim (`/movies/x#scene-slug`) thay vì URL riêng để tránh trang mỏng; "Movies like X" là collection biên tập thay vì trang sinh tự động.

## 3. User journey (traffic Facebook)

1. Xem Reel → bấm link (comment/caption) → `…/movies/white-chicks-2004?utm_source=facebook&utm_medium=organic_social&utm_campaign=page001&utm_content=video001`
2. Màn hình đầu: eyebrow "Found the movie you were looking for" (chỉ hiện khi có UTM) → tên, năm, thời lượng, rating, thể loại, cast → khối Where to watch.
3. Nhánh A (ý định xem ngay): bấm provider / Prime Video → `provider_click` hoặc `affiliate_click`.
4. Nhánh B (tò mò): đọc "About this scene" → "Is it worth watching?" → "More movies like this" → trang phim khác (tracking ID của page gốc được giữ).
5. Nhánh C (để sau): "Save to watchlist" (không đăng nhập) → quay lại qua `/watchlist`.
6. Thanh sticky trên mobile luôn có "Where to watch" + "Save".

## 4. Design system

- Tokens (CSS variables, `src/styles/global.css`): nền `#101114`, surface `#191B20`/`#23262D`, chữ `#F8FAFC`/`#A1A1AA`, accent `#E7C66B`, viền `#2C3038`. Light mode: nền `#FAF9F6`, accent `#765807` (đã chỉnh từ định hướng ban đầu để đạt tương phản WCAG AA).
- Dark mặc định, tự theo hệ điều hành, có nút đổi theme (lưu localStorage, áp dụng trước khi paint).
- Font: Inter Variable self-host (1 file latin ~48 KB, `font-display: swap`), fallback system.
- Thành phần: `btn-primary` (accent, cao ≥ 48px), `btn-ghost`, `chip`, `card`, `eyebrow`. Một màu nhấn duy nhất, không gradient/animation trang trí; tôn trọng `prefers-reduced-motion`.
- Không dùng: popup, countdown, nút Play giả, rating giả, badge khẩn cấp.

## 5. Vì sao landing page được dựng như vậy

- **Thứ tự khối**: nhận diện → nơi xem → phân cảnh → mô tả → đáng xem không → cast → phim tương tự → lưu. Hai khối đầu phục vụ ý định mạnh nhất; phần biên tập phía dưới tạo giá trị SEO và giữ chân.
- **Khi chưa xác minh availability**: nói thẳng "We haven't verified…" và đưa *link tìm kiếm* được dán nhãn rõ. Đây là điểm khác biệt về niềm tin và cũng là yêu cầu của Amazon (không khẳng định sai).
- **Spoiler**: phân cảnh có spoiler nằm trong `<details>` — hoạt động không cần JS.
- **"Is it worth watching?"**: mô tả phong cách, đối tượng, lưu ý nội dung; ghi rõ không phải điểm số.

## 6. Technical stack & lý do

| Lựa chọn | Lý do | Đã cân nhắc |
|---|---|---|
| **Astro 7 SSR** | HTML thuần, 0 KB framework JS phía client (toàn site ~5 KB JS); hợp với in-app browser | Next.js: nặng hơn về JS và phức tạp hơn khi chạy trên Workers cho một site thiên nội dung |
| **Cloudflare Workers + D1** | Một nền tảng cho SSR, DB, CDN; free tier đủ cho giai đoạn validate; SQLite đủ cho vài nghìn phim | PostgreSQL: chỉ cần khi có báo cáo phức tạp/đa người ghi — lớp `src/lib/db.ts` là ranh giới để đổi |
| **Tailwind 4** | CSS build ~25 KB, token qua CSS variables | shadcn/ui cần React → bỏ để giữ JS tối thiểu |
| **Analytics first-party không cookie** | Không phụ thuộc GA4 trong in-app browser, không cần banner cookie cho thống kê cơ bản, dữ liệu nối trực tiếp với doanh thu | GA4/Search Console vẫn nên thêm ở Phase 2 cho SEO |
| **A/B bằng hash** | Không cookie, không nhấp nháy giao diện (gán ở server) | Công cụ A/B bên thứ ba: thêm JS, thêm chi phí |
| **AI finder = keyword + synonym, sau interface `findMovies()`** | Minh bạch, miễn phí, không trả kết quả "chắc chắn"; đủ cho 40–vài trăm phim | LLM/embedding: gắn vào sau cùng interface khi catalogue lớn |

Lưu ý phiên bản: toolchain Cloudflare hiện dùng CLI **`cf`** và `cloudflare.config.ts`; adapter Astro không còn đọc `wrangler.jsonc`.

**Giới hạn đã biết của thiết kế:** (1) visitor hash đổi mỗi ngày → *không đo được returning visitors qua nhiều ngày*; (2) trang SSR chưa cache ở edge vì nội dung phụ thuộc biến thể A/B, quốc gia và tracking ID; (3) admin dùng Basic auth — production nên đặt thêm Cloudflare Access.

## 7. Database

26 bảng trong `db/migrations/0001_init.sql`: `movies, tv_shows, episodes, actors, genres, movie_genres, scenes, movie_cast, movie_collections, collection_items, streaming_providers, streaming_availability, affiliate_links, affiliate_tracking_ids, facebook_pages, facebook_videos, traffic_events, conversion_events, revenue_reports, operating_costs, content_rights, users, watchlists, experiments, experiment_results, audit_logs`.

Cơ chế bắt buộc:
- **Dedup**: `UNIQUE(title, year)`, `slug`, `tmdb_id`, `imdb_id`; unique index từng phần cho availability và video.
- **Validation**: `CHECK` trên enum, năm, quốc gia 2 ký tự, URL affiliate phải là `https://www.amazon.*`.
- **Không thể "active" khi chưa xác minh**: `CHECK (link_status <> 'active' OR last_verified IS NOT NULL)`, tương tự cho availability `verified`.
- **Nguồn dữ liệu**: `data_source` + `last_verified` + `is_demo`.
- **Bản quyền**: bảng `content_rights` có `rights_basis`, `monetization_cleared` tách riêng (được phép dùng ≠ đủ điều kiện kiếm tiền).
- **Tiền**: `revenue_reports.stage` ∈ estimated / confirmed / paid — không bao giờ cộng chéo.
- **Audit**: mọi thao tác ghi trong admin vào `audit_logs`.

## 8. SEO

- SSR đầy đủ, canonical trên mọi trang, title trang phim theo công thức `{Title} ({Year}): Where to Watch, Cast & Scenes Explained`.
- JSON-LD: `Movie` (không có `aggregateRating`/`offers` vì chưa có dữ liệu thật), `BreadcrumbList`, `ItemList` cho collection/mood, `WebSite` + `SearchAction`, `Person`.
- `sitemap.xml` chỉ chứa URL canonical đủ dày; `robots.txt` chặn `/admin`, `/api/`, `/search`, `/watchlist`.
- noindex: search, watchlist, kết quả roulette, biến thể `?country=`, mood < 4 phim, actor < 3 phim.
- Hreflang: **chưa bật** — chỉ có một phiên bản tiếng Anh; bật khi có nội dung theo quốc gia thật sự.
- Open Graph + ảnh chia sẻ mặc định (`/og-default.png`).
