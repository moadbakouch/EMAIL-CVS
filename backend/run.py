"""PyInstaller / portable entry-point.

Must execute BEFORE any app module is imported so env-vars (OLLAMA_URL,
EMAIL_CVS_DATA_DIR) are set before config.py reads them.
"""
from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path


# ---------------------------------------------------------------------------
# 1. Portable data directory
# ---------------------------------------------------------------------------

def _data_dir() -> Path:
    if env := os.getenv("EMAIL_CVS_DATA_DIR"):
        return Path(env)
    if getattr(sys, "frozen", False):
        if sys.platform == "win32":
            base = os.getenv("APPDATA") or str(Path.home() / "AppData" / "Roaming")
            return Path(base) / "AICV"
        if sys.platform == "darwin":
            return Path.home() / "Library" / "Application Support" / "AICV"
        return Path.home() / ".local" / "share" / "AICV"
    return Path(__file__).parent / "local_data"


DATA_DIR = _data_dir()
os.environ["EMAIL_CVS_DATA_DIR"] = str(DATA_DIR)

# Pin all ML model caches inside the app data dir so nothing spills into ~/.cache
_MODELS_DIR = DATA_DIR / "models"
os.environ["SENTENCE_TRANSFORMERS_HOME"] = str(_MODELS_DIR)
os.environ["HF_HOME"] = str(_MODELS_DIR / "huggingface")
os.environ["TRANSFORMERS_CACHE"] = str(_MODELS_DIR / "huggingface" / "hub")

# On first launch of the frozen binary, copy bundled resources (Ollama + its
# dylibs + embedding model) from the PyInstaller temp dir into DATA_DIR so they
# survive across restarts (sys._MEIPASS is wiped when the process exits).
# Wrapped defensively: a copy failure must never prevent uvicorn from starting.
if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
    try:
        import shutil as _shutil
        _meipass = Path(sys._MEIPASS)

        # Self-healing model cache. The old guard ("copy only if the dir is
        # absent") permanently froze a stale/incomplete copy in place — a
        # half-populated models/ from an earlier build masked every later
        # fix, so the embedding model never loaded (zero vectors → useless
        # "similar profiles"). Now each build stamps bundled_models with a
        # version sentinel; if the runtime copy is missing or stamped with a
        # different version, we replace it wholesale.
        _bundled_models = _meipass / "bundled_models"
        if _bundled_models.exists():
            _stamp_src = _bundled_models / ".bundle_version"
            _stamp_dst = _MODELS_DIR / ".bundle_version"
            _src_ver = _stamp_src.read_text().strip() if _stamp_src.is_file() else "1"
            _dst_ver = _stamp_dst.read_text().strip() if _stamp_dst.is_file() else None
            if _src_ver != _dst_ver:
                if _MODELS_DIR.exists():
                    _shutil.rmtree(str(_MODELS_DIR), ignore_errors=True)
                _shutil.copytree(str(_bundled_models), str(_MODELS_DIR))
                print(
                    f"[run.py] refreshed embedding model cache ({_dst_ver} -> {_src_ver})",
                    file=sys.stderr,
                )

        # Copy the ENTIRE ollama tree (binary + lib/ dylibs), preserving layout
        # so @rpath resolves. dirs_exist_ok lets it merge into an existing bin/.
        _bundled_bin = _meipass / "bundled_bin"
        _ollama_name = "ollama.exe" if sys.platform == "win32" else "ollama"
        _ollama_dest = DATA_DIR / "bin" / _ollama_name
        if _bundled_bin.exists() and not _ollama_dest.exists():
            _shutil.copytree(
                str(_bundled_bin), str(DATA_DIR / "bin"), dirs_exist_ok=True
            )
            if _ollama_dest.exists() and sys.platform != "win32":
                _ollama_dest.chmod(0o755)

        # Bundled LLM model (shipped as a Tauri *resource*, not via PyInstaller
        # — it's multi-GB). Copied once into DATA_DIR/ollama_models, which is
        # where the bundled Ollama looks (OLLAMA_MODELS in _run_ollama), so a
        # fresh Mac with no internet/Ollama can still extract CVs + fill the
        # AI fields. Merged (dirs_exist_ok) so a user-pulled model is kept.
        try:
            _res = Path(sys.executable).resolve().parent.parent / "Resources"
            _cands = [
                _res / "ollama_models",
                _res / "resources" / "ollama_models",
            ]
            _cands += sorted(_res.glob("**/ollama_models"))
            _src_models = next(
                (p for p in _cands if (p / "manifests").is_dir()), None
            )
            _dst_models = DATA_DIR / "ollama_models"
            if _src_models and not (_dst_models / "manifests").is_dir():
                _shutil.copytree(
                    str(_src_models), str(_dst_models), dirs_exist_ok=True
                )
                print(
                    f"[run.py] installed bundled LLM model -> {_dst_models}",
                    file=sys.stderr,
                )
        except Exception as _mexc:  # noqa: BLE001
            print(f"[run.py] bundled model copy skipped: {_mexc}", file=sys.stderr)
    except Exception as _exc:  # noqa: BLE001 - never block startup on this
        print(f"[run.py] bundled-resource copy skipped: {_exc}", file=sys.stderr)


