# CONTENT-AUDIT — SceneFinder (plugin 1.8.0)

Ngày kiểm: 2026-12-16. Số liệu đếm từ database của bản cục bộ (21.886 phim) bằng đúng các câu truy vấn của trang
**SceneFinder › Content health**. Site thật của bạn (khoảng 20.007 phim) sẽ ra số khác — mở trang đó để xem số của site.

## 1. Hiện có gì

| Loại | Số lượng |
|---|---|
| Phim đã xuất bản | 21.886 |
| — có ghi chú cảnh (nội dung biên tập) | 40 |
| — trang bulk từ Wikidata | 21.846 |
| Cảnh được giải thích | 310 |
| Collection | 43 |
| Guide | 18 |
| Bản nháp / chờ duyệt | 0 |

## 2. Thiếu hoặc yếu

| Vấn đề | Số trang | Ghi chú |
|---|---|---|
| Không có synopsis | 0 | |
| Synopsis dưới 200 ký tự | 21.884 | gồm cả 38/40 phim chính |
| Không có diễn viên | 1.804 | nguồn Wikidata không có |
| Không có đạo diễn | 183 | |
| Không có thời lượng | 1.488 | |
| Không có thể loại | 164 | |
| Không có năm | 0 | |
| Trùng tên và năm | 0 | |
| Mô tả trùng nhau | 0 | |
| Liên kết nội bộ hỏng | 0 | |

## 3. Hình ảnh

| Nguồn ảnh bìa | Số phim |
|---|---|
| Media Library (ảnh bạn tải lên) | 0 |
| Bìa minh hoạ đóng gói trong plugin | 40 |
| Minh hoạ theo thể loại (16 mẫu) | 21.846 |

Không trang nào trống ảnh. Nhưng 21.846 phim dùng chung 16 minh hoạ thể loại — đây là ảnh thay thế, không phải poster phim.
Poster thật cần giấy phép: TMDB yêu cầu thoả thuận thương mại với site có doanh thu; tôi **không** gọi TMDB và không tự lấy ảnh ở đâu cả.
Mã đã có sẵn 2 filter (`sf_poster_url`, `sf_backdrop_url`) để nối nhà cung cấp khi bạn có giấy phép và API key.

## 4. Nội dung cần người kiểm chứng — quan trọng nhất

**58 mục đang gắn cờ "demo text – verify"**: toàn bộ 40 phim chính (kèm 310 ghi chú cảnh) và 18 guide.

- Phần này do AI soạn làm dữ liệu mẫu. **Chưa có ai đối chiếu với phim thật.** Tôi không khẳng định chúng đã được kiểm chứng.
- Rủi ro cụ thể: tên nhân vật, thứ tự sự kiện trong cảnh, tên bài hát, chi tiết "ai nói gì" có thể sai.
- Cách xử lý: Movies → lọc "Demo text – verify" → xem phim/đối chiếu nguồn → sửa → bỏ tick "demo". Ưu tiên các phim bạn đang đẩy traffic Facebook vào.
- Tôi **không viết lại hàng loạt** 310 cảnh trong lần này: viết lại mà không có nguồn để đối chiếu chỉ thay chữ chứ không tăng độ đúng.

Dữ kiện bulk (năm, đạo diễn, diễn viên, thời lượng) lấy từ Wikidata, một cơ sở dữ liệu mở do cộng đồng sửa — nhìn chung tin được nhưng có sai sót;
ví dụ khi tìm "guillermo del toro" chỉ mục trả về vài phim ghi ông trong mục diễn viên (vai khách mời), không phải đạo diễn.

## 5. Dữ liệu "Where to watch"

| | Số phim |
|---|---|
| Có dòng availability đã kiểm tra | 0 |
| Có link đối tác riêng | 0 |

Vì chưa có dòng nào được kiểm tra, mọi trang đều hiển thị **link tìm kiếm** trên Prime Video kèm câu "chưa kiểm tra, không đoán".
Site không khẳng định phim nào đang có trên nền tảng nào. Muốn hiện "On Prime Video" thì phải nhập dòng availability có ngày kiểm tra (thủ công hoặc qua API có giấy phép, ví dụ JustWatch/Watchmode — cần hợp đồng và key).

## 6. Khoảng trống nội dung so với mục tiêu

1. **Chỉ 40 / 21.886 phim có nội dung riêng.** Mọi traffic tự nhiên hiện chỉ có thể đến từ 40 trang phim + 43 collection + 18 guide.
2. Tất cả 40 phim chính là phim hài. Kho bulk có đủ thể loại nhưng đang noindex.
3. Thứ tự nên viết tiếp: dùng mục "What people searched for and did not find" trong Content health (hiện mới có 1 lượt, từ lúc thử nghiệm) và số liệu clip Facebook của bạn — viết những phim người ta thực sự tìm.
4. Mỗi phim bulk muốn được index cần: synopsis tự viết ≥ 200 ký tự + ít nhất vài ghi chú cảnh. Thêm ghi chú cảnh là trang tự chuyển thành trang đầy đủ.

## 7. Không làm (có chủ ý)

- Không sinh hàng nghìn bài AI cho trang bulk.
- Không tạo trang riêng cho từng cảnh.
- Không thêm điểm đánh giá, review, giá, hay câu "đang chiếu trên …".
