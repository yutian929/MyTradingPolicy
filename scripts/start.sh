#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -x .venv/bin/python ]]; then
  echo '请先按 README.md 创建 .venv 并安装 requirements.txt。' >&2
  exit 1
fi
npm run build
exec .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
