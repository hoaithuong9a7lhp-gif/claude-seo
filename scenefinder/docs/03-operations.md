# Tài liệu vận hành (SOP)

## 1. Quy trình cho mỗi video Facebook

| # | Bước | Làm ở đâu | Điều kiện qua bước |
|---|---|---|---|
| 1 | Nhận diện phim | — | Có tên + năm |
| 2 | Xác minh tên phim | Nguồn metadata có license | Khớp tên, năm, đạo diễn |
| 3 | Kiểm tra quyền khai thác nội dung | Bảng `content_rights` | Có `rights_basis` rõ; `monetization_cleared` đánh giá riêng |
| 4 | Tìm landing page | `/admin/movies` | Phim đã `published`? |
| 5 | Nếu chưa có → tạo bản nháp | Thêm vào `scripts/seed-data.mjs` hoặc INSERT, `status='draft'` | — |
| 6 | Bổ sung dữ liệu + nội dung biên tập | synopsis, comedy_style, good_for, heads_up, scene | Viết gốc, không sao chép; không bịa điểm số |
| 7 | Kiểm tra streaming availability | Mở trực tiếp trang provider → `/admin/movies` → *Record verified availability* | Tự kiểm tra trong ngày, ghi tên người kiểm |
| 8 | Gắn affiliate link | `/admin/affiliate` | URL `https://www.amazon.com/…` trực tiếp, không tag; bật `active` sau khi tự mở kiểm tra |
| 9 | Duyệt thủ công | `/admin/movies` → status `published`; `/admin/facebook` → video `approved` | Người duyệt ≠ người soạn (khi có nhân sự) |
| 10 | Xuất URL cho Auto Click Web | `/admin/facebook` → *Export approved URLs (CSV)* | Chỉ video approved + phim published được xuất |
| 11 | Theo dõi | `/admin`, `/admin/facebook` | Sessions, outbound CTR theo page/video |

Quy ước mã: `utm_campaign` = mã page (`page001`), `utm_content` = mã video (`video001`), `utm_source=facebook`, `utm_medium=organic_social`. **Một phim = một URL canonical**; nhiều page/video chỉ khác UTM.

**Tích hợp Auto Click Web:** hiện là file CSV (cột `page_code, video_code, fb_video_id, movie, content_category, target_country, campaign_id, publish_date, landing_url`). Tôi không có mã nguồn/đặc tả Auto Click Web nên chưa viết kết nối API trực tiếp — đây là việc của Phase 3.

## 2. Nguồn dữ liệu — quyết định cần bạn đưa ra

- **TMDB**: license miễn phí *không cho dùng thương mại*; cần thoả thuận thương mại (sales@themoviedb.org, giá không công bố). Bắt buộc logo TMDB + câu attribution; watch-providers phải ghi "JustWatch".
- **OMDb / IMDb datasets**: không dùng được cho mục đích thương mại.
- **Watchmode**: bản thương mại có deep link từ khoảng 349 USD/tháng (cần kiểm tra lại trước khi mua).
- **Cho tới khi có license**: metadata do người biên tập đối chiếu thủ công, availability xác minh tay, poster là thẻ tiêu đề. Với 40–100 phim, cách này khả thi; trên mức đó cần license.

Khi một phim đã đối chiếu xong: `UPDATE movies SET is_demo = 0, data_source = 'manual:<tên>:<ngày>' WHERE slug = '…'`.

## 3. Checklist trước khi bật affiliate link

- [ ] Tài khoản Associates đã khai báo **domain** và **URL chính xác của từng Facebook Page** có đặt link.
- [ ] Mỗi page có Tracking ID riêng trong Associates Central **và** trong `/admin/affiliate` (giới hạn ~100 ID/tài khoản — cần xác minh).
- [ ] Hiểu rõ: tài khoản mới cần **3 đơn hàng đủ điều kiện trong 180 ngày**, nếu không sẽ bị đóng.
- [ ] Không tự click, không nhờ người quen mua, không dùng Auto Click Web hay bất kỳ tự động hoá nào để tạo click/đơn hàng. *Auto Click Web chỉ được dùng để đăng bài/gắn URL, không được tạo traffic giả tới link Amazon.*
- [ ] Không đặt link Amazon trong email, file PDF, tin nhắn riêng.
- [ ] Không hiển thị giá Amazon (cần Creators API và điều kiện doanh số).
- [ ] Câu "As an Amazon Associate I earn from qualifying purchases." hiện ở footer, khối Where to watch và trang Affiliate Disclosure (site đã làm sẵn).
- [ ] Người dùng ngoài Mỹ: link `amazon.com` không tạo hoa hồng ở marketplace khác → cân nhắc OneLink ở Phase 4.
- [ ] Thuế: nộp W-8BEN; khấu trừ có thể tới 30% — **xác nhận với chuyên gia thuế**, tôi không xác minh được tình trạng hiệp định cho trường hợp của bạn.

