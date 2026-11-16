#!/usr/bin/env bash
# Build the Quill mac-selection helper.
# Requires macOS and the Xcode command-line tools (swiftc). Offline: no
# package manager and no third-party dependencies are used.
set -euo pipefail

cd "$(dirname "$0")"

OUTPUT="${1:-bin/quill-selection}"
mkdir -p "$(dirname "$OUTPUT")"

swiftc -O -o "$OUTPUT" main.swift
echo "Built $OUTPUT"
