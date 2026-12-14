# 02 — Competitor UX & Conversion Audit (SceneFinder)

Ngày kiểm tra: 2026-12-14. Phim mẫu: *White Chicks* (2004), thị trường US.

**Phương pháp.** Tải HTML thô bằng `curl` với User-Agent iPhone Safari + đọc nội dung qua WebFetch; phân tích JSON-LD, heading, link trong page source. Không render JavaScript, không đo Core Web Vitals, không chụp màn hình.
Hệ quả: thứ tự block là thứ tự trong DOM/HTML; "above the fold" trên thiết bị thật là **chưa xác minh** trừ khi ghi rõ. Mật độ quảng cáo thực tế (số ad hiển thị, popup, interstitial) là **chưa xác minh** vì ad được chèn bằng JS.
Trạng thái fetch: JustWatch 200, Letterboxd 200 (panel availability bị Cloudflare 403), Rotten Tomatoes 200, Screen Rant 200, Collider 200, **IMDb chặn bot (HTTP 202 rỗng / 403)**, TMDB web 403 (docs developer đọc được).

---

## 1. JustWatch

Nguồn: https://www.justwatch.com/us/movie/white-chicks (HTML 860 KB, 5 thẻ `<script>`, 140 `<img>` trong đó 123 `loading="lazy"`).

### Page structure (thứ tự DOM)
1. Ad slot (Google) trên cùng → header (Home, New, Popular, JustWatch TV, Lists, guide, Sign In).
2. Dòng tóm tắt: "Currently on 6 streaming services & also available on disc."
3. H1 `White Chicks (2004)` + thanh điểm (JustWatch rank, IMDb score, age rating, runtime).
4. Anchor tabs: Where to watch / Watch for free / Synopsis / Trailers / Streaming Charts / Similar titles.
5. H2 `Watch Now`: toggle List/Grid, country selector, danh sách offer.
6. Prompt "Didn't find what you were looking for?" → nút `Notify me`.
7. Disc offers (Amazon DVD/Blu-ray, Barnes & Noble) với nút `Buy Now`.
8. Dòng freshness: "We checked for updates on 375 streaming services on December 14, 2026" + "Something wrong? Let us know!".
9. H2 `White Chicks streaming: where to watch online?` (đoạn văn tóm tắt cho SEO) → Synopsis → Videos → About the movie (Watchlist/Seen) → bảng Streaming Charts → Cast.
10. 6 carousel liên quan: "People who liked … also liked", "Similar Movies you can watch for free", "Popular movies coming soon", "Upcoming Comedy movies", "Other [đạo diễn/diễn viên] movies", "Raunchy Comedy Hidden Gems".
11. Sidebar/Footer: Top 5 movies / TV shows / providers / new on provider.

### Hiển thị streaming availability
- Nhóm theo monetization type: `Subscription`, `Free`, `Rent`, `Buy` (+ nhãn chất lượng `SD`/`HD`); mỗi dòng có tên provider, giá, nút `Watch Now`.
- Giá hiển thị cụ thể: subscription theo tháng (Netflix $19.99/month), rent $3.99, buy $7.99–$14.99.
- Country selector nằm ngay trong block offer ("United States"); URL đổi theo `/us/`, `/uk/`…
- Offer trả tiền quảng bá gắn nhãn `PROMOTED` (Apple TV "7 Days Free") chèn giữa danh sách offer thật.
- Deep link: mọi nút đi qua redirect `https://e.justwatch.com/a?...&r=<URL đích>` rồi tới trang title của provider (`netflix.com/title/…`, `watch.amazon.com/detail?gti=…`, `tv.apple.com/us/movie/…`). Link có `rel="nofollow sponsored noopener"`.

### Monetisation (có nguồn)
- Affiliate: thấy trực tiếp trong page source — Amazon `tag=justwatch09-20`, Apple `at=1000l3V2`, Disney+ qua `disneyplus.bn5x.net` (trên guides.justwatch.com). Tỷ lệ hoa hồng: **chưa xác minh**.
- Quảng cáo: có `googletagmanager`, `pagead2.googlesyndication.com`, `ib.adnxs.com` trong source; offer `PROMOTED`.
- B2B: "JustWatch Media" mua media cho studio dựa trên first-party data; data "where to watch" + Streaming Charts cấp cho "some 1,400 partner websites and apps" — https://techcrunch.com/2026/10/20/streaming-guide-justwatch-becomes-a-streamer-itself/
- JustWatch TV (10/2026): tier free có quảng cáo, rental store, "JustWatch TV Plus" $3.99/tháng; 12 thị trường gồm US/CA/UK/AU (cùng nguồn TechCrunch).
- Guide có "50 million" người dùng, 140 thị trường (cùng nguồn).

