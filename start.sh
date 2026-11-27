#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo "MyTradingPolicy · $(uname -s) $(uname -m)"
confirm() {
  local reply
  read -r -p "$1 [y/N] " reply || exit 1
  case "$reply" in y|Y|yes|YES) ;; *) echo "已取消。"; exit 0 ;; esac
}

uv=$(command -v uv || true)
if [[ -z "$uv" ]]; then
  for candidate in "$HOME/.local/bin/uv" "$PWD/.cache/launcher/bin/uv"; do
    if [[ -x "$candidate" ]]; then uv=$candidate; break; fi
  done
fi
if [[ -z "$uv" ]]; then
  confirm "缺少环境管理器 uv，是否从 Astral 下载到项目缓存？"
  mkdir -p .cache/launcher
  curl -fsSL https://astral.sh/uv/0.13.5/install.sh -o .cache/launcher/install-uv.sh
  UV_UNMANAGED_INSTALL="$PWD/.cache/launcher/bin" sh .cache/launcher/install-uv.sh
  uv="$PWD/.cache/launcher/bin/uv"
fi
if ! python=$("$uv" python find --no-python-downloads 3.12 2>/dev/null); then
  confirm "缺少 Python 3.12，是否使用 uv 安装？"
  "$uv" python install 3.12
  python=$("$uv" python find --no-python-downloads 3.12)
fi
exec "$python" scripts/launch.py "$uv" "$@"
