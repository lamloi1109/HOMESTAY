#!/usr/bin/env bash
# Khôi phục một bản sao lưu vào database trống rồi so số dòng từng bảng với lúc sao lưu.
#
#   RESTORE_DATABASE_URL=postgresql://.../homestay_restore_check \
#     backend/scripts/backup/restore-check.sh backups/homestay-....dump
#
# File .counts nằm cạnh file .dump. Database đích phải trống: script từ chối nếu đã có bảng,
# để không bao giờ ghi đè lên database thật.
set -euo pipefail

dump="${1:?Cần đường dẫn file .dump}"
counts="${2:-${dump%.dump}.counts}"
: "${RESTORE_DATABASE_URL:?Cần RESTORE_DATABASE_URL trỏ tới một database trống}"
[[ -f "$dump" && -f "$counts" ]] || { echo "Không thấy $dump hoặc $counts" >&2; exit 1; }
if [[ -n "${DATABASE_URL:-}" && "$RESTORE_DATABASE_URL" == "$DATABASE_URL" ]]; then
  echo "RESTORE_DATABASE_URL trùng DATABASE_URL; không khôi phục đè lên database đang chạy." >&2
  exit 1
fi

existing=$(psql "$RESTORE_DATABASE_URL" -At -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")
if (( existing > 0 )); then
  echo "Database đích đã có $existing bảng; cần một database trống." >&2
  exit 1
fi

pg_restore --dbname="$RESTORE_DATABASE_URL" --no-owner --no-privileges --exit-on-error "$dump"

count_sql=$(psql "$RESTORE_DATABASE_URL" -At -c "SELECT string_agg(format('SELECT %L AS t, count(*) AS n FROM public.%I', table_name, table_name), ' UNION ALL ' ORDER BY table_name)
  FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")
actual=$(psql "$RESTORE_DATABASE_URL" -At -c "SELECT t || chr(9) || n FROM ($count_sql) c ORDER BY t")

if ! diff <(cat "$counts") <(printf '%s\n' "$actual") >&2; then
  echo "Số dòng sau khi khôi phục khác lúc sao lưu (trái: lúc sao lưu, phải: sau khôi phục)." >&2
  exit 1
fi
echo "Khôi phục được $(wc -l < "$counts") bảng, số dòng khớp lúc sao lưu." >&2