### Retention
- `Watchlist` và `Seen` dùng được trước, "Sign in" để sync; `Notify me` khi phim chưa có nơi xem; public lists (`/us/lists/public-lists`); Streaming Charts cập nhật hằng ngày; app (chi tiết push notification: **chưa xác minh**).

### SEO patterns
- URL: `/{country}/movie/{slug}`; canonical tự trỏ; 23 `hreflang` (có en-US, en-GB, en-CA, en-AU).
- `<title>`: `White Chicks streaming: where to watch movie online?` (không có tên brand, không có năm).
- Meta description: `Find out how and where to watch "White Chicks" online on Netflix, Prime Video, and Disney+ today – including 4K and free options.`
- H1 = tên phim + năm; H2 lặp lại keyword dạng câu hỏi.
- JSON-LD: một `@graph` gồm `Movie` (có `aggregateRating`, `actor`, `director`, `trailer`→`VideoObject`, `sameAs`, `offers`→`AggregateOffer` với `offerCount` + `dateModified`) và `potentialAction` gồm 9 `WatchAction` + 2 `BuyAction`, mỗi action có `EntryPoint.urlTemplate` (URL provider sạch, không tracking), `Offer.price`, `priceCurrency`, `eligibleRegion`, `offeredBy`.
- **Không có** `BreadcrumbList`, **không có** `FAQPage` trong source; có 1 `ItemList`.
- Internal linking: 6 carousel theo ngữ nghĩa (similar, cùng đạo diễn, cùng thể loại sắp ra, hidden gems) + Top 5 — mỗi trang phim link tới hàng chục trang phim khác.
- Nội dung biên tập ở subdomain `guides.justwatch.com/us/{slug}`.

### Điểm yếu
- Ad slot đứng trước cả H1 trong DOM; offer `PROMOTED` trộn lẫn offer thật.
- Giá subscription là giá gói của provider, không phải "giá xem phim này" → dễ gây hiểu nhầm.
- Trang rất dài; nội dung "vì sao nên xem / cảnh nào đáng nhớ" gần như không có — chỉ là dữ liệu.
- Carousel liên quan lẫn nhiều phim không cùng thể loại (ví dụ "Fight Club" trong "also liked" của một phim comedy).

---

## 2. IMDb

**Trang title không fetch được** (HTTP 202 rỗng với curl, 403 với WebFetch). Mọi mô tả layout, structured data, title tag, ad density của IMDb: **chưa xác minh**.

Những gì xác minh được qua help center:
- Watch options nằm "below the poster" trên web và mobile app; có nút "Watch", "pricing shown where applicable"; gồm subscription, rent, buy — https://help.imdb.com/article/imdb/discover-watch/how-can-i-watch-a-movie-or-tv-show/G4GAAPL3XS2E99KY
- Link tới Prime Video và các dịch vụ khác "such as Netflix, Max and NOW when available"; giao dịch "handled directly by each streaming provider"; phụ thuộc vị trí địa lý (cùng nguồn).
- "Preferred Streaming Services": user đăng nhập chọn dịch vụ mình có, provider đó được đẩy lên đầu — https://help.imdb.com/article/imdb/discover-watch/preferred-streaming-services/GYMVFP8MARDKY73K
- Monetisation: IMDb là kênh quảng cáo của Amazon Ads — https://advertising.amazon.com/pl-pl/channels/imdb ; IMDbPro là sản phẩm subscription (`pro.imdb.com`). Doanh thu affiliate từ watch links: **chưa xác minh**.
- URL pattern: `/title/tt{id}/` (ID số, không có slug chứa keyword).

Điểm yếu có thể suy ra từ dữ liệu đã xác minh: URL không chứa tên phim; cá nhân hoá provider yêu cầu đăng nhập. Phần còn lại: **chưa xác minh**.

