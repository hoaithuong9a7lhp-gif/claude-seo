# SceneFinder — Nghiên cứu insight người dùng (01)

Ngày nghiên cứu: 2026-12-14. Phạm vi: người xem mobile đến từ Facebook Reels (US, UK, CA, AU) hỏi "what movie is this?", "where can I watch this?", "is this on Netflix/Prime?", "what episode?", "movies like this?".

Quy ước độ tin cậy của nguồn:
- **[Đã mở]** = đã mở trang gốc và đọc số liệu.
- **[Kết quả tìm kiếm]** = chỉ thấy số liệu trong trích dẫn kết quả tìm kiếm, chưa mở được trang gốc (403/404/redirect). Nên mở lại để xác nhận trước khi dùng công khai.
- Mọi điều không có nguồn đều nằm ở mục 5 "Giả thuyết cần kiểm chứng".

---

## 1. Tóm tắt (10 gạch đầu dòng)

1. **Tìm phim tốn thời gian và ngày càng tệ hơn**: người xem Mỹ mất trung bình 12 phút để tìm thứ để xem (2025), tăng từ 10.5 phút (2023); 19% bỏ luôn phiên xem nếu tìm không ra, nhóm 18-24 là 29% (Gracenote).
2. **Nhu cầu "where to watch" là nhu cầu có thật, được đo**: 66% người được hỏi muốn một guide duy nhất cho mọi dịch vụ và cách xem một chương trình cụ thể đang có ở đâu (Gracenote 2025). 56% muốn cách dễ hơn để theo dõi phim mới trên các nền tảng (Hub 2026).
3. **Clip/trailer là nguồn khám phá lớn thứ hai**: 29% "new favorite shows" đến từ người quen, 21% từ trailer hoặc clip, chỉ 14% từ gợi ý của chính nền tảng streaming (Hub 2026, US).
4. **Người trẻ đi từ mạng xã hội sang SVOD**: 56% thế hệ trẻ (Gen Z + millennials) xem phim/show trên SVOD sau khi nghe creator nói về nó; 53% nói mạng xã hội gợi ý xem gì tốt hơn (Deloitte 2025, US).
5. **Áp lực chi phí làm câu hỏi "is this on Netflix/Prime?" quan trọng**: hộ gia đình Mỹ trả trung bình 4 dịch vụ SVOD, $69/tháng; 39% đã hủy ít nhất một dịch vụ trong 6 tháng; 47% cho rằng mình trả quá nhiều (Deloitte 2025).
6. **Traffic social nông hơn search**: social trung bình 1.4 pageview và 34.4 giây engaged time mỗi phiên — thấp nhất trong mọi nguồn; riêng Facebook 1.2 pageview và 38.3 giây (Chartbeat 2025, site tin tức). Trang đích phải trả lời xong trong màn hình đầu tiên.
7. **Tốc độ là tiền**: cải thiện 0.1 giây tốc độ mobile gắn với +8.4% conversion (retail), +10.1% (travel), +7% pageview (lead-gen) (Deloitte/55 cho Google, dữ liệu 2019).
8. **Facebook mở link trong in-app browser**: Meta chèn JavaScript riêng vào trang bên thứ ba, không có content blocker/extension, và Meta nói không có cách opt-out (Felix Krause, 2022). Đăng nhập Google OAuth bị chặn trong embedded webview (Google, 2021).
9. **Link trên Facebook gần như không có reach tự nhiên và đang bị giới hạn**: bài có link chỉ chiếm 1.3% lượt xem Feed tại Mỹ (Meta, Q1 2026); Meta thử nghiệm giới hạn 2 bài có link/tháng cho Page và professional mode không trả phí (12/2025, mở rộng 9/2026). Link trong comment được Meta xác nhận là không bị giới hạn trong đợt thử 12/2025.
10. **Niềm tin phụ thuộc vào minh bạch và không quảng cáo lừa**: FTC nói chỉ ghi "affiliate link" hoặc đặt nút "buy now" là chưa đủ; popup, prestitial, mật độ quảng cáo trên 30% và sticky ad trên 30% màn hình vi phạm Better Ads Standards trên mobile.

