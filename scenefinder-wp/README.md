# SceneFinder cho WordPress + Elementor

Bản WordPress của SceneFinder, chỉnh sửa bằng kéo thả với Elementor (bản miễn phí là đủ).
Gồm 2 gói cài đặt trong `dist/`:

| File | Là gì |
|---|---|
| `dist/scenefinder-theme.zip` | Theme: header, footer, giao diện sáng/tối, trang phim / collection / guide |
| `dist/scenefinder-core.zip` | Plugin: dữ liệu phim, scene finder, khối "Where to watch", link Amazon, 16 widget Elementor |

Bản Astro + Cloudflare trong `../scenefinder/` vẫn giữ nguyên; đây là một bản song song, dùng chung dữ liệu.

## Giao diện

Phong cách điện ảnh: nền đen mặc định, hero lớn có tường poster mờ phía sau, các hàng phim cuộn ngang theo mood (vuốt trên điện thoại, nút mũi tên trên máy tính), trang phim có dải màu nền riêng cho từng phim. Vẫn đổi sang nền sáng được bằng nút "Switch theme".

- Không dùng tên, logo hay bố cục độc quyền của dịch vụ streaming nào, và **không có nút Play**: site không phát phim, nút chính luôn là "Where to watch".
- Không có hàng "Top 10" hay "Trending": site chưa có dữ liệu xếp hạng nên không bịa.
- Dưới mỗi poster có năm và rating của Mỹ (PG, PG-13, R).
- Các lựa chọn này là **giả thuyết thiết kế** cho khán giả Mỹ xem trên điện thoại, chưa có số liệu kiểm chứng. Nên so sánh tỉ lệ click "Where to watch" trong Click report trước và sau khi đổi.

Cập nhật từ bản trước: tải lại 2 file zip, rồi chạy Import với ô "overwrite" được tick (ghi đè bố cục trang chủ; mất chỉnh sửa tay trên các mục đã import).

## Cài đặt (khoảng 10 phút)

Cần hosting WordPress (PHP 7.4+, MySQL/MariaDB), WordPress 6.4 trở lên.

1. **Plugins → Add New → Upload**: cài và kích hoạt **Elementor** (miễn phí, từ wordpress.org).
2. **Plugins → Add New → Upload Plugin**: tải lên `scenefinder-core.zip`, kích hoạt.
3. **Appearance → Themes → Add New → Upload Theme**: tải lên `scenefinder-theme.zip`, kích hoạt.
4. Vào menu **SceneFinder** → bấm **Import starter content**. Lệnh này tạo 40 phim, 310 cảnh, 43 collection, 9 guide, trang Home / Find / Watchlist / trang pháp lý và 2 menu. Chạy lại không tạo trùng.
5. Xoá bài "Hello world!" và trang "Sample Page" mặc định của WordPress.
6. Khi tài khoản Amazon Associates được duyệt: điền **Default tracking ID** trong menu SceneFinder.

Nếu dùng WP-CLI: `wp scenefinder import` (thêm `--update` để ghi đè nội dung đã có).

## Chỉnh sửa bằng kéo thả

| Muốn sửa | Làm ở đâu |
|---|---|
| Trang chủ, trang Find | Pages → mở trang → **Edit with Elementor**. Kéo, thả, đổi thứ tự, sửa chữ, xoá khối. |
| Thêm khối SceneFinder | Trong Elementor, tìm nhóm **SceneFinder** ở bảng widget (16 widget). |
| Màu, bo góc của từng khối | Chọn widget → tab **Style**. |
| Màu chủ đạo, chế độ sáng/tối, logo, ghi chú footer | Appearance → Customize → **SceneFinder look** và **Site Identity**. |
| Menu header / footer | Appearance → Menus. |
| Bố cục của **tất cả** trang phim | Templates → mở "SceneFinder – Movie page" bằng Elementor, sắp xếp lại; rồi vào SceneFinder → **Movie page layout** chọn template đó. |
| Bố cục riêng một phim | Movies → mở phim → Edit with Elementor. |
| Nội dung phim, cảnh, diễn viên | Movies → mở phim: form "Movie facts", "Scenes" (nút Add scene), "Verified availability". |
| Collection | Collections → mỗi dòng `slug-phim | lý do`. |
| Guide | Guides → là bài viết thường, sửa bằng trình soạn thảo của WordPress hoặc Elementor. |

