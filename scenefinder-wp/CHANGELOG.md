# SceneFinder — Nhật ký thay đổi

## Plugin 1.8.0 · Theme 1.2.0 (2026-12-16)

Nâng cấp trên mã nguồn sẵn có (plugin 1.7.1, theme 1.1.0). Không đổi URL, không đổi cấu trúc dữ liệu cũ,
không xoá gì trong database. Chỉ thêm 1 bảng mới (`{prefix}sf_idx`) và 2 trường meta mới
(`_sf_backdrop_id`, `_sf_reviewed`).

### Giao diện và hình ảnh
- Bề ngang nội dung tăng từ 64rem lên 80rem (1024px → 1280px); trang bài viết dài vẫn giữ cột hẹp 48rem cho dễ đọc.
- Trang phim có **ảnh nền (backdrop)** phía sau tiêu đề, phủ lớp tối để chữ luôn đọc được.
- Thẻ "Scenes people keep asking about" trên trang chủ đổi từ ô màu trơn sang **thẻ có ảnh** + 1 dòng mô tả cảnh + "Read the scene →".
- Hệ ảnh mới (`includes/images.php`): poster / backdrop / ảnh cảnh, luôn có ảnh dự phòng theo thứ tự
  Media Library → ảnh đóng gói sẵn → minh hoạ theo thể loại. Không trang nào bị trống ảnh.
- Ô chọn **Backdrop image** trong màn hình sửa phim (lấy từ Media Library).
- Poster nằm trong Media Library được xuất bằng `srcset`/`sizes` của WordPress (ảnh nhỏ cho điện thoại).
- Hai filter `sf_poster_url`, `sf_backdrop_url` để gắn nhà cung cấp ảnh bên ngoài khi đã có giấy phép. Mặc định không gọi dịch vụ nào.

### Trang phim
- Mục **Quick answers** (hỏi–đáp): chỉ dùng dữ kiện đã có trên trang (diễn viên, đạo diễn, thời lượng, phân loại, ghi chú cảnh).
  Câu "Where can I watch" không khẳng định nền tảng nào. Không gắn schema FAQPage.
- Mỗi cảnh có nút "Where to watch {phim} ↓" dẫn xuống khối Where to watch trên cùng trang.
- Hàng **Recently viewed** (phim vừa xem) trên trang phim và trang chủ. Lưu trong trình duyệt của khách, không gửi về máy chủ.

### Khách từ Facebook vào thẳng một cảnh
- Link dạng `/movies/ten-phim/#ten-canh`: cảnh đó tự mở, được viền nổi bật, có dòng
  "The scene you were looking for · Tên phim (năm)" và dừng ngay dưới thanh menu.
- Canonical vẫn là trang phim (không tạo URL mới cho từng cảnh).

### Tìm kiếm
- **Chỉ mục tìm kiếm riêng** (`includes/search.php`, bảng `sf_idx`): tên phim, diễn viên, nhân vật, đạo diễn của toàn bộ kho phim.
  Không tải danh sách phim xuống trình duyệt. Tự dựng nền sau khi cập nhật; có nút "Rebuild search index".
- **Sửa lỗi gõ** dựa trên các từ có thật trong chỉ mục (vd. "pacfic rim" → Pacific Rim, "equalzer" → The Equalizer). Tên riêng có thật không bị "sửa".
- **Gợi ý khi đang gõ** (`GET /wp-json/sf/v1/suggest?q=`), dùng được bằng bàn phím.
- Năm trong câu tìm ("the wrestler 2008") dùng để chọn đúng bản phim.
- Nhãn "Strong match" chặt hơn: chỉ khi khớp tên phim, khớp tên cảnh, hoặc một cảnh chứa từ 3 từ trở lên và ≥60% mô tả.
  Trước đây các từ rải rác ở nhiều chỗ cũng được gắn "Strong".
- Mỗi kết quả có dòng giải thích vì sao khớp.
- Câu tìm không ra kết quả được lưu dạng "nội dung + số lần" (không gắn người dùng, thiết bị hay IP) để biên tập biết cần viết gì.

### SEO
- **Cổng duyệt index**: trang bulk vẫn noindex. Biên tập viên tick "Reviewed" thì trang mới được index và vào sitemap.
  Chỉ tick được khi trang có synopsis tự viết ≥ 200 ký tự, có diễn viên và năm.
- `[sf_count of="movies"]` giờ đếm số phim **có ghi chú cảnh** (trước đây đếm cả kho bulk nên trang ghi "21886 comedies" — sai).
  Thêm `[sf_count of="titles"]` cho tổng số trang phim.

### Quản trị
- Trang **SceneFinder › Content health**: số phim, cảnh, collection, guide; trang được index / noindex; thiếu synopsis, diễn viên,
  đạo diễn, năm, thời lượng, thể loại; nguồn ảnh bìa; trùng tên + năm; trùng mô tả; liên kết nội bộ hỏng; cấu hình affiliate;
  click ra ngoài 30 ngày; tìm kiếm có / không có kết quả; các câu tìm không ra kết quả.
- Danh sách Movies: thêm cột Scenes / Cover / Search engines, bộ lọc theo tình trạng nội dung, thao tác hàng loạt "Mark reviewed".

### Không thay đổi
- Mã Amazon tracking, link affiliate, cấu hình Monetization, A/B test, trang Trending, công cụ Sites, lớp bảo mật 1.6.1.
- Không tự chuyển hướng, không nút Play giả, không điểm số, không giá, không khẳng định nền tảng chiếu khi chưa kiểm tra.

## Các bản trước
Xem `README.md`: 1.7.1 (bìa theo thể loại), 1.7.0 (Trending), 1.6.1 (bảo mật), 1.6.0 (Sites), 1.4.0 (lớp chuyển đổi), 1.3.0 (công cụ link affiliate).
