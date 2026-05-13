import { AlertTriangle, Loader2, ServerCrash } from "lucide-react";
import type { HealthResponse } from "../lib/types";

interface HealthOverlayProps {
  health: HealthResponse | null;
  backendReachable: boolean;
  checking: boolean;
}

export function HealthOverlay({ health, backendReachable, checking }: HealthOverlayProps) {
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
            Start the FastAPI backend with <code className="rounded bg-zinc-100 px-1.5 py-1">venv/bin/python -m uvicorn app.main:app --app-dir backend --reload</code>.
          </p>
        </div>
      </div>
    );
  }

  if (health && !health.ollama) {
    return (
      <div className="grid min-h-screen place-items-center bg-surface px-6 text-ink">
        <div className="w-full max-w-xl border border-line bg-white p-6 shadow-pane">
          <div className="mb-4 flex items-center gap-3">
            <AlertTriangle className="h-6 w-6 text-signal-amber" />
            <h1 className="text-lg font-semibold">Ollama required</h1>
          </div>
          <p className="text-sm leading-6 text-zinc-700">
            Start Ollama locally on port <code className="rounded bg-zinc-100 px-1.5 py-1">11434</code> and install <code className="rounded bg-zinc-100 px-1.5 py-1">qwen2.5-coder:7b</code>.
          </p>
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
