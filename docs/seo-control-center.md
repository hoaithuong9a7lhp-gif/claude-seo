# Trung tâm điều khiển SEO (Human-in-the-Loop)

Hệ thống chỉ tự động **thu thập dữ liệu, báo cáo, soạn nháp** và **thực thi việc người dùng đã duyệt**.
Mọi quyết định quan trọng thuộc về người dùng.

## Kiến trúc

```
portfolio.db  (SQLite có sẵn — không xoá, không ghi đè dữ liệu cũ)
├── domains / checks / links / traffic        ← pbn_manager.py  (domain bạn sở hữu)
├── candidates                                ← pbn_hunter.py   (danh sách domain ứng viên)
└── Domain Intelligence (mới, domain_intel.py)
    ├── intel_domains     niche, ngôn ngữ, rao bán/giá, quyết định của bạn
    ├── intel_metrics     mỗi số liệu ghi rõ: chỉ số · giá trị · LOẠI · nguồn · ngày đo
    ├── intel_checks      kiểm tra HTTP + RDAP có ngày giờ
    ├── intel_top_urls    URL xếp hạng cao
    ├── intel_geo         phân bổ quốc gia
    ├── filter_presets    bộ lọc do bạn lưu (+5 bộ mặc định, sửa/xoá được)
    ├── approvals         hàng chờ duyệt
    ├── bulk_previews     mã xác nhận cho thao tác hàng loạt (dùng 1 lần, có hạn)
    ├── workspaces        mỗi domain đã sở hữu một thư mục riêng
    └── audit_log         ai đổi gì, lúc nào

seo_dashboard.py  → giao diện web tiếng Việt chạy trên máy bạn (127.0.0.1)
```

## Quy tắc được code ép buộc

| Quy tắc | Cách làm |
|---|---|
| Không lẫn traffic lịch sử với hiện tại | Traffic hiện tại = số `first_party` hoặc `estimated` **đo trong N ngày** (mặc định 45, chỉnh được). Số cũ hơn hoặc loại `historical` → "Đỉnh traffic lịch sử". |
| Số người bán khai không phải traffic | Loại `seller_claimed` chỉ hiện ở cột "Traffic người bán khai". Kho PBN của người bán thuộc loại này. |
| Ưu tiên số đã xác minh | Khi có cả GSC/GA4 và ước tính cùng lúc, lấy GSC/GA4. |
| Xu hướng 30/90/365 ngày | So sánh trên **một chuỗi cùng loại, cùng nguồn** (không so Ahrefs với Semrush). |
| Không gắn nhãn "dùng được ngay" | `readiness` bắt đầu ở "Cần người duyệt"; chỉ quyết định của bạn mới đổi được. |
| RDAP không chứng minh domain tốt | Domain chỉ có RDAP luôn kèm cảnh báo. |
| Domain đã rơi/hết hạn | Có cảnh báo: traffic là của chủ cũ, không chuyển sang bạn. |

### "Mua được ngay" ≠ "dùng được ngay"

`buyable_now` chỉ trả lời câu hỏi *có mua được ngay không, không cần đấu giá*:
domain đã rơi → đăng ký mới (giá cài đặt, mặc định $12); giá "buy now" hoặc giá người bán chào → giá đó.
Domain đang đấu giá hoặc đang chờ xoá thì không mua ngay được. Thông tin "chưa đăng ký" cũ hơn 3 ngày
sẽ có cảnh báo tra lại RDAP. Mức sẵn sàng vẫn là "Cần người duyệt".

### Kho đối tác

Domain trong kho đối tác vẫn thuộc đối tác: bạn chỉ **đặt link** (GP / textlink / sidebar) trên site của họ.
`pbn_auto.ps1` tự đánh dấu các tab sheet là kho đối tác (`--partner`; tắt bằng `-NotPartner`).
Chạy tay: `python scripts/domain_intel.py partner add "Kho PBN" --label "Đối tác A"`.