---

## 2. Phát hiện có nguồn

### 2.1 Cách người ta nhận diện phim từ clip mạng xã hội

| # | Phát hiện | Nguồn |
|---|---|---|
| A1 | Trong 10 "new favorite shows", 7 đến từ 4 nguồn: người quen 29%, trailer hoặc clip 21%, quảng cáo/promo 20%, gợi ý của nền tảng 14%. Khảo sát "Conquering Content" 2026, 1,601 người Mỹ 16-74 tuổi, 10/2026. | [Đã mở] https://senalnews.com/en/data/hub-research-viewers-still-struggle-to-find-content-despite-ai-search-growth |
| A2 | 41% người xem dùng công cụ AI (ChatGPT, Claude, Google AI) để tìm show; 54% ở nhóm 16-34. 57% người dùng AI nói nó tốt hơn search engine truyền thống. | [Đã mở] cùng URL A1 |
| A3 | 24% người 16-24 tuổi nói khám phá yêu thích mới nhất của họ là một show cũ/kinh điển, so với 11% ở nhóm 35+. Có ích cho clip sitcom cũ. | [Đã mở] cùng URL A1 |
| A4 | 56% thế hệ trẻ xem TV show/phim trên SVOD sau khi nghe creator online nói; 53% nói nhận gợi ý xem gì tốt hơn từ mạng xã hội. 56% Gen Z và 43% millennials thấy nội dung social "relevant" hơn TV/phim. n=3,595 người Mỹ, 10/2024. | [Đã mở] https://www.deloitte.com/us/en/insights/industry/technology/digital-media-trends-consumption-habits-survey/2025.html |
| A5 | Trên TikTok (khảo sát do TikTok đặt, AYTM, 10/2023, n=1,000 người dùng TikTok Mỹ 18+): 34% "TikTok moviegoers" nói TikTok là nguồn dẫn họ xem một phim mới trên streaming; 58% nói "sneak peeks" ảnh hưởng quyết định ra rạp; 62% nói trailer ảnh hưởng. "Movies & TV" là danh mục được xem nhiều thứ 4 (dữ liệu nội bộ TikTok, US, 1/2023). **Lưu ý: nguồn có lợi ích thương mại, chỉ nên coi là định hướng.** | [Đã mở] https://ads.tiktok.com/business/en-US/blog/movie-marketing-research-ticket-sales |
| A6 | 48% người xem Gen Alpha/Gen Z (13-24) biết đến tựa phim qua trailer trên mạng xã hội; 68% người xem ra ít nhất một phần quyết định xem gì ở ngoài app TV. | [Kết quả tìm kiếm] https://www.emarketer.com/content/streamers-lose-content-discovery-influence-social-media-shapes-viewing-choices |
| A7 | r/tipofmytongue (cộng đồng nhờ nhận diện phim/nhạc/sách quên tên) đạt mốc 1 triệu thành viên vào 1/2020 theo thông báo của mod. Chưa lấy được số hiện tại (Reddit chặn fetch). | [Kết quả tìm kiếm] https://lr.in.psf.lt/r/tipofmytongue/comments/es1s3g/mod_feedback_thread_congrats_on_reaching_1/ff9kd41/?context=3 |
| A8 | r/MovieSuggestions khoảng 1.9 triệu thành viên (thư mục bên thứ ba, số liệu xấp xỉ, biên soạn 26/11/2026). | [Đã mở] https://thehiveindex.com/communities/r-moviesuggestions/ |
| A9 | Tồn tại bộ dữ liệu học thuật "tip-of-my-tongue known-item search" (Webis, cỡ 1M-10M bản ghi) lấy từ các câu hỏi dạng này — cho thấy đây là một kiểu truy vấn đủ lớn để ngành information retrieval nghiên cứu riêng. Chưa đọc được tỉ lệ phim trong đó. | [Đã mở] https://huggingface.co/datasets/webis/tip-of-my-tongue-known-item-search |

Không tìm được nguồn nào đo trực tiếp hành vi comment "movie name?" trên Reels, cũng không xác nhận được quy mô r/whatisthismovie → xem mục 5.

