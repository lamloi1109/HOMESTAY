# Deploy lần đầu: Neon → Render → Cloudflare

Checklist cho lần đưa site lên mạng đầu tiên, với database mới trống:
PostgreSQL trên Neon, backend trên Render (gói free), frontend trên Cloudflare Workers.
Làm theo đúng thứ tự. Các mục chi tiết hơn nằm trong [README](../README.md).

Các lệnh database (migrate, seed, cấp quyền) chạy **từ máy của bạn**, trỏ thẳng vào Neon,
vì gói free của Render không có Shell và không chạy one-off job.

Đã chạy thử trên Postgres 16 trống (24/12/2026): `migrate` áp dụng đủ baseline và 002 đến 005,
`seed --catalog` tạo 5 căn, `npm start` với `NODE_ENV=production` chạy được, `npm run smoke` qua cả 4 đường dẫn.

## 0. Chuẩn bị

- Node.js 24.22.0 trên máy (xem `backend/.node-version`).
- Tạo sẵn 2 chuỗi bí mật dài, ví dụ `openssl rand -hex 32`:
  một cho `HOMESTAY_JWT_SECRET`, một cho `HOMESTAY_INTERNAL_TOKEN`. Cất ở trình quản lý mật khẩu.
  **Giữ nguyên JWT secret về sau**, đổi là mọi người bị đăng xuất.
- Quyết định domain thật của site (ví dụ `https://gaojihouse.vn`) trước, vì backend và frontend
  đều cần nó.

## 1. Neon (database)

1. Tạo project, chọn region gần Render nhất (Singapore nếu Render cũng ở Singapore).
2. Lấy **2 chuỗi kết nối** trong Connect:
   - **Direct** (host không có `-pooler`): dùng cho migrate, seed, grant-owner.
     Neon khuyên chạy migration qua kết nối trực tiếp.
   - **Pooled** (host có `-pooler`): dùng cho backend trên Render. Backend không dùng `SET`
     theo session hay advisory lock theo session, nên chạy được qua pooler.
   Giữ nguyên `?sslmode=require` ở cuối chuỗi.
3. Từ máy bạn, trong `backend/`:
   ```bash
   npm ci
   npm run build
   export HOMESTAY_DATABASE_URL='<chuỗi Direct>'
   node dist/db/migrate.js            # tạo bảng, áp dụng mọi migration
   node dist/db/seed.js --catalog     # role, tiện ích, org gaoji-house, 5 căn, dịch vụ
   ```
   Kiểm giá và số khách trong `src/db/seed-data.ts` trước khi seed, hoặc sửa trong trang quản trị sau.
   **Không** chạy `--demo` trên database này.

## 2. Render (backend)

Tạo Web Service từ repo, rồi điền:

| Ô | Giá trị |
| --- | --- |
| Root Directory | `backend` |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/health` |

`--include=dev` là bắt buộc: khi đặt `NODE_ENV=production`, `npm ci` bỏ qua devDependencies,
mà bước build cần TypeScript trong đó.

Biến môi trường:

| Biến | Giá trị |
| --- | --- |
| `NODE_VERSION` | `24.22.0` (Render chỉ đọc `.node-version` ở gốc repo, file của mình nằm trong `backend/`) |
| `NODE_ENV` | `production` |
| `HOMESTAY_DATABASE_URL` | chuỗi **Pooled** của Neon |
| `HOMESTAY_JWT_SECRET` | chuỗi bí mật ở bước 0 |
| `HOMESTAY_CORS_ORIGINS` | `["https://<domain thật>"]`, JSON, **không** có `/` ở cuối. Thêm domain `*.workers.dev` nếu muốn thử trước khi gắn domain |
| `HOMESTAY_BOOKING_HOLD_MINUTES` | `60` (khách có thời gian chuyển khoản) |
| `HOMESTAY_INTERNAL_TOKEN` | chuỗi bí mật thứ hai ở bước 0 |
| `HOMESTAY_STORAGE_BACKEND` | `r2` (bắt buộc: gói free không có ổ đĩa bền, ảnh lưu local sẽ mất mỗi lần deploy) |
| `HOMESTAY_R2_*` | 6 biến R2 như `backend/.env.example` |
| `HOMESTAY_TELEGRAM_BOT_TOKEN`, `HOMESTAY_TELEGRAM_CHAT_ID` | tuỳ chọn, xem README |

Không đặt `PORT` (Render tự đặt) và không đặt `HOMESTAY_CLIENT_IP_HEADER` (API gọi thẳng tới Render,
không qua proxy Cloudflare của mình).

Sau khi deploy xong, từ máy bạn:

```bash
cd backend
HOMESTAY_SMOKE_URL=https://<tên-service>.onrender.com npm run smoke
```

Phải thấy 4 dòng `OK`.

Những điều cần biết về gói free của Render:

- Service ngủ sau 15 phút không có ai gọi, và mất khoảng 1 phút để dậy. Khách đầu tiên sau lúc ngủ
  sẽ thấy trang chậm. Lúc ngủ, hold quá hạn chưa được đổi sang `expired` ngay, nhưng phòng vẫn tính
  là trống, vì mọi chỗ kiểm tra phòng trống đều bỏ qua hold đã quá giờ.
- 750 giờ chạy mỗi tháng cho cả workspace; hết giờ thì mọi service free tạm dừng tới tháng sau.

## 3. Cloudflare Workers (frontend)

Cấu hình Workers Builds như mục "Deploy frontend lên Cloudflare Workers" trong README
(Root directory `/frontend`, Deploy command `npx wrangler deploy`).

Các biến `NEXT_PUBLIC_*` được Next.js ghi thẳng vào code **lúc build**, nên phải đặt ở
**Settings > Build > Build variables and secrets**, không phải ở runtime variables:

| Biến | Giá trị |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://<tên-service>.onrender.com` |
| `NEXT_PUBLIC_SITE_URL` | `https://<domain thật>` (sitemap, canonical, Open Graph dựng từ đây) |
| `NEXT_PUBLIC_ASSET_BASE_URL` | URL public của bucket R2 ảnh |
| `NEXT_PUBLIC_VIETQR_BANK_BIN`, `_ACCOUNT_NO`, `_ACCOUNT_NAME` | tài khoản nhận chuyển khoản; thiếu một biến thì trang booking hiện hướng dẫn liên hệ thay cho mã QR |

