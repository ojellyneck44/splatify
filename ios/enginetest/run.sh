#!/bin/bash
# ios/enginetest/run.sh VIDEO "Name" [stamp|chisel]: see main.swift. BUILD=1 only builds.
set -e; H="$(cd "$(dirname "$0")" && pwd)"; O="$H/../.build/enginetest"; mkdir -p "$O"
node "$H/../bundle-web.mjs"; rm -rf "$O/Web"; cp -R "$H/../Sources/Splatify/Web" "$O/Web"
swiftc -O -swift-version 6 -o "$O/enginetest" "$H/main.swift" "$H/../Sources/Splatify/Engine/SplatEngine.swift"
[ -n "$BUILD" ] || exec "$O/enginetest" "$@"
