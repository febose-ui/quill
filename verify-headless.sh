#!/usr/bin/env bash
# Reproducible headless smoke tests for the built Quill extension and Mac webview.
# Requires Node >= 22 and a browser: Brave on macOS by default, or on Linux e.g.
#   QUILL_BROWSER="$(ls ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome | tail -1)" ./verify-headless.sh
# Build first: pnpm --filter @quill/extension build && node apps/mac/webview/build.mjs
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
node "$ROOT/apps/mac/integration/headless-extension-smoke.mjs"
node "$ROOT/apps/mac/integration/headless-webview-smoke.mjs"