### 2.2 Mệt mỏi khi tìm phim và quá tải subscription

| # | Phát hiện | Nguồn |
|---|---|---|
| B1 | Mỹ: 12 phút tìm thứ để xem (2025), tăng từ 10.5 phút giữa 2023. Toàn cầu 14 phút. 19% bỏ phiên xem khi tìm thất bại; 29% ở nhóm 18-24. 45% nói trải nghiệm streaming "overwhelming". 49% sẵn sàng hủy dịch vụ vì khó tìm thứ để xem. 66% muốn một guide duy nhất và cách xem chương trình cụ thể nằm ở đâu. n=3,000 tại US, UK, Đức, Pháp, Brazil, Mexico. | [Đã mở] https://gracenote.com/newsroom/new-gracenote-report-highlights-impact-of-ineffective-content-discovery-on-consumer-happiness-with-streaming/ |
| B2 | 2023: "10.5 minutes per session deciding what to watch"; "one in five" bỏ phiên xem. Số tựa video tại US, UK, CA, Mexico, Đức tăng từ 1.9 triệu (7/2021) lên 2.7 triệu (6/2023); 86.7% có trên streaming; gần 40,000 kênh FAST, nhà cung cấp và aggregator. | [Đã mở] https://www.nielsen.com/news-center/2023/nielsens-state-of-play-report-delivers-new-insights-as-streamings-next-evolution-brings-content-discovery-challenges-for-viewers |
| B3 | Hộ gia đình Mỹ có SVOD trả trung bình 4 dịch vụ (Gen Z/millennials: 5), chi phí tăng 13% từ $61 lên $69/tháng. 39% hủy ít nhất một SVOD trong 6 tháng (Gen Z/millennials trên 50%). 41% nói nội dung SVOD không đáng giá; 47% nói trả quá nhiều; tăng giá $5 khiến 60% có khả năng hủy dịch vụ yêu thích. | [Đã mở] https://www.deloitte.com/us/en/insights/industry/technology/digital-media-trends-consumption-habits-survey/2025.html |
| B4 | 47% người tiêu dùng thấy khó phân biệt nội dung độc quyền của từng dịch vụ (tăng từ 41% năm 2025). 56% muốn cách dễ hơn để theo dõi phim mới trên các nền tảng. 40% người 16-34 coi việc biết độ dài series trước khi bắt đầu là rất quan trọng. | [Đã mở] https://senalnews.com/en/data/hub-research-viewers-still-struggle-to-find-content-despite-ai-search-growth |
| B5 | JustWatch tự công bố hơn 60 triệu người dùng hàng tháng tại 140 thị trường (9/2025); các thông cáo khác của chính hãng ghi 45-50 triệu → con số không nhất quán, chỉ dùng để nói "thị trường where-to-watch đã được chứng minh". | [Kết quả tìm kiếm] https://www.streamtvinsider.com/content/justwatch-tv-debuts-30-content-partners-aims-100m-users |

### 2.3 Mobile và in-app browser

