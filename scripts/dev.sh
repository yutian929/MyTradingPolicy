#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -x .venv/bin/python || ! -d node_modules ]]; then
  echo '请先按 README.md 安装 Python 和前端依赖。' >&2
  exit 1
fi
.venv/bin/python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000 &
backend_pid=$!
npm run dev &
frontend_pid=$!
trap 'kill "$backend_pid" "$frontend_pid" 2>/dev/null || true; wait || true' EXIT INT TERM
wait -n "$backend_pid" "$frontend_pid"
