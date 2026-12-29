#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8793}"
ACTIONSDIET_DB_PATH="${ACTIONSDIET_DB_PATH:-${ROOT_DIR}/data/actionsdiet.sqlite}"
ACTIONSDIET_EXPORT_DIR="${ACTIONSDIET_EXPORT_DIR:-${ROOT_DIR}/exports}"
ENTRY="${ROOT_DIR}/src/server/index.mjs"
PID_FILE="${ROOT_DIR}/data/actionsdiet.pid"
LOG_FILE="${ROOT_DIR}/data/actionsdiet.log"

FOREGROUND=0
for arg in "$@"; do
  case "$arg" in
    -f|--foreground) FOREGROUND=1 ;;
    *) ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "[ActionsDiet] Error: Node.js is not installed. Please install Node.js 24+ (22.5+ compatible)." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "Number(process.versions.node.split('.')[0])")"
if [ "${NODE_MAJOR}" -lt 22 ]; then
  echo "[ActionsDiet] Error: Node.js >= 22.5 (recommended 24+) is required. Found: $(node -v)" >&2
  exit 1
fi

if [ ! -f "${ENTRY}" ]; then
  echo "[ActionsDiet] Error: Server entrypoint not found at ${ENTRY}" >&2
  exit 1
fi

mkdir -p "$(dirname "${ACTIONSDIET_DB_PATH}")" "${ACTIONSDIET_EXPORT_DIR}" "$(dirname "${PID_FILE}")"

if [ -f "${PID_FILE}" ]; then
  EXISTING_PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
  if [ -n "${EXISTING_PID}" ] && kill -0 "${EXISTING_PID}" 2>/dev/null; then
    echo "[ActionsDiet] Already running (PID ${EXISTING_PID}) at http://${HOST}:${PORT}"
    exit 0
  fi
  rm -f "${PID_FILE}"
fi

export HOST PORT ACTIONSDIET_DB_PATH ACTIONSDIET_EXPORT_DIR

if [ "${FOREGROUND}" -eq 1 ]; then
  echo "[ActionsDiet] Starting in foreground on http://${HOST}:${PORT} ..."
  exec node "${ENTRY}"
fi

nohup node "${ENTRY}" >>"${LOG_FILE}" 2>&1 </dev/null &
SERVER_PID=$!
echo "${SERVER_PID}" > "${PID_FILE}"

PROBE_HOST="${HOST}"
if [ "${PROBE_HOST}" = "0.0.0.0" ] || [ "${PROBE_HOST}" = "::" ]; then
  PROBE_HOST="127.0.0.1"
fi

HEALTH_URL="http://${PROBE_HOST}:${PORT}/api/health"
READY=0
for _ in $(seq 1 30); do
  if ! kill -0 "${SERVER_PID}" 2>/dev/null; then
    break
  fi
  if node -e "fetch(process.argv[1]).then(async (r) => { if (!r.ok) process.exit(1); const j = await r.json(); process.exit(j && j.ok === true ? 0 : 1); }).catch(() => process.exit(1))" "${HEALTH_URL}" 2>/dev/null; then
    READY=1
    break
  fi
  sleep 0.3
done

if [ "${READY}" -eq 1 ]; then
  echo "[ActionsDiet] Started (PID ${SERVER_PID}) -> http://${PROBE_HOST}:${PORT}"
  echo "[ActionsDiet] Database: ${ACTIONSDIET_DB_PATH}"
  echo "[ActionsDiet] Logs:     ${LOG_FILE}"
else
  echo "[ActionsDiet] Failed to pass health check at ${HEALTH_URL}. Recent logs:" >&2
  tail -n 30 "${LOG_FILE}" >&2 || true
  rm -f "${PID_FILE}"
  exit 1
fi
