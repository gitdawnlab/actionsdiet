#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
PORT="${PORT:-8793}"
PID_FILE="${ROOT_DIR}/data/actionsdiet.pid"

stop_pid() {
  local pid="$1"
  if ! kill -0 "${pid}" 2>/dev/null; then
    return 0
  fi
  kill "${pid}" 2>/dev/null || true
  for _ in $(seq 1 25); do
    if ! kill -0 "${pid}" 2>/dev/null; then
      return 0
    fi
    sleep 0.2
  done
  kill -9 "${pid}" 2>/dev/null || true
}

if [ -f "${PID_FILE}" ]; then
  PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
  if [ -n "${PID}" ] && kill -0 "${PID}" 2>/dev/null; then
    stop_pid "${PID}"
    rm -f "${PID_FILE}"
    echo "[ActionsDiet] Stopped server (PID ${PID})."
    exit 0
  fi
  rm -f "${PID_FILE}"
fi

if command -v lsof >/dev/null 2>&1; then
  PORT_PIDS="$(lsof -ti "tcp:${PORT}" -sTCP:LISTEN 2>/dev/null || true)"
  for pid in ${PORT_PIDS}; do
    CMDLINE="$(ps -p "${pid}" -o command= 2>/dev/null || true)"
    if printf '%s' "${CMDLINE}" | grep -q "src/server/index.mjs"; then
      stop_pid "${pid}"
      echo "[ActionsDiet] Stopped server listening on port ${PORT} (PID ${pid})."
      exit 0
    fi
  done
fi

echo "[ActionsDiet] No running ActionsDiet server found."
