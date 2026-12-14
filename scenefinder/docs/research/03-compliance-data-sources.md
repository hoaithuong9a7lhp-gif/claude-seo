# 03 — Tuân thủ & nguồn dữ liệu cho SceneFinder

> Ngày truy cập mọi nguồn: **14/12/2026**. Đây là tổng hợp nghiên cứu, **không phải tư vấn pháp lý/thuế**.
> Quy ước: **[P]** = nguồn gốc (primary) đã tải và đọc trực tiếp; **[S]** = nguồn thứ cấp / đoạn trích từ công cụ tìm kiếm; **CẦN XÁC MINH TRỰC TIẾP** = chưa xác nhận được bằng nguồn gốc.
> Trích dẫn tiếng Anh giữ nguyên văn để đối chiếu.

---

## A. Amazon Associates (US)

Nguồn gốc đã tải:
- Operating Agreement — "Updated: October 15, 2025" — https://affiliate-program.amazon.com/help/operating/agreement [P]
- Program Policies — "Updated: April 14, 2026" — https://affiliate-program.amazon.com/help/operating/policies [P]
- Standard Commission Income Statement (bảng phí + bounty) — https://affiliate-program.amazon.com/help/node/topic/GRXPHT8U84RAYDXZ [P]
- `/welcome/compare`: tải được nhưng trang chỉ trả về khung điều hướng, không có bảng phí (nội dung render bằng JS).

### A1. Mức hoa hồng chuẩn (Table 1) [P]

| Danh mục | Tỉ lệ |
|---|---|
| Digital Music, Physical Music, Handmade, **Digital Videos** | **5,00%** |
| Physical Books, Kitchen, Automotive | 4,50% |
| Amazon Fire TV Devices, Echo, Fire Tablet, Apparel, Watches... | 4,00% |
| Toys, Furniture, Home, Headphones, Beauty... | 3,00% |
| PC, PC Components, **DVD & Blu-Ray** | **2,50%** |
| Televisions, Digital Video Games | 2,00% |
| **Amazon Fresh**, Physical Video Games & Consoles, Grocery, Health & Personal Care | 1,00% |
| Gift Cards, Wireless Service Plans, Digital Kindle subscription... | 0,00% |
| **All Other Categories** (merch, poster, đồ chơi không thuộc nhóm trên...) | 4,00% |

Kết luận cho SceneFinder:
- **Thuê/mua phim số (Prime Video rent/buy) = "Digital Videos" 5,00%** trên Qualifying Revenue. Policies xác nhận sản phẩm số được tính khi "the customer purchases such a Product by streaming or downloading it from an Amazon Site". Ví dụ: thuê $3,99 → khoảng $0,20; mua $14,99 → khoảng $0,75.
- **DVD/Blu-ray = 2,50%**. Merch đa phần 3–4% tuỳ danh mục.
- **Gói thuê bao bị loại khỏi hoa hồng %**: "any Product purchased as a subscription unless otherwise provided in the Agreement" và "any Product subject to a Bounty Event" là Disqualified Purchases → Prime/Channels chỉ trả theo bounty cố định (A2).
- Lưu ý phiên: đơn hàng **sản phẩm số (kể cả "Amazon Prime Video") không kết thúc Session**; Session kết thúc khi "(x) 24 hours elapse from that click, (y) the customer places an order for a Product, other than a digital product ... or (z) the customer clicks through a Special Link ... that is not your Special Link".

### A2. Bounty hiện có (Special Commission Income) [P]

| Chương trình | Hành động | Bounty |
|---|---|---|
| Prime Free Trial / Prime Paid Membership / Young Adults / Prime Access / Prime Sign Up at Checkout | đăng ký trial hoặc mua membership | $12,00 |
| **Prime Video Free Trial** (amazon.com/gp/video/primesignup) | đăng ký Free Trial | **$2,00** |
| **Prime Video First Stream** (link tới trang Prime Video hợp lệ) | "Successful First Stream" | **$5,00** |
| **Prime Video Stream** (link tới trang Prime Video hợp lệ) | "Successful Stream" | **$0,25** |
| **Prime Video Add-on Subscriptions – Free Trial** (channels, vd Paramount+) | đăng ký trial | **$2,50** |
| **Prime Video Add-on Subscriptions – Paid** | mua subscription | **$3,00** |
| Audible Premium Plus Free Trial / Kindle Unlimited Free Trial / Music Unlimited | đăng ký | $5 / $3 / $3 |
| Bonus: Amazon Fresh first purchase (Prime customer) | đơn đầu | $1,00 |

