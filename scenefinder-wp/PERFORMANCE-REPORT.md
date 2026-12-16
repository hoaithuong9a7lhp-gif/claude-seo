# PERFORMANCE-REPORT — SceneFinder (plugin 1.8.0, theme 1.2.0)

Ngày đo: 2026-12-16.

## Cách đo (đọc trước khi tin con số)

- Đo trong phòng thí nghiệm bằng Chromium (Playwright): màn hình 390×844, CPU làm chậm 4 lần, lấy trung vị của 3 lần tải.
- Máy chủ là **WordPress cục bộ** (PHP built-in server, SQLite, không nén gzip, không cache, không CDN), cùng máy với trình duyệt,
  nên **không có độ trễ mạng**. TTFB và LCP ở đây thấp hơn nhiều so với hosting thật; dung lượng thì lớn hơn thật vì chưa nén.
- Đây **không phải** điểm Lighthouse và **không phải** Core Web Vitals thực tế (field data). Chưa có số liệu nào trên hosting thật.
- INP không đo được bằng cách này (cần người dùng thật); chỉ có tổng thời gian chặn luồng chính (TBT).

## Mục tiêu (chưa được xác nhận trên hosting thật)

| Chỉ số | Mục tiêu |
|---|---|
| LCP | ≤ 2,5 s |
| CLS | ≤ 0,1 |
| INP | ≤ 200 ms |

## Số đo thực tế — sau (1.8.0)

| Trang | TTFB ms | LCP ms | CLS | TBT ms | HTML KB | CSS KB | JS KB | Ảnh KB | Số request | Số phần tử DOM |
|---|---|---|---|---|---|---|---|---|---|---|
| Trang chủ | 69 | 556 | 0 | 47 | 192 | 238 | 330 | **586** | 56 | 1.495 |
| Phim (White Chicks) | 75 | 340 | 0 | 0 | 65 | 175 | 19 | **94** | 12 | 570 |
| Phim bulk (Pacific Rim) | 74 | 320 | 0 | 0 | 47 | 175 | 19 | **136** | 14 | 354 |
| Kết quả tìm kiếm | 63 | 472 | 0 | 40 | 59 | 237 | 330 | **131** | 31 | 421 |
| Movies A–Z | 97 | 568 | 0 | 0 | 123 | 175 | 19 | 253 | 23 | 1.198 |

## Số đo thực tế — trước (1.7.1), cùng cách đo

| Trang | TTFB ms | LCP ms | CLS | TBT ms | HTML KB | CSS KB | JS KB | Ảnh KB | Số request | Số phần tử DOM |
|---|---|---|---|---|---|---|---|---|---|---|
| Trang chủ | 73 | 620 | 0 | 0 | 168 | 235 | 324 | 2.013 | 56 | 1.471 |
| Phim (White Chicks) | 66 | 304 | 0 | 0 | 59 | 172 | 14 | 473 | 15 | 518 |
| Phim bulk (Pacific Rim) | 67 | 276 | 0 | 0 | 44 | 172 | 14 | 360 | 14 | 326 |
| Kết quả tìm kiếm | 58 | 468 | 0 | 0 | 56 | 234 | 324 | 401 | 31 | 414 |
| Movies A–Z | 85 | 516 | 0 | 0 | 123 | 172 | 14 | 253 | 23 | 1.198 |

## Đọc kết quả

- **Dung lượng ảnh giảm rõ**: trang chủ 2.013 → 586 KB, trang phim 473 → 94 KB, kết quả tìm kiếm 401 → 131 KB.
  Nguyên nhân: thêm 40 bìa cỡ nhỏ (300×450, tổng 699 KB trong plugin) và `srcset` để điện thoại và thẻ nhỏ không tải bìa 600×900.
- LCP, TTFB, TBT giữa hai bản chênh nhau vài chục ms — nằm trong sai số của phép đo cục bộ, **không kết luận được nhanh hơn hay chậm hơn**.
- CLS = 0 ở cả hai bản (ảnh có kích thước cố định, phần chèn bằng JS nằm dưới màn hình đầu).
- JS của plugin tăng 14 → 19 KB (chưa nén) do thêm gợi ý tìm kiếm, phim vừa xem và xử lý link cảnh.
- 330 KB JS và ~60 KB CSS thêm trên trang chủ / trang tìm kiếm là của **Elementor**, không phải của SceneFinder. Trang phim không tải Elementor.

## Tìm kiếm ở quy mô lớn

| Phép đo | Kết quả |
|---|---|
| Số phim trong chỉ mục | 21.886 |
| Số dòng trong bảng `sf_idx` | 309.063 |
| Thời gian dựng chỉ mục (SQLite, một tiến trình) | 54 giây |
| Thời gian một truy vấn (13 câu thử, gồm cả sửa lỗi gõ) | 7–22 ms |
| Dữ liệu phim tải xuống trình duyệt để tìm kiếm | 0 (mỗi gợi ý là một câu JSON nhỏ, cache 5 phút) |

Chỉ mục đọc theo khoá `(term, post_id)` nên thời gian truy vấn phụ thuộc số phim chứa từ đó, không phụ thuộc tổng số phim.
**Chưa thử với 100.000 phim** — con số trên chỉ đúng cho 21.886 phim trên SQLite; MySQL thật có thể khác.
Phần tìm theo mô tả cảnh vẫn quét trong bộ nhớ các phim có ghi chú cảnh (hiện 40); nếu số này lên hàng nghìn thì cần chuyển sang chỉ mục tương tự.

Bảng Content health (toàn bộ phép đếm trên 21.886 phim): 480 ms, sau đó cache 10 phút.

## Việc cần làm trên hosting thật (chưa làm)

1. Bật nén (gzip/brotli) và cache trang — các con số KB ở trên sẽ giảm, TTFB sẽ khác.
2. Chạy PageSpeed Insights trên domain thật cho 4 loại trang, ghi lại LCP/CLS/INP.
3. Sau 28 ngày có traffic: đọc Core Web Vitals trong Search Console (đây mới là số Google dùng).
4. Nếu LCP trang chủ trên di động > 2,5 s: bỏ Elementor khỏi trang chủ (dùng template PHP của theme) là bước giảm tải lớn nhất còn lại.