---

## 3. Letterboxd

Nguồn: https://letterboxd.com/film/white-chicks/ (HTML 225 KB, 29 `<script>`).

### Page structure (thứ tự DOM)
1. Header + form sign-in + search.
2. Poster → panel `Where to watch` (H3) kèm link Trailer và link attribution `JustWatch`.
3. Title + năm + đạo diễn → tagline + Synopsis.
4. Tabs: Cast / Crew / Details / Genres / Releases.
5. Runtime, link ra IMDb và TMDB, Share.
6. H2 `Ratings` → `Popular reviews` → `Similar Films` ("Powered by Nanocrowd").
7. Footer có attribution TMDB; block upsell "Upgrade to remove ads".

### Hiển thị streaming availability
- Panel `Where to watch` được nạp sau bằng request riêng (`/csi/film/{slug}/availability/?esiAllowUser=true&esiAllowCountry=true`) → nội dung theo user và country. Endpoint trả 403 với bot nên cách nhóm stream/rent/buy, giá, deep link: **chưa xác minh**.
- Attribution dạng text link `JustWatch` (class `jw-branding`) ngay trong panel.

### Monetisation (có nguồn)
- Subscription Pro / Patron, billing theo năm; Pro "removes third-party ads and associated tracking" — https://letterboxd.com/about/pro/ (trang không ghi giá; giá: **chưa xác minh**).
- Pro cho chọn favorite streaming services, lọc theo availability, và nhận email/push khi phim trong watchlist lên dịch vụ yêu thích (cùng nguồn).
- Quảng cáo + promotional partnerships với studio; The New York Times công bố mua Letterboxd giá $330 triệu, "35 million members" — https://www.thewrap.com/media-platforms/journalism/new-york-times-letterboxd-community-growth-analysis/
- "Video Store" có trong footer nav; chi tiết: **chưa xác minh**.

### Retention
- Diary ("I watched…"), rating, like, watchlist, lists, reviews, follow, activity feed — tất cả cần account. Đây là retention dựa trên identity/community, không phải utility.

### SEO patterns
- URL: `/film/{slug}/`; sub-page `/film/{slug}/lists/` (403 với bot).
- `<title>`: `White Chicks (2004) directed by Keenen Ivory Wayans • Reviews, film + cast • Letterboxd`.
- Meta description = synopsis nguyên văn.
- JSON-LD: `Movie` + `AggregateRating` + `Person` (bọc trong CDATA). Không có `BreadcrumbList`/`FAQPage`.
- Không nhắm intent "where to watch"; nhắm "reviews".

### Điểm yếu
- Thông tin nơi xem phụ thuộc request phụ; không có nội dung where-to-watch trong HTML ban đầu.
- Tính năng hữu ích nhất cho streaming (lọc theo dịch vụ, thông báo) nằm sau paywall Pro.
- Giá trị chính đòi hỏi account; khách vãng lai từ social ít lý do ở lại.

---

## 4. Rotten Tomatoes

Nguồn: https://www.rottentomatoes.com/m/white_chicks (HTML 239 KB, 52 `<script>`).

### Page structure (thứ tự DOM)
1. Header; banner "DOWNLOAD THE APP" / "CONTINUE IN BROWSER"; LOGIN/SIGNUP.
2. Hero: H1 `White Chicks`, rating/năm/runtime/genre, Tomatometer 15%, Popcornmeter 55%, synopsis, nút `Watchlist`, CTA "Watch on Fandango" / "Stream Now".
3. Tab bar: Where to Watch / What to Know / Reviews / Cast & Crew / More Like This / Photos / Media Info.
4. H2 `Where to Watch` → `What to Know` (Critics Consensus) → `Critics Reviews` → `Audience Reviews` → `My Rating` → `Cast & Crew` → More Like This → `Photos` → `Movie Info`.
5. "Join The Newsletter" (xuất hiện 2 lần), Cookie Settings, video "Tap to Unmute".

### Hiển thị streaming availability
- Hàng tile provider (logo dạng bubble): Fandango at Home, Netflix, Starz; nhãn "Stream"; câu mô tả "rent on Fandango, or buy on Fandango".
- Không thấy giá, không thấy country selector trong HTML.
- Deep link thẳng tới provider kèm tham số `?cmp=rt_where_to_watch` (ví dụ `netflix.com/watch/60034587?cmp=rt_where_to_watch`); markup có thuộc tính `affiliate="netflix"` và `is-sponsored-link="true"`.

