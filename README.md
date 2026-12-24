# Homestay Booking Platform

Nền tảng đặt phòng trực tiếp và quản lý vận hành homestay Việt Nam.

- `backend/`: Node.js 24, Express 5, strict TypeScript, PostgreSQL (`pg`).
- `frontend/`: Next.js App Router, TypeScript, Tailwind.
- `docker-compose.yml`: PostgreSQL 16 với database dev và test riêng.

## Chạy local

Cần Docker Desktop và Node.js **24.22.0** (xem `backend/.node-version`).

```bash
docker compose up -d db
cd backend
npm ci
# Sao chép .env.example thành .env, chỉnh cấu hình nếu cần.
npm run db:migrate
npm run db:seed -- --demo
npm run dev
```

Backend ở `http://127.0.0.1:8000`; health: `GET /health`. Ở terminal khác:

```bash
cd frontend
npm ci
npm run dev
```

Frontend mặc định gọi `http://127.0.0.1:8000`; có thể đặt `NEXT_PUBLIC_API_URL`.
Tài khoản demo: `owner@example.com` (chỉ tạo khi chạy `--demo`, không chạy được khi `NODE_ENV=production`). Mật khẩu lấy từ `HOMESTAY_DEMO_PASSWORD`; không đặt thì script sinh mật khẩu ngẫu nhiên và in ra một lần.
`npm run db:seed` chỉ thêm reference data còn thiếu. Startup không chạy seed hoặc sửa dữ liệu.

## Kiểm tra

```bash
cd backend
npm run typecheck
npm run build
npm test
# Kiểm tra backend đang chạy bằng HTTP thật, không chấp nhận fallback frontend:
npm run smoke

cd ../frontend
npm test
npm run lint
npx tsc --noEmit
npm run build
```

Test backend dùng PostgreSQL thật. `HOMESTAY_TEST_DATABASE_URL` mặc định trỏ tới
`homestay_test` từ Docker Compose. Tên database phải kết thúc `_test`; mỗi fixture
có schema và thư mục upload riêng, tự dọn sau test. Test bao gồm HTTP contracts,
RBAC, tương thích mật khẩu/JWT Python, migration legacy, ảnh local/R2 và concurrency.
CI chạy cả frontend và backend; pre-commit chạy kiểm tra cho phần được sửa.

## Runtime và triển khai backend

```bash
cd backend
npm ci
npm run typecheck
npm run build
# Bước release riêng, với backup và kiểm tra migration trước:
node dist/db/migrate.js
node dist/db/seed.js
NODE_ENV=production npm start
```

Trên PowerShell, đặt `$env:NODE_ENV='production'` trước `npm start`.

### Database production mới (trống)

`db:seed` thường chỉ tạo role và tiện ích, không tạo org hay căn hộ. Trên database mới, không ai có
quyền `system:admin` để tạo org, và trang quản trị không tạo được căn, nên dùng `--catalog` một lần:

```bash
cd backend
node dist/db/migrate.js
node dist/db/seed.js --catalog
```

Lệnh này tạo org `gaoji-house`, 5 căn trong `seed-data.ts` (đang `active`, kèm loại phòng, phòng và
sức chứa bằng `max_guests`) và các dịch vụ. Không tạo tài khoản, khách, yêu cầu tư vấn hay hợp đồng,
nên chạy được với `NODE_ENV=production`. Chạy lại không sửa căn hay dịch vụ đã có. Kiểm tra giá và số
khách trong `seed-data.ts` trước khi chạy, hoặc sửa trong trang quản trị sau đó.

Sau đó tạo tài khoản admin thật. Site không có trang đăng ký, nên gọi API: tạm đặt
`HOMESTAY_ALLOW_REGISTRATION=true` cho backend, rồi

```bash
curl -X POST <API_URL>/api/v1/auth/register -H 'Content-Type: application/json' \
  -d '{"email":"<email-admin>","password":"<mật khẩu>","full_name":"<tên>"}'
```

Tắt lại biến đó, rồi chạy `node dist/db/grant-owner.js <email-admin>` và đăng nhập ở `/admin`.

### Checklist deploy: vận hành booking (#49)

Làm theo đúng thứ tự, trong cùng một lần release:

1. **Cấp role owner cho tài khoản admin thật trước khi đổi phân quyền.** Từ bản này,
   route `/admin/*` yêu cầu quyền trong org; tài khoản không có membership sẽ bị 403.
   ```bash
   cd backend
   node dist/db/grant-owner.js <email-admin> [org_slug=gaoji-house]
   # môi trường dev: npm run grant-owner -- <email-admin>
   ```
   Lệnh chạy lại nhiều lần vẫn an toàn; không hạ quyền tài khoản đang là `admin`.
   Email hoặc org không tồn tại thì thoát với mã khác 0.
