# TEST-REPORT — SceneFinder (plugin 1.8.0, theme 1.2.0)

Ngày: 2026-12-16. Mọi kết quả dưới đây là từ lần chạy thật trên **bản cục bộ**: WordPress 7.2, PHP built-in server, SQLite,
Elementor, 21.886 phim, trình duyệt Chromium (Playwright). **Chưa thử trên hosting thật, chưa thử MySQL/MariaDB,
chưa thử Safari/Firefox, chưa thử trên điện thoại thật.** Không triển khai lên production.

## 1. Hiển thị theo kích thước màn hình

9 trang × 6 bề ngang (375, 390, 768, 1024, 1440, 1920 px) = 54 lượt tải.
Trang: chủ, phim (White Chicks), link thẳng vào cảnh, kết quả tìm kiếm, danh sách collection, danh sách guide, một guide, Movies A–Z, phim bulk (Pacific Rim).

| Kiểm tra | Kết quả |
|---|---|
| HTTP 200 | 54 / 54 |
| Lỗi JavaScript / lỗi console | 0 |
| Request lỗi (4xx/5xx) | 0 |
| Tràn ngang (cuộn ngang ngoài ý muốn) | 0 |
| Ảnh hỏng | 0 |

Ảnh chụp thật: `screenshots/1.8.0/` (desktop 1440 và mobile 390 cho từng trang, 3 màn hình quản trị, 6 ảnh so sánh trước/sau `compare-*.jpg`).
Ảnh chụp bật tuỳ chọn "tắt animation" của Playwright để lớp phủ khi rê chuột không bị dính vào ảnh; không chỉnh sửa gì khác.

## 2. Chức năng mới (chạy trong trình duyệt, màn hình 390 px)

| Kiểm tra | Kết quả |
|---|---|
| Link `/movies/white-chicks-2004/#latrell-sings-a-thousand-miles` | cảnh được viền nổi bật, có dòng "The scene you were looking for · White Chicks (2004)", tiêu đề phim vẫn hiển thị, canonical = trang phim |
| Mục Quick answers | 7 câu hỏi trên White Chicks, 5 trên phim bulk; không có FAQPage trong JSON-LD |
| Recently viewed | xem White Chicks rồi Pacific Rim → trang Pacific Rim hiện "White Chicks"; trang chủ hiện "Pacific Rim, White Chicks" |
| Gợi ý khi gõ "pacfic ri" | hiện "Pacific Rim (2013)", "Pacific Rim: Uprising (2018)"; mũi tên xuống + Enter mở đúng trang phim |
| Tìm không ra ("zzqqxx nothing here") | thông báo "No confident match", nêu đúng 40 phim có ghi chú cảnh / 21.886 tên phim; câu tìm xuất hiện trong Content health với số lần = 1 |
| Tìm sai chính tả "two fbi agnets disgised as women" | ghi chú "Spelling adjusted", White Chicks = Strong match, 5 phim còn lại = Possible match, mỗi kết quả có dòng lý do |
| Tìm "tom hanks" | Forrest Gump, Saving Private Ryan, Cast Away… kèm "Matched: with Tom Hanks" (không bị sửa thành từ khác) |
| Trang kết quả tìm kiếm | `noindex, follow` |
| Phim bulk | `noindex, follow`, hero dùng minh hoạ thể loại |

13 câu tìm thử bằng dòng lệnh: 7–22 ms mỗi câu. Lỗi tôi gặp và đã sửa trong lúc thử: "tom hanks" bị sửa thành "hands"; năm "2008" bị sửa thành "200";
lỗi đảo chữ "agnets" không được nhận; gợi ý không hiện khi từ cuối mới gõ 2 chữ; một cảnh báo PHP khi từ vựng có số.

## 3. Cổng duyệt index

| Bước | Kết quả |
|---|---|
| Pacific Rim (bulk, synopsis gốc) | chưa đủ điều kiện duyệt; `noindex, follow`; sitemap phim 40 URL |
| Đổi synopsis thành > 200 ký tự + đánh dấu Reviewed | đủ điều kiện; robots chuyển sang index; sitemap 41 URL, có Pacific Rim; trang vẫn mang cờ bulk |
| Bỏ Reviewed, trả synopsis cũ | quay lại `noindex, follow` |

Bấm thử trong trình duyệt (tài khoản admin):

| Kiểm tra | Kết quả |
|---|---|
| Danh sách Movies, lọc "Bulk: not reviewed" | có cột Scenes / Cover / Search engines; dòng đầu ghi "noindex" |
| Chọn 1 phim bulk → "Mark reviewed (allow indexing)" | thông báo "0 movie pages updated. 1 skipped: a page needs its own synopsis of at least 200 characters, a cast list and a year…" |
| Màn hình sửa phim bulk | có ô Backdrop image; ô tick Reviewed bị khoá vì chưa đủ điều kiện |
| Nút "Rebuild search index" | "21886 movies indexed - done." sau 59 giây, 0 lỗi JavaScript |

Chưa thử: tải ảnh backdrop thật lên rồi xem ngoài trang (bản cục bộ không có ảnh nào được cấp phép để thử).

## 4. Bảo mật của phần mới

| Kiểm tra | Kết quả |
|---|---|
| `/wp-json/sf/v1/suggest?q=<script>…' OR 1=1--` | trả JSON rỗng, thẻ script bị loại; truy vấn dùng `$wpdb->prepare` |
| Chuỗi `q` dài 5.000 ký tự | HTTP 200, bị cắt còn 60 ký tự |
| Gọi dựng chỉ mục (admin-ajax `sf_idx`) khi chưa đăng nhập | HTTP 400 (WordPress từ chối) |
| Mở trang Content health khi chưa đăng nhập | chuyển về trang đăng nhập (302) |
| Cảnh báo / lỗi PHP sau khi sửa | 0 dòng mới trong log |

Chưa thử: tài khoản quyền thấp (Subscriber/Author) với các màn hình mới. Mã có kiểm tra `current_user_can` + nonce ở cả ba chỗ ghi dữ liệu
(dựng chỉ mục, thao tác hàng loạt, lưu ô Backdrop/Reviewed). Các kiểm tra bảo mật của bản 1.6.1 không chạy lại trong lần này.

## 5. Hiệu năng

Xem `PERFORMANCE-REPORT.md` (đo cục bộ, trước và sau).

## 6. Chưa kiểm tra / hạn chế đã biết

- Hosting thật, MySQL/MariaDB, cache, CDN, HTTPS.
- Safari, Firefox, điện thoại thật, trình đọc màn hình (mới kiểm tra thuộc tính ARIA của ô gợi ý bằng mã, chưa dùng trình đọc màn hình).
- Giao diện sáng (light theme) với các thành phần mới — chưa chụp.
- Dựng chỉ mục tự động qua WP-Cron — mới thử bằng dòng lệnh và bằng nút "Rebuild search index" (cùng hàm `sf_idx_step`).
- Cài đè zip 1.8.0 lên một site đang chạy 1.7.1 qua màn hình Upload của WordPress — bản cục bộ dùng thẳng thư mục mã nguồn, không qua bước upload.
- 100.000 phim — mới thử 21.886.
- Trang `/trending/` không có trên bản cục bộ lúc chụp (trang thử đã bị xoá sau lần kiểm tra 1.7.0) nên không nằm trong 54 lượt tải; mã Trending không đổi trong bản này.