### Monetisation
- Rotten Tomatoes thuộc Fandango (footer ghi Fandango / Versant); Fandango mua RT năm 2016; Fandango at Home là Vudu đổi tên năm 2024 — https://en.wikipedia.org/wiki/Fandango_Media (cơ cấu sở hữu hiện tại giữa các nguồn không thống nhất: **chưa xác minh**).
- Mô hình quan sát được: đẩy traffic về cửa hàng rent/buy và bán vé của chính công ty mẹ + display ads (HTML có 24 chuỗi `ad-unit`, 1 `mobile-interscroller`, 2 `banner-ad`) + video player (`cdn.jwplayer.com`). Doanh thu: **chưa xác minh**.

### Retention
- `Watchlist`, rating/review cá nhân, newsletter, app. Điểm số (Tomatometer) là lý do quay lại chính.

### SEO patterns
- URL: `/m/{slug_gạch_dưới}`.
- `<title>`: `White Chicks | Rotten Tomatoes`; meta description là template chung ("Discover reviews, ratings, and trailers for …").
- JSON-LD: `Movie` + `AggregateRating` + `Person`. Không có `BreadcrumbList`/`FAQPage`; không có offer/`WatchAction`.
- Internal linking: More Like This, Cast & Crew, link sang `editorial.rottentomatoes.com`.

### Điểm yếu
- Where-to-watch thiên vị dịch vụ nhà (Fandango) và thiếu giá.
- Banner app + login + newsletter ×2 + video auto-play (tap to unmute) + interscroller = nhiều lớp chen ngang trên mobile (mức độ hiển thị thực: **chưa xác minh**).
- Meta description template, không trả lời câu hỏi "xem ở đâu".

---

## 5. Screen Rant & Collider (cùng nền tảng Valnet)

Nguồn: https://screenrant.com/movies-like-scary-movie-6/ (311 KB, 56 script), https://collider.com/edge-of-tomorrow-ending-explained/ (355 KB, 58 script), https://collider.com/christmas-movies-like-home-alone-but-better/ (440 KB, 57 script). Hai site dùng chung hệ component (`display-card`, `adsninja`, `w-valnet-login`). Không tìm được bài "where to watch" riêng; tag `/tag/ending-explained/` của Screen Rant trả 404, của Collider trả 200.

### Article structure (thứ tự DOM, Screen Rant)
1. Header + "Sign in now".
2. Headline → lead image → byline + ngày + bio tác giả → nút Like/Follow (cần account).
3. Toggle tóm tắt AI: "Show me the facts" / "Explain it like I'm 5" / "Give me a lighthearted recap".
4. Intro dài ~350 từ (6 đoạn) trước khi tới item đầu tiên.
5. Banner "Get ScreenRant stories in your feed".
6. 10 item đếm ngược: H2 `{số} {Tên phim (năm)}` + ảnh + 2–3 đoạn văn.
7. Info card (`display-card`): poster, cast, creators — link về `/db/movie/{slug}/` và `/tag/person/{slug}/`.
8. Share → Trending Now → Comments (cần sign in) → Recommended.

### Streaming availability
- Bài Screen Rant mẫu: không nêu dịch vụ streaming nào cho từng phim; card có `data-show-streamrentbuy-links="false"`.
- Collider: card có `data-show-streamrentbuy-links="true"` → có widget stream/rent/buy trong card, nhưng nội dung nạp bằng JS; provider, giá, nguồn dữ liệu: **chưa xác minh**.

### Monetisation
- Display ads lập trình: `adsninja` + `googletag` có trong source cả hai site; có `w-adsninja-video-player`. Số ad/trang: **chưa xác minh**.
- Có link `rel="… sponsored"` trong source Collider; đích affiliate: **chưa xác minh**. Không thấy Amazon `tag=` trong 4 bài mẫu.

### Retention
- Account Valnet (Like, Follow tác giả, comment), newsletter, "Add Us on Google", Trending/Recommended.