2. **Đặt biến môi trường production:** `HOMESTAY_BOOKING_HOLD_MINUTES=60` (khách có thời gian
   chuyển khoản; code vẫn mặc định 15) và `HOMESTAY_INTERNAL_TOKEN=<chuỗi ngẫu nhiên dài>`.
   Nếu còn scheduler ngoài gọi `POST /api/v1/internal/expire-bookings`, thêm header
   `X-Internal-Token` cho nó, hoặc tắt scheduler vì backend đã tự chạy expiry mỗi phút.
3. **Báo Telegram cho chủ nhà (tùy chọn):** tạo bot với @BotFather, thêm bot vào chat/nhóm
   nhận tin, rồi đặt `HOMESTAY_TELEGRAM_BOT_TOKEN` và `HOMESTAY_TELEGRAM_CHAT_ID`. Thiếu một
   trong hai thì backend chạy bình thường, không gửi gì. Lỗi Telegram chỉ ghi log, không làm
   hỏng request của khách.
### Checklist deploy: form hỏi phòng 4 thứ tiếng và WeChat

Bản này thêm migration `004_inquiry_wechat`: cột `inquiries.wechat` và `inquiries.language`, và cho
phép `inquiries.phone` để trống khi khách để lại WeChat (cần ít nhất một trong hai). Chạy
`node dist/db/migrate.js` trước khi chạy code backend mới. Deploy backend trước frontend: frontend mới
gửi được yêu cầu chỉ có WeChat, còn backend cũ bắt buộc số điện thoại nên sẽ từ chối các yêu cầu đó.

### Checklist deploy: nhân viên nhập booking và khoá ngày (PR "staff bookings")

Bản này thêm migration `002_room_blocks`: bảng `room_blocks`, cột `bookings.channel` (booking cũ nhận
`web`), và ghi bù bút toán doanh thu cho các thanh toán thành công trước đây chưa có trong sổ (bỏ qua
booking đã hủy/hết hạn và booking đã có bút toán; memo có chữ "(ghi bù)" để lọc lại nếu cần).

1. **Backup database**, rồi **chạy migration trước khi chạy code mới**:
   `node dist/db/migrate.js`. Code mới đọc bảng `room_blocks` ở mọi lần kiểm tra phòng trống,
   nên nếu chạy code trước migration thì đặt phòng sẽ lỗi 500 cho tới khi migration chạy xong.
2. Từ bản này, bấm **Đã nhận tiền** ghi thêm bút toán vào sổ nên báo cáo doanh thu có số, gồm cả
   phần ghi bù ở trên. Booking đã nhận tiền không hủy được trên admin nữa (chưa có hoàn tiền).
3. Hợp đồng thuê tháng giờ chặn đặt phòng theo đêm (tính cả đêm của ngày kết thúc hợp đồng).
   Nếu đang có booking trùng ngày hợp đồng từ trước, dữ liệu cũ vẫn giữ nguyên; chỉ lần tạo/sửa
   mới bị chặn. Tìm các chỗ trùng cũ sau khi deploy:
   ```sql
   SELECT b.code, b.check_in, b.check_out, l.guest_name, l.start_date, l.end_date
   FROM bookings b JOIN leases l ON l.property_id = b.property_id
   WHERE b.status IN ('pending','confirmed','checked_in')
     AND b.check_in <= l.end_date AND b.check_out > l.start_date;
   ```

### Checklist deploy: bảng Hôm nay (PR "today board")

Bản này thêm migration `003_today_board`: cột `rooms.housekeeping` (mọi phòng bắt đầu là `clean`),
`rooms.housekeeping_updated_at`, `bookings.guest_nationality` (booking cũ để trống = chưa biết) và
`bookings.residence_registered_at`. Như bản trước: **backup, chạy `node dist/db/migrate.js`, rồi mới
chạy code mới**. Migration chạy được với code cũ.

Sau khi deploy, mục "Cần khai báo tạm trú" sẽ liệt kê mọi khách đêm đang ở mà chưa ghi quốc tịch.
Nhân viên ghi quốc tịch (khách Việt Nam tự biến mất khỏi danh sách) hoặc bấm "Đã khai báo".

### Checklist deploy: trả phòng trễ (migration 005)

Bản này thêm migration `005_checked_out_at`: cột `bookings.checked_out_at` (có thể để trống), ghi lúc
nhân viên bấm check-out, để bảng Hôm nay vẫn thấy khách ở quá ngày rồi mới trả phòng. Như các bản trước:
**backup, chạy `node dist/db/migrate.js`, rồi mới chạy code mới**. Code mới đọc cột này ở bảng Hôm nay và ghi nó khi check-out,
nên chạy code trước migration thì bảng Hôm nay và nút check-out lỗi. Migration chạy được với code cũ.

### Checklist deploy: bảo mật

