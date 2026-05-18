#!/usr/bin/env python3
"""Cross-platform app-icon generator (Pillow).

Produces the brand-indigo (#6366f1) icon set Tauri needs:
  - 32x32.png, 128x128.png, 128x128@2x.png  (all platforms)
  - icon.ico                                 (Windows NSIS bundler)
  - icon.icns                                (macOS, only when run on macOS)

The macOS .dmg pipeline still uses scripts/generate_icons.sh; this script is
the Windows/CI equivalent and a portable fallback. Run from the repo root:
  python scripts/generate_icons.py
"""
from __future__ import annotations

import struct
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required: pip install pillow")

BRAND = (99, 102, 241, 255)  # #6366f1
ICONS_DIR = Path(__file__).resolve().parent.parent / "frontend" / "src-tauri" / "icons"


def _master(size: int = 1024) -> "Image.Image":
    return Image.new("RGBA", (size, size), BRAND)


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    master = _master(1024)

    # PNGs referenced in tauri.conf.json
    for name, size in (("32x32.png", 32), ("128x128.png", 128), ("128x128@2x.png", 256)):
        master.resize((size, size), Image.LANCZOS).save(ICONS_DIR / name, "PNG")

    # Multi-resolution .ico for the Windows bundler
    ico_sizes = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    master.save(ICONS_DIR / "icon.ico", "ICO", sizes=ico_sizes)

    # .icns only matters on macOS; iconutil is macOS-only, so skip elsewhere.
    if sys.platform == "darwin":
        _write_icns(master)

    print(f"    icons written to {ICONS_DIR}")


def _write_icns(master: "Image.Image") -> None:
    with tempfile.TemporaryDirectory() as tmp:
        iconset = Path(tmp) / "icon.iconset"
        iconset.mkdir()
        spec = [
            (16, "icon_16x16.png"), (32, "icon_16x16@2x.png"),
            (32, "icon_32x32.png"), (64, "icon_32x32@2x.png"),
            (128, "icon_128x128.png"), (256, "icon_128x128@2x.png"),
            (256, "icon_256x256.png"), (512, "icon_256x256@2x.png"),
            (512, "icon_512x512.png"), (1024, "icon_512x512@2x.png"),
        ]
        for size, fname in spec:
            master.resize((size, size), Image.LANCZOS).save(iconset / fname, "PNG")
        subprocess.run(
            ["iconutil", "-c", "icns", str(iconset),
             "--output", str(ICONS_DIR / "icon.icns")],
            check=True,
        )


if __name__ == "__main__":
    main()
