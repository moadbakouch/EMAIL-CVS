#!/usr/bin/env bash
# Build a self-contained AICV.app / DMG.
# Run from the repo root:  bash scripts/build_package.sh
#
# CHANNELS (pick stability vs download size):
#   (default)   offline  — bundled Ollama engine + bundled LLM model.
#                          Zero network at first run. Most stable. SHIP THIS.
#   LEAN=1      lean     — bundled Ollama engine, NO model. The user pulls
#                          only the model via the in-app setup screen (the
#                          fragile Ollama runtime is still bundled). Small DMG.
#   NO_OLLAMA=1 minimal  — neither engine nor model bundled. Most fragile;
#                          kept for completeness, not recommended.
#
# Each channel writes a distinctly-named DMG so they never overwrite each
# other:  AICV-offline / AICV-lean / AICV-minimal _<version>_<arch>.dmg
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="${REPO_ROOT}/backend"
FRONTEND_DIR="${REPO_ROOT}/frontend"
BINARIES_DIR="${FRONTEND_DIR}/src-tauri/binaries"
VENV="${REPO_ROOT}/venv"
PYTHON="${VENV}/bin/python"

if [ "${NO_OLLAMA:-0}" = "1" ]; then
  CHANNEL="minimal"
elif [ "${LEAN:-0}" = "1" ]; then
  CHANNEL="lean"
else
  CHANNEL="offline"
fi
echo "============================================================"
echo "  Building channel: ${CHANNEL}"
echo "============================================================"

echo "==> 0/7  Generate app icons"
bash "${REPO_ROOT}/scripts/generate_icons.sh"

echo "==> 1/7  Install Python build deps"
"${PYTHON}" -m pip install --quiet pyinstaller "sentence-transformers[onnx]>=3.0" openpyxl

echo "==> 2/7  Bundle Ollama (binary + dylibs)"
if [ "${NO_OLLAMA:-0}" = "1" ]; then
  echo "     NO_OLLAMA=1 — skipping bundled Ollama (user installs it via the"
  echo "     in-app setup screen). backend.spec also skips bundled_bin."
  export AICV_NO_OLLAMA=1
else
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
fi

echo "==> 3/7  Pre-download ONNX embedding model"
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

echo "==> 4/7  Build backend binary with PyInstaller"
cd "${BACKEND_DIR}"
"${PYTHON}" -m PyInstaller backend.spec --distpath dist --workpath build --clean --noconfirm
BUILT_BINARY="${BACKEND_DIR}/dist/backend"

if [ ! -f "${BUILT_BINARY}" ]; then
  echo "ERROR: PyInstaller did not produce dist/backend"
  exit 1
fi

echo "==> 5/7  Copy backend binary → Tauri binaries dir"
mkdir -p "${BINARIES_DIR}"
TARGET_ARCH="$(rustc -vV 2>/dev/null | awk '/host:/{print $2}' || echo "aarch64-apple-darwin")"
BACKEND_DEST="${BINARIES_DIR}/backend-${TARGET_ARCH}"
cp "${BUILT_BINARY}" "${BACKEND_DEST}"
chmod +x "${BACKEND_DEST}"
echo "     Wrote: ${BACKEND_DEST}"

echo "==> 6/7  Bundle LLM model (offline use on other Macs)"
RES_MODELS="${FRONTEND_DIR}/src-tauri/resources/ollama_models"
if [ "${CHANNEL}" != "offline" ]; then
  # lean / minimal: ship NO model. tauri.conf still references
  # resources/ollama_models, so leave a tiny placeholder dir (a .keep) so the
  # bundle resolves and nothing multi-GB is shipped. run.py finds no
  # manifests/ there and skips the copy; the user pulls the model via the
  # in-app setup screen (using the bundled Ollama engine, except in minimal).
  rm -rf "${RES_MODELS}"
  mkdir -p "${RES_MODELS}"
  : > "${RES_MODELS}/.keep"
  echo "     channel=${CHANNEL} — LLM model NOT bundled (placeholder only)"
