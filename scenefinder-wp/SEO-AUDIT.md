# SEO-AUDIT — SceneFinder (plugin 1.8.0, theme 1.2.0)

Ngày kiểm tra: 2026-12-16. Môi trường: WordPress 7.2 chạy cục bộ (PHP built-in server + SQLite), 21.886 phim.
**Chưa kiểm tra trên hosting thật, chưa có dữ liệu Google Search Console.** Mọi con số dưới đây đo trực tiếp trên bản cục bộ;
không có điểm SEO nào do công cụ bên ngoài chấm.

## 1. Kết quả theo từng loại trang (đo bằng script, sau khi sửa)

| Trang | Title (ký tự) | Meta description | Robots | H1 | Structured data |
|---|---|---|---|---|---|
| Trang chủ | 42 | 147 | index | 1 | WebSite (+SearchAction) |
| Phim có ghi chú cảnh (White Chicks) | 60 | 147 | index | 1 | Movie, BreadcrumbList |
| Phim bulk (Pacific Rim) | 57 | 155 | **noindex, follow** | 1 | Movie, BreadcrumbList |
| Kết quả tìm kiếm `?q=` | 46 | 155 | **noindex, follow** (canonical về /find/) | 1 | không |
| /find/ | 48 | 155 | index | 1 | WebApplication, BreadcrumbList |
| Collection | 51 | 156 | index | 1 | BreadcrumbList, ItemList |
| Danh sách collection | 48 | 133 | index | 1 | không |
| Guide | 91 | 137 | index | 1 | Article, BreadcrumbList, ItemList |
| Danh sách guide | 51 | 127 | index | 1 | không |
| Movies A–Z | 47 | 157 | index | 1 | không |
| Movies A–Z trang 2+ | 56 | — | **noindex, follow** | 1 | không |

Ảnh thiếu `alt`: 0 trên cả 11 trang. JSON-LD lỗi cú pháp: 0.

## 2. Đã sửa trong bản này

| Vấn đề | Trước | Sau |
|---|---|---|
| 3 trang danh sách (Movies, Collections, Guides) không có meta description | 0 ký tự | 127–157 ký tự, số liệu đếm từ database |
| Title trang danh sách chỉ là "Movies – SceneFinder" | 26 ký tự, không có từ khoá | "All Movies A–Z: Cast, Scenes and Where to Watch" |
| Title dài bị nối thêm tên site (White Chicks: 74 ký tự) | vượt 60 | 60 ký tự; tên site tự bỏ khi tổng > 60 |
| Trang /find/ ghi "310 scenes from **21886** comedies" | sai sự thật (chỉ 40 phim có ghi chú cảnh) | "310 scenes from 40 comedies" |
| Nhãn "Strong match" quá dễ dãi | Miss Congeniality được gắn "Strong" cho câu tả White Chicks | chỉ White Chicks "Strong", còn lại "Possible" |
| Không có cách đưa từng trang bulk vào index có kiểm soát | chỉ có công tắc bật tất cả | cổng duyệt từng trang (mục 4) |

## 3. Trạng thái index (đếm từ database cục bộ)

| | Số trang |
|---|---|
| Phim được index | 40 |
| Phim noindex (bulk chưa duyệt) | 21.846 |
| Sitemap phim | 40 URL (thử duyệt 1 trang bulk → 41 URL; bỏ duyệt → 40) |
| Trùng tên **và** trùng năm | 0 |
| Tên trùng nhau khác năm (bản làm lại, bình thường) | 882 nhóm |
| Mô tả trùng nhau | 0 |
| Liên kết nội bộ trỏ tới phim không tồn tại | 0 |

## 4. Cổng duyệt index cho trang bulk

- Mặc định: trang bulk = `noindex, follow`, không nằm trong sitemap.
- Biên tập viên tick **Reviewed** (từng trang hoặc hàng loạt trong danh sách Movies) → trang được index và vào sitemap.
- Chỉ tick được khi trang có synopsis tự viết ≥ 200 ký tự + có diễn viên + có năm. Hiện **0 / 21.846** trang bulk đạt điều kiện,
  vì synopsis bulk là một câu sinh từ Wikidata (dài trung bình ~115 ký tự). Đây là chủ ý: không index hàng loạt trang mỏng.
- Ngưỡng 200 ký tự đổi được bằng filter `sf_review_min_chars`.
- Công tắc cũ "Index all bulk pages" trong Settings vẫn còn (bỏ qua cổng duyệt); bảng Content health cảnh báo khi nó đang bật.

## 5. SEO theo cảnh (scene)

- Không tạo URL riêng cho từng cảnh. 310 cảnh nằm trong 40 trang phim, mỗi cảnh có anchor `#ten-canh`; canonical luôn là trang phim.
  Lý do: mỗi ghi chú cảnh hiện dài 3 đoạn ngắn — chưa đủ nội dung riêng để đứng thành trang, tách ra sẽ thành trang mỏng và tự cạnh tranh từ khoá với trang phim.
- Khi một cảnh có nội dung riêng đáng kể (bối cảnh, lời thoại được phép trích, nhạc, địa điểm quay — đều cần nguồn) thì mới nên cân nhắc trang riêng. Đây là việc biên tập, chưa làm.
- Mục "Quick answers" trên trang phim trả lời câu hỏi dạng "What movie is the … scene from?" bằng chính nội dung trên trang. Không gắn FAQPage schema.

## 6. Việc còn lại (chưa làm hoặc cần bạn)

1. Title guide quá dài (ví dụ 91 ký tự) — cần biên tập viên rút gọn từng bài; tôi không tự viết lại hàng loạt.
2. Synopsis của 38/40 phim chính dưới 200 ký tự — nên viết dài hơn (xem CONTENT-AUDIT.md).
3. Chưa có trang hub cho diễn viên / đạo diễn / thể loại. Chỉ nên làm khi có nội dung riêng cho từng hub; chưa quyết.
4. Chưa có dữ liệu thực: cần gắn Search Console + GA4 sau khi lên domain thật để biết trang nào có hiển thị.
5. "Latest SEO improvements from Codex": trong repo **không có** bản mã nào từ Codex (chỉ có nhánh này), nên không có gì để gộp. Nếu bạn có file đó, gửi lên tôi sẽ so và gộp.
6. Core Web Vitals thực tế (field data) chưa có — xem PERFORMANCE-REPORT.md cho số đo trong phòng thí nghiệm.
