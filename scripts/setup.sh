#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Preparing environment files..."
if [[ ! -f ".env" && -f ".env.example" ]]; then
  cp ".env.example" ".env"
  echo "    Created .env from .env.example"
fi
if [[ ! -f "frontend/.env" && -f "frontend/.env.example" ]]; then
  cp "frontend/.env.example" "frontend/.env"
  echo "    Created frontend/.env from frontend/.env.example"
fi

echo "==> Setting up Python backend virtualenv..."
cd "$ROOT_DIR/backend"
if [[ ! -d ".venv" ]]; then
  python3 -m venv .venv
fi
./.venv/bin/python -m pip install --upgrade pip
./.venv/bin/python -m pip install -r requirements.txt

echo "==> Installing frontend dependencies..."
cd "$ROOT_DIR/frontend"
npm ci

if [[ -f "$ROOT_DIR/contracts/package.json" ]]; then
  echo "==> Installing smart contract dependencies..."
  cd "$ROOT_DIR/contracts"
  npm ci
fi

echo "==> Setup complete! Run ./scripts/start.sh to launch FYNDER."