| # | Phát hiện | Nguồn |
|---|---|---|
| C1 | Cải thiện 0.1 giây tốc độ mobile: retail conversion +8.4%, chi tiêu +9.2%; travel conversion +10.1%; lead-gen pageview +7%, gửi form +21.6%. 37 site thương hiệu Âu-Mỹ, hơn 30 triệu phiên, đo cuối 2019; Google đặt hàng, 55 và Deloitte thực hiện. Là tương quan quan sát, không phải thí nghiệm ngẫu nhiên; không có vertical giải trí. | [Đã mở] https://web.dev/case-studies/milliseconds-make-millions |
| C2 | "53% of visits are abandoned if a mobile site takes longer than 3 seconds to load"; xác suất bounce tăng 113% khi thời gian tải từ 1 lên 7 giây (Think with Google, dữ liệu 2016-2017 — cũ). | [Kết quả tìm kiếm] https://www.marketingdive.com/news/google-53-of-mobile-users-abandon-sites-that-take-over-3-seconds-to-load/426070/ và https://thinkwithgoogle.com/intl/en-gb/marketing-strategies/app-and-mobile/mobile-page-speed-new-industry-benchmarks |
| C3 | Facebook, Instagram, Messenger trên iOS mở link ngoài trong in-app browser riêng và chèn script `pcm.js` của Meta vào trang bên thứ ba. Meta nói script giúp tôn trọng lựa chọn ATT và **không có cách opt-out** khỏi in-app browser. Content blocker/extension không hoạt động trong đó. Người dùng thoát bằng menu ba chấm → mở trong Safari. (Bài 8/2022 — hành vi hiện tại cần kiểm lại.) | [Đã mở] https://krausefx.com/blog/ios-privacy-instagram-and-facebook-can-track-anything-you-do-on-any-website-in-their-in-app-browser |
| C4 | Google chặn OAuth sign-in trong embedded webview (lỗi `disallowed_useragent`), có hiệu lực từ 30/9/2021. Chrome docs: WebView không chia sẻ state/cookie với trình duyệt của người dùng (khác Custom Tabs). | [Kết quả tìm kiếm] https://developers.googleblog.com/en/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/ |
| C5 | Benchmark Contentsquare 2026 (6,500+ site, 99 tỉ phiên, Q4 2024 so với Q4 2025): slow page load ảnh hưởng 10.9% phiên; time on site giảm 7%; desktop conversion 3.4%, cao hơn mobile web 74%; desktop chiếm 30% lượt truy cập nhưng 47% tổng thời gian. | [Đã mở] https://contentsquare.com/blog/digital-experience-benchmark-statistics-2026/ |
| C6 | Số liệu "in-app browser convert kém hơn Safari 2-3.4 lần" chỉ đến từ vendor bán công cụ thoát in-app browser (Escape Hatch) và giai thoại merchant; **không có nghiên cứu độc lập**. Không dùng làm số liệu, chuyển sang giả thuyết H5. | [Kết quả tìm kiếm] https://getescapehatch.com/case-studies |

### 2.4 Yếu tố niềm tin trên site affiliate/giải trí

| # | Phát hiện | Nguồn |
|---|---|---|
| D1 | FTC: phải công bố quan hệ affiliate "clearly and conspicuously"; "The closer the disclosure is to your recommendation, the better." Chỉ ghi "affiliate link" là chưa đủ vì người dùng có thể không hiểu; nút "buy now" cũng không đủ; link chữ "DISCLOSURE"/"LEGAL" không đủ. Câu mẫu được chấp nhận: "I get commissions for purchases made through links in this post." | [Đã mở] https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking |
| D2 | Báo cáo FTC "Bringing Dark Patterns to Light" (15/9/2022), nhóm 1 "Misleading Consumers and Disguising Ads": quảng cáo ngụy trang thành nội dung biên tập độc lập, site so sánh tự nhận trung lập nhưng xếp hạng theo tiền trả, đồng hồ đếm ngược giả. Trực tiếp liên quan đến thứ tự hiển thị provider và nút play giả. | [Đã mở] https://www.ftc.gov/news-events/news/press-releases/2022/09/ftc-report-shows-rise-sophisticated-dark-patterns-designed-trick-trap-consumers |
| D3 | Better Ads Standards trên mobile — các trải nghiệm vi phạm: pop-up và prestitial; mật độ quảng cáo trên 30% chiều cao nội dung chính; quảng cáo nhấp nháy; video autoplay có tiếng; postitial có đếm ngược; full-screen scrollover; sticky ad lớn chiếm trên 30% màn hình. | [Đã mở] https://support.google.com/webtools/answer/7073774?hl=en |
| D4 | Google Search: "Don't obscure the entire page with interstitials"; dialog xâm lấn "may lead to poor search performance". Khuyến nghị banner chiếm phần nhỏ màn hình. Interstitial bắt buộc theo luật (age gate) được miễn. | [Đã mở] https://developers.google.com/search/docs/appearance/avoid-intrusive-interstitials |

### 2.5 Thực tế outbound link của Meta cho Page (2025-2026)