else
# Ship the Ollama model the app uses so a fresh Mac with no internet/Ollama
# still extracts CVs + fills the AI fields. Staged in Ollama's own on-disk
# layout (manifests/ + blobs/) under src-tauri/resources so Tauri bundles it
# as an app resource; run.py copies it into DATA_DIR/ollama_models on first
# launch. Cache-aware: a complete prior stage is reused (multi-GB copy).
BUNDLE_MODEL="${BUNDLE_MODEL:-qwen2.5-coder:7b}"
OLLAMA_STORE="${OLLAMA_STORE:-${HOME}/.ollama/models}"
"${PYTHON}" - "${BUNDLE_MODEL}" "${OLLAMA_STORE}" "${RES_MODELS}" <<'PYEOF'
import json, shutil, sys
from pathlib import Path

ref, store, dest = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
repo, _, tag = ref.partition(":")
tag = tag or "latest"
man_rel = Path("manifests/registry.ollama.ai/library") / repo / tag
src_manifest = store / man_rel
if not src_manifest.is_file():
    print(f"ERROR: model {ref} not found at {src_manifest}")
    print("Install it first:  ollama pull " + ref)
    sys.exit(1)

manifest = json.loads(src_manifest.read_text())
digests = [manifest["config"]["digest"]] + [l["digest"] for l in manifest["layers"]]
blob_names = ["sha256-" + d.split(":", 1)[1] for d in digests]

dst_manifest = dest / man_rel
dst_blobs = dest / "blobs"
dst_blobs.mkdir(parents=True, exist_ok=True)
dst_manifest.parent.mkdir(parents=True, exist_ok=True)

def complete() -> bool:
    if not dst_manifest.is_file():
        return False
    for bn in blob_names:
        s, d = store / "blobs" / bn, dst_blobs / bn
        if not d.is_file() or not s.is_file() or d.stat().st_size != s.stat().st_size:
            return False
    return True

if complete():
    print(f"     Reusing cached bundled model {ref}")
    sys.exit(0)

total = 0
for bn in blob_names:
    s = store / "blobs" / bn
    if not s.is_file():
        print(f"ERROR: missing blob {bn} for {ref}")
        sys.exit(1)
    d = dst_blobs / bn
    if not (d.is_file() and d.stat().st_size == s.stat().st_size):
        shutil.copy2(s, d)
    total += s.stat().st_size
shutil.copy2(src_manifest, dst_manifest)
print(f"     Bundled {ref}: {len(blob_names)} blob(s), {total/1e9:.2f} GB")
PYEOF
fi

echo "==> 7/7  Build Tauri app"
cd "${FRONTEND_DIR}"
npm install --silent
# CI=true makes Tauri's bundle_dmg.sh take its --sandbox-safe path: it skips
# the cosmetic Finder AppleScript that REQUIRES an interactive GUI/automation
# session and otherwise hard-fails the DMG step (leaving /Volumes/AICV stuck
# mounted). The resulting DMG is functionally identical — just a plain
# installer window. This makes the build repeatable in headless/CI contexts.
CI=true npm run tauri build

DMG_DIR="${FRONTEND_DIR}/src-tauri/target/release/bundle/dmg"
SRC_DMG="$(ls -t "${DMG_DIR}"/AICV_*.dmg 2>/dev/null | head -1 || true)"
if [ -n "${SRC_DMG}" ]; then
  # Stamp the channel into the filename so offline/lean/minimal builds coexist
  # instead of overwriting AICV_<ver>_<arch>.dmg.
  CHANNEL_DMG="$(echo "${SRC_DMG}" | sed "s|/AICV_|/AICV-${CHANNEL}_|")"
  cp -f "${SRC_DMG}" "${CHANNEL_DMG}"
  echo ""
  echo "Done! channel=${CHANNEL}"
  echo "  ${CHANNEL_DMG}"
else
  echo ""
  echo "WARNING: no AICV_*.dmg found in ${DMG_DIR}"
fi
ls -lh "${DMG_DIR}"/*.dmg 2>/dev/null || true