Không dùng Elementor vẫn chạy: mọi widget đều có shortcode tương ứng (`[sf_finder]`, `[sf_movie_grid]`, `[sf_where_to_watch]`…).

### 16 widget

Scene finder · Movie grid · Featured scenes · Scene link list · Mood list · Collection cards · Guide cards · Watchlist · Affiliate disclosure · Hero poster wall · Movie: title & poster · Movie: where to watch · Movie: scenes explained · Movie: about, worth watching, cast · Movie: similar movies · Movie: save to watchlist.

## Các nguyên tắc đã được giữ nguyên trong code

- **Không khẳng định phim đang chiếu ở đâu khi chưa kiểm tra.** Mặc định chỉ có link *tìm kiếm*, ghi rõ không phải xác nhận. Chỉ hiện "Stream / Rent / Buy" khi bạn tự nhập dòng "Verified availability" có ngày kiểm tra; quá 30 ngày thì tự ẩn.
- **Amazon:** link đi thẳng tới amazon.com, tag hiện rõ trong URL, `rel="sponsored nofollow"`, có nhãn "(paid link)" và câu disclosure. Không tự chuyển hướng, không hiện giá. Chưa nhập tracking ID thì là link thường, không gắn nhãn.
- **Mỗi page Facebook một tracking ID (tuỳ chọn):** nhập `utm_campaign=tracking-id` trong menu SceneFinder.
- **SEO:** trang kết quả tìm (`?q=`) và bộ lọc quốc gia (`?country=`) là `noindex`; JSON-LD Movie / Article / ItemList / BreadcrumbList; không có rating, không có FAQPage. Sitemap là `/wp-sitemap.xml` của WordPress.
- **Trang phim không tải file Elementor** khi dùng bố cục có sẵn (4 file CSS/JS), nên nhanh trên điện thoại. Chọn template Elementor cho trang phim thì đổi lại là trang nặng hơn.
- **Click report** (menu SceneFinder → Click report) chỉ đếm click, không phải doanh thu. Doanh thu đọc trong báo cáo Amazon Associates.

## Chưa có trong bản WordPress (so với bản Astro)

- Dashboard doanh thu (Estimated / Confirmed / Paid), quản lý 35 page Facebook và A/B test.
- Trang diễn viên và "Movie roulette".
- Click report ở đây là bộ đếm theo ngày, không có visitor hash, scroll depth hay thời gian đọc.

## Lưu ý quan trọng

- **Dữ liệu khởi tạo là demo.** Toàn bộ phim, cảnh, collection, guide do AI soạn từ trí nhớ, chưa đối chiếu nguồn có bản quyền. Cần người rà trước khi chạy traffic thật.
- **Poster:** chưa có ảnh được cấp phép nên hiện ô chữ thay thế. Chỉ đặt Featured image khi bạn có quyền dùng ảnh.
- **Trang pháp lý** là mẫu, cần điền tên pháp nhân, email liên hệ và nhờ người có chuyên môn xem lại.
- Elementor bản miễn phí không có Theme Builder; theme đã khai báo sẵn vị trí header/footer nếu sau này bạn mua Elementor Pro.

## Đã kiểm tra thế nào

Chạy trên WordPress 7.2 + Elementor 4.4.3 + PHP 8.3 (cơ sở dữ liệu SQLite, máy local):

