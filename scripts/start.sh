#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
BACKEND_PY="$BACKEND_DIR/.venv/bin/python"

if [[ ! -x "$BACKEND_PY" ]]; then
  echo "backend/.venv not found. Run ./scripts/setup.sh first." >&2
  exit 1
fi

echo "==> Starting FYNDER Backend on http://127.0.0.1:8001 ..."
(
  cd "$BACKEND_DIR"
  exec "$BACKEND_PY" -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
) &
BACKEND_PID=$!

cleanup() {
  if kill -0 "$BACKEND_PID" 2>/dev/null; then
    echo "==> Stopping FYNDER Backend (PID $BACKEND_PID)..."
    kill "$BACKEND_PID" || true
  fi
}
trap cleanup EXIT INT TERM

echo "==> Starting FYNDER Frontend on http://127.0.0.1:5174 (API -> :8001/api/v1) ..."
cd "$FRONTEND_DIR"
VITE_API_BASE_URL="http://127.0.0.1:8001/api/v1" \
VITE_WS_BASE_URL="ws://127.0.0.1:8001/api/v1/ws" \
npm run dev -- --host 127.0.0.1 --port 5174
