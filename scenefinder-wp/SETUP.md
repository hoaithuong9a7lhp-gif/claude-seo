# Cài đặt SceneFinder (WordPress) — khoảng 15 phút

Bộ file: `scenefinder-core.zip` (plugin 1.7.1), `scenefinder-theme.zip` (theme 1.1.0), `scenefinder-brand.zip` (logo, banner, thumbnail gốc SVG + PNG).

## Cần có trước
- Hosting WordPress 6.4+ và PHP 7.4+ (nên 8.1+), có https.
- Plugin Elementor (bản miễn phí) nếu muốn kéo thả. Không cài vẫn chạy được.

## Các bước
1. **Plugins › Add New › Upload**: tải `scenefinder-core.zip`, bấm Activate.
2. **Appearance › Themes › Add New › Upload**: tải `scenefinder-theme.zip`, bấm Activate. Logo, favicon và ảnh chia sẻ mặc định đã nằm sẵn trong theme và plugin, không phải tải lên.
3. **Settings › General**: Site Title đặt là `SceneFinder` (đúng tên này thì header hiện logo; tên khác thì header hiện biểu tượng + tên dạng chữ).
4. **Settings › Permalinks**: chọn *Post name*, bấm Save.
5. **SceneFinder › (trang chính) › 1. Starter content**: bấm Import. Tạo 40 phim, 310 cảnh, 43 collection, 9 guide, các trang Home / Find / Watchlist / pháp lý và menu.
6. Cùng trang đó, mục **Bulk movie catalogue**: bấm *Import movies* nếu muốn thêm 21.000 trang phim (giữ tab mở đến khi xong; các trang này mặc định không cho Google index).
7. **SceneFinder › settings › 2. Amazon Associates**: dán tracking ID khi tài khoản Associates đã được duyệt. Chưa có thì để trống.
8. **SceneFinder › Trending**: tick *On*, bấm Save. Sau đó thêm trang Trending vào menu ở Appearance › Menus.
9. **SceneFinder › Sites › This site**: xử lý các mục đỏ và vàng từ trên xuống. Nhóm Security nhắc việc cần làm về tài khoản và cập nhật.

## Sau khi cài
- Facebook: dán mã xác minh domain ở SceneFinder › settings › Facebook.
- Quảng cáo và form email: SceneFinder › Monetization › Ads & email.
- Báo cáo Amazon: SceneFinder › Monetization › Earnings (tải file CSV từ Associates Central).
- Bìa Facebook, banner và logo các kích thước khác: trong `scenefinder-brand.zip`.

## Việc plugin không làm thay được
- Mật khẩu mạnh và xác thực 2 bước cho tài khoản administrator; không dùng tên `admin`.
- Sao lưu hằng ngày ra ngoài máy chủ; cập nhật WordPress, Elementor và plugin khác.
- Nội dung 40 phim mẫu là dữ liệu demo viết từ kiến thức chung: đọc lại trước khi đẩy traffic thật.
- Nếu dùng plugin cache: cho xoá cache trang `/trending/` mỗi ngày.
