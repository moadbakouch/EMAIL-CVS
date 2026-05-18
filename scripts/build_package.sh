#!/usr/bin/env bash
# Build a fully self-contained AICV.app / DMG.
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
# Cache: a *complete* prior extraction (binary + its lib/ dylibs) is safe to
# reuse — skip the multi-hundred-MB re-download. We only force a clean refetch
# when the cache is missing or incomplete (e.g. a stale bare/renamed binary
# with no dylibs, which would be broken and shadow a good copy).
OLLAMA_DYLIBS=0
if [ -f "${BUNDLED_BIN}/ollama" ]; then
  OLLAMA_DYLIBS=$(find "${BUNDLED_BIN}" -name '*.dylib' | wc -l | tr -d ' ')
fi
if [ -f "${BUNDLED_BIN}/ollama" ] && [ "${OLLAMA_DYLIBS}" -gt 0 ]; then
  echo "     Reusing cached Ollama (${OLLAMA_DYLIBS} dylib(s)) — set FORCE_OLLAMA=1 to refetch"
fi
if [ "${FORCE_OLLAMA:-0}" = "1" ] || [ ! -f "${BUNDLED_BIN}/ollama" ] || [ "${OLLAMA_DYLIBS}" -eq 0 ]; then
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
fi
echo "     Ollama bundled with $(find "${BUNDLED_BIN}" -name '*.dylib' | wc -l | tr -d ' ') dylib(s)"

echo "==> 3/6  Pre-download ONNX embedding model"
BUNDLED_MODELS="${BACKEND_DIR}/bundled_models"
mkdir -p "${BUNDLED_MODELS}"
# Fetch the model as a FLAT, symlink-free directory. The HF hub cache uses
# snapshots/<hash>/* symlinks into blobs/; PyInstaller's datas collector does
# not preserve that layout, so only tokenizer_config.json survived in the app
# and the embedding model never loaded ("similar profiles" was random). A
# plain dir of real files bundles and copytrees cleanly.
MODEL_DIR="${BUNDLED_MODELS}/all-MiniLM-L6-v2"
# Drop any legacy HF-cache layout (models--*/, huggingface/, CACHEDIR.TAG)
# from earlier builds — that broken symlinked cache must NOT ship.
find "${BUNDLED_MODELS}" -mindepth 1 -maxdepth 1 \
  ! -name '.bundle_version' -exec rm -rf {} + 2>/dev/null || true
"${PYTHON}" - "${MODEL_DIR}" <<'PYEOF'
import sys
from huggingface_hub import snapshot_download
dest = sys.argv[1]
print("  Downloading all-MiniLM-L6-v2 (flat, with ONNX)...")
# Only the files the ONNX backend needs — skips 8 redundant onnx variants
# (O2/O3/O4/quantized) so the app stays lean and there is exactly one
# model.onnx (no "multiple ONNX files, defaulting" ambiguity at load time).
snapshot_download(
    "sentence-transformers/all-MiniLM-L6-v2",
    local_dir=dest,
    allow_patterns=[
        "config.json", "tokenizer.json", "tokenizer_config.json",
        "vocab.txt", "special_tokens_map.json", "modules.json",
        "sentence_bert_config.json", "config_sentence_transformers.json",
        "1_Pooling/config.json", "onnx/model.onnx",
    ],
)
# Smoke-test the EXACT torch-free path the app uses (onnxruntime +
# tokenizers). The build venv has sentence_transformers+torch, but the app
# does NOT bundle torch — so validating via SentenceTransformer here would
# pass while the shipped binary fails. Test what actually ships.
import numpy as np, onnxruntime as ort
from tokenizers import Tokenizer
tk = Tokenizer.from_file(f"{dest}/tokenizer.json")
tk.enable_truncation(max_length=256); tk.enable_padding()
s = ort.InferenceSession(f"{dest}/onnx/model.onnx", providers=["CPUExecutionProvider"])
e = tk.encode("smoke test")
import numpy as _np
ids = _np.array([e.ids], dtype=_np.int64)
att = _np.array([e.attention_mask], dtype=_np.int64)
typ = _np.array([e.type_ids], dtype=_np.int64)
h = s.run(None, {"input_ids": ids, "attention_mask": att, "token_type_ids": typ})[0]
m = att[..., None].astype(_np.float32)
v = (h * m).sum(1) / _np.clip(m.sum(1), 1e-9, None)
assert v.shape[1] == 384, f"unexpected embedding dim {v.shape}"
print("  Embedding model ready (dim=384, torch-free onnxruntime path).")
PYEOF
# Version sentinel: run.py replaces the runtime model cache whenever this
# value changes, so a stale/incomplete copy can never mask a fresh bundle.
date -u +%Y%m%dT%H%M%SZ > "${BUNDLED_MODELS}/.bundle_version"
echo "     Stamped bundle_version=$(cat "${BUNDLED_MODELS}/.bundle_version")"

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
