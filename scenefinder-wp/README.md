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

### 21 widget (16 gốc + 5 của bản 1.4.0)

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

## Kho 21.000 phim (bulk)

- Dữ liệu: `plugin/scenefinder-core/data/movies-bulk.json.gz`, 21.000 phim Mỹ (gồm cả phim hoạt hình; tên lấy từ nhãn tiếng Anh hoặc nhãn đa ngôn ngữ "mul" của Wikidata) lấy từ **Wikidata** (giấy phép CC0, dùng thương mại được): tên, năm, thời lượng, rating Mỹ, đạo diễn, diễn viên, thể loại, mã IMDb. Không có tóm tắt nội dung, poster hay điểm số.
- Nhập: **SceneFinder → Settings → Bulk movie catalogue → Import movies** (chạy từng bước nhỏ, dừng rồi chạy lại được), hoặc `wp scenefinder import-bulk [--limit=5000]`. Gỡ: nút **Remove bulk movies** hoặc `wp scenefinder delete-bulk`.
- Mỗi phim bulk là một trang "fact": thông tin cơ bản + khối Where to watch (link tìm kiếm) + phim cùng thể loại. Câu mô tả được ghép từ dữ liệu, không do AI viết.
- **Mặc định noindex và không nằm trong sitemap.** Trang tự chuyển thành index khi bạn thêm ít nhất một cảnh (scene) cho phim đó. Muốn index tất cả: tick ô trong Settings (không khuyến nghị, xem ghi chú trong Settings).
- Thứ tự diễn viên: Wikidata hiếm khi lưu thứ tự vai chính, nên danh sách xếp theo độ nổi tiếng của diễn viên (số phiên bản Wikipedia). Có thể không trùng thứ tự trên poster.
- Tạo lại dữ liệu: `cd tools && node fetch-wikidata.mjs --limit=21000`.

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

## Quản lý một hoặc nhiều site (bản 1.6.0) — menu SceneFinder › Sites

- **This site**: danh sách kiểm tra đi theo đúng luồng của một lượt truy cập: Setup (https, permalink, cho phép Google, nội dung đã nhập, trang pháp lý) → Traffic (mã xác minh Facebook, lượt vào 7 ngày, tụt hơn 50% so với tuần trước, tỷ lệ traffic không phụ thuộc Facebook) → Money (Tracking ID, sản phẩm, quảng cáo, email, báo cáo Amazon, dữ liệu demo còn sót) → Measurement (bảng đếm, số trang mỗi lượt, test đang chạy) → Search (trang mỏng noindex, sitemap, lượt vào từ tìm kiếm). Mỗi mục có nút mở đúng chỗ sửa.
- **All sites**: dán `https://site.com/ | key` của các site khác (lấy ở tab This site của từng site). Một bảng cho tất cả: sức khoẻ, việc cần sửa đầu tiên, lượt vào 7 ngày và so với tuần trước, trang/lượt, % từ Facebook, % từ tìm kiếm, click có trả tiền, hoa hồng đã xác nhận 30 ngày, phiên bản. Site nhiều lỗi nhất xếp trên; site không trả lời hiện rõ lý do. Đọc lại mỗi 10 phút.
- **Copy settings**: xuất toàn bộ cài đặt SceneFinder thành một đoạn text, dán sang site khác. Không kèm Tracking ID, mã xác minh Facebook và key của site.
- API: `GET /wp-json/sf/v1/status` kèm header `X-SF-Key`. Chỉ trả số tổng hợp, không có dữ liệu người dùng; key chỉ đọc, đổi được bằng nút "Make a new key".
- Nguồn truy cập giờ chia 5 nhóm: facebook, search (Google, Bing…), email, other, direct. Quyết định một lần mỗi lượt vào từ UTM hoặc tên site giới thiệu.
- Đã thử trên WordPress cục bộ với số liệu giả lập (đã xoá): key sai/thiếu bị từ chối 403, site không tồn tại báo lỗi, copy settings chạy được, lượt vào từ Google và từ email được ghi đúng nhóm. Chưa thử: hai site thật trên hai hosting khác nhau, hosting chặn REST API hoặc có tường lửa.

## Lớp chuyển đổi doanh thu (bản 1.4.0)

