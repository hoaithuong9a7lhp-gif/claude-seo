# 06 — Nghiên cứu từ khoá (US) cho traffic organic

Ngày thu thập: 2026-12-14. Dữ liệu đầy đủ: `docs/research/keywords/keywords.csv` (4.766 dòng),
dữ liệu thô: `raw.json`, tóm tắt: `summary.json`.

## 1. Phương pháp và giới hạn

| Bước | Công cụ | Kết quả |
|---|---|---|
| Thu thập | `scripts/keyword-harvest.mjs` — Google Autocomplete (`hl=en`, `gl=us`), 521 seed = 40 phim × 11 mẫu + 81 chủ đề chung | 4.766 truy vấn duy nhất |
| Phân loại | `scripts/keyword-classify.mjs` — ý định, trang đích, mức cạnh tranh, ưu tiên | `keywords.csv` |
| Kiểm tra SERP | 12 truy vấn mẫu, xem loại site nào đang xếp hạng | Mục 3 |

**Giới hạn phải biết:**
- Autocomplete chứng minh truy vấn **có người gõ**, nhưng **không cho search volume**. File không có cột volume vì tôi không có nguồn đo (Keyword Planner, Ahrefs, Semrush, DataForSEO).
- "Mức cạnh tranh" là **ước lượng định tính** từ mẫu SERP (ai đang đứng top), không phải điểm keyword difficulty đo được. Mẫu SERP lấy qua công cụ tìm kiếm web, có thể lệch với Google thật.
- Phân loại bằng luật; còn nhiễu (ví dụ "buddy cops comic"). Cần người lướt lại trước khi dùng làm brief.

## 2. Tổng quan 4.766 từ khoá

| Trạng thái | Số lượng | Ý nghĩa |
|---|---|---|
| `target` | 3.352 | Hợp thị trường US và hợp thương hiệu |
| `review` | 578 | Tên phim trùng cụm từ thường ngày (Elf, Friday, Game Night…) hoặc hỏi về phần 2/3 |
| `phase-2` | 191 | Có "uk / canada / australia" — để sau khi có dữ liệu theo quốc gia |
| `exclude` | 645 | Ý định xem lậu/"full movie free", thị trường khác (Bollywood, Hindi…), hoặc autocomplete lạc đề |

| Ưu tiên | Số từ khoá | Loại | Cạnh tranh (ước lượng) |
|---|---|---|---|
| **P1** | 324 | `{phim} scene …` | Thấp–trung bình |
| **P2** | 1.028 | quotes, song, `movies like …`, thể loại ngách, công cụ tìm phim | Trung bình |
| **P3** | 1.637 | where to watch, `is … on netflix`, cast, parents guide, tool | Cao |
| **P4** | 363 | "best comedy movies", "… on netflix", tên diễn viên | Rất cao |

## 3. Ai đang giữ SERP (mẫu 12 truy vấn)

| Truy vấn mẫu | Site đứng top | Nhận định |
|---|---|---|
| `is white chicks on netflix` | netflix.com, justwatch.com, flixpatrol.com, filmdaily.co | **Cao.** Chủ nền tảng và site dữ liệu chuyên. Các nguồn còn mâu thuẫn nhau → ai có dữ liệu xác minh, ghi ngày kiểm, mới có lợi thế |
| `who plays latrell in white chicks` | imdb.com, wikipedia, rottentomatoes.com | **Cao, zero-click.** Google trả lời ngay trên SERP |
| `movies like white chicks` | legit.ng, sportskeeda.com, bestsimilar.com, readysteadycut.com | **Trung bình.** Publisher cỡ vừa và site nhỏ vẫn lên top |
| `white chicks scene singing in car…` | routenote.com, nbc.com, complex.com, tmz.com, knowyourmeme.com | **Thấp–TB.** SERP rời rạc, toàn bài tin cũ; không trang nào chuyên trả lời "cảnh này trong phim gì, xem ở đâu" |
| `step brothers scene this house is a prison` | một trang spam (old.fbpe.org) đứng đầu, rồi ranker.com, moviemistakes.com | **Thấp.** Trang spam lên top là dấu hiệu thiếu nội dung tốt |
| `white chicks song in the club dance off` | justjared.com, tunefind.com, imdb soundtrack | **Trung bình.** Tunefind không nêu tên bài cho đúng cảnh |
| `undercover cop comedy movies` | the-numbers.com, watchmojo.com, ranker.com, movieweb.com | **Trung bình.** Toàn trang danh sách tự động/top-10 |
| `movies where men dress as women comedy` | rottentomatoes editorial, imdb list, bài báo 2011–2016 | **Trung bình.** Nội dung cũ |
| `early 2000s comedy movies like white chicks` | readysteadycut.com, moviemaker.com, blavity.com | **Trung bình** |
| `find a movie by describing a scene` | whatisthatmovie.com, findthismovie.com, whatismymovie.com | **Trung bình.** Site công cụ nhỏ, mới vẫn xếp hạng — đúng sản phẩm của SceneFinder |
| `comedy movies for families with teens` | commonsensemedia.org (4 kết quả), aol.com, timeout.com | **Cao** |
| `funny movies to watch when high` | imdb lists, vice.com, timeout.com, rottentomatoes, ranker | **Cao** |

