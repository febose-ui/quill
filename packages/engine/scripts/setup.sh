#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
VENDOR_DIR="$ENGINE_DIR/vendor"
LT_VERSION="6.6"
LT_ZIP="LanguageTool-${LT_VERSION}.zip"
LT_URL="https://languagetool.org/download/${LT_ZIP}"
LT_SHA256="53600506b399bb5ffe1e4c8dec794fd378212f14aaf38ccef9b6f89314d11631"
LT_EXTRACT_DIR="$VENDOR_DIR/LanguageTool-${LT_VERSION}"
MARKER_FILE="$LT_EXTRACT_DIR/.quill-verified-${LT_SHA256}"

mkdir -p "$VENDOR_DIR" "$ENGINE_DIR/data"

for cmd in curl unzip; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: $cmd is required. Install it with your OS package manager." >&2
    exit 1
  fi
done

find_java() {
  local candidates=()
  if [[ -n "${QUILL_JAVA_BIN:-}" ]]; then
    candidates+=("$QUILL_JAVA_BIN")
  fi
  if [[ -n "${JAVA_HOME:-}" ]]; then
    candidates+=("$JAVA_HOME/bin/java")
  fi
  candidates+=(
    "/opt/homebrew/opt/openjdk@21/bin/java"
    "/opt/homebrew/opt/openjdk/bin/java"
    "/usr/local/opt/openjdk@21/bin/java"
    "/usr/local/opt/openjdk/bin/java"
  )
  if command -v /usr/libexec/java_home >/dev/null 2>&1; then
    local sys_jh
    if sys_jh="$(/usr/libexec/java_home 2>/dev/null || true)" && [[ -n "$sys_jh" ]]; then
      candidates+=("$sys_jh/bin/java")
    fi
  fi
  candidates+=("java")

  for bin in "${candidates[@]}"; do
    if [[ "$bin" != "java" && ! -x "$bin" ]]; then
      continue
    fi
    if "$bin" -version >/dev/null 2>&1; then
      echo "$bin"
      return 0
    fi
  done
  return 1
}

JAVA_BIN="$(find_java || true)"
if [[ -z "$JAVA_BIN" ]]; then
  echo "ERROR: No working Java runtime found. Install OpenJDK 21 (e.g. brew install openjdk@21)." >&2
  exit 1
fi
echo "Using Java: $JAVA_BIN"

if [[ -f "$MARKER_FILE" && -f "$LT_EXTRACT_DIR/languagetool-server.jar" ]]; then
  echo "LanguageTool ${LT_VERSION} already installed and checksum-verified at $LT_EXTRACT_DIR"
  exit 0
fi

ZIP_PATH="$VENDOR_DIR/$LT_ZIP"

verify_sha256() {
  local file="$1"
  local expected="$2"
  local actual
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file" | awk '{print $1}')"
  else
    echo "ERROR: sha256sum or shasum is required to verify LanguageTool." >&2
    return 1
  fi
  if [[ "$actual" != "$expected" ]]; then
    echo "ERROR: SHA-256 mismatch for $file" >&2
    echo "  expected: $expected" >&2
    echo "  actual:   $actual" >&2
    return 1
  fi
}

if [[ -f "$ZIP_PATH" ]]; then
  echo "Existing archive found at $ZIP_PATH; verifying checksum..."
  if ! verify_sha256 "$ZIP_PATH" "$LT_SHA256"; then
    echo "Removing corrupted archive and re-downloading..."
    rm -f "$ZIP_PATH"
  fi
fi

if [[ ! -f "$ZIP_PATH" ]]; then
  echo "Downloading $LT_URL..."
  TMP_ZIP="${ZIP_PATH}.part"
  rm -f "$TMP_ZIP"
  curl -L --fail --progress-bar -o "$TMP_ZIP" "$LT_URL"
  verify_sha256 "$TMP_ZIP" "$LT_SHA256"
  mv "$TMP_ZIP" "$ZIP_PATH"
  echo "Checksum verified."
fi

echo "Extracting $LT_ZIP into $VENDOR_DIR..."
rm -rf "$LT_EXTRACT_DIR"
unzip -q -o "$ZIP_PATH" -d "$VENDOR_DIR"

if [[ ! -f "$LT_EXTRACT_DIR/languagetool-server.jar" ]]; then
  echo "ERROR: languagetool-server.jar missing after extraction." >&2
  exit 1
fi

touch "$MARKER_FILE"
echo "LanguageTool ${LT_VERSION} ready at $LT_EXTRACT_DIR"
