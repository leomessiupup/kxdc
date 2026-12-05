#!/bin/bash
# K线道场 — 双击启动: 开一个本机小服务器, 然后自动打开浏览器。关掉这个窗口就停止。
cd "$(dirname "$0")" || exit 1
PORT=8787
if ! command -v node >/dev/null 2>&1; then
  echo "没有找到 Node.js，改为直接用浏览器打开 index.html（功能一样，只是不能装到手机上）。"
  open index.html
  exit 0
fi
# 端口被占用就往后找一个
while lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
( sleep 1; open "http://localhost:$PORT/" ) &
exec node tools/serve.mjs "$PORT"
