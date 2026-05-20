# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture Overview

This is a **local-first AI staffing platform** that ingests PDF resumes, extracts structured candidate data via LLM, and exposes a searchable candidate database through a desktop UI.

- **Backend**: FastAPI + SQLite (SQLAlchemy) + LanceDB (semantic search) + Watchdog (file watcher)
- **Frontend**: React 18 + Vite + Tailwind CSS + Zustand + TanStack Table + Radix UI, running in a Tauri 1.x desktop shell
- **LLM extraction**: Ollama (local, default: `qwen2.5-coder:7b`) or Gemini (`gemini-2.0-flash`, used when a Gemini API key is saved in `local_data/settings.json`)
- **Embeddings**: `sentence-transformers/all-MiniLM-L6-v2` (384-dimensional), stored in LanceDB

## Running the Project

**Backend** (from repo root):
```bash
venv/bin/python -m uvicorn app.main:app --app-dir backend --reload --port 8771
```
Backend runs at `http://127.0.0.1:8771` (port 8771, not 8000, to avoid colliding with other local dev servers; the packaged app's `run.py` binds the same port, overridable via `AICV_BACKEND_PORT`). Ollama must be running and the model must be installed:
```bash
ollama pull qwen2.5-coder:7b
```

**Frontend** (from `frontend/`):
```bash
npm install
npm run dev          # Vite dev server at http://127.0.0.1:1420
npm run build        # tsc + vite build
```

**Tauri desktop app** (from `frontend/`):
```bash
npm run tauri dev    # or: npx tauri dev
```
In Tauri mode, the app spawns the backend as a sidecar binary (`frontend/src-tauri/binaries/backend-<arch>`). In browser mode, it connects directly to the already-running backend.

**Install Python deps**:
```bash
venv/bin/python -m pip install -r requirements.txt
```

**Package as macOS app/DMG** (from repo root):
```bash
bash scripts/build_package.sh
```
This runs `scripts/generate_icons.sh`, builds the backend binary via PyInstaller (`backend/backend.spec` → `backend/dist/backend`), copies it to `frontend/src-tauri/binaries/backend-<rustc host triple>`, then runs `npm run tauri build`. Output DMG lands in `frontend/src-tauri/target/release/bundle/dmg/`.

**Tests**: There is no test suite in this repository.

## Data Flow

1. PDFs dropped into `backend/local_data/resumes/` (or uploaded via `POST /api/upload`) are picked up by Watchdog and queued.
2. `resume_worker` (async task) dequeues each PDF, waits for it to stabilize (size stable across polls), then calls `process_resume_file`.
3. `process_resume_file`: validates the PDF is CV-like (`pdf_service.assert_cv_like_pdf`) → extracts full text (PyMuPDF) → sends to LLM → persists to SQLite + LanceDB.
4. Non-CV PDFs raise `RejectedDocument` and are moved to `backend/local_data/rejected_pdfs/`.
5. Every processed file (accepted or rejected) is recorded in the `ingested_files` table. On restart, `_get_unprocessed_pdfs` queues only PDFs whose path appears in neither `candidates.document_path` nor `ingested_files.path`. If LLM extraction throws (e.g. Ollama timeout), the file is **not** recorded and will be retried on the next startup.
6. Gmail (OAuth2, see `gmail_service.py`) and IMAP polling are optional additional ingestion sources controlled by `ENABLE_IMAP` and the presence of saved Gmail credentials.

## Key Backend Modules

- `backend/app/main.py` — FastAPI app + `lifespan` startup: initializes DB, vector table, embedding model; spawns `resume_worker`, watcher, IMAP/Gmail polling tasks; stores queue + task handles on `app.state`.
- `backend/app/config.py` — `Settings` dataclass, env vars, derives `LOCAL_DATA_DIR` (uses `EMAIL_CVS_DATA_DIR` override, `~/Library/Application Support/email-cvs/` when `sys.frozen`, else `backend/local_data/`).
- `backend/app/database/database.py` — SQLAlchemy engine, `init_db()`, manual `_migrate_db()` for ALTER TABLE.
- `backend/app/models/schema.py` — ORM models: `Candidate`, `Skill`, `WorkHistory`, `Tag`, `Collection`, `CandidateNote`, `IngestedFile`.
- `backend/app/services/candidate_service.py` — Core logic: `process_resume_file`, `list_candidates`, `patch_candidate`, `delete_candidate`, skill cleaning/dedup.
- `backend/app/services/llm_service.py` — Bilingual (FR/EN) extraction prompt; routes to Gemini if `get_gemini_key()` returns a value, else Ollama. Handles Gemini 429 retry via `_gemini_retry_delay` parsing.
- `backend/app/services/vector_service.py` — LanceDB operations, embedding generation, `similar_candidate_ids` (anchor-vector ANN search; missing embeddings get a zero vector).
- `backend/app/services/watcher_service.py` — Watchdog observer + `resume_worker` async coroutine + `_get_unprocessed_pdfs`.
- `backend/app/services/user_settings.py` — Reads/writes `local_data/settings.json` (Gemini key, Gmail tokens, chosen Ollama model, font size). This file is the source of truth that *overrides* env defaults at runtime.
- `backend/app/routes/` — FastAPI routers: `auth`, `candidates`, `collections`, `documents`, `notes`, `setup`, `settings`, `status`, `tags`, `health`.
- `backend/run.py` — PyInstaller entry-point. Sets `EMAIL_CVS_DATA_DIR`, finds and launches a bundled Ollama binary on port **11435** (not 11434), waits for it, then starts uvicorn. Imports of `app.*` must remain inside the file so env-vars are set first.

## Key Frontend Modules

- `frontend/src/stores/useCandidateStore.ts` — Single Zustand store; all candidate state and mutations live here.
- `frontend/src/lib/api.ts` — All HTTP calls via axios; `API_BASE_URL` defaults to `http://127.0.0.1:8771` (overridable via `VITE_API_BASE_URL`).
- `frontend/src/lib/types.ts` — TypeScript types, `STATUS_CONFIG` (with French labels), `ALL_STATUSES`, `TAG_PALETTE`.
- `frontend/src/App.tsx` — Root layout: setup-status check, health check loop, sidecar startup, three-pane layout (sidebar / table / preview), status polling every 2 s.
- `frontend/src/components/SetupScreen.tsx` — First-run flow shown when `/api/setup/status` returns `needs_setup: true`; offers Gemini key entry or Ollama model pull via SSE.
- `frontend/src-tauri/tauri.conf.json` — Sidecar declaration (`binaries/backend`), CSP allowing `http://127.0.0.1:8771`, window config.

## Important Conventions

**Schema migrations**: SQLAlchemy `create_all` only adds new tables; it cannot alter existing ones. New columns must be added manually in `_migrate_db()` in `database.py` (see the existing `status` column example).

**LLM extraction**: The extraction prompt in `llm_service.py` is bilingual (French/English). Skills are filtered by `_is_skill_like` (max 50 chars, max 6 words, no trailing punctuation) and deduplicated case-insensitively via `func.lower(Skill.name)`.

**LLM provider selection**: `extract_candidate` checks `user_settings.get_gemini_key()` first — presence of a saved key flips the provider to Gemini at runtime, regardless of env. The active Ollama model is `user_settings.get_ollama_model() or settings.ollama_model` (user settings override env).

**Candidate status pipeline** (defined in `types.ts`): `new → reviewed → shortlisted → presented → archived`. Filtering by status is case-insensitive on the backend.

**UI language**: The frontend is localized in French. All user-visible strings, labels, and messages should be in French (see `STATUS_CONFIG` labels: Nouveau / Examiné / Présélectionné / Présenté / Archivé).

**Tauri sidecar detection**: `window.__TAURI__` is checked to determine whether the backend restart / sidecar kill controls are shown. Browser mode always connects to the already-running backend.

**Worker recovery**: `POST /api/restart-workers` cancels dead worker tasks, drains the queue, re-queues any PDFs not yet in `candidates` or `ingested_files`, and spawns a fresh `resume_worker` if all prior ones died. Useful when an exception kills the background loop.

**Vector similarity**: `similar_candidate_ids` in `vector_service.py` retrieves the anchor vector first, then performs a cosine ANN search. Candidates with no embedding (model disabled) receive a zero vector.

**Packaged-app data location**: When `sys.frozen` is true (PyInstaller bundle), `LOCAL_DATA_DIR` is `~/Library/Application Support/email-cvs/`, not `backend/local_data/`. Bundled Ollama (if found in the exe dir or `DATA_DIR/bin/`) is started on `127.0.0.1:11435` to avoid clashing with a user-installed Ollama on 11434.

## Environment Variables

Configured via `.env` at repo root or `backend/.env` (both are loaded). See `.env.example`:

| Variable | Default | Purpose |
|---|---|---|
| `OLLAMA_URL` | `http://localhost:11434` | Ollama endpoint (set to `127.0.0.1:11435` in frozen mode if a bundled Ollama is detected) |
| `OLLAMA_MODEL` | `qwen2.5-coder:7b` | Model for extraction (overridden by `settings.json: ollama_model` at runtime) |
| `EMBEDDING_MODEL` | `sentence-transformers/all-MiniLM-L6-v2` | Sentence embedding model |
| `LOAD_EMBEDDING_MODEL` | `true` | Set `false` to skip loading (faster startup, no vector search) |
| `ENABLE_WATCHER` | `true` | Watch `resumes/` for new PDFs |
| `ENABLE_IMAP` | `false` | IMAP email polling |
| `IMAP_HOST` / `IMAP_PORT` / `IMAP_USER` / `IMAP_PASSWORD` / `IMAP_INTERVAL_SECONDS` | — / `993` / — / — / `600` | IMAP credentials and poll interval |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | — | Gmail OAuth2 (optional) |
| `EMAIL_CVS_DATA_DIR` | — | Override `LOCAL_DATA_DIR` location |
| `VITE_API_BASE_URL` | `http://127.0.0.1:8771` | Frontend backend URL override |
| `AICV_BACKEND_PORT` | `8771` | Packaged backend (`run.py`) bind port |
