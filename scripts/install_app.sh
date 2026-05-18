#!/bin/bash
# Installs the freshly built AICV.app into /Applications and launches it.
# Run from anywhere:  bash scripts/install_app.sh
set -e

SRC="/Users/lucid/Documents/EMAIL-CVS/frontend/src-tauri/target/release/bundle/macos/AICV.app"
DEST="/Applications/AICV.app"

if [ ! -d "$SRC" ]; then
  echo "ERROR: build not found at $SRC — run scripts/build_package.sh first." >&2
  exit 1
fi

echo "==> Stopping any backend on port 8000"
lsof -ti tcp:8000 | xargs kill -9 2>/dev/null || true

echo "==> Removing old $DEST"
rm -rf "$DEST"

echo "==> Copying app (ditto preserves bundle metadata)"
ditto "$SRC" "$DEST"

echo "==> Clearing quarantine / extended attributes"
xattr -cr "$DEST"

echo "==> Launching AICV"
open "$DEST"

echo "Done — AICV installed and launched ($(date +%H:%M:%S))."