## 4. Trả lời thẳng: có nên đánh "toàn bộ key cạnh tranh" không?

Không nên đánh trực diện ngay. Site mới, chưa có backlink, sẽ không thắng Rotten Tomatoes, IMDb,
JustWatch ở các từ khoá đầu (P4) trong năm đầu — đổ content vào đó là lãng phí.
Con đường có cơ sở hơn, theo thứ tự:

1. **P1 – cảnh phim (324 từ khoá, ~8 truy vấn/phim).** SERP yếu nhất và trùng đúng phễu Facebook
   ("thấy một cảnh → tìm phim"). Mỗi cảnh người dùng thật sự gõ (xem cột `keyword`, `type=scene`)
   cần một mục riêng trong trang phim: tên cảnh như người ta gõ, chuyện gì xảy ra, ai đóng,
   bài hát (nếu xác minh được). Hiện site mới có 21 cảnh cho 40 phim → thiếu khoảng 300 mục.
2. **P2 – quotes + song gắn với cảnh (523 từ khoá).** Gộp vào chính mục cảnh, không tạo URL mới.
   Tên bài hát phải đối chiếu nguồn (credit phim / soundtrack chính thức) trước khi viết.
3. **P2 – `movies like {phim}` (278 từ khoá).** Mỗi phim một collection `movies-like-{slug}`.
   Hiện mới có 1/40. Autocomplete còn cho sẵn cặp so sánh ("…and 21 jump street", "…and mean girls").
4. **P2 – thể loại ngách (guide).** undercover, buddy cop, sports, road trip, high school, college,
   wedding, stoner, parody/spoof, "black comedy movies 90s and 2000s", "early 2000s comedy".
   Mỗi cụm một guide; không viết guide cho "best comedy movies".
5. **P2 – công cụ tìm phim.** "find a movie by describing a scene", "movie finder by description",
   "what movie is this scene from". Cần một trang công cụ **index được** (ví dụ `/find`) có nội dung
   giải thích; `/search` hiện đang noindex nên chưa ăn được nhóm này.
6. **P3 – where to watch / is on netflix (629 từ khoá).** Nhu cầu rõ nhất và gần tiền nhất, nhưng
   chỉ đánh khi có dữ liệu availability đã xác minh (xem `research/03`). Lợi thế khả dĩ: ghi rõ
   ngày kiểm tra, vì các nguồn hiện tại đang mâu thuẫn nhau.
7. **P3/P4 – cast, parents guide, diễn viên, "best … on Netflix".** Giữ ở mức thông tin có sẵn
   trên trang phim; không đầu tư riêng.

## 5. Không đánh (645 từ khoá `exclude`)

- "full movie", "free online", "123movies", "dailymotion", "download": ý định xem lậu, trái định vị.
- Bollywood / Hindi / Telugu / Tamil…: ngoài thị trường.
- Autocomplete lạc đề: "is elf on the shelf real", "game night ideas", "white girl parents guide".
- Truy vấn về phần 2/3 chưa có trang (`review`): chỉ trả lời khi có nguồn chính thức.

## 6. Việc cần làm trên site (đề xuất, chưa triển khai)

| Việc | Từ khoá mở ra | Ghi chú |
|---|---|---|
| Bổ sung ~300 mục cảnh theo đúng cách người dùng gõ | 324 P1 + 523 P2 | Việc biên tập, cần người xem phim/đối chiếu nguồn |
| 39 collection `movies-like-{phim}` | 278 P2 | Mỗi trang ≥ 8 phim có lý do chọn riêng, tránh trang mỏng |
| Trang công cụ `/find` index được | ~60 P2 | Dùng lại `finder.ts` |
| 8–10 guide thể loại ngách | ~300 P2 | Tiếp lịch trong `05-seo-content-plan.md` |
| Nguồn availability có giấy phép | 629 P3 | Điều kiện tiên quyết, không phải việc content |

## 7. Kiểm chứng sau khi lên sóng

Sau 4–6 tuần có dữ liệu Google Search Console: lọc theo `type` trong CSV, so impressions thật
với xếp hạng ưu tiên ở trên. Nhóm nào có impressions mà vị trí 8–20 thì đầu tư thêm; nhóm nào
không có impressions thì dừng. Khi có tài khoản Google Ads/DataForSEO, chạy lại danh sách `target`
để lấy volume thật và thay cột ước lượng.
