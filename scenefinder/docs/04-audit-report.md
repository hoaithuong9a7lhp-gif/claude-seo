# Báo cáo kiểm thử & audit (14/12/2026)

Tất cả chạy trên **bản build production** (`astro build` + `astro preview`, runtime workerd) tại localhost. Chưa có số liệu trên mạng thật hay thiết bị thật.

## 1. Kết quả tổng

| Bộ test | Lệnh | Kết quả |
|---|---|---|
| Unit (logic thuần) | `npm test` | 7/7 đạt |
| End-to-end | `node tests/e2e.mjs` | 46/46 đạt |
| Performance + accessibility | `node tests/audit.mjs` | Đạt ngân sách, 0 vi phạm axe |

## 2. Responsive

- iPhone 14 với user-agent Facebook in-app browser (`FBAN/FBIOS`): khối Where to watch bắt đầu trong màn hình đầu, CTA chính hiện trọn không cần cuộn, tap target ≥ 44px, không tràn ngang.
- Không tràn ngang ở 320px, 768px, 1280px trên trang chủ, trang phim có tiêu đề dài, collection, search.
- Dark và light mode đều áp đúng token.
- Tắt JavaScript: trang phim vẫn đọc được đầy đủ, link provider vẫn hoạt động.

Chưa kiểm: thiết bị thật, Safari/WebKit thật (test dùng Chromium giả lập UA), Android in-app browser thật.

## 3. User flow

Đã kiểm tự động: landing từ URL có UTM → eyebrow "Found the movie…" → lưu watchlist không đăng nhập → click Prime Video → sang phim khác (tracking ID được giữ, nhãn paid link hiện) → `/watchlist` hiển thị phim đã lưu → tìm phân cảnh bằng mô tả ("big guy sings a thousand miles in the car" → White Chicks).

Scene finder với ví dụ trong brief ("Two FBI agents dress up as women and attend a party") trả White Chicks ở vị trí đầu, mức "Strong match". Giới hạn: đây là khớp từ khoá + bảng đồng nghĩa nhỏ trên 40 phim; mô tả quá khác cách viết biên tập sẽ không ra kết quả (site báo "No confident match" thay vì đoán).

## 4. Tracking

| Kiểm tra | Kết quả |
|---|---|
| Pageview ghi đúng `utm_campaign` / `utm_content`, hiện ở `/admin/facebook` (1 session, 1 outbound) | Đạt |
| Affiliate click gán đúng Tracking ID của page | Đạt |
| Link Amazon: trực tiếp `www.amazon.com`, có `tag=`, `rel="sponsored nofollow noopener"`, nhãn *(paid link)*, câu disclosure | Đạt |
| Không có tag ⇒ link thường, không hiện nhãn paid | Đạt |
| Video chưa duyệt không xuất hiện trong CSV | Đạt |
| Event API bỏ qua event lạ, bot; POST admin cross-origin bị chặn (403); admin không auth → 401 | Đạt |
| Form admin từ chối: Tracking ID sai định dạng, link rút gọn/không phải Amazon, kỳ doanh thu ngược | Đạt |
| North Star không hiện số khi chưa có dữ liệu confirmed | Đạt |

Chưa kiểm: đối chiếu click của site với báo cáo click thật của Amazon (cần tài khoản và traffic thật); hành vi `sendBeacon` trong Facebook in-app browser thật.

## 5. SEO

| Hạng mục | Kết quả |
|---|---|
| 1 thẻ H1/trang, title riêng, meta description ≤ 160 ký tự trên trang phim | Đạt |
| Canonical bỏ UTM và `?country=` | Đạt |
| noindex: search, `?country=`, actor < 3 phim, mood < 4 phim, watchlist | Đạt |
| JSON-LD parse hợp lệ: Movie + BreadcrumbList; ItemList; WebSite; Person | Đạt (chưa chạy Google Rich Results Test — cần URL công khai) |
| Sitemap: 65 URL, không chứa search/watchlist/admin | Đạt |
| robots.txt chặn /admin, /api/, /search, /watchlist | Đạt |
| Asset `/_astro/*` cache immutable 1 năm | Đạt |

Tồn tại: (1) 40 trang phim là quy mô quá nhỏ để kỳ vọng traffic organic; (2) chưa có ảnh OG riêng từng phim; (3) chưa có hreflang (chỉ một bản ngôn ngữ); (4) mô tả mood ngắn (~50 ký tự) nên bổ sung nội dung biên tập; (5) trang legal là bản mẫu.

## 6. Performance (lab)

Giả lập Pixel 7, CPU chậm 4×, mạng ~1,6 Mbps / RTT 150 ms, 5 loại trang × 2 theme:

| Chỉ số | Mục tiêu | Đo được |
|---|---|---|
| LCP | ≤ 2.500 ms | 580–644 ms |
| CLS | ≤ 0,1 | 0 |
| JavaScript | càng ít càng tốt | 5,2 KB (1 file, defer) |
| Tổng dung lượng/trang | — | ≤ 107 KB chưa nén (preview local không nén; Cloudflare sẽ nén HTML/CSS/JS), 7–8 request |
| WCAG 2.2 AA (axe-core) | 0 vi phạm | 0 (đã sửa 1 lỗi tương phản ở light mode) |

**Phải hiểu đúng các con số này:** server ở localhost nên không có độ trễ mạng thật tới edge/D1; LCP thực tế sẽ cao hơn. **INP không đo được trong lab** — cần dữ liệu người dùng thật (CrUX/Search Console sau khi có traffic). axe chỉ bắt được một phần lỗi accessibility; chưa kiểm bằng screen reader.

Rủi ro hiệu năng về sau: thêm poster thật (cần width/height cố định, lazy-load dưới màn hình đầu, AVIF/WebP) và quảng cáo display (cần giữ chỗ cố định để không gây CLS).

## 7. Hạn chế của bản MVP này

- Metadata 40 phim viết từ kiến thức chung, **chưa đối chiếu nguồn có license** (`is_demo = 1`); có thể sai chi tiết như thời lượng.
- Chưa có dòng streaming availability nào → mọi trang phim đang hiện chế độ "chưa xác minh + link tìm kiếm".
- Chưa deploy lên Cloudflare thật; chưa có kết nối API với Auto Click Web, Meta hay Amazon (nhập tay/CSV).
- Chưa làm: TV/episode pages, quiz, screenshot finder, finder bằng LLM, tài khoản người dùng, import báo cáo Amazon.
- Returning visitors qua nhiều ngày không đo được (đánh đổi của analytics không cookie).