- **Xem Prime Video CÓ thể sinh tiền**: khách hàng đủ điều kiện là "A Prime customer who meets the eligibility requirements for a Prime Video stream (Movies, TV Shows, Live Sports, and Live Events content **included with a Prime membership**)". Tức chỉ áp dụng cho nội dung *included with Prime*, không phải title thuê/mua (title thuê/mua đi theo 5%).
- Điều kiện chung: khách "clicks through a Special Link on your Site to a bounty-specific homepage" và "during the resulting Session the customer completes the bounty action". Bị loại nếu: "use of bots or automated software, **multiple Bounty Events by a single person, repetitive Bounty Events**, and Bounty Events that do not result from Special Links on your Site". Amazon quyết định "in its sole discretion".
- **CẦN XÁC MINH TRỰC TIẾP**: "eligibility requirements" cụ thể của First Stream/Stream (mỗi khách tính mấy lần, có cần là stream đầu tiên trong đời, thời lượng xem tối thiểu, có giới hạn/tháng) **không được công bố** trong văn bản đã tải. Đừng lập mô hình doanh thu dựa trên $0,25 × lượt click; hãy đo thực tế trong báo cáo Bounty của Associates Central. (Tham khảo: chương trình UK chỉ trả £1 cho "first ever stream" — [S] affiliate-program.amazon.co.uk/promotion/primevideo.)

### A3. Câu công bố bắt buộc [P]

- Agreement §5: "You must clearly and prominently state the following ... on your Site ...: **“As an Amazon Associate I earn from qualifying purchases.”**" Ngoài câu này, không được tuyên bố công khai khác về quan hệ với Amazon; không ngụ ý Amazon tài trợ/bảo chứng.
- Trang trợ giúp https://affiliate-program.amazon.com/help/node/topic/GPXFHVYZMTGPUMPE [P]: với mạng xã hội, câu trên "must be associated with your account"; cạnh từng link nên có "(paid link)", "#ad" hoặc "#CommissionsEarned"; "Associates may use Facebook's Branded Content tool."
- Áp dụng: câu chuẩn ở footer mọi trang + nhãn "(paid link)" sát từng nút Amazon (thoả luôn FTC, xem D1) + câu chuẩn trong phần Giới thiệu của mỗi Facebook Page có đăng link.

### A4. Giá, tình trạng có hàng, hình ảnh [P]

- Giá/availability: "your Site may only show prices and availability if: (a) we serve the link in which that price and availability data are displayed, or (b) you obtain Product pricing and availability data via **Creators API or PA API**".
- Dấu thời gian: "You will include a date/time stamp adjacent to your display of pricing or availability information ... if you ... refresh the Product Advertising Content ... less frequently than hourly", kèm disclaimer: "Product prices and availability are accurate as of the date/time indicated and are subject to change. Any price and availability information displayed on [relevant Amazon Site(s)] at the time of purchase will apply to the purchase of this product."
- Cache: "You will not store or cache Product Advertising Content consisting of an image, but you may store a link to [it] for up to 24 hours"; dữ liệu khác tối đa 24 giờ; ASIN lưu vô thời hạn.
- So sánh giá: nếu hiển thị giá Amazon "in any “comparison” format" với nơi bán khác thì phải hiện "lowest “new” price" (và used nếu có). Cấm "price tracking and/or price alerting functionality".
- Không dùng Program Content để quảng bá sản phẩm ngoài Amazon (6(z)); không hiển thị review/sao của Amazon trừ khi lấy qua API (6(t)); chỉ được resize ảnh giữ tỉ lệ (6(a)).
- **PA-API 5 đã bị khai tử**: "The Amazon Product Advertising API 5.0 (PA-API 5) has been deprecated and is being replaced by the Creators API." — https://affiliate-program.amazon.com/creatorsapi/docs/en-us/paapiv5-deprecation [P]. Đăng ký Creators API "is available only to associates who have referred qualified sales" và đã "final acceptance" — https://affiliate-program.amazon.com/creatorsapi/docs/en-us/onboarding/register-for-creators-api [P]. Ngưỡng số đơn/30 ngày và rate limit: **CẦN XÁC MINH TRỰC TIẾP**.
- Hệ quả triển khai:
  1. Giai đoạn đầu (chưa có API): **không hiển thị giá Amazon**, không lấy ảnh từ Amazon; nút dạng "Check price on Amazon (paid link)".
  2. **Không lấy giá thuê/mua Prime Video từ Watchmode/JustWatch để in lên site** — giá của sản phẩm Amazon chỉ được đến từ Amazon.
  3. Nhãn "có trên Prime Video" lấy từ bên thứ ba: điều khoản "availability" nhắm vào tình trạng sản phẩm Amazon; việc ghi catalog streaming từ nguồn ngoài là vùng xám → **CẦN XÁC MINH TRỰC TIẾP** với Associates support; giảm rủi ro bằng cách ghi "Streaming info by JustWatch/…, as of <ngày>" và không khẳng định giá.
  4. Poster phim lấy từ TMDB (không phải Program Content) thì theo điều khoản TMDB (B1), không theo điều khoản ảnh của Amazon.

