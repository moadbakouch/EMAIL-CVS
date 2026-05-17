#!/usr/bin/env bash
# Build a fully self-contained Email CVs.app / DMG.
# Run from the repo root:  bash scripts/build_package.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="${REPO_ROOT}/backend"
FRONTEND_DIR="${REPO_ROOT}/frontend"
BINARIES_DIR="${FRONTEND_DIR}/src-tauri/binaries"
VENV="${REPO_ROOT}/venv"
PYTHON="${VENV}/bin/python"

echo "==> 0/6  Generate app icons"
bash "${REPO_ROOT}/scripts/generate_icons.sh"

echo "==> 1/6  Install Python build deps"
"${PYTHON}" -m pip install --quiet pyinstaller "sentence-transformers[onnx]>=3.0"

echo "==> 2/6  Bundle Ollama (binary + dylibs)"
# The modern ollama-darwin.tgz is a FLAT archive: the `ollama` binary plus a
# lib/ folder of dylibs the binary needs at runtime. We must extract the WHOLE
# archive and keep the binary named `ollama` next to its lib/ siblings —
# run.py/setup.py _find_ollama() search for the bare name `ollama` as a fallback,
# and the binary's @rpath resolves lib/ relative to its own directory.
BUNDLED_BIN="${BACKEND_DIR}/bundled_bin"
# Always start clean — a stale bare/renamed binary from a prior build is broken
# (no dylibs) and would be found first, shadowing the good copy.
rm -rf "${BUNDLED_BIN}"
mkdir -p "${BUNDLED_BIN}"
echo "     Downloading Ollama (darwin)..."
curl -fsSL "https://github.com/ollama/ollama/releases/latest/download/ollama-darwin.tgz" \
  -o /tmp/ollama-darwin.tgz
tar -xzf /tmp/ollama-darwin.tgz -C "${BUNDLED_BIN}"
rm -f /tmp/ollama-darwin.tgz
if [ ! -f "${BUNDLED_BIN}/ollama" ]; then
  echo "ERROR: ollama-darwin.tgz did not contain an 'ollama' binary"
  ls -la "${BUNDLED_BIN}"
  exit 1
fi
chmod +x "${BUNDLED_BIN}/ollama"
echo "     Ollama bundled with $(find "${BUNDLED_BIN}" -name '*.dylib' | wc -l | tr -d ' ') dylib(s)"

echo "==> 3/6  Pre-download ONNX embedding model"
BUNDLED_MODELS="${BACKEND_DIR}/bundled_models"
mkdir -p "${BUNDLED_MODELS}"
SENTENCE_TRANSFORMERS_HOME="${BUNDLED_MODELS}" \
  HF_HOME="${BUNDLED_MODELS}/huggingface" \
  "${PYTHON}" - <<'PYEOF'
import os
from sentence_transformers import SentenceTransformer
print("  Downloading all-MiniLM-L6-v2 (ONNX)...")
SentenceTransformer("sentence-transformers/all-MiniLM-L6-v2", backend="onnx")
print("  Embedding model ready.")
PYEOF

echo "==> 4/6  Build backend binary with PyInstaller"
cd "${BACKEND_DIR}"
"${PYTHON}" -m PyInstaller backend.spec --distpath dist --workpath build --clean --noconfirm
BUILT_BINARY="${BACKEND_DIR}/dist/backend"

if [ ! -f "${BUILT_BINARY}" ]; then
  echo "ERROR: PyInstaller did not produce dist/backend"
  exit 1
fi

echo "==> 5/6  Copy backend binary → Tauri binaries dir"
mkdir -p "${BINARIES_DIR}"
TARGET_ARCH="$(rustc -vV 2>/dev/null | awk '/host:/{print $2}' || echo "aarch64-apple-darwin")"
BACKEND_DEST="${BINARIES_DIR}/backend-${TARGET_ARCH}"
cp "${BUILT_BINARY}" "${BACKEND_DEST}"
chmod +x "${BACKEND_DEST}"
echo "     Wrote: ${BACKEND_DEST}"

echo "==> 6/6  Build Tauri app"
cd "${FRONTEND_DIR}"
npm install --silent
npm run tauri build

echo ""
echo "Done! DMG is in ${FRONTEND_DIR}/src-tauri/target/release/bundle/dmg/"
ls "${FRONTEND_DIR}/src-tauri/target/release/bundle/dmg/" 2>/dev/null || true