- Cài sạch từ 2 file zip, import: 113 trang (40 phim, 43 collection, 9 guide, 8 mood, trang tĩnh) đều 200, mỗi trang 1 thẻ H1, không lỗi PHP.
- Mở trang chủ trong Elementor: 15 widget có trong bảng, kéo một widget vào canvas thành công, không lỗi JavaScript.
- Sửa phim trong admin, thêm cảnh, lưu: dữ liệu giữ nguyên và hiện ngoài trang.
- Trên trình duyệt mobile: tag theo `utm_campaign`, watchlist, link thẳng tới cảnh, tìm kiếm từ trang chủ.
- Tắt Elementor: các trang vẫn hiển thị bằng shortcode.

**Chưa kiểm tra:** MySQL/MariaDB thật, hosting thật, plugin cache, plugin SEO (Yoast, Rank Math), Elementor Pro, thiết bị thật.

## Cập nhật dữ liệu từ bản Astro

```bash
cd ../scenefinder && node scripts/export-wp.mjs   # xuất lại catalogue.json
cd ../scenefinder-wp && ./build.sh                # đóng gói lại 2 file zip
```

## Ảnh bìa (thumbnail) và ảnh chia sẻ Facebook

- `plugin/scenefinder-core/assets/posters/<slug>.webp` (600×900): ảnh bìa minh hoạ cho 40 phim, nhân vật chibi tự vẽ gợi theo vai diễn (tóc, trang phục, đạo cụ) + màu + tên phim. Không phải poster chính thức, không dùng ảnh phim và cố ý không vẽ chân dung diễn viên thật.
- `plugin/scenefinder-core/assets/og/<slug>.jpg` (1200×630): ảnh hiện khi dán link phim lên Facebook; `og/default.jpg` dùng cho các trang còn lại.
- Thứ tự ưu tiên: **Featured image** của bài (nếu bạn tự đặt) → ảnh bìa có sẵn → ô màu CSS.
- Thêm phim mới: thêm một dòng vào bảng `A` trong `tools/make-covers.mjs`, rồi `cd tools && npm install && node make-covers.mjs`.
- Bản quyền thành phần: icon Phosphor (MIT), font Anton và Inter (SIL OFL 1.1).

## Kết nối domain với Facebook

**SceneFinder → Settings → Facebook**: dán mã xác minh domain (Meta Business settings → Brand safety → Domains → Add → Meta tag) và, nếu muốn, URL ảnh chia sẻ mặc định. Plugin tự in thẻ `facebook-domain-verification`, `og:image`, `og:url`, `twitter:card`.
Sau khi đổi ảnh, dán link vào Sharing Debugger của Meta và bấm "Scrape Again" để Facebook lấy ảnh mới.

## Kho 20.000 phim (bulk)

- Dữ liệu: `plugin/scenefinder-core/data/movies-bulk.json.gz`, 20.000 phim Mỹ lấy từ **Wikidata** (giấy phép CC0, dùng thương mại được): tên, năm, thời lượng, rating Mỹ, đạo diễn, diễn viên, thể loại, mã IMDb. Không có tóm tắt nội dung, poster hay điểm số.
- Nhập: **SceneFinder → Settings → Bulk movie catalogue → Import movies** (chạy từng bước nhỏ, dừng rồi chạy lại được), hoặc `wp scenefinder import-bulk [--limit=5000]`. Gỡ: nút **Remove bulk movies** hoặc `wp scenefinder delete-bulk`.
- Mỗi phim bulk là một trang "fact": thông tin cơ bản + khối Where to watch (link tìm kiếm) + phim cùng thể loại. Câu mô tả được ghép từ dữ liệu, không do AI viết.
- **Mặc định noindex và không nằm trong sitemap.** Trang tự chuyển thành index khi bạn thêm ít nhất một cảnh (scene) cho phim đó. Muốn index tất cả: tick ô trong Settings (không khuyến nghị, xem ghi chú trong Settings).
- Thứ tự diễn viên: Wikidata hiếm khi lưu thứ tự vai chính, nên danh sách xếp theo độ nổi tiếng của diễn viên (số phiên bản Wikipedia). Có thể không trùng thứ tự trên poster.
- Tạo lại dữ liệu: `cd tools && node fetch-wikidata.mjs --limit=20000`.