1. **Đăng ký công khai đã tắt.** `POST /api/v1/auth/register` trả 403 trừ khi đặt
   `HOMESTAY_ALLOW_REGISTRATION=true`. Cần thêm nhân viên: bật biến này, để người đó tự đăng ký,
   tắt lại, rồi owner thêm họ vào org (`POST /api/v1/orgs/:org_id/members`).
2. **Chỉ org công khai lên site.** Danh sách căn, chi tiết căn, dịch vụ, báo giá, giữ phòng và
   form hỏi giá chỉ nhận căn `active` của org `HOMESTAY_PUBLIC_ORG_SLUG` (mặc định `gaoji-house`).
   Căn mới tạo là `draft`; bật `active` trong trang quản trị khi sẵn sàng.
3. **Tạo org mới và cấp role `admin` cần quyền `system:admin`.** Owner không tự tạo org hay tự
   nâng mình lên admin được nữa.
4. **Rate limit theo IP** cho đăng nhập (10 lần/15 phút mỗi IP và mỗi email), đăng ký, form hỏi
   giá (5 lần/10 phút) và giữ phòng (10 lần/10 phút). Với `NODE_ENV=production`, backend mặc định
   tin một tầng proxy (`HOMESTAY_TRUST_PROXY=1`, đúng với Railway) để thấy IP thật của khách;
   nếu không, mọi khách bị tính chung IP của proxy. Nếu API nằm sau proxy Cloudflare (đám mây cam),
   đặt `HOMESTAY_CLIENT_IP_HEADER=cf-connecting-ip`; không đặt biến này khi khách gọi thẳng API,
   vì ai cũng tự điền header đó được. Giới hạn lưu trong RAM của một tiến trình.
5. **Seed demo không chạy với `NODE_ENV=production`** và không còn mật khẩu viết trong code.
   Nếu production từng chạy `--demo`, đổi mật khẩu `owner@gaojihouse.vn` và `owner@example.com`
   (hoặc vô hiệu hóa tài khoản demo) vì mật khẩu cũ vẫn nằm trong lịch sử git.

`backend/Procfile`, `railpack.json` và `Dockerfile` dùng Node; không cần Python
trong runtime. Với Railpack, root là `backend`, build command `npm run build`,
start command `npm start`. Với Docker, build bằng `docker build -t homestay-api backend`.
Chạy migration bằng một release job riêng trước khi chuyển traffic. Không seed demo
trong production. Giữ nguyên JWT secret để token cũ tiếp tục dùng được.

Cấu hình trong `backend/.env.example`: `HOMESTAY_DATABASE_URL`,
`HOMESTAY_JWT_SECRET`, `HOMESTAY_ACCESS_TOKEN_EXPIRE_MINUTES`,
`HOMESTAY_BOOKING_HOLD_MINUTES`, `HOMESTAY_MAX_BOOKING_NIGHTS`,
`HOMESTAY_CORS_ORIGINS` (JSON array), `PORT` và storage. Các URL legacy
`postgresql+asyncpg://` hoặc `postgresql+psycopg://` được chuẩn hóa ở boundary config.
Production phải đặt JWT secret riêng. Local uploads cần volume bền vững; R2 không cần volume.

Deploy lần đầu lên Neon, Render và Cloudflare: làm theo [checklist deploy lần đầu](docs/first-deploy.md).
Xem [migration, cutover và rollback](docs/backend-migration.md) trước khi triển khai,
và [HTTP contract baseline](docs/backend-api-contract.md) để tra endpoint.
Python `backend/app`, `tests` và Alembic `migrations` được giữ làm reference/rollback;
chúng không tham gia build, test hay startup Node. Không chạy test Python cũ trên DB đang sử dụng.

## Sao lưu database

Workflow `Nightly backup` (`.github/workflows/backup.yml`) chạy mỗi đêm lúc 02:00 giờ Việt Nam:
sao lưu database bằng `pg_dump`, khôi phục thử vào một database tạm và so số dòng từng bảng, rồi mới
mã hoá (AES-256) và tải lên R2. Bản sao lưu có thông tin cá nhân của khách nên không bao giờ được tải
lên khi chưa mã hoá. Khôi phục thử không khớp thì job đỏ và GitHub gửi email cho người sửa lịch chạy
gần nhất. Lịch chỉ chạy sau khi workflow nằm trên `main`.

Bật lên khi đã có server:

1. Tạo bucket R2 riêng cho sao lưu (không dùng chung bucket ảnh), đặt lifecycle rule xoá file trong
   `daily/` sau 30 ngày, và tạo API token chỉ có quyền ghi vào bucket đó.