# ---------------------------------------------------------------------------
# 2. Find bundled Ollama sidecar
# ---------------------------------------------------------------------------

def _find_ollama() -> Path | None:
    if not getattr(sys, "frozen", False):
        return None
    exe_dir = Path(sys.executable).parent
    # Also search DATA_DIR/bin for binaries downloaded at runtime via the setup UI
    search_dirs = [exe_dir, DATA_DIR / "bin"]
    if sys.platform == "win32":
        names = ("ollama.exe",)
    else:
        names = ("ollama-aarch64-apple-darwin", "ollama-x86_64-apple-darwin", "ollama")
    for name in names:
        for d in search_dirs:
            p = d / name
            if p.is_file():
                return p
    return None


# ---------------------------------------------------------------------------
# 3. Start bundled Ollama in a background thread
# ---------------------------------------------------------------------------

_ollama_proc: subprocess.Popen | None = None  # type: ignore[type-arg]


def _run_ollama(binary: Path, models_dir: Path) -> None:
    global _ollama_proc
    env = dict(os.environ)
    env["OLLAMA_HOST"] = "127.0.0.1:11435"
    env["OLLAMA_MODELS"] = str(models_dir)
    _popen_kwargs = {}
    if sys.platform == "win32":
        _popen_kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW
    _ollama_proc = subprocess.Popen(
        [str(binary), "serve"],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        **_popen_kwargs,
    )
    _ollama_proc.wait()


def _wait_for_ollama(url: str, retries: int = 40) -> bool:
    for _ in range(retries):
        try:
            urllib.request.urlopen(url, timeout=1)
            return True
        except (urllib.error.URLError, OSError):
            time.sleep(0.5)
    return False


def _system_ollama_alive() -> bool:
    """A working official/brew Ollama on the default port is far more reliable
    than our flat-extracted bundled copy (whose Metal runner often won't start).
    Prefer it; only fall back to the bundled binary if nothing is serving."""
    try:
        urllib.request.urlopen("http://127.0.0.1:11434/api/tags", timeout=2)
        return True
    except (urllib.error.URLError, OSError):
        return False


if _system_ollama_alive():
    os.environ.setdefault("OLLAMA_URL", "http://127.0.0.1:11434")
else:
    ollama_bin = _find_ollama()
    if ollama_bin is not None:
        models_dir = DATA_DIR / "ollama_models"
        models_dir.mkdir(parents=True, exist_ok=True)
        os.environ.setdefault("OLLAMA_URL", "http://127.0.0.1:11435")
        threading.Thread(target=_run_ollama, args=(ollama_bin, models_dir), daemon=True).start()
        _wait_for_ollama("http://127.0.0.1:11435")


# ---------------------------------------------------------------------------
# 4. Run uvicorn (imports app.main here — AFTER env-vars are set)
# ---------------------------------------------------------------------------

import uvicorn  # noqa: E402

# Port 8771 (not 8000) so the bundled backend never collides with other
# local dev servers (Django/FastAPI defaults love 8000). Override with
# AICV_BACKEND_PORT if 8771 is ever taken too.
_PORT = int(os.environ.get("AICV_BACKEND_PORT", "8771"))
uvicorn.run("app.main:app", host="127.0.0.1", port=_PORT, log_level="warning")