| # | Phát hiện | Nguồn |
|---|---|---|
| E1 | Meta Widely Viewed Content Report Q1 2026 (Feed, US): bài có link chỉ chiếm 1.3% lượt xem nội dung, 98.7% là bài không link; 39.0% lượt xem đến từ gợi ý không kết nối (unconnected), 48.1% từ bạn bè/Group/người theo dõi. | [Đã mở] https://transparency.meta.com/data/widely-viewed-content-report |
| E2 | Q3 2025 con số tương ứng là 1.9% → xu hướng giảm (1.9% xuống 1.3% sau hai quý). | [Đã mở] https://techcrunch.com/2025/12/17/facebook-is-testing-a-link-posting-limit-for-professional-accounts-and-pages |
| E3 | Từ 16/12/2025 Meta thử nghiệm: professional mode và Facebook Page không có Meta Verified chỉ được đăng 2 bài organic có link mỗi tháng (con số "2" theo ảnh chụp của Matt Navarra; Meta xác nhận có thử nghiệm). Meta Verified từ $14.99/tháng. Publisher được miễn. **Link trong comment, affiliate link, và link đến nền tảng Meta vẫn được phép**; Meta nói link trong comment không bị ảnh hưởng. | [Đã mở] cùng URL E2 |
| E4 | 17/9/2026: giới hạn 2 bài link/tháng được báo cáo là mở rộng tới nhiều Page hơn, trùng thời điểm ra mắt "Meta One for Business"; publisher Page vẫn miễn. Bài này không nói về link trong comment → trạng thái hiện tại của comment-link **chưa xác minh**. | [Đã mở] https://www.socialmediatoday.com/news/facebook-pages-get-charged-for-link-posts/830743 |

Không tìm được phát biểu chính thức nào của Meta nói rằng thuật toán "phạt reach" bài có link. Dữ liệu chỉ cho thấy bài có link chiếm tỉ trọng lượt xem rất nhỏ.

---

## 3. Khác biệt traffic Facebook vs Google Search

| Chiều | Facebook Reels → in-app browser | Google Search |
|---|---|---|
| Ý định | Bị kích hoạt bởi clip, tò mò tức thời, chưa biết tên phim. Câu hỏi ngầm: "what movie is this?" | Chủ động, thường đã biết tên: "where to watch X", "X episode with …" |
| Độ sâu phiên (có nguồn) | Social: 1.4 pageview, 34.4s engaged/phiên. Facebook: 1.2 pageview, 38.3s (Chartbeat 2025, 4,000+ site tin tức, 70 nước) | Google Search khoảng 2 pageview, 54.4s; search engaged lâu hơn social hơn 12 giây (cùng nguồn) |
| Xu hướng kênh (có nguồn) | Social giảm từ hơn 15% pageview (2022) xuống 10% (Chartbeat 2025). Paid social tăng lên 10.5% traffic (Contentsquare 2026) | Organic search giảm 9%, xuống dưới 25% thị phần traffic (Contentsquare 2026); bounce của organic search cải thiện 4% |
| Môi trường trình duyệt | Webview của Meta: có script bị chèn, không extension, không chia sẻ cookie với Safari/Chrome, Google sign-in bị chặn (C3, C4) | Trình duyệt mặc định, cookie và đăng nhập có sẵn |
| Rủi ro phân phối | Giới hạn 2 bài link/tháng, link chiếm 1.3% lượt xem Feed (E1-E4) | Phụ thuộc xếp hạng; interstitial xâm lấn gây hại (D4) |
| Kỳ vọng nội dung | Phải khớp đúng clip vừa xem | Phải khớp đúng truy vấn |

Nguồn Chartbeat: [Đã mở, đọc PDF] https://lp.chartbeat.com/hubfs/Chartbeat-Report-Decoding-Internal-Traffic.pdf. **Hạn chế**: dữ liệu Chartbeat là site tin tức, không phải site giải trí/where-to-watch; chỉ dùng để định hướng, cần đo lại trên SceneFinder (H1).

---

## 4. Hàm ý thiết kế cho landing page

