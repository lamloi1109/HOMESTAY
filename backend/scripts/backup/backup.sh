#!/usr/bin/env bash
# Sao lưu database thành một file pg_dump (định dạng custom) kèm file đếm số dòng từng bảng.
#
#   DATABASE_URL=postgresql://... BACKUP_DIR=./backups backend/scripts/backup/backup.sh
#
# Số dòng được đếm trong cùng một snapshot với pg_dump, nên restore-check.sh so được chính xác
# kể cả khi có người đang đặt phòng lúc sao lưu. Dòng cuối in ra đường dẫn file .dump.
set -euo pipefail
umask 077  # bản sao lưu có thông tin cá nhân của khách: chỉ chủ file đọc được

DATABASE_URL="${DATABASE_URL:-${HOMESTAY_DATABASE_URL:-}}"
: "${DATABASE_URL:?Cần DATABASE_URL (hoặc HOMESTAY_DATABASE_URL) của database cần sao lưu}"
dir="${BACKUP_DIR:-./backups}"
mkdir -p "$dir"
name="homestay-$(date -u +%Y-%m-%dT%H%M%SZ)"
dump="$dir/$name.dump"
counts="$dir/$name.counts"
# Lỗi giữa chừng thì không để lại file dở dang.
trap 'rm -f "$dump" "$counts"' ERR

client_major=$(pg_dump --version | grep -oE '[0-9]+' | head -1)
server_num=$(psql "$DATABASE_URL" -At -c "SHOW server_version_num")
server_major=$(( server_num / 10000 ))
if (( client_major < server_major )); then
  echo "pg_dump $client_major cũ hơn server $server_major; cài postgresql-client-$server_major rồi chạy lại." >&2
  exit 1
fi

# Một phiên psql giữ transaction mở để pg_dump và phần đếm dòng dùng chung một snapshot.
coproc PSQL { psql "$DATABASE_URL" -At -q -v ON_ERROR_STOP=1; }
psql_in=${PSQL[1]}
psql_out=${PSQL[0]}
ask() {
  # Gửi câu lệnh, đọc kết quả tới dòng đánh dấu.
  printf '%s\nSELECT %s;\n' "$1" "'__end__'" >&"$psql_in"
  local line
  while IFS= read -r line <&"$psql_out"; do
    [[ "$line" == "__end__" ]] && return 0
    printf '%s\n' "$line"
  done
  echo "psql dừng giữa chừng" >&2
  return 1
}

# Server có giới hạn thời gian chờ thì phiên giữ snapshot có thể bị cắt giữa chừng.
ask "SET idle_in_transaction_session_timeout = 0; SET statement_timeout = 0; SET lock_timeout = '60s';" >/dev/null
ask "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;" >/dev/null
snapshot=$(ask "SELECT pg_export_snapshot();")
[[ "$snapshot" =~ ^[0-9A-Fa-f-]+$ ]] || { echo "Không lấy được snapshot: $snapshot" >&2; exit 1; }

count_sql=$(ask "SELECT string_agg(format('SELECT %L AS t, count(*) AS n FROM public.%I', table_name, table_name), ' UNION ALL ' ORDER BY table_name)
  FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';")
[[ -n "$count_sql" ]] || { echo "Database không có bảng nào trong schema public" >&2; exit 1; }
ask "SELECT t || chr(9) || n FROM ($count_sql) c ORDER BY t;" > "$counts"

pg_dump --dbname="$DATABASE_URL" --snapshot="$snapshot" --format=custom --no-owner --no-privileges --file="$dump"

ask "COMMIT;" >/dev/null
exec {psql_in}>&-
wait "$PSQL_PID" 2>/dev/null || true

echo "Đã sao lưu $(wc -l < "$counts") bảng, $(du -h "$dump" | cut -f1)." >&2
echo "$dump"
