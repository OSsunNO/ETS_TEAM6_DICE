#!/bin/bash
cd -- "$(dirname -- "$0")" || exit 1

NODE_BIN="$(command -v node)"
if [[ -z "$NODE_BIN" ]]; then
  NODE_BIN="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
fi
if [[ ! -x "$NODE_BIN" ]] || ! "$NODE_BIN" -e 'process.exit(Number(process.versions.node.split(".")[0]) < 20 ? 1 : 0)'; then
  printf '%s\n' '이 데모에는 Node.js 20 이상이 필요합니다.'
  read -r -p 'Enter를 눌러 닫기 '
  exit 1
fi

if [[ -z "$OPENAI_API_KEY" ]]; then
  read -rs -p 'OpenAI API 키를 입력하세요. 로컬 데모로 실행하려면 Enter: ' OPENAI_API_KEY
  printf '\n'
  export OPENAI_API_KEY
fi
exec "$NODE_BIN" server.cjs --open