2. Tạo tài khoản Postgres chỉ đọc cho việc sao lưu (`GRANT pg_read_all_data`).
3. Trong GitHub, Settings > Secrets and variables > Actions, thêm `BACKUP_DATABASE_URL`,
   `BACKUP_PASSPHRASE`, `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
   Nếu server không phải Postgres 16, thêm biến `PG_MAJOR`.
4. Cất `BACKUP_PASSPHRASE` ở một chỗ khác ngoài GitHub (ví dụ trình quản lý mật khẩu). Mất mật khẩu
   này thì không mở được bản sao lưu nào.
5. Vào tab Actions, chạy tay `Nightly backup` một lần và xem có file trong R2.

Khôi phục khi cần:

```sh
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
for f in dump counts; do
  aws s3 cp --endpoint-url "$R2_ENDPOINT" "s3://$R2_BUCKET/daily/homestay-<ngày>.$f.gpg" .
  gpg --batch --pinentry-mode loopback --passphrase-file pass.txt --output "homestay-<ngày>.$f" --decrypt "homestay-<ngày>.$f.gpg"
done
RESTORE_DATABASE_URL=postgresql://<tài khoản của app>@.../database_trong backend/scripts/backup/restore-check.sh homestay-<ngày>.dump
rm pass.txt homestay-<ngày>.dump homestay-<ngày>.counts
```

`restore-check.sh` chỉ khôi phục vào database trống, nên phải tạo database mới rồi trỏ app sang đó.
Bảng khôi phục thuộc về tài khoản chạy lệnh, nên hãy chạy bằng chính tài khoản Postgres của app.
CI chạy `backend/scripts/backup/test-roundtrip.sh` ở mọi PR để chắc các script này còn chạy đúng.

## Booking

Ba lớp chống đặt trùng được giữ nguyên trong cùng transaction/connection:

1. Khóa row phòng bằng `SELECT ... FOR UPDATE`.
2. Thu hồi hold quá hạn và kiểm tra các đêm trùng bên trong khóa.
3. Ràng buộc database `UNIQUE(room_id, night)`.

Giá tính bằng PostgreSQL NUMERIC và cộng số nguyên chính xác, trả tiền dưới dạng chuỗi.
Hold mặc định 15 phút, tối đa 30 đêm (có thể cấu hình). Process backend tự thu hồi hold quá hạn
mỗi 60 giây. `POST /api/v1/internal/expire-bookings` vẫn dùng được cho scheduler ngoài nhưng
cần header `X-Internal-Token` khớp `HOMESTAY_INTERNAL_TOKEN`; không đặt biến này thì endpoint trả 404.
Quyền quản lý tài sản/booking/doanh thu dựa vào permission trong organization.
API `/admin/*` cũng yêu cầu permission trong org của bản ghi (`booking:*` cho yêu cầu tư vấn/hợp đồng,
`property:*` cho căn hộ/dịch vụ); danh sách chỉ trả bản ghi thuộc org mà tài khoản có quyền đọc.

## Ảnh và Cloudflare R2

Local là mặc định phát triển: `HOMESTAY_STORAGE_BACKEND=local`,
`HOMESTAY_UPLOAD_DIR=uploads`. Với deployment, đặt `HOMESTAY_STORAGE_BACKEND=r2`
và các biến `HOMESTAY_R2_ENDPOINT_URL`, `HOMESTAY_R2_ACCESS_KEY_ID`,
`HOMESTAY_R2_SECRET_ACCESS_KEY`, `HOMESTAY_R2_BUCKET_NAME`,
`HOMESTAY_R2_PUBLIC_URL`, `HOMESTAY_R2_KEY_PREFIX` như `.env.example`.
Không commit credentials. Giữ nguyên domain public và prefix `properties/`, `assets/`
theo ADR; migration không upload lại ảnh hay đổi object key.

Frontend dùng `NEXT_PUBLIC_ASSET_BASE_URL` để redirect `/assets/*` sang R2.
Để trống biến này sẽ dùng file local làm fallback. Công cụ Python cũ
`backend/scripts/migrate_public_assets_to_r2.py` chỉ giữ làm reference cho migration ảnh trước đây,
không phải bước triển khai backend mới.

## Deploy frontend lên Cloudflare Workers

Trong Cloudflare Workers Builds:

| Trường | Giá trị |
| --- | --- |
| Root directory | `/frontend` |
| Deploy command | `npx wrangler deploy` |

Root `/frontend` là bắt buộc để OpenNext tìm đúng config. Lệnh tương đương từ repo root:

```bash
cd frontend
npx wrangler deploy
```

`npx wrangler preview` chỉ tạo branch preview, không dùng làm production deploy command.
Giữ `frontend/open-next.config.ts` trong Git. `frontend/wrangler.jsonc` chạy OpenNext
build trước khi deploy; `name` và service binding `WORKER_SELF_REFERENCE` phải cùng là
`gaojihouse`. Không dùng config tự sinh với `service: "frontend"` vì Worker đó không tồn tại.