Thiếu `NEXT_PUBLIC_API_URL` thì site thật gọi `http://127.0.0.1:8000`, tức là không có dữ liệu.
Nếu Workers Builds đã từng build `main` trước khi có các biến này, bấm build lại sau khi đặt.

Gắn domain thật (Custom domain) cho Worker, rồi kiểm `HOMESTAY_CORS_ORIGINS` trên Render có đúng
domain đó.

## 4. Tài khoản quản trị

Site không có trang đăng ký. Làm một lần:

1. Trên Render, tạm đặt `HOMESTAY_ALLOW_REGISTRATION=true` và chờ deploy lại.
2. Tạo tài khoản:
   ```bash
   curl -X POST https://<tên-service>.onrender.com/api/v1/auth/register \
     -H 'Content-Type: application/json' \
     -d '{"email":"<email>","password":"<mật khẩu>","full_name":"<tên>"}'
   ```
3. Xoá biến đó (hoặc đặt `false`) trên Render.
4. Từ máy bạn, cấp quyền owner:
   ```bash
   cd backend
   HOMESTAY_DATABASE_URL='<chuỗi Direct>' node dist/db/grant-owner.js <email>
   ```
5. Đăng nhập ở `https://<domain thật>/admin`. `seed --catalog` đã để 5 căn ở `active`, nên kiểm
   lại giá, ảnh và mô tả từng căn, và chuyển căn chưa sẵn sàng về `draft`.

## 5. Kiểm tra cuối

- Mở trang chủ: danh sách căn hiện ra (không phải dữ liệu dự phòng).
- Gửi thử form hỏi phòng; trong DevTools > Console không có lỗi CORS.
- Giữ thử một phòng, thấy mã VietQR (nếu đã đặt 3 biến VietQR), rồi huỷ trong trang quản trị.
- Bật sao lưu hằng đêm theo mục "Sao lưu database" trong README.

## Các lần deploy sau

Khi một PR có migration mới (file trong `backend/src/db/migrations/`):
**sao lưu, rồi từ máy bạn lấy code mới (`git pull`), chạy `npm ci && npm run build` trong `backend/`
(để `dist/` có file migration mới), chạy `node dist/db/migrate.js` với chuỗi Direct, rồi mới để Render
deploy code mới.**
Các migration 002 đến 005 đều chạy được với code cũ, nên chạy migrate trước là an toàn. PR có
migration mới thì đọc ghi chú deploy trong PR đó.

## Chưa kiểm

- Số tầng proxy trước Render: backend mặc định tin 1 tầng (`HOMESTAY_TRUST_PROXY=1`, đúng với Railway).
  Nếu sau này thấy giới hạn đăng nhập hay form hỏi giá chặn nhiều khách cùng lúc như thể chung một IP,
  cần xem lại biến này cho Render.
