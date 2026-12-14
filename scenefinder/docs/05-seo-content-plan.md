# 05 — Kiến trúc site & kế hoạch content SEO (thị trường US)

Áp dụng hai quy trình của thư viện skill-vip: `site-architecture-plan` và `content-cluster-plan`.
Tài liệu này **không chứa số search volume / keyword difficulty** vì chưa có công cụ dữ liệu
(GSC, Keyword Planner, DataForSEO). Mọi mức ưu tiên dưới đây là **giả thuyết cần kiểm chứng**;
cột "Kiểm chứng bằng" nói rõ cách kiểm.

## 1. Brief (đầu vào đã dùng)

| Mục | Giá trị | Nguồn |
|---|---|---|
| Loại site | Movie discovery + streaming guide, kiếm tiền qua affiliate | Master brief |
| Thị trường | US trước (en-US), sau đó UK/CA/AU | Master brief |
| Hiện trạng | 40 trang phim, 4 collection, 8 mood, 1 guide; site mới, chưa có backlink | Code |
| Nguồn traffic | Facebook là chính; organic là kênh thứ hai cần xây | Master brief |
| Mục tiêu SEO | Organic → trang phim → click "where to watch" | Master brief |
| Năng lực xuất bản | **Giả định 4 bài/tháng** (1 guide + 3 bài cụm) — sửa nếu khác | Giả định |

## 2. Kiến trúc site

Nguyên tắc: mọi trang index được cách trang chủ ≤ 3 click; mỗi chủ đề chỉ có một URL đích.

```
/                                   (click 0)
├── /movies                         hub: danh mục phim, phân trang
│   └── /movies/{title-year}        TRANG TIỀN — một canonical cho mỗi phim
├── /guides                         hub: trang pillar            ← MỚI
│   └── /guides/{topic}             pillar 1.500–3.000 từ, trỏ tới phim + collection
├── /collections
│   └── /collections/{slug}         danh sách có biên tập ("movies like X", "best …")
├── /comedy
│   └── /comedy/{mood}              duyệt theo tâm trạng
├── /actors/{slug}                  chỉ index khi ≥ 3 phim
├── /roulette, /watchlist, /search  công cụ — noindex
└── /about … /affiliate-disclosure  trang tin cậy (E-E-A-T)
```

| Loại trang | Ý định tìm kiếm | Mẫu từ khoá đích | Index |
|---|---|---|---|
| Phim | Điều hướng + giao dịch | `where to watch {title}`, `{title} cast`, `{title} {scene} scene` | Có |
| Guide (pillar) | Thông tin rộng | `{sub-genre} comedy movies` | Có |
| Collection | Thông tin / so sánh | `movies like {title}`, `best {decade} comedy movies` | Có |
| Mood | Duyệt | `{mood} comedy movies` | Có |
| Diễn viên | Điều hướng | `{actor} comedy movies` | Chỉ khi ≥ 3 phim |
| Search / filter / `?country=` | — | — | Không |

**Chống cannibalization** (đã ép trong code):
- `guides.cluster_key UNIQUE` — mỗi cụm chỉ một pillar.
- "Where to watch {title}" thuộc về **trang phim**, không viết bài riêng.
- "Movies like {title}" thuộc về **collection**, guide chỉ link sang.
- "{Scene} explained" là **mục trong trang phim** (`#scenes`), không tách URL cho tới khi một
  cảnh có đủ nội dung gốc ≥ ~400 từ và có dữ liệu GSC cho thấy nhu cầu riêng.

## 3. Liên kết nội bộ (hub & spoke) — đã triển khai

| Từ | Tới | Ở đâu |
|---|---|---|
| Trang chủ, header, footer | `/guides` và từng guide | `index.astro`, `Base.astro` |
| Guide | Mọi phim trong cụm + link "Where to watch {title}" (`#watch`) + collection liên quan | `guides/[slug].astro` |
| Phim | Guide chứa nó ("Read the guide: …") | `movies/[slug].astro` qua bảng `guide_movies` |
| Collection | Guide nhắc tới nó | `collections/[slug].astro` |
| Phim | Phim tương tự, diễn viên, collection | có từ MVP |

Kết quả đo trên bản build: guide `undercover-comedy-movies` link tới 7 phim + 2 collection;
cả 7 phim và 2 collection đều link ngược lại. Không có trang mồ côi; sitemap 67 URL.

Quy tắc anchor text: dùng tên phim hoặc cụm mô tả ("Where to watch White Chicks"), không dùng
"click here"; không nhồi cùng một anchor chính xác cho mọi link.

## 4. Chuẩn nội dung cho thị trường US

1. **Tiếng Anh Mỹ**, giọng thân mật, câu ngắn; ghi rating theo MPA (PG-13, R).
2. **Trả lời trước, giải thích sau**: đoạn đầu mỗi mục trả lời thẳng câu hỏi (tốt cho featured
   snippet và AI Overviews).
3. **Chỉ viết điều kiểm chứng được**: cốt truyện, đạo diễn, diễn viên, năm, rating. Không điểm
   số tự đặt, không review giả, không khẳng định nền tảng phát nếu chưa xác minh.
4. **Giá trị gốc bắt buộc** — mỗi bài phải có ít nhất một thứ mà trang tổng hợp không có:
   bảng so sánh tự lập, cách nhận ra phim từ một clip, ghi chú "phù hợp với ai".
5. **Ngưỡng chất lượng**: guide < 700 từ thì `build-seed.mjs` từ chối; description ≤ 160 ký tự
   (CHECK trong DB); phim/collection nhắc tới phải tồn tại.
