# Build a fully self-contained AICV Windows app / NSIS setup.exe.
# Windows equivalent of scripts/build_package.sh.
# Run from the repo root:  pwsh scripts/build_package.ps1
$ErrorActionPreference = "Stop"

$RepoRoot   = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RepoRoot "backend"
$FrontendDir = Join-Path $RepoRoot "frontend"
$BinariesDir = Join-Path $FrontendDir "src-tauri\binaries"
$Venv       = Join-Path $RepoRoot "venv"
$Python     = Join-Path $Venv "Scripts\python.exe"

Write-Host "==> 0/6  Generate app icons"
& $Python (Join-Path $RepoRoot "scripts\generate_icons.py")

Write-Host "==> 1/6  Install Python build deps"
& $Python -m pip install --quiet pyinstaller "sentence-transformers[onnx]>=3.0" openpyxl pillow

Write-Host "==> 2/6  Bundle Ollama (ollama.exe + lib/ runners)"
# The Windows release asset is a zip containing ollama.exe plus a lib/ollama/
# tree of runner DLLs. Extract the WHOLE archive so the binary finds its libs.
$BundledBin = Join-Path $BackendDir "bundled_bin"
$OllamaExe  = Join-Path $BundledBin "ollama.exe"
if ((Test-Path $OllamaExe) -and ($env:FORCE_OLLAMA -ne "1")) {
    Write-Host "     Reusing cached Ollama - set FORCE_OLLAMA=1 to refetch"
} else {
    if (Test-Path $BundledBin) { Remove-Item -Recurse -Force $BundledBin }
    New-Item -ItemType Directory -Force -Path $BundledBin | Out-Null
    Write-Host "     Downloading Ollama (windows-amd64)..."
    $zip = Join-Path $env:TEMP "ollama-windows-amd64.zip"
    Invoke-WebRequest -Uri "https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip" -OutFile $zip
    Expand-Archive -Path $zip -DestinationPath $BundledBin -Force
    Remove-Item -Force $zip
    if (-not (Test-Path $OllamaExe)) {
        Write-Host "ERROR: archive did not contain ollama.exe"
        Get-ChildItem $BundledBin
        exit 1
    }
}
Write-Host "     Ollama bundled"

Write-Host "==> 3/6  Pre-download ONNX embedding model"
$BundledModels = Join-Path $BackendDir "bundled_models"
New-Item -ItemType Directory -Force -Path $BundledModels | Out-Null
$ModelDir = Join-Path $BundledModels "all-MiniLM-L6-v2"
# Drop any legacy HF-cache layout from earlier builds.
Get-ChildItem $BundledModels -Force | Where-Object { $_.Name -ne ".bundle_version" } |
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
$pyScript = Join-Path $env:TEMP "fetch_model.py"
@'
import sys
from huggingface_hub import snapshot_download
dest = sys.argv[1]
print("  Downloading all-MiniLM-L6-v2 (flat, with ONNX)...")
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
import numpy as _np, onnxruntime as ort
from tokenizers import Tokenizer
tk = Tokenizer.from_file(f"{dest}/tokenizer.json")
tk.enable_truncation(max_length=256); tk.enable_padding()
s = ort.InferenceSession(f"{dest}/onnx/model.onnx", providers=["CPUExecutionProvider"])
e = tk.encode("smoke test")
ids = _np.array([e.ids], dtype=_np.int64)
att = _np.array([e.attention_mask], dtype=_np.int64)
typ = _np.array([e.type_ids], dtype=_np.int64)
h = s.run(None, {"input_ids": ids, "attention_mask": att, "token_type_ids": typ})[0]
m = att[..., None].astype(_np.float32)
v = (h * m).sum(1) / _np.clip(m.sum(1), 1e-9, None)
assert v.shape[1] == 384, f"unexpected embedding dim {v.shape}"
print("  Embedding model ready (dim=384, torch-free onnxruntime path).")
'@ | Set-Content -Path $pyScript -Encoding UTF8
& $Python $pyScript $ModelDir
Remove-Item -Force $pyScript
# Version sentinel: run.py replaces the runtime model cache when this changes.
(Get-Date -AsUTC -Format "yyyyMMddTHHmmssZ") | Set-Content -NoNewline -Path (Join-Path $BundledModels ".bundle_version")
Write-Host "     Stamped bundle_version"

Write-Host "==> 4/6  Build backend binary with PyInstaller"
Push-Location $BackendDir
& $Python -m PyInstaller backend.spec --distpath dist --workpath build --clean --noconfirm
Pop-Location
$BuiltBinary = Join-Path $BackendDir "dist\backend.exe"
if (-not (Test-Path $BuiltBinary)) {
    Write-Host "ERROR: PyInstaller did not produce dist\backend.exe"
    exit 1
}

Write-Host "==> 5/6  Copy backend binary -> Tauri binaries dir"
New-Item -ItemType Directory -Force -Path $BinariesDir | Out-Null
$BackendDest = Join-Path $BinariesDir "backend-x86_64-pc-windows-msvc.exe"
Copy-Item -Force $BuiltBinary $BackendDest
Write-Host "     Wrote: $BackendDest"

Write-Host "==> 6/6  Build Tauri app"
Push-Location $FrontendDir
npm install --silent
npm run tauri build
Pop-Location

Write-Host ""
$NsisDir = Join-Path $FrontendDir "src-tauri\target\release\bundle\nsis"
Write-Host "Done! NSIS setup is in $NsisDir"
Get-ChildItem $NsisDir -ErrorAction SilentlyContinue