### SEO patterns
- URL phẳng một cấp: `/movies-like-scary-movie-6/`, `/{title}-ending-explained/`.
- Title: listicle có số đếm (`10 Movies To Watch If You Cannot Wait For Scary Movie 6`, `7 Movies Like 'Home Alone,' but Better`); ending-explained = `'{Title}' Ending Explained - {câu hỏi gây tò mò}`.
- H2 dạng câu hỏi trong bài ending-explained ("How Long Is William in the Time Loop?").
- JSON-LD: `Article` + `BreadcrumbList` (Home › Movies › Movie Lists › bài) + `Person` + `Organization`; Collider thêm `Movie` riêng cho phim được nói tới. Không có `FAQPage`/`ItemList` dù là listicle.
- Internal linking theo entity: `/tag/{phim}/`, `/tag/person/{tên}/`, `/db/movie/{slug}/`.

### Điểm yếu
- Người đọc muốn "xem ở đâu" phải rời trang đi tìm tiếp — bài "movies like X" không có CTA xem phim.
- Intro dài trước nội dung chính; ~56 script mỗi trang; nhiều prompt (sign in, follow, feed, newsletter, comments).
- Listicle không có `ItemList` schema.

---

## 6. Pháp lý dữ liệu: attribution JustWatch & chương trình partner

- **TMDB watch providers yêu cầu attribution JustWatch.** Nguyên văn: "In order to use this data you must attribute the source of the data as JustWatch. If we find any usage not complying with these terms we will revoke access to the API." — https://developer.themoviedb.org/reference/movie-watch-providers
- Endpoint `/3/movie/{id}/watch/providers` trả theo country: `link` (URL trang TMDB, tài liệu ghi rõ **không** phải deep link), `flatrate`, `rent`, `buy` (một số nước có `ads`), mỗi provider có `provider_id`, `provider_name`, `logo_path`, `display_priority`. **Không có giá, không có deep link tới provider** (cùng nguồn).
- Hệ quả cho SceneFinder: dùng TMDB thì chỉ hiển thị được "có trên dịch vụ nào"; giá và deep link phải tự xây (ví dụ link Amazon tự tạo) hoặc ký hợp đồng trực tiếp.
- Cách site thực tế attribution: Letterboxd đặt text link "JustWatch" trỏ `https://www.justwatch.com` ngay trong panel `Where to watch`, và ghi TMDB ở footer.
- **JustWatch Partner API (có hợp đồng):** "Once the contract is concluded, each partner is handed a unique partner token." Yêu cầu: "Each partner is required to integrate branded links to the JustWatch website" cạnh mỗi widget / tích hợp "where to watch"; anchor text là "JustWatch" hoặc logo có alt chứa "JustWatch"; link tới trang title theo country — https://apis.justwatch.com/docs/api/
- **Chương trình partner:** trang B2B quảng bá "A unified 'where to watch' API", "Easy to install widgets", "Multiple revenue and commission opportunities"; liên hệ data-partner@justwatch.com — https://www.justwatch.com/us/JustWatch-Streaming-API . Giá, điều kiện duyệt, cơ chế chia hoa hồng: **chưa xác minh**. Chương trình affiliate công khai tự đăng ký: không tìm thấy (**chưa xác minh**).
- TMDB cũng có yêu cầu attribution riêng cho metadata/ảnh; điều khoản chi tiết: **chưa xác minh** trong lần audit này.

---

## 7. Pattern nên áp dụng / nên tránh