> **1.4.1 – chỉ giữ link ra ngoài có thể sinh tiền** (Monetization › Modules › "Only link out where it can earn", mặc định bật): ẩn các link tìm kiếm tới dịch vụ chưa có chương trình affiliate (Apple TV, YouTube, Netflix, Tubi…); dịch vụ đã xác minh nhưng chưa có affiliate hiện tên dạng chữ, không link. Khi thêm chương trình cùng slug trong Affiliate links, nút tự trở lại kèm "(paid link)". Link Amazon giữ nguyên.

Nâng cấp theo brief "Revenue Conversion & CTA Optimization". Giữ nguyên toàn bộ URL, giao diện tối, bìa phim và các khối cũ.

**Cập nhật từ bản cũ:** cài đè plugin + theme, rồi vào *SceneFinder › Import starter content*. Chạy bình thường sẽ tạo thêm 9 bài hướng dẫn mua sắm và trang quiz. Tick "overwrite" nếu muốn template Elementor "SceneFinder – Movie page" và trang Privacy nhận nội dung mới (sẽ ghi đè chỉnh sửa của bạn trên các mục có sẵn).

### Có gì mới

| # | Hạng mục | Nằm ở đâu |
|---|---|---|
| 1 | Thẻ phim có nút: **Where to Watch**, **More Like This**, lưu watchlist, *Shop on Amazon* (chỉ khi phim có sản phẩm), nhãn "On {dịch vụ}" khi đã xác minh. Desktop: rê chuột mới hiện. Điện thoại: nút chính luôn hiện, vùng chạm ≥ 44px | `sf_movie_card()` |
| 2 | Thanh dính dưới màn hình điện thoại: nút chính tự đổi (đã xác minh Amazon → "View on Prime Video"; chưa → "Check Prime Video"; bài mua sắm → "Shop on Amazon"), Shop, Save | `sf_sticky_cta()`, `sf_sticky_shop()` |
| 3 | Sản phẩm gắn theo từng phim ("For fans of …"). Không có sản phẩm thì khối tự ẩn | `sf_movie_products()` |
| 4 | "Make It a Movie Night": sản phẩm bạn chọn + ô danh mục mở tìm kiếm Amazon cho danh mục chưa có sản phẩm | `sf_movie_night()` |
| 5 | Quản lý affiliate: tab *Monetization* (bật/tắt module, chữ trên nút, sản phẩm, ID theo quốc gia, kiểm tra link) | `includes/monetize.php` |
| 6 | Đo lường: lượt hiển thị và lượt bấm theo vị trí nút, thiết bị, nguồn Facebook, chiến dịch, tracking ID, biến thể thử nghiệm | `includes/events.php`, `assets/sf.js` |
| 7 | Trang đích Facebook: banner "Looking for the movie from that Facebook clip?" chỉ hiện khi link có `utm_source=facebook/fb/ig`. Tên phim luôn hiện ngay, không nằm sau link affiliate | `sf_movie_header()` |
| 8 | Thử nghiệm A/B chữ trên nút + bảng kết quả | tab *Wording tests*, *Performance* |

Thêm: module Amazon Prime, khối "Find your next movie" (link về /find/, /comedy/, bộ sưu tập, quiz, phim ngẫu nhiên), khối gợi ý "Loved X? You'll probably enjoy these." đặt ngay sau phần cảnh phim, quiz *Guess the Movie*, nút Share, 9 bài hướng dẫn mua sắm, 5 widget Elementor mới (tổng 21) và các shortcode `[sf_movie_night] [sf_prime] [sf_explore] [sf_quiz] [sf_products where=""] [sf_shop_tiles cats=""] [sf_disc_links slugs=""] [sf_movie_products]`.

### Thêm sản phẩm Amazon (dành cho người lười)

*SceneFinder › Monetization › Amazon products*, dán mỗi dòng một sản phẩm:

```
tên | link Amazon | danh mục | hiển thị ở đâu | ghi chú 1 câu | link ảnh (tuỳ chọn)
```

