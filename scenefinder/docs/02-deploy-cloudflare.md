# Hướng dẫn deploy Cloudflare

Kiến trúc: **1 Worker** (Astro SSR + static assets) + **1 D1 database** + 1 KV namespace `SESSION` (adapter Astro tự cấp phát). Toolchain: CLI `cf` (đã nằm trong devDependencies) và `cloudflare.config.ts`.

> CLI `cf` còn mới và thay đổi nhanh. Nếu một lệnh dưới đây khác với máy bạn, chạy `npx cf <lệnh> --help` — các bước logic vẫn giữ nguyên. Tôi **chưa deploy thật** từ môi trường này (không có tài khoản Cloudflare); phần build + preview production đã được kiểm thử local.

## 0. Trước khi deploy — việc bắt buộc về nội dung

- [ ] Điền `CONTACT_EMAIL` và rà soát 6 trang pháp lý (`src/data/legal.ts` là bản mẫu).
- [ ] Đọc `docs/research/03-compliance-data-sources.md` (checklist Amazon ở cuối).
- [ ] Quyết định nguồn metadata có license (xem `03-operations.md` §2) hoặc tự đối chiếu 40 phim seed.

## 1. Đăng nhập và tạo database

```bash
cd scenefinder
npm install
npx cf login
npx cf d1 create --name scenefinder --primary-location-hint enam   # enam: gần người dùng Mỹ
```

Lệnh in ra `uuid` của database. Mở `cloudflare.config.ts`, thay `id: "11111111-1111-4111-8111-111111111111"` (placeholder local) bằng uuid thật.

## 2. Cấu hình

`cloudflare.config.ts` → `env`:

| Biến | Loại | Ý nghĩa |
|---|---|---|
| `AMAZON_DEFAULT_TAG` | text | Tracking ID mặc định (vd `yourstore-20`). Để trống = link thường, không hiện nhãn paid link |
| `CONTACT_EMAIL` | text | Hiện ở Contact/Privacy/Copyright |
| `DEFAULT_COUNTRY` | text | `US` |
| `ADMIN_USER`, `ADMIN_PASSWORD` | secret | Đăng nhập `/admin`. Không đặt `ADMIN_PASSWORD` ⇒ admin trả 503 |
| `ANALYTICS_SALT` | secret | Chuỗi ngẫu nhiên dài; dùng để hash visitor |

Tên miền cho canonical/sitemap/OG lấy từ biến môi trường **lúc build**: `SITE_URL=https://tenmien.com`.

Tạo file secrets (đã nằm trong `.gitignore`, không commit):

```bash
cat > .env.production <<'EOF'
ADMIN_USER=admin
ADMIN_PASSWORD=<mật khẩu mạnh, ≥ 20 ký tự>
ANALYTICS_SALT=<openssl rand -hex 32>
EOF
```

## 3. Migrate + seed database production

```bash
npm run db:migrate:remote     # áp db/migrations/*.sql
npm run db:seed:remote        # 40 phim seed (INSERT OR IGNORE, chạy lại an toàn)
node scripts/db.mjs sql "SELECT COUNT(*) FROM movies" --remote
```

## 4. Build và deploy

```bash
SITE_URL=https://tenmien.com npx cf deploy --secrets-file .env.production
```

`cf deploy` tự chạy `astro build` và tải Worker lên. Chạy thử trước với `--dry-run`.

## 5. Tên miền

Dashboard Cloudflare → Workers & Pages → `scenefinder` → Settings → Domains & Routes → Add Custom Domain. Domain phải nằm trong cùng tài khoản Cloudflare.

## 6. Bảo vệ `/admin` (khuyến nghị mạnh)

Basic auth chỉ là lớp tối thiểu. Thêm **Cloudflare Access** (Zero Trust → Access → Applications → Self-hosted): application domain `tenmien.com/admin*`, policy cho phép email của bạn. Miễn phí tới 50 người dùng.

## 7. Kiểm tra sau deploy

```bash
curl -sI https://tenmien.com/movies/white-chicks-2004 | head -5
curl -s  https://tenmien.com/robots.txt
curl -s  https://tenmien.com/sitemap.xml | head
curl -s -o /dev/null -w "%{http_code}\n" https://tenmien.com/admin      # phải là 401
BASE=https://tenmien.com node tests/audit.mjs                            # LCP/CLS/a11y trên mạng thật
```

Đừng chạy `tests/e2e.mjs` vào production (nó ghi dữ liệu test).

Sau đó: khai báo domain trong Google Search Console, gửi `sitemap.xml`; khai báo site **và từng Facebook Page có đặt link** trong Amazon Associates Central.

## 8. Chi phí vận hành ước lượng

Workers free: 100.000 request/ngày; D1 free: 5 triệu dòng đọc/ngày, 100.000 dòng ghi/ngày (số liệu free tier Cloudflare tại thời điểm viết — kiểm tra lại trang giá). Mỗi pageview tốn ~8 truy vấn đọc và 1–4 dòng ghi sự kiện. Khi vượt free tier: Workers Paid 5 USD/tháng. Chi phí lớn tiềm năng nằm ở **license dữ liệu phim/streaming**, không phải hạ tầng.

## 9. Cập nhật & rollback

- Thay đổi schema: thêm file `db/migrations/000N_*.sql` → `npm run db:migrate:remote` → deploy.
- Rollback code: Dashboard → Worker → Deployments → chọn phiên bản trước → Rollback.
- Backup D1: Time Travel (`npx cf d1 time-travel --help`).