- Không bao giờ "mua được ngay"; cách mua = "Đặt link qua đối tác".
- DR/DA trong kho là đối tác tự khai ("chưa kiểm tra lại" — chính file ghi vậy).
- `partner-needs-check`: site chưa kiểm tra sống/chết → chọn hết, tạo yêu cầu "Thu thập dữ liệu".
- `partner-resell-quality`: site đủ chất lượng để bán lại: đang sống, tên sạch, lịch sử sạch,
  traffic hiện tại ≥ 100 và DR/RD đo bằng công cụ SEO.

### Vòng đời domain

`owned` (đã sở hữu) · `active_site` (web đang sống) · `auction` (đấu giá/rao bán) ·
`expired` (hết hạn, đang chờ xoá: redemption/pending delete) · `dropped` (đăng ký được) ·
`parked` · `registered_unknown` · `unknown`.

## Điều khiển thủ công

| Việc | Ai làm | Sau khi duyệt |
|---|---|---|
| Mua domain | Bạn | Bạn mua tay → "Đánh dấu đã làm tay" |
| Triển khai website | Bạn | làm tay |
| Chọn template | Bạn chọn | Hệ thống ghi vào `workspace.json` |
| Khôi phục nội dung lịch sử | Bạn | làm tay (sẽ có công cụ tải bản lưu Wayback vào `recovered/` để duyệt) |
| Duyệt & đăng bài | Bạn | làm tay |
| Lịch đăng bài | Bạn đặt | Hệ thống ghi vào `workspace.json` |
| Backlink | Bạn | làm tay |
| Chiến dịch traffic | Bạn | làm tay |
| Thu thập dữ liệu (HTTP + RDAP) | Hệ thống | chạy tự động sau khi duyệt |
| Tạo workspace | Hệ thống | chạy tự động sau khi duyệt (chỉ domain đã sở hữu) |

Mọi thao tác hàng loạt: **chọn → xem trước (liệt kê từng thay đổi, cảnh báo, mục bị bỏ qua) → xác nhận**.
Mã xác nhận dùng một lần, hết hạn sau 30 phút, và hệ thống kiểm tra lại trạng thái lúc xác nhận.

## Lệnh

```bash
# Dashboard (mở trình duyệt)
python scripts/seo_dashboard.py serve
# Windows, chỉ mở dashboard:
powershell -ExecutionPolicy Bypass -File $HOME\pbn_auto.ps1 -DashboardOnly

# Nạp dữ liệu
python scripts/domain_intel.py sync                       # kéo từ hunter + portfolio
python scripts/domain_intel.py import-metrics ahrefs.csv --source ahrefs --kind estimated
python scripts/domain_intel.py import-metrics gsc.csv --source gsc --kind first_party
python scripts/domain_intel.py import-listings godaddy.csv --marketplace godaddy --type auction
python scripts/domain_intel.py import-top-urls top_pages.csv --source ahrefs
python scripts/domain_intel.py import-geo countries.csv --source ahrefs

# Lọc
python scripts/domain_intel.py find --preset active-traffic
python scripts/domain_intel.py find --preset buyable-low-cost          # mua được ngay, ≤ $50
python scripts/domain_intel.py find --preset buyable-low-cost-clean    # + lịch sử sạch ≥ 12 tháng
python scripts/domain_intel.py find --preset buyable-quality           # + tên sạch, .com/.net/.org, ≥ 24 tháng, RD ≥ 10 (công cụ)
python scripts/domain_intel.py find --where "current_traffic>=100" --where "lifecycle=active_site,auction" --sort current_traffic:desc
python scripts/domain_intel.py fields                     # danh sách trường + phép so sánh

# Thao tác hàng loạt & duyệt
python scripts/domain_intel.py bulk shortlist --preset active-traffic   # → xem trước + mã
python scripts/domain_intel.py confirm <MÃ>
python scripts/domain_intel.py approvals decide 3 4 --approve           # → xem trước + mã
python scripts/domain_intel.py approvals done 5 --note "đã mua ở Dynadot"
```

Phép lọc: `>=  <=  >  <` · `=a,b` (một trong) · `!=` · `~chữ` (chứa) · `field?` (có giá trị) · `!field?` (trống).

## Lọc domain để mua và build site mới (GoDaddy Auctions)

Khác với kho đối tác (bạn chỉ đặt link), đây là domain **bạn mua về và tự build**. Nguồn: file
inventory công khai, miễn phí, cập nhật hằng ngày của GoDaddy Auctions (`inventory.auctions.godaddy.com`).