### Thực tế về hoa hồng (đọc từ bảng phí Amazon, 14/12/2026 — kiểm tra lại định kỳ)

Digital Videos 5%; DVD & Blu-ray 2,5%; bounty Prime $12, Prime Video free trial $2; có bounty cho lượt stream nhưng điều kiện chi tiết không công bố. **Không lập kế hoạch doanh thu dựa trên giả định mỗi click hay mỗi lượt xem đều sinh tiền.**

## 4. Rủi ro lớn nhất cần biết

1. **Bản quyền clip trên 35 page**: Amazon coi site/page vi phạm sở hữu trí tuệ là không phù hợp → có thể mất tài khoản Associates. Meta (quy định originality 2026) giảm phân phối và tắt kiếm tiền với clip đăng lại. SceneFinder (website) sạch về bản quyền, nhưng *nguồn traffic* thì chưa chắc. Cần lộ trình chuyển sang nội dung có giá trị gốc (bình luận, giải thích, biên tập đáng kể) hoặc nội dung có license.
2. **Meta giới hạn link**: báo cáo cho thấy page không trả phí bị giới hạn số bài có link/tháng; link trong comment từng được miễn nhưng trạng thái hiện tại chưa xác minh. → Test A/B vị trí link (caption / comment / bio) trên 3–5 page và đọc `Sessions` theo `utm_content`.
3. **Phụ thuộc một nền tảng**: SEO là lối thoát dài hạn; hiện 40 trang phim là quá ít để có traffic organic đáng kể.

## 5. Nhập doanh thu (`/admin/revenue`)

| Stage | Nhập khi nào | Nguồn |
|---|---|---|
| `estimated` | Số trên dashboard chưa chốt | Meta Professional Dashboard, Amazon "Earnings" tháng hiện tại |
| `confirmed` | Nền tảng đã chốt kỳ | Báo cáo tháng đã đóng của Meta/Amazon |
| `paid` | Tiền về tài khoản | Sao kê ngân hàng |

Ba cột không bao giờ được cộng với nhau. P&L, quỹ thuế 30% và North Star chỉ dùng `confirmed`. Dòng Facebook `confirmed` nên kèm `facebook_views` để tính *Net / 1k FB views*. Nhập chi phí (hosting, license dữ liệu, nhân sự, công cụ) ở form bên cạnh.

Báo cáo đơn hàng Amazon theo Tracking ID: bảng `conversion_events` đã sẵn sàng; công cụ import CSV chưa viết (Phase 2).

## 6. A/B test (`/admin/experiments`)

- Đang chạy: `cta_text` ("Check availability on Prime Video" vs "Search Prime Video for this movie"). Nháp: `sticky_cta`.
- Chỉ chạy 1–2 test cùng lúc; cần ≥ 100 phiên/biến thể mới hiện kiểm định, thực tế nên chờ vài trăm lượt click.
- CTR là chỉ báo sớm; kết luận bằng *confirmed earnings per visitor*.
- Thêm test mới: INSERT vào `experiments` + đọc `Astro.locals.variants.<key>` trong component. Biến thể không được khẳng định điều chưa xác minh ("Watch on Prime Video" chỉ dùng khi có dòng availability verified).

## 7. Lịch bảo trì

| Tần suất | Việc |
|---|---|
| Hằng tuần | Xem `/admin`: page/video nào có CTR tốt; xác minh lại availability sắp quá 30 ngày |
| Hằng tháng | Nhập doanh thu confirmed/paid + chi phí; mở thử toàn bộ affiliate link `active`; đọc lại bảng phí Amazon |
| Hằng quý | Rà chính sách Meta/Amazon/TMDB; rà trang pháp lý; xoá `traffic_events` cũ hơn 13 tháng nếu muốn |

## 8. Roadmap & tiêu chí chuyển phase

| Phase | Việc | Tiêu chí qua phase |
|---|---|---|
| 1 Validate traffic | Deploy, gắn link 3–5 page, đo | Biết được: tỷ lệ view → session, engaged rate, outbound CTR |
| 2 Validate revenue | Bật tag, import báo cáo Amazon, so sánh direct link vs website | Có đơn hàng đủ điều kiện; tính được Net / 1k FB views |
| 3 Automation | API với Auto Click Web, sinh bản nháp, hàng đợi duyệt | Thời gian đưa 1 video lên < 10 phút công người |
| 4 Scale | License dữ liệu, TV/episode, SEO, display ads, OneLink | Organic ≥ một phần đáng kể traffic |
| 5 Independent ops | Phân quyền (bảng `users.role` đã có), SOP, báo cáo tự động | Vận hành không cần founder hằng ngày |

Mục tiêu 6.000–10.000 USD/tháng là KPI kinh doanh. Dashboard chưa có dữ liệu thật nào để đánh giá khả năng đạt — Phase 1–2 tồn tại chính là để trả lời câu đó.
