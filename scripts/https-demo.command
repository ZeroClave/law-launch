#!/bin/zsh
set -eu
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/openssl@3/bin:/opt/homebrew/bin:/usr/local/opt/openssl@3/bin:/usr/local/bin:$PATH"
exec node scripts/demo.cjs "$@"
