#!/bin/bash
cd "$(dirname "$0")" || exit 1
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
fi
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then
  echo "请先安装 Node.js 18 或以上版本（含 npm），然后重新打开工坊。"
  read -r -p "按回车退出"
  exit 1
fi
node scripts/start.mjs "$@"
status=$?
if [ "$status" -ne 0 ] && [ "$status" -ne 130 ]; then read -r -p "启动失败，按回车退出"; fi
exit "$status"