| Feed | Nội dung |
|---|---|
| `closeout` | ~270.000 domain hết hạn bán **mua ngay $5–$50** (+ phí đăng ký 1 năm) |
| `ending-today` / `ending-tomorrow` | đấu giá kết thúc hôm nay / ngày mai |
| `biddable`, `expiring` | toàn bộ phiên đấu giá đang mở / domain hết hạn đang đấu giá |

`scripts/domain_sources.py` đọc feed theo kiểu stream (file giải nén hơn 200 MB, chạy khoảng 10 giây), rồi lọc:

1. Bỏ domain 18+ (theo cờ của sàn và theo tên), tên bẩn (spam, nhiều số/gạch), sai đuôi (mặc định `.com/.net/.org`),
   giá vượt ngân sách (mặc định $60), tuổi dưới 5 năm.
2. **Kiểm tra backlink giả**: số RD của Semrush trong feed thường bị thổi phồng bởi các trang thống kê/screenshot/
   rút gọn link tự động (seo-revealed.club, best-seo-domains.com…). Script xét 3 referring domain đứng đầu:
   nếu cả 3 là trang trại thì `link_spam = true`, domain bị loại và số RD **không** được lưu làm chỉ số.
   Trong lần chạy thử, khoảng 40.000 domain bị loại vì lý do này.
3. Chấm điểm sơ bộ (tuổi, referrer thật, RD, định giá) và chỉ giữ N domain tốt nhất (mặc định 300), vì mỗi domain
   còn phải kiểm tra lịch sử Wayback (chậm).
4. Ghi vào Domain Intelligence: giá, hạn rao, link sàn, tuổi, định giá, referrer; đưa vào hàng đợi kiểm tra Wayback + RDAP.

Trong feed hiện tại, các trường Majestic (TF/CF/RD) đều bằng 0, nên đừng lọc theo TF.

Bộ lọc trên dashboard:

- `build-new-buy-now`: mua ngay ≤ $65 (đã cộng phí đăng ký), tên sạch, ≥ 5 năm tuổi, lịch sử Wayback ≥ 24 tháng đã kiểm tra và sạch, backlink không phải toàn trang trại.
- `build-new-auction`: cùng tiêu chí với domain đang đấu giá (giá hiện tại ≤ $100). Bạn tự đặt giá trên GoDaddy.
- `build-new-needs-history`: domain đã qua lọc sơ bộ nhưng chưa được kiểm tra Wayback.

Tin rao closeout hết hạn theo ngày. Domain có hạn rao đã qua sẽ hiện "Tin rao đã kết thúc" và không còn
tính là mua được, cho tới khi bạn tải lại feed.

```
# Windows, một lệnh: tải feed, lọc, kiểm tra Wayback, mở dashboard (bỏ qua kho đối tác)
powershell -ExecutionPolicy Bypass -File $HOME\pbn_auto.ps1 -GoDaddy closeout -NoSheet
#   thêm: -GoDaddyMaxPrice 30  -GoDaddyMinAge 10  -GoDaddyKeep 500  -GoDaddy ending-tomorrow

# Lệnh rời
python scripts/domain_sources.py feeds                                  # danh sách feed
python scripts/domain_sources.py godaddy --feed closeout --dry-run      # chỉ xem kết quả lọc
python scripts/domain_sources.py godaddy --feed closeout --keep 300 --enrich
```

Việc mua vẫn do bạn làm: chọn domain → "Yêu cầu mua" → duyệt → mua tay trên GoDaddy → "Đánh dấu đã làm tay".
Trước khi mua, mở link sàn xem giá thật, và xem tiêu đề lịch sử (cột `history_titles`) để chắc chủ đề cũ hợp với site bạn định build.

## Kiểm tra kho đối tác có lộ nameserver không

Mạng site dễ bị nhận ra nhất khi nhiều site dùng chung một bộ nameserver riêng. Đặt link trên các site đó
rủi ro hơn: một site bị phạt thì các site cùng dấu vết dễ bị kéo theo.

