#!/usr/bin/env bash
# Reproducible headless smoke tests for the built Quill extension and Mac webview.
# Requires macOS with Brave installed (override with QUILL_BROWSER) and Node >= 22.
# Build first: pnpm --filter @quill/extension build && node apps/mac/webview/build.mjs
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
node "$ROOT/apps/mac/integration/headless-extension-smoke.mjs"
node "$ROOT/apps/mac/integration/headless-webview-smoke.mjs"