- "hiển thị ở đâu": `night` (khối Movie Night), tên phim `Zoolander (2001)` hoặc slug, `guide:slug-bài-viết`, có thể ghi nhiều giá trị cách nhau bằng dấu phẩy.
- Tracking ID được tự gắn. Tag của người khác trong link bị gỡ. Link rút gọn `amzn.to` bị từ chối.
- Plugin **không tự tạo sản phẩm hay ASIN nào**. Không hiển thị giá, sao đánh giá, giảm giá, tồn kho.

### Tiền được tách 3 loại, không cộng gộp

Tab *Amazon reports* nhập file CSV tải từ Associates Central:

| Loại | Nguồn |
|---|---|
| **Estimated** | Orders report (hàng đã đặt, chưa giao; chỉ có doanh số, chưa có phí) |
| **Confirmed** | Earnings report (ad fees) và Bounty report; vẫn có thể giảm do hoàn hàng |
| **Paid out** | Số tiền thực nhận, bạn tự nhập |

Lượt bấm trên site **không xác định được đơn hàng Amazon của ai**. EPC và "earnings per 1,000 sessions" chỉ là phép chia tổng tiền Confirmed cho tổng lượt bấm/phiên cùng kỳ, theo tracking ID.

### Thử nghiệm A/B

- Ba vị trí: nút chính của phim, nút sản phẩm, link đĩa Blu-ray. Chỉ chọn được các câu chữ mô tả đúng nơi nút dẫn tới.
- Trang được phục vụ giống nhau cho mọi người (an toàn với cache); trình duyệt đổi chữ và ghi nhớ biến thể trên thiết bị.
- Bảng kết quả gồm impressions, clicks, CTR, sessions, pages/session, tỷ lệ quay lại; muốn có earnings/EPC theo biến thể thì đặt tracking ID riêng cho từng câu chữ. Dưới 1.000 impressions bảng ghi "too few impressions to compare". Không chọn thắng thua chỉ bằng CTR.

### Bài hướng dẫn mua sắm

9 bài (Movie Night Essentials, Gifts for Movie Lovers, Comedy Movies to Own on Blu-ray, Box Sets, Home Theater Accessories, Gifts for Fans of Classic Comedies, Christmas Movies to Own, Movie Trivia Games, Collectibles) trong `data/shop-guides.json`. Nội dung là lời khuyên chọn mua và bảng so sánh theo *loại* sản phẩm, không nêu tên sản phẩm, giá hay đánh giá. **Mỗi bài ở trạng thái noindex, không vào sitemap và không được link từ trang khác cho tới khi bạn gắn ít nhất 1 sản phẩm thật** (`guide:slug`), để không tạo trang affiliate mỏng. Văn bản do AI soạn, cần người đọc lại trước khi bật.

### Quyền riêng tư của bộ đếm

Không cookie, không lưu IP, không ID người dùng, không fingerprint. Chỉ lưu tổng theo ngày. "Khách quay lại" dựa trên ngày truy cập đầu tiên lưu trong localStorage của chính trình duyệt đó. Quốc gia chỉ ghi khi CDN gửi header `CF-IPCountry`. Trang Privacy trong dữ liệu mẫu đã được viết lại cho khớp (lưu ý: chạy lại `export-wp.mjs` từ bản Astro sẽ ghi đè đoạn này).

### Điểm nghẽn và phần dự phòng (cần bạn xử lý)

| Thiếu | Hiện đang làm gì | Cần gì để bỏ dự phòng |
|---|---|---|
| Tracking ID Amazon Associates | Link Amazon là link thường, không nhãn "(paid link)", module Prime ẩn | Nhập ID ở *SceneFinder › settings* |
| Dữ liệu sản phẩm có bản quyền (Creators/PA API) | Không giá, không ảnh sản phẩm (ô chữ cái thay ảnh), nút "Check Price on Amazon" | Tự dán link + ảnh được Amazon cho phép; chưa tích hợp API |
| Sản phẩm thật cho Zoolander, Rush Hour, Elf… | Khối sản phẩm theo phim ẩn; Movie Night hiện ô danh mục (link tìm kiếm, có ghi rõ) | Dán sản phẩm ở tab *Amazon products* |
| Dữ liệu streaming đã xác minh | "We haven't verified…" + link tìm kiếm; không có nhãn "On …" | Nhập availability cho từng phim (hộp có sẵn từ bản 1.0) |
| Ưu đãi dùng thử Prime | Không nhắc "free trial" ở đâu cả | Kiểm tra trong Associates Central rồi tick ô ở tab *Modules* |
| Tên cột file báo cáo Amazon | Dò cột theo tên (Tracking ID, Date, Ad Fees, Revenue, Items) và in lại cột đã dùng + tổng để bạn đối chiếu | Thử với file thật của bạn; mới kiểm bằng file CSV giả lập |
| Link bounty Prime đúng chương trình | Mặc định `amazon.com/amazonprime`, chưa xác minh là link tính bounty | Lấy link trong Associates Central › Bounties |

