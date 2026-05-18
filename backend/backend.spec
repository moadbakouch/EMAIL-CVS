# -*- mode: python ; coding: utf-8 -*-
"""
PyInstaller spec — builds a self-contained backend binary.

Usage:
    cd /path/to/EMAIL-CVS/backend
    pyinstaller backend.spec
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_all, copy_metadata

block_cipher = None

# AICV_NO_OLLAMA=1 builds the lean variant: no bundled Ollama engine (the
# user installs it via the in-app setup screen). The embedding model is
# still bundled. Set by build_package.sh when NO_OLLAMA=1.
_NO_OLLAMA = os.environ.get("AICV_NO_OLLAMA") == "1"

# Collect bundled resources if they were pre-downloaded by build_package.sh
_SPEC_DIR = Path(SPECPATH)
_datas = []
_bundled_models = _SPEC_DIR / "bundled_models"
if _bundled_models.exists():
    _datas.append((str(_bundled_models), "bundled_models"))
_bundled_bin = _SPEC_DIR / "bundled_bin"
if _bundled_bin.exists() and not _NO_OLLAMA:
    _datas.append((str(_bundled_bin), "bundled_bin"))

# The app is 100% local — Gemini/google-generativeai was removed entirely.
_binaries = []

# sentence_transformers imports `from sklearn.metrics import pairwise_distances`
# at top-level (via .backend -> .util -> .similarity). Without sklearn+scipy
# bundled, that import raises and vector_service silently disables embeddings
# (zero vectors -> useless "similar profiles"). collect_all pulls submodules,
# data and the compiled scipy/sklearn extensions.
_sklearn = collect_all("sklearn")
_scipy = collect_all("scipy")
_joblib = collect_all("joblib")
# openpyxl powers the KL-teams .xlsx export; collect_all pulls its many
# submodules so the frozen build can write workbooks.
_openpyxl = collect_all("openpyxl")
_ml_binaries = list(_sklearn[1]) + list(_scipy[1]) + list(_joblib[1])
_ml_datas = (
    list(_sklearn[0]) + list(_scipy[0]) + list(_joblib[0]) + list(_openpyxl[0])
)
_ml_hidden = (
    list(_sklearn[2]) + list(_scipy[2]) + list(_joblib[2]) + list(_openpyxl[2])
    + ["sklearn", "scipy", "joblib", "threadpoolctl", "sklearn.metrics", "openpyxl"]
)

a = Analysis(
    ["run.py"],
    pathex=["."],
    binaries=_binaries + _ml_binaries,
    datas=_datas + _ml_datas,
    hiddenimports=[
        "uvicorn.logging",
        "uvicorn.loops",
        "uvicorn.loops.auto",
        "uvicorn.protocols",
        "uvicorn.protocols.http",
        "uvicorn.protocols.http.auto",
        "uvicorn.protocols.websockets",
        "uvicorn.protocols.websockets.auto",
        "uvicorn.lifespan",
        "uvicorn.lifespan.on",
        "uvicorn.middleware",
        "uvicorn.middleware.proxy_headers",
        "fastapi",
        "fastapi.middleware.cors",
        "sqlalchemy",
        "sqlalchemy.dialects.sqlite",
        "sqlalchemy.orm",
        "pymupdf",
        "lancedb",
        "pyarrow",
        "pyarrow.lib",
        "watchdog.observers",
        "watchdog.events",
        "google.auth",
        "google.oauth2",
        "google.oauth2.credentials",
        "google_auth_oauthlib",
        "googleapiclient",
        "googleapiclient.discovery",
        "email",
        "email.mime",
        "email.mime.multipart",
        "multipart",
        "python_multipart",
        "starlette",
        "pydantic",
        "pydantic_core",
        "dotenv",
        "requests",
        "onnxruntime",
        "onnxruntime.capi",
        "sentence_transformers",
        "optimum",
        "optimum.onnxruntime",
        "optimum.onnxruntime.modeling_ort",
        "optimum.exporters",
        "optimum.exporters.onnx",
        "transformers",
        "transformers.models",
        "tokenizers",
        "huggingface_hub",
        "huggingface_hub.file_download",
        "app.main",
        "app.config",
        "app.database.database",
        "app.models.schema",
        "app.models.api",
        "app.routes.auth",
        "app.routes.candidates",
        "app.routes.collections",
        "app.routes.documents",
        "app.routes.health",
        "app.routes.match",
        "app.routes.notes",
        "app.routes.settings",
        "app.routes.setup",
        "app.routes.status",
        "app.routes.tags",
        "app.services.candidate_service",
        "app.services.gmail_service",
        "app.services.imap_service",
        "app.services.llm_service",
        "app.services.pdf_service",
        "app.services.user_settings",
        "app.services.vector_service",
        "app.services.watcher_service",
        "app.utils.text",
        "httpx",
        "httpx._transports",
        "httpx._transports.default",
    ] + _ml_hidden,
    excludes=[
        "torch",
        "torchvision",
        "torchaudio",
        "matplotlib",
        "PIL",
        "cv2",
        "tensorflow",
        "keras",
        "IPython",
        "notebook",
        "jupyter",
        "tkinter",
        "PyQt5",
        "wx",
        "gtk",
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name="backend",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    runtime_tmpdir=None,
    console=False,
    codesign_identity=None,
    entitlements_file=None,
    target_arch=None,
)
