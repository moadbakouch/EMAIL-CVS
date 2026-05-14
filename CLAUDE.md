# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Architecture Overview

This is a **local-first AI staffing platform** that ingests PDF resumes, extracts structured candidate data via LLM, and exposes a searchable candidate database through a desktop UI.

- **Backend**: FastAPI + SQLite (SQLAlchemy) + LanceDB (semantic search) + Watchdog (file watcher)
- **Frontend**: React + Vite + Tailwind CSS + Zustand, running in a Tauri desktop shell
- **LLM extraction**: Ollama (local, default: `qwen2.5-coder:7b`) or Gemini 1.5 Pro (if API key configured in settings)
- **Embeddings**: `sentence-transformers/all-MiniLM-L6-v2` (384-dimensional), stored in LanceDB

## Running the Project

**Backend** (from repo root):
```bash
venv/bin/python -m uvicorn app.main:app --app-dir backend --reload
```
Backend runs at `http://127.0.0.1:8000`. Ollama must be running and the model must be installed:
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
In Tauri mode, the app spawns the backend as a sidecar binary (`binaries/backend`). In browser mode, it connects directly to the running backend.

**Install Python deps**:
```bash
venv/bin/python -m pip install -r requirements.txt
```

## Data Flow

1. PDFs dropped into `backend/local_data/resumes/` are picked up by Watchdog and queued
2. `resume_worker` (async task) dequeues each PDF, waits for it to stabilize, then calls `process_resume_file`
3. `process_resume_file`: validates the PDF is CV-like → extracts full text (PyMuPDF) → sends to LLM → persists to SQLite + LanceDB
4. Non-CV PDFs are moved to `backend/local_data/rejected_pdfs/`
5. Processed files are recorded in `ingested_files` table; on restart, only unprocessed PDFs are re-queued
6. Gmail (OAuth2) and IMAP polling are optional additional ingestion sources

## Key Backend Modules

- `backend/app/config.py` — Settings dataclass, all env vars, local data directory paths
- `backend/app/database/database.py` — SQLAlchemy engine, `init_db()`, manual `_migrate_db()` for ALTER TABLE
- `backend/app/models/schema.py` — All ORM models: `Candidate`, `Skill`, `WorkHistory`, `Tag`, `Collection`, `CandidateNote`, `IngestedFile`
- `backend/app/services/candidate_service.py` — Core logic: `process_resume_file`, `list_candidates`, `patch_candidate`, `delete_candidate`
- `backend/app/services/llm_service.py` — LLM extraction prompt (French/English bilingual), Ollama and Gemini backends
- `backend/app/services/vector_service.py` — LanceDB operations, embedding generation, `similar_candidate_ids`
- `backend/app/services/watcher_service.py` — Watchdog observer, `resume_worker` async coroutine
- `backend/app/routes/` — FastAPI routers: candidates, tags, collections, notes, documents, auth, settings, status, health

## Key Frontend Modules

- `frontend/src/stores/useCandidateStore.ts` — Single Zustand store; all candidate state and mutations live here
- `frontend/src/lib/api.ts` — All HTTP calls via axios; `API_BASE_URL` defaults to `http://127.0.0.1:8000` (overridable via `VITE_API_BASE_URL`)
- `frontend/src/lib/types.ts` — TypeScript types and `STATUS_CONFIG` / `ALL_STATUSES` constants for the candidate pipeline
- `frontend/src/App.tsx` — Root layout: health check loop, sidecar startup, three-pane layout (sidebar / table / preview), status polling every 2 s

## Important Conventions

**Schema migrations**: SQLAlchemy `create_all` only adds new tables; it cannot alter existing ones. New columns must be added manually in `_migrate_db()` in `database.py`.

**LLM extraction**: The extraction prompt in `llm_service.py` is bilingual (French/English). Skills are filtered by `_is_skill_like` (max 50 chars, max 6 words, no trailing punctuation) and deduplicated case-insensitively.

**Candidate status pipeline** (defined in `types.ts`): `new → reviewed → shortlisted → presented → archived`

**UI language**: The frontend is localized in French. All user-visible strings, labels, and messages should be in French.

**Tauri sidecar detection**: `window.__TAURI__` is checked to determine whether the backend restart / sidecar kill controls are shown. Browser mode always connects to the already-running backend.

**Vector similarity**: `similar_candidate_ids` in `vector_service.py` retrieves the anchor vector first, then performs a cosine ANN search. Candidates with no embedding (model disabled) receive a zero vector.

## Environment Variables

Configured via `.env` at repo root or `backend/.env`. See `.env.example`:

| Variable | Default | Purpose |
|---|---|---|
| `OLLAMA_URL` | `http://localhost:11434` | Ollama endpoint |
| `OLLAMA_MODEL` | `qwen2.5-coder:7b` | Model for extraction |
| `EMBEDDING_MODEL` | `sentence-transformers/all-MiniLM-L6-v2` | Sentence embedding model |
| `LOAD_EMBEDDING_MODEL` | `true` | Set `false` to skip loading (faster startup, no vector search) |
| `ENABLE_WATCHER` | `true` | Watch `resumes/` for new PDFs |
| `ENABLE_IMAP` | `false` | IMAP email polling |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | — | Gmail OAuth2 (optional) |