## Bìa điện ảnh tạo bằng AI

Đặt ảnh làm **Featured image** của phim (ưu tiên cao nhất), hoặc ghi đè file `assets/posters/<slug>.webp`. Ảnh mẫu: `screenshots/10-cinematic-cover-sample.jpg`.

## Công cụ link affiliate (bản 1.3.0)

Vào **SceneFinder → Affiliate links**. Một màn hình, ba bước:

1. **Nút Amazon trên mọi trang phim** – bật/tắt "Rent or buy on Amazon", "Blu-ray & DVD", "See the Prime free trial". Tracking ID tự gắn; chỉ hiện với khách US. Nút Prime trial chỉ hiện khi đã có tracking ID. Link Prime trial mặc định là `amazon.com/tryprimefree` — đối chiếu với link bounty trong Associates Central rồi dán link đó vào nếu khác.
2. **Chương trình khác (Paramount+, Hulu, Apple TV…)** – mỗi chương trình một dòng: tên, chữ trên nút, link mạng affiliate cấp, đặt `{title}` vào chỗ tên phim (`{title2}` nếu tên phim nằm trong đích đã mã hoá `?u=https%3A…`). Nút hiện trên toàn bộ trang phim, ghi rõ là link tìm kiếm và "(paid link)".
3. **Dán link cho từng phim** – mỗi dòng `phim | chương trình | link`, dán thẳng từ Google Sheets được. Phim nhận URL trang, slug hoặc `Tên (Năm)`. Link amazon.com không cần ghi chương trình. Link dán riêng thay link tìm kiếm của phim đó và hiện chữ "Open on …", nên chỉ dán link đã tự mở kiểm tra.

Quy tắc giữ nguyên: link đi thẳng (không redirect, không che link), không tự mở, không hiện giá, mọi link có hoa hồng đều `rel="sponsored"` và ghi "(paid link)". Link rút gọn `amzn.to` bị từ chối vì không đổi được tracking ID theo từng page Facebook. Số click xem ở **Click report** (cột "Paid-link clicks"); đó là click, không phải doanh thu.

Chưa kiểm chứng: link `tryprimefree` có đúng là link bounty hiện hành không; link tìm kiếm của từng mạng affiliate có được tính hoa hồng không (tuỳ điều khoản từng chương trình).

## Bìa phim điện ảnh (AI) – đã thay toàn bộ 40 bìa

40 bìa trong `assets/posters/` và 41 ảnh chia sẻ trong `assets/og/` giờ là ảnh key art do AI tạo (Higgsfield), ghép tên phim bằng `tools/make-ai-covers.mjs`. Nguyên tắc: nhân vật hư cấu, không lấy mặt diễn viên, không sao chép poster gốc, không có chữ hay logo trong ảnh; tên phim và năm do code chèn nên luôn đúng chính tả. Ba ảnh đã phải tạo lại vì lẫn thiết kế có bản quyền (mặt nạ, đồ chơi siêu anh hùng) hoặc trang phục không phù hợp — khi thêm phim mới hãy soát kiểu lỗi này.

Thêm bìa cho phim mới: tạo ảnh dọc 2:3 không chữ, lưu thành `<slug>.png` trong một thư mục, chạy `node tools/make-ai-covers.mjs --raw <thư mục> --only <slug>`. Xem toàn bộ ở `screenshots/09-covers-sheet.jpg`.

Lưu ý: ảnh AI không được bảo hộ bản quyền theo cách ảnh tự chụp/vẽ được bảo hộ ở Mỹ, và việc "gợi lại" một bộ phim vẫn có rủi ro pháp lý nhỏ; đây không phải tư vấn pháp lý.
