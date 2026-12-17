#!/usr/bin/env bash
# Mã hoá bản sao lưu và file đếm dòng rồi tải lên Cloudflare R2 (dùng giao thức S3).
#
#   BACKUP_PASSPHRASE=... R2_BUCKET=... R2_ENDPOINT=https://<account>.r2.cloudflarestorage.com \
#   AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=... backend/scripts/backup/upload.sh backups/homestay-....dump
#
# Bản sao lưu có tên, số điện thoại, giấy tờ tạm trú của khách, nên chỉ được rời máy khi đã mã hoá.
# Giải mã: gpg --batch --pinentry-mode loopback --passphrase-file <file chứa mật khẩu> --output x.dump --decrypt x.dump.gpg
set -euo pipefail

dump="${1:?Cần đường dẫn file .dump}"
counts="${dump%.dump}.counts"
: "${BACKUP_PASSPHRASE:?Cần BACKUP_PASSPHRASE để mã hoá trước khi tải lên}"
: "${R2_BUCKET:?Cần R2_BUCKET}"
: "${R2_ENDPOINT:?Cần R2_ENDPOINT}"
prefix="${R2_PREFIX:-daily}"

umask 077
for file in "$dump" "$counts"; do
  gpg --batch --yes --quiet --pinentry-mode loopback --symmetric --cipher-algo AES256 \
    --passphrase-fd 3 --output "$file.gpg" "$file" 3<<<"$BACKUP_PASSPHRASE"
done

for file in "$dump.gpg" "$counts.gpg"; do
  aws s3 cp --only-show-errors --endpoint-url "$R2_ENDPOINT" "$file" "s3://$R2_BUCKET/$prefix/$(basename "$file")"
done
echo "Đã tải $(basename "$dump.gpg") lên R2 ($R2_BUCKET/$prefix)." >&2