Mỗi mục ghi rõ dựa trên phát hiện nào.

1. **Trả lời "what movie is this?" trong màn hình đầu tiên, không cần cuộn.** Tên phim/show, năm, mùa/tập, poster và ảnh khớp với cảnh trong clip. Lý do: phiên từ Facebook trung bình chỉ 1.2 pageview và dưới 40 giây (mục 3).
2. **Ngay dưới đó là "Where to watch" theo quốc gia (US/UK/CA/AU), tách rõ subscription / free with ads / rent / buy.** Lý do: 66% muốn biết chương trình cụ thể nằm ở đâu (B1); người dùng trả trung bình 4 dịch vụ và nhạy giá (B3) nên cần thấy ngay dịch vụ mình đã có.
3. **Hiển thị season + episode + tên tập cho clip sitcom.** Lý do: câu hỏi "what episode?" và phát hiện người trẻ khám phá show cũ (A3); độ dài series là thông tin người 16-34 coi trọng (B4).
4. **Ngân sách hiệu năng nghiêm ngặt cho webview**: HTML tĩnh/SSR cho nội dung chính, không phụ thuộc JS để hiện tên phim và provider, ảnh poster nhẹ. Lý do: C1, C2, C5.
5. **Không yêu cầu đăng nhập, không dựa vào cookie bên thứ ba hay state tồn tại lâu.** Không dùng Google sign-in trong luồng từ Facebook. Lý do: C3, C4.
6. **Đo affiliate bằng UTM + tham số click phía server, không dựa vào cookie.** Truyền `utm_source/utm_campaign/utm_content` (ID clip) xuyên suốt tới link provider. Lý do: C3, C4 và việc cookie của webview không theo người dùng sang trình duyệt khác.
7. **Không popup, không prestitial, không sticky ad lớn; quảng cáo dưới 30% chiều cao nội dung.** Lý do: D3, D4.
8. **Không có nút play giả.** Nút provider phải ghi đúng hành động: "Watch on Netflix", "Rent on Prime Video from $3.99", không dùng hình nút play trên ảnh tĩnh dẫn ra ngoài. Lý do: D2.
9. **Ghi công bố affiliate bằng câu đầy đủ, ngay cạnh danh sách provider**, ví dụ "We may earn a commission if you sign up through these links." Không chỉ đặt ở footer và không chỉ ghi "affiliate link". Nếu thứ tự provider bị ảnh hưởng bởi hoa hồng thì phải nói rõ, hoặc tốt hơn là xếp theo tiêu chí trung lập (dịch vụ miễn phí/đã có trước). Lý do: D1, D2.
10. **Khối "Movies like this" đặt sau câu trả lời chính**, là đường tăng pageview thứ hai. Lý do: phiên social nông (mục 3) nên chỉ một phần nhỏ sẽ cuộn tới; cần đo (H2).
11. **Chiến lược phân phối: mặc định đặt link trong comment đầu tiên/ghim, không đốt hạn mức 2 bài link/tháng.** Mỗi Reel một URL riêng theo clip. Lý do: E1-E4. Theo dõi thay đổi chính sách vì trạng thái comment-link sau 9/2026 chưa xác minh.
12. **URL ngắn, dễ nhớ và trang có thể tìm bằng search** (tiêu đề dạng "What movie is the [mô tả cảnh] clip from?"). Lý do: người thấy clip nhưng không bấm link vẫn có thể tìm qua Google hoặc AI (A2); đây cũng là đường giảm phụ thuộc vào Meta (E1).

---

## 5. Giả thuyết cần kiểm chứng

Chưa có nguồn đáng tin. Mỗi giả thuyết kèm cách kiểm bằng analytics của site (pageview, scroll depth, provider click, affiliate click theo UTM).