- Tra nameserver bằng RDAP, chỉ tra đăng ký nên nhanh hơn thu thập đầy đủ. Có thể dừng giữa chừng; chạy lại sẽ bỏ qua domain đã tra trong 30 ngày:
  `powershell -ExecutionPolicy Bypass -File $HOME\pbn_auto.ps1 -NsCheck`
  (hoặc `python scripts/domain_intel.py ns-check --preset partner-ns-unchecked`)
- Phân loại bộ NS:
  - `common`: DNS dùng chung của nhà đăng ký/hosting lớn (GoDaddy, Namecheap, AWS, Mắt Bão…). Dùng chung là bình thường, không tính là lộ.
  - `cloudflare`: 3 site trở lên cùng một cặp NS Cloudflare → nhiều khả năng cùng một tài khoản → lộ.
  - `private`: NS riêng (ns1.tenmang.xyz…). Từ 2 site trở lên dùng chung → lộ.
  - `self`: site dùng NS trên chính tên miền của nó.
- Thêm hai dấu vết khác, lấy từ lần kiểm tra site: cùng IP (không tính IP của CDN như Cloudflare) và cùng mã GA / GTM / AdSense.
- `footprint_risk`:
  - cao: lộ NS hoặc trùng mã theo dõi.
  - trung bình: trùng IP hoặc trùng NS ở mức thấp.
  - thấp: không có dấu vết nào.
- Bộ lọc: `partner-ns-exposed`, `partner-footprint-clean`, `partner-ns-unchecked`.
- Danh sách cụm site dùng chung NS: `python scripts/domain_intel.py footprint --where "listing_type=partner"`.

## Chạy trên Cloudflare (Workers + D1)

```
Máy bạn (Windows)                              Cloudflare
pbn_auto / pbn_hunter: Wayback, RDAP   ──push──▶  D1: profiles (số liệu đã tính)
domain_intel: tính traffic, vòng đời   ◀──pull──  D1: quyết định, hàng chờ duyệt, bộ lọc, cài đặt
cf_sync.py sync: chạy việc đã duyệt              Worker: giao diện tiếng Việt + API
(tạo workspace, ghi template/lịch)               Cloudflare Access: chỉ email của bạn vào được
```

- Cài lần đầu: `powershell -ExecutionPolicy Bypass -File $HOME\cf_deploy.ps1`
  (tự cài Node.js, wrangler, đăng nhập Cloudflare, tạo D1, tải dữ liệu lên, deploy).
- Bật đăng nhập: Workers & Pages → claude-seo-control → Settings → Domains & Routes → workers.dev →
  Enable Cloudflare Access, chỉ cho phép email của bạn; rồi chạy lại
  `cf_deploy.ps1 -TeamDomain <team>.cloudflareaccess.com -Aud <AUD tag>`.
  **Chưa có hai giá trị này, Worker từ chối mọi truy cập.**
- Sau mỗi lượt lọc, `pbn_auto.ps1` tự chạy `cf_sync.py sync`. Chạy tay:
  `.venv\Scripts\python.exe scripts\cf_sync.py sync`.
- Quyết định làm trên Cloudflare (chọn, loại, duyệt) được kéo về máy ở lần sync kế tiếp. Việc tự động
  đã duyệt (thu thập dữ liệu, tạo workspace…) do máy bạn chạy khi sync; mua domain, đăng bài, backlink…
  bạn vẫn làm tay rồi bấm "Đánh dấu đã làm tay".
- Đổi cài đặt (cửa sổ traffic, giá đăng ký) trên Cloudflare có hiệu lực ở lần sync kế tiếp.
- Gói Workers Free đủ dùng: lọc chạy bằng SQL trên D1, không tính toán nặng trong Worker.

## Bước tiếp theo (chưa làm)

1. Workspace: soạn nháp bài viết vào `drafts/`, duyệt từng bài sang `approved/`.
2. Khôi phục nội dung: tải bản lưu Wayback vào `recovered/` để duyệt trước khi dùng.
3. Nút "Thu thập dữ liệu" chạy nền có tiến độ trên dashboard (hiện chạy tuần tự, chặn dashboard khi chạy nhiều domain).
4. Kết nối API Ahrefs/Semrush/DataForSEO để tự cập nhật số liệu theo lịch (vẫn chỉ là thu thập dữ liệu).
