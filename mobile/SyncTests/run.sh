#!/usr/bin/env bash
# Tests for the iOS op-log sync client, without Xcode's test runner: compiles
# the sync sources with this file into a small Mac binary and runs it. Checks
# sort keys against docs/sync-vectors.json (made by the web's tests), the JSON
# the server sends, and the client's queue rules.
#
#   mobile/SyncTests/run.sh
set -euo pipefail
cd "$(dirname "$0")"
CORE=../ScreenplayStudio/Core
OUT="${TMPDIR:-/tmp}/sps-sync-tests"
xcrun swiftc -swift-version 5 -O -o "$OUT" \
  "$CORE/Sync/SortKeys.swift" "$CORE/Sync/SyncOps.swift" "$CORE/Sync/ScriptSyncClient.swift" \
  "$CORE/Networking/JSONValue.swift" main.swift
"$OUT" ../../docs/sync-vectors.json
