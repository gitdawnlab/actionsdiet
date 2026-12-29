#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

SRC_DB="${ACTIONSDIET_DB_PATH:-${ROOT_DIR}/data/actionsdiet.sqlite}"
EXPORT_DIR="${ACTIONSDIET_EXPORT_DIR:-${ROOT_DIR}/exports}"
TIMESTAMP="$(date +"%Y%m%d-%H%M%S")"
DST_DB="${1:-${EXPORT_DIR}/actionsdiet-backup-${TIMESTAMP}.sqlite}"

if ! command -v node >/dev/null 2>&1; then
  echo "[ActionsDiet] Error: Node.js is required to run hot SQLite backups." >&2
  exit 1
fi

if [ ! -f "${SRC_DB}" ]; then
  echo "[ActionsDiet] Database not found at ${SRC_DB}. Start ActionsDiet first to initialize it." >&2
  exit 1
fi

mkdir -p "$(dirname "${DST_DB}")"

SRC_DB="${SRC_DB}" DST_DB="${DST_DB}" node --input-type=module -e "
import { DatabaseSync } from 'node:sqlite';
const src = process.env.SRC_DB;
const dst = process.env.DST_DB;
const db = new DatabaseSync(src, { open: true });
db.exec('PRAGMA busy_timeout = 5000;');
const escaped = dst.replace(/'/g, \"''\");
db.exec(\"VACUUM INTO '\" + escaped + \"';\");
db.close();
"

if [ ! -s "${DST_DB}" ]; then
  echo "[ActionsDiet] Error: Backup file is missing or empty: ${DST_DB}" >&2
  exit 1
fi

SIZE_BYTES="$(wc -c < "${DST_DB}" | tr -d ' ')"
echo "[ActionsDiet] Hot backup complete: ${DST_DB} (${SIZE_BYTES} bytes)"