6. **Người duyệt**: guide có trạng thái `draft → review → published` và cột `reviewed_by`.
   Guide mẫu hiện do AI soạn từ dữ liệu seed — **cần người đọc lại trước khi lên production**
   và cần trang About nêu rõ ai chịu trách nhiệm biên tập (tín hiệu E-E-A-T).
7. **Schema**: guide xuất `Article` + `BreadcrumbList` + `ItemList`. Không dùng `FAQPage`
   (Google đã giới hạn rich result FAQ cho site chính phủ/y tế từ 2023) — phần hỏi đáp vẫn
   hiển thị dạng H3 cho người đọc và AI search.
8. **Affiliate**: guide không đặt link Amazon; nó đẩy người đọc về trang phim, nơi có khối
   "Where to watch" kèm disclosure.

## 5. Bản đồ cụm chủ đề

Chọn cụm theo dữ liệu đang có (40 phim) để mọi pillar có ≥ 5 spoke ngay từ đầu.

| # | Cụm | Pillar `/guides/…` | Spoke có sẵn | Trạng thái |
|---|---|---|---|---|
| 1 | Undercover & disguise | `undercover-comedy-movies` | 7 phim, 2 collection | **Đã xuất bản (mẫu)** |
| 2 | Buddy comedies | `buddy-comedy-movies` | Step Brothers, Superbad, Dumb and Dumber, The Other Guys, Rush Hour, 21 Jump Street… | Cần viết |
| 3 | 2000s comedies | `2000s-comedy-movies` | collection `best-2000s-comedy-movies` + ~15 phim | Cần viết |
| 4 | Family movie night | `family-comedy-movies` | Home Alone, Elf, Mrs. Doubtfire, School of Rock… + collection | Cần viết |
| 5 | Sports & underdog | `sports-comedy-movies` | Happy Gilmore, The Waterboy, Dodgeball, Talladega Nights | Cần thêm 2–3 phim |
| 6 | Jim Carrey / Adam Sandler / Will Ferrell | trang `/actors/{slug}` mở rộng | 4–5 phim mỗi người | Nâng cấp trang diễn viên, không tạo guide trùng |

Thứ tự ưu tiên (giả thuyết): 1 → 4 → 2 → 3 → 5. Lý do: cụm 1 khớp niche Facebook hiện tại
(White Chicks); cụm 4 có ý định "tối nay xem gì" gần hành vi click nhất.
**Kiểm chứng bằng**: sau 4–6 tuần xem impressions theo URL trong Google Search Console; cụm
nào có impressions mà CTR thấp thì sửa title, cụm không có impressions thì dừng mở rộng.

## 6. Lịch 6 tháng (4 bài/tháng)

| Tháng | Pillar | 3 việc cụm |
|---|---|---|
| 1 | Người duyệt + xuất bản cụm 1 | Viết sâu mục cảnh cho White Chicks, Mrs. Doubtfire, 21 Jump Street (mỗi phim ≥ 3 cảnh có mô tả gốc) |
| 2 | `family-comedy-movies` | Collection "comedies for family movie night" mở rộng; thêm ghi chú phụ huynh cho 5 phim PG/PG-13; trang mood "feel-good" |
| 3 | `buddy-comedy-movies` | Collection "movies like Step Brothers"; "movies like Superbad"; mở rộng trang Will Ferrell |
| 4 | `2000s-comedy-movies` | Collection "best 90s comedy movies"; mở rộng trang Jim Carrey; Adam Sandler |
| 5 | `sports-comedy-movies` | Thêm 3 phim còn thiếu; collection "movies like Happy Gilmore"; cập nhật cụm 1 |
| 6 | Rà soát | Audit GSC: gộp/sửa trang yếu, làm mới pillar, quyết định cụm kế tiếp theo dữ liệu |

Mini-brief cho mỗi pillar (dùng lại cấu trúc guide mẫu):
`H1 = {keyword}: A Guide to …` → mở bài trả lời "đây là gì, dành cho ai" → 1 mục định nghĩa →
3–4 mục phân nhóm (mỗi mục 2–3 đoạn + thẻ phim) → bảng "Which one should you watch?" →
5 câu hỏi nhanh → collection liên quan. Thêm guide = thêm một object vào `guides` trong
`scripts/seed-data.mjs` (hoặc insert thẳng vào bảng `guides` + `guide_movies`).

## 7. Đo lường

| Chỉ số | Nguồn | Tần suất |
|---|---|---|
| Impressions, clicks, CTR, vị trí theo URL và theo cụm | Google Search Console | Hàng tuần |
| Số trang được index / tổng trang trong sitemap | GSC → Pages | Hàng tuần |
| Organic pageview → click provider (theo `page_type`) | `/admin` (traffic_events, conversion_events) | Hàng tuần |
| Click `movie-guide`, `guide-movie`, `guide-watch` | `traffic_events.label` | Hàng tháng |
| Doanh thu theo nguồn organic | `/admin/revenue` (estimated / confirmed / paid tách riêng) | Hàng tháng |

## 8. Việc kỹ thuật còn lại trước khi index

- [ ] Đặt `SITE_URL` thật, gửi `sitemap.xml` lên Google Search Console và Bing Webmaster Tools.
- [ ] Người thật duyệt guide mẫu, điền `reviewed_by`, viết trang About có tên người biên tập.
- [ ] Thay dữ liệu seed bằng nguồn metadata có giấy phép thương mại (xem `research/03`).
- [ ] Kiểm tra Rich Results Test cho 1 trang phim + 1 guide sau khi deploy.
- [ ] Chưa làm hreflang: chỉ cần khi có nội dung khác nhau cho UK/CA/AU (hiện `?country=` noindex).