| Pattern | Thấy ở | Áp dụng cho SceneFinder | Nên tránh |
|---|---|---|---|
| Câu trả lời một dòng trước H1/ngay dưới H1 ("Currently on 6 streaming services") | JustWatch | Dòng tóm tắt "Xem ở đâu" là phần tử đầu tiên sau title | Đặt ad slot trước câu trả lời |
| Offer nhóm theo `Subscription / Free / Rent / Buy` + giá | JustWatch | Nhóm theo loại; ghi rõ khi không có dữ liệu giá | Hiển thị giá gói như giá phim |
| Country selector trong block offer + URL theo country | JustWatch | `/us/`, `/uk/`, `/ca/`, `/au/` + `hreflang` | Một trang chung đoán country bằng JS |
| Dòng freshness "We checked … on {date}" + "Something wrong?" | JustWatch | Hiển thị ngày kiểm tra dữ liệu, nút báo sai | Dữ liệu không ghi ngày |
| Nhãn `PROMOTED` + `rel="nofollow sponsored"` | JustWatch, RT | Gắn nhãn affiliate rõ ràng, `rel="sponsored"` | Trộn offer trả tiền vào giữa offer thật |
| `Movie` + `WatchAction`/`Offer` trong JSON-LD, URL provider sạch | JustWatch | Xuất `potentialAction` cho mỗi provider đã xác minh | Markup offer không khớp nội dung hiển thị |
| `BreadcrumbList` | Screen Rant, Collider | Home › Comedy › {Phim} | Bỏ qua (JustWatch, RT, Letterboxd đều thiếu) |
| Title tag dạng câu hỏi intent | JustWatch | `Where to Watch {Title} ({Year}): Streaming, Rent & Buy` | Title chỉ có tên phim + brand (RT) |
| H2 dạng câu hỏi | JustWatch, Collider | "Is {Title} on Netflix?", "Ending explained" | Nhồi keyword lặp |
| Carousel liên quan theo ngữ nghĩa | JustWatch | "Movies like X" cùng thể loại comedy, cùng diễn viên | Gợi ý lệch thể loại |
| Watchlist dùng trước, sign-in sau | JustWatch | Lưu local trước, account là tuỳ chọn | Login wall cho tính năng cơ bản (Letterboxd, Valnet) |
| `Notify me` khi chưa có nơi xem | JustWatch, Letterboxd Pro | Email alert miễn phí | Đặt sau paywall |
| Info card phim nhúng trong bài viết | Valnet | Card phim + CTA xem ngay trong bài "movies like X" | Card không có nơi xem |
| Attribution text link "JustWatch" trong panel | Letterboxd | Bắt buộc nếu dùng TMDB watch providers | Giấu attribution ở footer |
| Intro ~350 từ trước nội dung | Screen Rant | — | Intro dài trên mobile |
| Banner app + newsletter ×2 + video auto-play | RT | — | Chồng nhiều lớp chen ngang |

---

## 8. Khoảng trống SceneFinder có thể chiếm

1. **Nối "scene → phim → nơi xem" trong một màn hình.** JustWatch có dữ liệu nhưng không có ngữ cảnh cảnh phim; Screen Rant/Collider có ngữ cảnh nhưng (ở bài mẫu) không có nơi xem. Người đến từ Facebook Reels cần cả hai.
2. **Trang nhẹ cho traffic social.** Đối thủ biên tập tải ~56 script/trang, RT 52; JustWatch HTML 860 KB. Một trang tĩnh ít script là lợi thế đo được (cần tự đo CWV để xác nhận).
3. **Câu trả lời trước, quảng cáo sau.** JustWatch đặt ad trước H1; RT đặt banner app trước hero.
4. **Minh bạch affiliate.** Tách bạch "nơi xem đã kiểm tra" và "link affiliate", ghi ngày kiểm tra — đối thủ trộn `PROMOTED` hoặc ưu tiên dịch vụ nhà (RT → Fandango).
5. **Chiều sâu ngách comedy.** Carousel của JustWatch lẫn phim ngoài thể loại; hub comedy có phân loại nhỏ (spoof, buddy cop, raunchy…) là khoảng trống biên tập.
6. **Structured data đầy đủ hơn từng đối thủ riêng lẻ.** Không site nào trong mẫu có đồng thời `Movie` + `WatchAction` + `BreadcrumbList` + `ItemList` cho listicle. `FAQPage` không thấy ở site nào (hiệu quả rich result của FAQ: **chưa xác minh**).
7. **Retention không cần account.** Watchlist local + email alert miễn phí, trong khi Letterboxd giữ alert sau Pro và Valnet yêu cầu sign in để follow/comment.
8. **4 thị trường tiếng Anh với URL riêng.** JustWatch đã làm (`hreflang` en-US/GB/CA/AU); RT và Letterboxd không có country trong URL.

**Ràng buộc cần nhớ:** TMDB không cấp giá hay deep link; phải attribution JustWatch; deep link Amazon affiliate phải tự xây và tuân thủ điều khoản Amazon Associates (chưa kiểm tra trong audit này). Không sao chép branding, layout hay tên block của đối thủ — chỉ dùng các pattern ở mục 7.