| # | Giả thuyết | Cách kiểm chứng |
|---|---|---|
| H1 | Traffic Facebook Reels trên SceneFinder nông hơn traffic Google (ít pageview, scroll ngắn hơn), giống mẫu hình Chartbeat của site tin tức. | So sánh pageview/phiên, scroll depth trung vị và tỉ lệ provider click giữa `utm_source=facebook` và organic search, cùng loại trang. |
| H2 | Phần lớn người từ Facebook chỉ cần tên phim rồi rời đi; chỉ một phần nhỏ bấm provider hoặc cuộn tới "movies like this". | Phễu: pageview → scroll 25/50/75% → provider click → affiliate click, tách theo UTM. Đặt tên phim ở trên cùng so với dưới ảnh (A/B) và xem tỉ lệ provider click. |
| H3 | Comment "movie name?" / "what movie is this?" là hành vi phổ biến trên Reels clip phim và link trong comment ghim có CTR cao hơn link trong caption. | Gắn `utm_content=comment` so với `caption` so với `bio` cho cùng một clip; so sánh pageview trên mỗi 1,000 lượt xem Reel (lấy từ Meta Insights). Đếm thủ công tỉ lệ comment hỏi tên phim trên 20 Reel. |
| H4 | Thời gian tải ảnh hưởng mạnh hơn với traffic in-app browser (mạng di động, webview) so với search. | Ghi LCP/TTFB theo từng phiên (RUM), chia nhóm theo UTM và user-agent chứa `FBAN/FBAV`; so sánh tỉ lệ scroll >25% và provider click theo từng bậc LCP. |
| H5 | Phiên trong in-app browser của Facebook có tỉ lệ affiliate click/chuyển đổi thấp hơn trình duyệt thường (vendor nói 2-3.4 lần, chưa kiểm chứng độc lập). | Phân đoạn theo user-agent (`FBAN/FBAV` so với Safari/Chrome) trong cùng `utm_source=facebook`; so tỉ lệ provider click và conversion do mạng affiliate báo về theo sub-ID. |
| H6 | Bài có link bị giảm reach so với Reel không link trên chính Page của mình. | Thử nghiệm ghép cặp: cùng loại clip, một nhóm có link trong caption, một nhóm link trong comment, một nhóm không link; so reach 48 giờ trong Meta Insights. |
| H7 | Người dùng US/UK/CA/AU ưu tiên thấy dịch vụ mình đã trả tiền; đưa lựa chọn "free with ads" lên đầu làm tăng provider click. | A/B thứ tự provider (free trước so với subscription trước), đo provider click và affiliate click theo quốc gia. |
| H8 | Công bố affiliate rõ ràng cạnh nút provider không làm giảm tỉ lệ click. | A/B có/không câu công bố cạnh danh sách (bản không có vẫn phải có công bố hợp lệ ở vị trí khác gần đó); đo provider click và scroll depth. |
| H9 | Câu hỏi "what episode?" chiếm tỉ lệ lớn với clip sitcom; trang có season/episode giữ chân tốt hơn. | So scroll depth và provider click giữa trang sitcom có và không có khối episode; theo dõi truy vấn tìm kiếm nội bộ và truy vấn Search Console chứa "episode". |
| H10 | Một phần người xem clip không bấm link mà tìm trên Google/AI sau đó. | Theo dõi tăng trưởng organic/direct cho đúng trang clip trong 72 giờ sau khi đăng Reel; kiểm tra Search Console cho truy vấn mô tả cảnh. |
| H11 | Quy mô hiện tại của r/tipofmytongue, r/whatisthismovie và tỉ lệ yêu cầu về phim. | Xem trực tiếp trang subreddit (không fetch tự động được); lấy mẫu 100 bài để phân loại mẫu câu hỏi, dùng làm từ khóa cho tiêu đề trang. |

### Ghi chú về giới hạn của nghiên cứu

- Chưa mở được: bài gốc Think with Google về 53% (redirect/404), bản PDF Ipsos x TikTok "Beyond Discovery" (PDF dạng ảnh), trang Reddit, Advanced Television và NewscastStudio (403).
- Một số nguồn là thông cáo của bên có lợi ích (TikTok, JustWatch, Gracenote bán metadata, Contentsquare bán analytics). Số liệu Gracenote và Deloitte là khảo sát tự khai.
- Không có nguồn nào đo riêng audience Facebook Reels ở UK/CA/AU; phần lớn số liệu là US.
