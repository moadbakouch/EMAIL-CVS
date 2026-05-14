#!/usr/bin/env bash
# Generates app icons for the Tauri bundle using only macOS built-ins (sips, iconutil).
# Run from the repo root: bash scripts/generate_icons.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ICONS_DIR="${REPO_ROOT}/frontend/src-tauri/icons"
mkdir -p "${ICONS_DIR}"

echo "==> Generating app icons in ${ICONS_DIR}"

# Create a 1x1 indigo (#6366f1) PNG using Python stdlib — no external deps needed
python3 - "${ICONS_DIR}" <<'PYEOF'
import struct, zlib, pathlib, sys

def make_png(r, g, b):
    """Return bytes of a minimal 1x1 RGB PNG with the given color."""
    raw = bytes([0, r, g, b])  # filter byte 0 + one pixel
    idat = zlib.compress(raw, 9)
    def chunk(tag, data):
        payload = tag + data
        return struct.pack(">I", len(data)) + payload + struct.pack(">I", zlib.crc32(payload) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")

out = pathlib.Path(sys.argv[1]) / "icon_seed.png"
out.write_bytes(make_png(99, 102, 241))  # brand indigo
print(f"  Seed PNG written to {out}")
PYEOF

SEED="${ICONS_DIR}/icon_seed.png"

# Scale seed to 1024x1024 master
sips -z 1024 1024 "${SEED}" --out "${ICONS_DIR}/icon_1024.png" --setProperty format png > /dev/null

MASTER="${ICONS_DIR}/icon_1024.png"

# Required Tauri icon sizes
sips -z 32   32   "${MASTER}" --out "${ICONS_DIR}/32x32.png"       > /dev/null
sips -z 128  128  "${MASTER}" --out "${ICONS_DIR}/128x128.png"     > /dev/null
sips -z 256  256  "${MASTER}" --out "${ICONS_DIR}/128x128@2x.png"  > /dev/null

# Build .icns via iconset
ICONSET="${ICONS_DIR}/icon.iconset"
mkdir -p "${ICONSET}"
sips -z 16   16   "${MASTER}" --out "${ICONSET}/icon_16x16.png"        > /dev/null
sips -z 32   32   "${MASTER}" --out "${ICONSET}/icon_16x16@2x.png"     > /dev/null
sips -z 32   32   "${MASTER}" --out "${ICONSET}/icon_32x32.png"        > /dev/null
sips -z 64   64   "${MASTER}" --out "${ICONSET}/icon_32x32@2x.png"     > /dev/null
sips -z 128  128  "${MASTER}" --out "${ICONSET}/icon_128x128.png"      > /dev/null
sips -z 256  256  "${MASTER}" --out "${ICONSET}/icon_128x128@2x.png"   > /dev/null
sips -z 256  256  "${MASTER}" --out "${ICONSET}/icon_256x256.png"      > /dev/null
sips -z 512  512  "${MASTER}" --out "${ICONSET}/icon_256x256@2x.png"   > /dev/null
sips -z 512  512  "${MASTER}" --out "${ICONSET}/icon_512x512.png"      > /dev/null
sips -z 1024 1024 "${MASTER}" --out "${ICONSET}/icon_512x512@2x.png"   > /dev/null

iconutil -c icns "${ICONSET}" --output "${ICONS_DIR}/icon.icns"

# Clean up intermediates
rm -f "${SEED}" "${MASTER}"
rm -rf "${ICONSET}"

echo "    32x32.png, 128x128.png, 128x128@2x.png, icon.icns  ✓"
