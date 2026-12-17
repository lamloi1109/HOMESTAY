#!/usr/bin/env bash
# Thử sao lưu rồi khôi phục trên database thử, chạy trong CI.
#
#   ADMIN_DATABASE_URL=postgresql://homestay:homestay@127.0.0.1:5432/postgres backend/scripts/backup/test-roundtrip.sh
#
# Tạo hai database tạm, nạp migration và dữ liệu demo vào một cái, sao lưu, khôi phục sang cái kia
# và kiểm tra số dòng khớp. Kiểm thêm rằng file đếm bị sửa thì bị phát hiện, và database đích
# không trống thì bị từ chối.
set -euo pipefail

: "${ADMIN_DATABASE_URL:?Cần ADMIN_DATABASE_URL có quyền tạo database}"
here="$(cd "$(dirname "$0")" && pwd)"
backend="$here/../.."
base="${ADMIN_DATABASE_URL%/*}"
src="homestay_backup_src_$$"
dst="homestay_backup_dst_$$"
work="$(mktemp -d)"
cleanup() {
  psql "$ADMIN_DATABASE_URL" -q -c "DROP DATABASE IF EXISTS $src" -c "DROP DATABASE IF EXISTS $dst" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

psql "$ADMIN_DATABASE_URL" -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $src" -c "CREATE DATABASE $dst"
export DATABASE_URL="$base/$src" HOMESTAY_DATABASE_URL="$base/$src"
(cd "$backend" && npx tsx src/db/migrate.ts >/dev/null && HOMESTAY_DEMO_PASSWORD=roundtrip-test npx tsx src/db/seed.ts --demo >/dev/null)
properties=$(psql "$DATABASE_URL" -At -c "SELECT count(*) FROM properties")
(( properties > 0 )) || { echo "Dữ liệu demo chưa được nạp" >&2; exit 1; }

dump=$(BACKUP_DIR="$work" "$here/backup.sh")
RESTORE_DATABASE_URL="$base/$dst" "$here/restore-check.sh" "$dump"
echo "ok: sao lưu và khôi phục khớp số dòng"

# Database đích đã có dữ liệu thì phải từ chối.
if RESTORE_DATABASE_URL="$base/$dst" "$here/restore-check.sh" "$dump" 2>/dev/null; then
  echo "LỖI: khôi phục đè lên database đã có bảng mà không bị chặn" >&2; exit 1
fi
echo "ok: từ chối khôi phục vào database không trống"

# File đếm lệch thì restore-check phải báo lỗi.
psql "$ADMIN_DATABASE_URL" -q -c "DROP DATABASE $dst" -c "CREATE DATABASE $dst"
sed -i '1s/\t[0-9]*$/\t999999/' "${dump%.dump}.counts"
if RESTORE_DATABASE_URL="$base/$dst" "$here/restore-check.sh" "$dump" 2>/dev/null; then
  echo "LỖI: số dòng lệch mà không bị phát hiện" >&2; exit 1
fi
echo "ok: phát hiện số dòng lệch"

# Mã hoá được rồi giải mã ra đúng file (không tải lên đâu cả).
printf 'test-passphrase' > "$work/pass"
gpg --batch --yes --quiet --pinentry-mode loopback --symmetric --cipher-algo AES256 --passphrase-file "$work/pass" --output "$dump.gpg" "$dump"
gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$work/pass" --output "$work/back.dump" --decrypt "$dump.gpg"
cmp -s "$dump" "$work/back.dump" || { echo "LỖI: giải mã không ra đúng file" >&2; exit 1; }
echo "ok: mã hoá và giải mã đúng"