### Đã kiểm tra bản 1.4.0 thế nào

WordPress 7.2 + SQLite + Elementor 4.4.3 chạy cục bộ, Playwright (Chromium), với tracking ID thử `teststore-20` và sản phẩm thử ghi rõ "not a real listing" (đã xoá sau khi thử):

- Trang chủ, trang phim, bộ sưu tập, bài mua sắm, quiz trên 1280px và 390px: không tràn ngang, không lỗi JS, không cảnh báo PHP; nút trên thẻ ở điện thoại 111×44px, nút lưu 44×44px.
- Dán 4 dòng sản phẩm: 2 dòng hợp lệ được lưu, tag lạ bị gỡ, link rút gọn và link ngoài Amazon bị từ chối kèm số dòng.
- A/B: 6 lượt khách mới chia thành hai câu chữ, mỗi câu mang đúng tracking ID riêng, link có `rel="sponsored"`.
- Nhập CSV giả lập: 3 dòng hợp lệ, 1 dòng tag sai bị bỏ; nhập lại cùng file bị từ chối (không đếm trùng).
- Quiz chạy hết 8 vòng; `/?sf_random=1` trả 302 tới một trang phim.
- Template Elementor hiển thị đủ 5 widget mới sau khi import với "overwrite".
- Link nội bộ (crawl 400 trang): không link hỏng, không còn link ảnh rỗng anchor; `/find/` có 325 trang link tới trong thân bài (trước: 0), nhóm `/comedy/` trung bình 47, bộ sưu tập trung bình 32 (trước: 7,2).

**Chưa kiểm:** tài khoản Amazon thật và file báo cáo thật, MySQL/hosting thật, plugin cache, trình duyệt trong app Facebook trên máy thật, Elementor Pro. Ảnh `18-…` và `19-…` trong `screenshots/` dùng số liệu thử giả lập, không phải doanh thu.

## 1.6.1 — Bảo mật

Rà toàn bộ plugin và theme (mọi chỗ đọc dữ liệu từ trình duyệt, mọi câu SQL, mọi chỗ in ra HTML, hai REST endpoint, các form quản trị). Đã vá:

