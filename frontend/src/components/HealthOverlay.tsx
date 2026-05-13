import { AlertTriangle, Loader2, RefreshCw, ServerCrash } from "lucide-react";
import type { HealthResponse } from "../lib/types";

interface HealthOverlayProps {
  health: HealthResponse | null;
  backendReachable: boolean;
  checking: boolean;
  onRestart?: () => void;
}

export function HealthOverlay({ health, backendReachable, checking, onRestart }: HealthOverlayProps) {
  if (checking) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface text-ink">
        <div className="flex items-center gap-3 text-sm font-medium">
          <Loader2 className="h-5 w-5 animate-spin text-brand-700" />
          Starting local services
        </div>
      </div>
    );
  }

  if (!backendReachable) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface px-6 text-ink">
        <div className="w-full max-w-xl border border-line bg-white p-6 shadow-pane">
          <div className="mb-4 flex items-center gap-3">
            <ServerCrash className="h-6 w-6 text-signal-red" />
            <h1 className="text-lg font-semibold">Backend unavailable</h1>
          </div>
          <p className="text-sm leading-6 text-zinc-700">
            {onRestart
              ? "The backend process could not be reached. Try restarting it below."
              : <>Start the FastAPI backend with <code className="rounded bg-zinc-100 px-1.5 py-1">venv/bin/python -m uvicorn app.main:app --app-dir backend --reload</code>.</>}
          </p>
          {onRestart && (
            <button
              type="button"
              onClick={onRestart}
              className="mt-4 flex h-10 items-center gap-2 border border-brand-700 px-4 text-sm font-medium text-brand-700 hover:bg-brand-50"
            >
              <RefreshCw className="h-4 w-4" />
              Restart Backend
            </button>
          )}
        </div>
      </div>
    );
  }

  if (health && !health.embedding_model) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface px-6 text-ink">
        <div className="w-full max-w-xl border border-line bg-white p-6 shadow-pane">
          <div className="mb-4 flex items-center gap-3">
            <AlertTriangle className="h-6 w-6 text-signal-amber" />
            <h1 className="text-lg font-semibold">Embedding model unavailable</h1>
          </div>
          <p className="text-sm leading-6 text-zinc-700">
            Cache <code className="rounded bg-zinc-100 px-1.5 py-1">sentence-transformers/all-MiniLM-L6-v2</code> locally or set <code className="rounded bg-zinc-100 px-1.5 py-1">LOAD_EMBEDDING_MODEL=false</code> for API-only testing.
          </p>
        </div>
      </div>
    );
  }

  return null;
}
