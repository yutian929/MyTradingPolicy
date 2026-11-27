#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
./start.sh "$@" || { read -r -p "启动失败，按回车关闭。" _; exit 1; }