| Điểm yếu | Vá |
|---|---|
| Bộ đếm click `sf/v1/event` nhận dữ liệu từ bất kỳ đâu, không giới hạn số dòng mới: có thể bị bơm số liệu giả hoặc làm đầy database | Chỉ nhận khi trình duyệt báo yêu cầu đến từ chính site (Origin/Referer), thân tối đa 16 KB, tối đa 20.000 dòng mới mỗi ngày (filter `sf_event_row_cap`), `n` tối đa 100 |
| Khoá đọc số liệu `sf/v1/status` được nhận qua `?key=` nên lọt vào log máy chủ | Chỉ nhận qua header `X-SF-Key` |
| Bảng "All sites" gửi khoá qua http và theo chuyển hướng; dữ liệu site khác trả về được dùng thẳng | Chỉ https, không theo chuyển hướng, giới hạn 200 KB, mọi trường bị ép kiểu trước khi hiển thị |
| "Copy settings" lưu văn bản dán vào mà không lọc từng trường | Lọc từng trường: chỉ văn bản thuần, link phải là https, mã quảng cáo chỉ đổi khi tick ô và tài khoản được phép lưu script |
| File báo cáo Amazon được đọc hết rồi mới kiểm tra dung lượng | Kiểm tra dung lượng trước khi đọc |
| WordPress mặc định: XML-RPC mở, liệt kê được tên tài khoản, sửa file PHP ngay trong wp-admin, thiếu header bảo mật | Module `security.php` (bật sẵn, tắt ở SceneFinder › settings › 5. Security): chặn XML-RPC, ẩn `/wp/v2/users`, `?author=`, sitemap users; tắt trình sửa file; thêm `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS khi chạy https; thông báo đăng nhập sai không tiết lộ tên tài khoản |

Sites › This site có thêm nhóm **Security**: tài khoản tên `admin`, quá nhiều administrator, bản cập nhật đang chờ, WP_DEBUG hiển thị lỗi, cho đăng ký tự do, bộ đếm chạm giới hạn.

Không có trong plugin, phải tự làm trên hosting: mật khẩu mạnh + xác thực 2 bước cho administrator, giới hạn số lần đăng nhập sai (Cloudflare hoặc plugin chuyên dụng), cập nhật WordPress/plugin, sao lưu hằng ngày ra ngoài máy chủ, giới hạn tần suất cho `/wp-json/sf/v1/event` ở CDN.

## 1.7.0 — Trang Trending tự cập nhật (menu SceneFinder › Trending)

Một trang công khai `/trending/` (shortcode `[sf_trending]`) liệt kê phim và series được tra cứu nhiều nhất hôm qua trên toàn thế giới, viết bằng tiếng Anh, tự làm mới.

- **Nguồn:** Wikimedia Pageviews API (bài được xem nhiều nhất trên Wikipedia tiếng Anh trong ngày; số liệu công khai). Nguồn ra một danh sách mỗi ngày, vài giờ sau 0h UTC; site kiểm tra mỗi giờ. Không có nguồn nào miễn phí, được phép dùng thương mại mà cập nhật từng phút.
- **Lọc:** chỉ giữ tiêu đề Wikipedia mô tả là film hoặc series (người, mùa phim, nhạc phim, danh sách bị loại). Chủ đề nhạy cảm bị loại theo danh sách từ có sẵn (murder, war crime, porn, documentary, election…), thêm từ riêng và ẩn từng tiêu đề trong trang quản trị. Phim hạng NC-17/X bị loại.
- **Nội dung:** mỗi dòng là số đo thật (thứ hạng, lượt xem, lên/xuống so với hôm trước, số ngày liên tiếp) và dữ kiện trong kho phim. Không có câu nào do máy viết, không đoán lý do phim đang hot.
- **Liên kết:** phim đã có trong kho → link về trang phim của site; chưa có → link tìm trên Prime Video (có nhãn paid link khi đã có tracking ID); phim chưa phát hành → không có link.
- **Từ khoá:** trang quản trị liệt kê các tiêu đề đang hot mà site chưa có trang ("No page yet") để ưu tiên viết.
- Khi nguồn trả "too many requests", phần đã lấy được giữ lại và phần còn lại tự lấy tiếp sau 2 phút. Lỗi nguồn không làm trống trang: trang giữ danh sách tốt gần nhất.
- Cần WP-Cron chạy trên hosting. Plugin cache trang phải xoá cache `/trending/` mỗi ngày thì khách mới thấy danh sách mới.

## 1.7.1 — Bìa theo thể loại cho mọi phim chưa có ảnh

Phim chưa có bìa riêng (toàn bộ kho bulk) giờ hiện một trong 16 hình minh hoạ vector theo thể loại (`assets/genres/*.webp`, tổng 254 KB): horror, scifi, western, war, musical, family, fantasy, documentary, crime, romance, action, thriller, adventure, comedy, drama, default. Tên phim và năm vẫn in đè lên, mỗi phim một lớp màu riêng. Hình gốc SVG nằm trong `brand/svg/genres/`. Đây là hình minh hoạ gốc, không phải poster thật của phim: poster thật có bản quyền và site chưa có giấy phép dùng. Gắn Featured image cho một phim thì bìa riêng đó thay hình thể loại.

## 1.8.0 — Nâng cấp giao diện, tìm kiếm, cổng duyệt index, bảng Content health

Chi tiết: `CHANGELOG.md`. Báo cáo: `SEO-AUDIT.md`, `PERFORMANCE-REPORT.md`, `CONTENT-AUDIT.md`, `TEST-REPORT.md`. Ảnh chụp trước/sau: `screenshots/1.8.0/`.
Cách nâng cấp không mất dữ liệu: mục cuối của `SETUP.md`.