### A5. Link: cloaking, redirect, rút gọn, offline/email/app, khai báo site, tracking ID [P trừ khi ghi khác]

- Redirect tự động bị loại hoa hồng: Disqualified Purchase (e) "a link that sends users indirectly to an Amazon Site via an intermediate site, **without requiring the customer to click on a link or take some other affirmative action on that intermediate site** (a “Redirecting Link”)".
- Cloak: "You will not cloak, hide, spoof, or otherwise obscure the URL of your Site containing Special Links (including by use of Redirecting Links)". Rút gọn: "You will not use a link shortening service, button, hyperlink or other ad placement in a manner that makes it unclear that you are linking to an Amazon Site."
- "All Special Links must be accessed directly from your Site"; "You must not encourage customers to bookmark your Special Links"; không được mở trang Amazon nếu không phải do khách bấm (6(q)); không frame/WebView (6(n)); hạn chế pop-up (6(o)).
- Link tới trang danh sách: "When linking to pages with Product lists you must have **additional original content on your Site that is relevant to the Special Link**. Product lists include **search results**..." → link tìm kiếm Prime Video (`/s?k=<tên phim>&i=instant-video&tag=`) chỉ đặt trên trang phim có nội dung gốc.
- Offline/email: cấm dùng Special Link "in connection with any printed material, ebook, mailing, or any oral solicitation"; được phép "in emails, SMS and direct messaging from your social media Sites; provided, that such communications are solicited (i.e., opted into...)".
- App/extension: cấm trên client-side software, set-top box, smart TV, trừ Approved Mobile Application.
- Khai báo site: "You must identify your Site(s) in your application"; thông tin "identification of your Site, is at all times complete, accurate, and up-to-date"; cấm "create links formatted with your Associates tag for, or display such links on, a site that is not your Site".
- Tracking ID: tối đa **100 Tracking ID/tài khoản** — [S] đoạn trích trang trợ giúp Amazon "How to create Tracking IDs" (https://affiliate-program.amazon.com/help/node/topic/GS4DGSRUYG5BX8E3), chưa tải trực tiếp → **CẦN XÁC MINH TRỰC TIẾP**. Cấm gắn tag theo người dùng: "Under no circumstances may you associate any sub-tag ... with a specific end user of your Site" [P]. → 1 tracking ID cho mỗi Facebook Page/vị trí là hợp lệ (35 trang < 100); **không** sinh tag động theo visitor.
- Hệ quả triển khai: link `https://www.amazon.com/...?...&tag=xxx-20` trực tiếp, `rel="sponsored nofollow"`, chữ trên nút có "Amazon"; **không** dùng `/go/xyz` 302, bit.ly, hay trang trung gian tự chuyển hướng. Link rút gọn của chính Amazon (amzn.to) là công cụ Amazon cấp.

### A6. Quy tắc 3 đơn / 180 ngày

- https://affiliate-program.amazon.com/help/node/topic/G8TW5AE9XL2VX9VM (Application Review Process) [P]: xét duyệt "once you've driven qualified sales (**we require at least three within the first 180 days**)"; "personal orders do not qualify"; bị từ chối thì "we aren't able to reassess an application once it's been rejected".
- Cùng trang: MXH được chấp nhận gồm "Facebook (including open group pages and fan pages, but excluding personal pages)", cần "a substantive number of organic followers/likes (in most cases, at least 500)", công khai, và phải "clearly list your social media page's exact URL"; website cần nội dung gốc (gợi ý ≥10 bài) và mới trong ~60 ngày.
- Policies [P]: bị từ chối vì lý do khác ngoài nội dung, hoặc bị chấm dứt do vi phạm → "cannot attempt to re-join ... without our advance authorization".

### A7. Traffic từ Facebook Page và site trung gian

- Mô hình **Facebook post → trang SceneFinder → người dùng tự bấm link Amazon** hợp lệ theo định nghĩa Redirecting Link (có "affirmative action" trên site trung gian). Mô hình post → URL tự nhảy sang Amazon thì không.
- Đăng thẳng link Amazon lên Facebook chỉ hợp lệ khi **Page đó đã khai báo là Site** trong tài khoản (A5/A6) và có câu công bố.
- Rủi ro lớn nhất: Site bị coi là "unsuitable" nếu "(h) otherwise violate any intellectual property rights" [P]. Amazon có quyền "review, monitor, crawl, and otherwise investigate your Site". 35 Page đăng clip phim không có bản quyền, nếu khai là Site hoặc là nguồn traffic chính, là rủi ro khoá tài khoản và mất hoa hồng chưa trả. Mức độ Amazon xét nguồn traffic gián tiếp: **CẦN XÁC MINH TRỰC TIẾP**.
- Quảng cáo trả tiền: được chạy ads dẫn về site của mình; cấm đấu thầu từ khoá thương hiệu Amazon và cấm ads dẫn thẳng tới Amazon (Prohibited Paid Search Placement).
- Cấm claim hoa hồng kép: "attempting to claim commissions from both Amazon Associates and another program using the same traffic" (ví dụ ghép link affiliate khác).

### A8. Traffic ngoài Mỹ, associate tại Việt Nam, thuế

- OneLink [S, đoạn trích trang trợ giúp Amazon https://affiliate-program.amazon.com/help/node/topic/G84KVZ7BTNXHF4UH]: chuyển khách quốc tế sang store địa phương; phải đăng ký Associates ở từng nước và liên kết store ID; link qua trình rút gọn bên thứ ba không được redirect. Danh sách nước hiện hành: **CẦN XÁC MINH TRỰC TIẾP**. Việt Nam không có store Amazon → click từ VN gần như không sinh doanh thu. Bounty Prime Video ở trên là của chương trình US ("Bounty Events are available in select countries").
- Associate ở Việt Nam: Agreement Schedule 1 chỉ ánh xạ "United States → Amazon.com Services LLC → amazon.com", **không có điều khoản cấm theo quốc tịch/nơi cư trú** trong văn bản đã tải [P]; Policies có trường IBAN/BIC cho direct deposit, mức tối thiểu Deposit $10, Gift Card $10, Check $100 (phí check $15) [P]. Việc ngân hàng Việt Nam có được hỗ trợ direct deposit hay không: **CẦN XÁC MINH TRỰC TIẾP** trong Associates Central.
- Thuế: Agreement Schedule 3 [P]: "We may deduct or withhold any taxes ..."; không nộp thông tin thuế thì Amazon "hold your commission income". Trang https://affiliate-program.amazon.com/help/node/topic/GPFZ6W6CF4E5BD9V [P]: "The US Internal Revenue Service requires Amazon to withhold **up to 30%** from non-US associates earning referral commissions in the US unless the associate can provide a completed **W-8BEN** with a valid claim of treaty benefits." Đoạn trích trợ giúp khác [S]: là thành viên chương trình US không tự động nghĩa là thu nhập có nguồn Mỹ (ví dụ associate ở UK đăng link tới site Mỹ).
- **CẦN XÁC MINH TRỰC TIẾP** (hỏi kế toán): hiệp định thuế Mỹ–Việt Nam có đang hiệu lực để claim treaty hay không (theo hiểu biết của người viết là đã ký 2015 nhưng chưa có hiệu lực — chưa kiểm chứng trong phiên này); khai dịch vụ thực hiện 100% ngoài Mỹ trong tax interview để mức khấu trừ là 0%; nghĩa vụ thuế TNCN/TNDN tại Việt Nam.

### A9. Click khuyến khích, bot, tự mua, cookie [P]

- "You will not offer any person or entity any consideration, reward, or incentive (including any money, rebate, discount, points, donation...) for using Special Links."
- "You will not artificially generate clicks or impressions on your Site or create Sessions on an Amazon Site, whether by way of a robot or software program or otherwise."
- "You will not directly or indirectly purchase any Product(s) or take a Bounty Event action through Special Links ... and you will not permit, request or encourage any of your friends, relatives, employees, contractors, or business relations to [do so]."
- Cửa sổ: 24 giờ từ lúc click; nếu bỏ vào giỏ trong Session thì đơn hoàn tất "no later than 89 days after their initial click-through" vẫn tính; sản phẩm phải được giao/stream/thanh toán "within 180 days of the purchase".
- Thanh toán: "approximately 60 days following the end of each calendar month".
- Cấm dùng Special Links/Program Content "to develop machine learning models" khi chưa có chấp thuận bằng văn bản.

---

## B. Nguồn metadata phim & dữ liệu streaming

### B1. TMDB

- API Terms of Use (cập nhật 20/10/2023) — https://www.themoviedb.org/api-terms-of-use [P]:
  - "The license in Paragraph 1.A above **does not permit any commercial use** of TMDB, the TMDB APIs, or TMDB Content." Thương mại cần thoả thuận riêng, "may be subject to ... payment of fees".
  - Attribution: "You must use the TMDB logo to identify Your use of TMDB..."; thông báo: "This [website...] uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB."; logo TMDB "must be less prominent than the logos or marks" của ứng dụng.
  - Cấm: "Cache, for longer than **6 months**, any information obtained through or from TMDB"; "Use TMDB as an image hosting service for banner advertisements, graphics, etc."; dùng cho/huấn luyện hệ thống ML/AI.
- FAQ — https://developer.themoviedb.org/docs/faq [P]: "Your project is considered commercial if the primary purpose is to create revenue for the benefit of the owner."; miễn phí "for non-commercial purposes as long as you attribute TMDB"; thương mại liên hệ sales@themoviedb.org (nêu quốc gia); "We do not claim ownership of any of the images or data in the API"; logo "should not be modified in color, aspect ratio, flipped or rotated".
- Rate limit — https://developer.themoviedb.org/docs/rate-limiting [P]: "somewhere in the 40 requests per second range", có thể đổi, tôn trọng 429.
- Watch providers — https://developer.themoviedb.org/reference/movie-watch-providers [P]: "In order to use this data you must attribute the source of the data as **JustWatch**."; endpoint "is *not* going to return full deep links" — chỉ trả URL trang watch trên TMDB theo quốc gia.
- Logo/attribution — https://www.themoviedb.org/about/logos-attribution [P].
- Đánh giá: SceneFinder (affiliate, vì lợi nhuận) **là dự án thương mại → cần thoả thuận thương mại với TMDB trước khi chạy thật**. Giá không công bố → **CẦN XÁC MINH TRỰC TIẾP** qua sales@themoviedb.org. Poster/still thuộc bản quyền hãng phim; TMDB không cấp quyền sở hữu → dùng ở mức minh hoạ, hotlink/CDN theo cấu hình TMDB, có quy trình gỡ theo yêu cầu.

### B2. OMDb

- https://www.omdbapi.com/ [P]: "All content licensed under **CC BY-NC 4.0**."; "The Poster API is only available to patrons."
- https://www.omdbapi.com/legal.htm [P]: "you may not use the Site or any Contributions or Materials in connection with any commercial endeavors"; "You may not build a business utilizing the Contributions, whether or not for profit."
- Giới hạn key miễn phí 1.000 request/ngày và mức Patreon: [S], không ghi trên trang đã tải → **CẦN XÁC MINH TRỰC TIẾP**.
- Đánh giá: **không dùng cho site thương mại** nếu không có cho phép bằng văn bản của chủ OMDb.

### B3. IMDb

- Non-Commercial Datasets — https://data.imdb.com/non-commercial-datasets/ (redirect từ developer.imdb.com) [P]: "Subsets of IMDb data are available for access to customers for **personal and non-commercial use**."; thương mại: "Contact us".
- Bản thương mại (IMDb data licensing, phân phối qua AWS Data Exchange) và giá: không tải được nguồn gốc trong phiên này → **CẦN XÁC MINH TRỰC TIẾP** (developer.imdb.com). Không scrape IMDb; không hiển thị điểm IMDb nếu chưa có licence.

### B4. API tình trạng streaming

| Nguồn | Giá / hạn mức | Thương mại & deep link | Trạng thái nguồn |
|---|---|---|---|
| **Watchmode** — https://api.watchmode.com/pricing | Developer: miễn phí, 2.500 credit/tháng, tối đa 3 quốc gia. Startup **$349/tháng**, 40.000 credit. Business **$599/tháng**, 100.000 credit. Enterprise: báo giá | Free: **chỉ phi thương mại**, bắt buộc ghi nguồn + link Watchmode, cache phải làm mới/xoá trong 30 ngày, không có deep link. Bản trả phí: thương mại, có deep link, không bắt buộc attribution | [P] (đọc qua công cụ tóm tắt; kiểm lại con số trước khi mua) |
| **Movie of the Night – Streaming Availability API** (RapidAPI) | Không tải được: movieofthenight.com trả HTTP 502; trang pricing RapidAPI render bằng JS | Mô tả công khai: ~60 quốc gia, có deep link [S]; điều khoản thương mại chưa đọc được | **CẦN XÁC MINH TRỰC TIẾP** (rapidapi.com/movie-of-the-night-movie-of-the-night-default/api/streaming-availability/pricing) |
| **JustWatch** — apis.justwatch.com/docs, partners.justwatch.com/legal/termsofuse | Không có API công khai; Partner API cấp token sau hợp đồng; liên hệ data-partner@justwatch.com | Điều khoản widget: chỉ "private, non-commercial use"; đối tác phải gắn link có thương hiệu JustWatch; API không chính thức dùng thương mại có rủi ro pháp lý | [S] (đoạn trích trang JustWatch, chưa tải toàn văn) |
| **Reelgood for Business** — https://data.reelgood.com | Không niêm yết giá; phụ thuộc metadata, dịch vụ, tần suất, cách giao (REST/S3) | Licence doanh nghiệp, có "Streaming Availability & Deeplinks" | [S] trang marketing của Reelgood |
| **Utelly** (RapidAPI) | Basic $0, 1.000 request/tháng, $0,01/request vượt mức | Điều khoản thương mại và tình trạng duy trì chưa rõ | [S] không rõ ngày → **CẦN XÁC MINH TRỰC TIẾP** |

Khuyến nghị giá trị tốt nhất:
1. **MVP**: TMDB `watch/providers` (sau khi có thoả thuận thương mại TMDB) + ghi "Streaming data by JustWatch". Biết phim có trên Prime Video/rent/buy tại US mà không tốn thêm phí. Không có deep link, nhưng **link Amazon tự dựng được** (link tìm kiếm Prime Video có tag, hoặc ASIN lấy từ Creators API khi đủ điều kiện) nên deep link của bên thứ ba không phải thứ thiết yếu cho doanh thu Amazon.
2. **Khi cần deep link tới dịch vụ khác và dữ liệu "leaving soon"**: Watchmode Startup $349/tháng — chỉ hợp lý khi doanh thu đã vượt mức này; phương án rẻ hơn là Movie of the Night nếu xác minh được giá và quyền thương mại.
3. Không dùng: OMDb, IMDb datasets, API JustWatch không chính thức, bản free của Watchmode (đều cấm thương mại).

---

## C. Meta / Facebook

Lưu ý nguồn: các trang Business Help Center (Partner Monetization Policies, Content Monetization Policies https://www.facebook.com/business/help/1348682518563619, Branded Content https://www.facebook.com/business/help/788160621327601) **chỉ trả về tiêu đề khi tải** (cần JS/đăng nhập). Nội dung dưới đây lấy từ bài chính thức của Meta trên about.fb.com và creators.facebook.com [P]; câu chữ chính xác của các policy: **CẦN XÁC MINH TRỰC TIẾP**.

### C1. Nội dung "unoriginal" / clip phim đăng lại

- "Rewarding Original Creators on Facebook" (12–13/03/2026) — https://about.fb.com/news/2026/03/rewarding-original-creators-on-facebook/ [P]:
  - Original: "Content filmed or produced directly by a creator or owner of a Profile or Page". Có dùng chất liệu bên thứ ba vẫn tính là original khi "the focus is an on-screen presence from a creator presenting something genuinely new".
  - Unoriginal: chỉ react, watch-along, ghép clip, thuật lại "without adding anything meaningful"; "Content that is duplicative or involves minor edits to another creator's post"; re-upload; chỉnh sửa giá trị thấp như viền, caption, đổi tốc độ.
  - Hậu quả: "will likely be deprioritized in Feed and Reels"; tài khoản tiếp tục đăng chủ yếu nội dung unoriginal "may see their account deemed non-recommendable and demonetized". Có quyền appeal.
  - Công cụ content protection tự bảo vệ reel gốc; đăng ký qua Rights Manager.
- "Combating unoriginal content" (14/07/2025) — https://creators.facebook.com/blog/combating-unoriginal-content [P]: tài khoản tái sử dụng sai nhiều lần có thể "lose access to Facebook monetization programs for a period of time" và "reduced distribution on everything they share"; "simply stitching together clips or adding your watermark does not qualify as meaningful enhancement"; được dùng khi có "creative editing, voiceover or commentary".
- Bản quyền: ngoài chính sách originality, clip phim là tác phẩm của hãng phim. Hãng có thể khớp nội dung qua Rights Manager để chặn, gỡ hoặc nhận doanh thu; gỡ theo DMCA có thể dẫn tới hạn chế hoặc xoá Page (cơ chế chi tiết: **CẦN XÁC MINH TRỰC TIẾP** tại Meta Rights Manager Help). Fair use là lập luận theo từng trường hợp, không phải quyền mặc định.
- Tác động tới SceneFinder: 35 Page clip phim là **điểm yếu kép** — mất reach/monetization phía Meta (C1) và rủi ro "unsuitable site" phía Amazon (A7). Giảm rủi ro: clip ngắn có bình luận/phân tích/voiceover của mình, ưu tiên trailer chính thức được phép nhúng, không re-upload nguyên cảnh.

### C2. Link affiliate, Branded Content, nhãn "Paid partnership"

- Định nghĩa của Meta (tài liệu developer, cập nhật 27/04/2026) [S]: "Branded content posts are any content that features or is influenced by a brand partner for an exchange of value." — https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/branded-content
- Amazon [P] (A3): "Associates may use Facebook's Branded Content tool" — là tuỳ chọn, không thay cho câu công bố Amazon.
- Bài có link affiliate có **bắt buộc** gắn nhãn "Paid partnership" hay không (và có cần tag đối tác): các nguồn thứ cấp mâu thuẫn → **CẦN XÁC MINH TRỰC TIẾP** tại Branded Content Policies.
- Giới hạn số bài có link đối với Page/Profile và việc giảm phân phối cho bài có link ngoài: không có nguồn gốc xác nhận trong phiên này → **CẦN XÁC MINH TRỰC TIẾP** (đo bằng thử nghiệm link trong caption so với link trong bình luận).
- Thực hành an toàn: mọi bài có link kiếm tiền ghi rõ ngay trong caption ("#ad" / "paid link – as an Amazon Associate I earn from qualifying purchases"), không dựa riêng vào nhãn của nền tảng (xem D1).

---

## D. FTC và UK GDPR/PECR

### D1. FTC Endorsement Guides — link affiliate

Nguồn: "FTC's Endorsement Guides: What People Are Asking" — https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking [P]. (Toàn văn 16 CFR Part 255 trên ecfr.gov không tải được do bị chuyển hướng chặn bot; định nghĩa "clearly and conspicuously" ở §255.0(f): **CẦN XÁC MINH TRỰC TIẾP**.)

- Phải công bố quan hệ với nhà bán lẻ "clearly and conspicuously on your site"; "The closer the disclosure is to your recommendation, the better."
- "A single disclosure on your home page won't be sufficient."; công bố dạng hyperlink "is easily avoidable".
- Chữ "affiliate link" đứng một mình có thể không đủ rõ; nút "buy now" không đủ; **"paid link" đặt ngay cạnh link được coi là đủ**; "commissionable link" "probably not a clear disclosure".
- Video: công bố "both in the videos and in the description near the links".
- Công cụ của nền tảng: "just because a platform offers this feature is no guarantee" là đủ; trách nhiệm "rests with the influencer and the brand – not the platform".
- Áp dụng: (1) dòng công bố ngắn phía trên khối "Where to watch" của mỗi trang phim, không đặt riêng ở footer; (2) "(paid link)" cạnh từng nút Amazon; (3) caption Facebook có công bố ở dòng đầu, không giấu sau "See more"; (4) hiển thị rõ trên mobile.

### D2. Analytics không cookie, băm IP — UK GDPR/PECR

Nguồn: ICO "Guidance on the use of storage and access technologies" (bản cuối công bố 29/04/2026, đã cập nhật theo Data (Use and Access) Act 2025) — https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/ [P]; tin công bố: https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2026/04/final-storage-and-access-technologies-guidance-published/ [S].

- PECR áp dụng theo hành vi **lưu trữ/truy cập thông tin trên thiết bị** người dùng, không phụ thuộc công nghệ (cookie, pixel, fingerprinting đều thuộc phạm vi).
- Ngoại lệ "statistical purposes" (không cần consent) khi: "the sole purpose of the storage or access is to enable the person" thu thập thống kê về việc sử dụng dịch vụ; cung cấp "clear and comprehensive information about the purpose"; có "a 'simple and free' means to object" và "must not solely rely on browser settings"; chỉ dùng "for the purpose of improving your service or website"; nhà cung cấp analytics phải là processor.
- Vẫn cần consent: theo dõi/profiling "individual visitors or categories of visitors", kể cả "based on their IP address"; "Device fingerprinting techniques for online advertising purposes".
- UK GDPR: nếu analytics thu dữ liệu cấp cá nhân là personal data thì "you must also comply with the UK GDPR". IP băm vẫn nên coi là dữ liệu cá nhân đã giả danh (pseudonymised): cần cơ sở pháp lý (thường là legitimate interests kèm đánh giá), thông báo trong privacy policy, thời hạn lưu ngắn.
- Áp dụng cho SceneFinder (đối tượng chính là US, khách UK chỉ ngẫu nhiên): analytics phía server không ghi/đọc gì trên thiết bị, salt đổi hằng ngày, không lưu IP thô, không dựng hồ sơ từng người, không chia sẻ cho quảng cáo → nhiều khả năng **không cần banner consent**; vẫn cần mô tả trong privacy policy và có cách opt-out đơn giản. Kết luận chắc chắn về việc hướng dẫn ICO xử lý phân tích log phía server thuần tuý thế nào: **CẦN XÁC MINH TRỰC TIẾP** (không phải tư vấn pháp lý). Amazon cũng yêu cầu privacy policy nêu việc bên thứ ba (kể cả Amazon) có thể đặt cookie (Policies, Participation Requirements 5(e)) [P].
- Chưa nghiên cứu trong phiên này: luật riêng tư các bang Mỹ (CCPA/CPRA...) — nên kiểm tra vì đối tượng chính ở US.

---

## Checklist trước khi bật affiliate link

Tài khoản & pháp lý
- [ ] Khai báo **đầy đủ URL chính xác** của website và mọi Facebook Page sẽ đăng link Amazon trong Associates Central; cập nhật khi thêm/bớt Page.
- [ ] Quyết định Page nào đăng link Amazon trực tiếp; Page có nội dung clip rủi ro bản quyền thì chỉ dẫn về site, và rà lại nội dung trước khi khai báo.
- [ ] Hoàn tất tax interview (W-8BEN), chọn phương thức thanh toán khả dụng tại Việt Nam; hỏi kế toán về treaty và nguồn thu nhập.
- [ ] Lập kế hoạch đạt **3 đơn hợp lệ trong 180 ngày** (không tự mua, không nhờ người quen mua).
- [ ] Gửi email sales@themoviedb.org xin thoả thuận thương mại TMDB; lưu văn bản chấp thuận.

Công bố
- [ ] Footer mọi trang: "As an Amazon Associate I earn from qualifying purchases."
- [ ] "(paid link)" cạnh từng nút/link Amazon; dòng công bố phía trên khối "Where to watch".
- [ ] Facebook: câu công bố trong phần About của Page + "#ad"/"paid link" ở dòng đầu caption có link kiếm tiền.
- [ ] Trang About/Disclosure + Privacy Policy (cookie bên thứ ba, analytics băm IP, opt-out).
- [ ] Attribution: logo + câu thông báo TMDB (logo nhỏ hơn logo site); "Streaming data by JustWatch" nơi hiển thị nhà cung cấp.

Kỹ thuật link
- [ ] Link Amazon trực tiếp `amazon.com/...&tag=<id>-20`, `rel="sponsored nofollow"`, chữ trên nút có "Amazon"/"Prime Video".
- [ ] Không redirect tự động, không `/go/` 302, không bit.ly, không iframe/WebView, không tự mở tab Amazon.
- [ ] Link tìm kiếm Prime Video chỉ nằm trên trang có nội dung gốc liên quan tới phim đó.
- [ ] Một tracking ID cho mỗi Page/vị trí (tối đa 100); không sinh tag theo người dùng.
- [ ] Không đưa link Amazon vào email chưa opt-in, PDF/ebook, tài liệu in, extension, app chưa được duyệt.
- [ ] Không thưởng/điểm/quà cho việc bấm link; chặn bot và không tự click.

Giá, ảnh, dữ liệu
- [ ] Không hiển thị giá Amazon (kể cả giá thuê/mua Prime Video từ nguồn thứ ba) cho tới khi có Creators API; khi có: timestamp + disclaimer, cache ≤24 giờ, không cache ảnh.
- [ ] Không có tính năng theo dõi/cảnh báo giá; không lập bảng so sánh giá Amazon với nơi khác.
- [ ] Không dùng ảnh/review/sao lấy từ Amazon ngoài API; poster lấy từ TMDB theo điều khoản TMDB.
- [ ] Cache dữ liệu TMDB ≤6 tháng; tôn trọng rate limit (~40 req/s, xử lý 429).
- [ ] Không dùng OMDb, IMDb datasets, Watchmode free, API JustWatch không chính thức cho bản thương mại.

Xác minh còn treo (CẦN XÁC MINH TRỰC TIẾP)
- [ ] Điều kiện chi tiết bounty Prime Video First Stream ($5) / Stream ($0,25); đo bằng báo cáo Bounty thực tế.
- [ ] Ngưỡng truy cập và rate limit của Creators API; giới hạn 100 tracking ID; danh sách nước OneLink.
- [ ] Hỏi Associates support: hiển thị "available on Prime Video" từ dữ liệu bên thứ ba có được không; traffic từ Facebook Page clip phim có ảnh hưởng xét duyệt không.
- [ ] Giá TMDB commercial; giá và điều khoản Movie of the Night; tình trạng Utelly.
- [ ] Câu chữ hiện hành của Meta Partner/Content Monetization Policies, Branded Content Policies (nhãn Paid partnership cho link affiliate), giới hạn bài có link.
- [ ] Luật riêng tư bang Mỹ và kết luận PECR cho analytics phía server.
