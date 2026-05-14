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

echo "==> 1/5  Install PyInstaller into venv"
"${PYTHON}" -m pip install --quiet pyinstaller

echo "==> 2/5  Build backend binary with PyInstaller"
cd "${BACKEND_DIR}"
"${PYTHON}" -m PyInstaller backend.spec --distpath dist --workpath build --clean --noconfirm
BUILT_BINARY="${BACKEND_DIR}/dist/backend"

if [ ! -f "${BUILT_BINARY}" ]; then
  echo "ERROR: PyInstaller did not produce dist/backend"
  exit 1
fi

echo "==> 3/5  Copy backend binary → Tauri binaries dir"
mkdir -p "${BINARIES_DIR}"
TARGET_ARCH="$(rustc -vV 2>/dev/null | awk '/host:/{print $2}' || echo "aarch64-apple-darwin")"
BACKEND_DEST="${BINARIES_DIR}/backend-${TARGET_ARCH}"
cp "${BUILT_BINARY}" "${BACKEND_DEST}"
chmod +x "${BACKEND_DEST}"
echo "    Wrote: ${BACKEND_DEST}"

echo "==> 4/5  Download Ollama sidecar (macOS universal)"
OLLAMA_DEST="${BINARIES_DIR}/ollama-${TARGET_ARCH}"
if [ ! -f "${OLLAMA_DEST}" ]; then
  # Detect CPU and pick the right Ollama binary
  if [[ "${TARGET_ARCH}" == *"aarch64"* ]]; then
    OLLAMA_URL="https://github.com/ollama/ollama/releases/latest/download/ollama-darwin"
  else
    OLLAMA_URL="https://github.com/ollama/ollama/releases/latest/download/ollama-darwin"
  fi
  echo "    Downloading Ollama from ${OLLAMA_URL}..."
  curl -L --progress-bar "${OLLAMA_URL}" -o "${OLLAMA_DEST}"
  chmod +x "${OLLAMA_DEST}"
  echo "    Wrote: ${OLLAMA_DEST}"
else
  echo "    Ollama already present, skipping download."
fi

echo "==> 5/5  Build Tauri app"
cd "${FRONTEND_DIR}"
npm install --silent
npm run tauri build

echo ""
echo "Done! DMG is in ${FRONTEND_DIR}/src-tauri/target/release/bundle/dmg/"
ls "${FRONTEND_DIR}/src-tauri/target/release/bundle/dmg/" 2>/dev/null || true
