import { Child, Command } from "@tauri-apps/api/shell";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CandidateDetail } from "./components/CandidateDetail";
import { CandidateTable } from "./components/CandidateTable";
import { HealthOverlay } from "./components/HealthOverlay";
import { SidebarFilters } from "./components/SidebarFilters";
import { fetchHealth, fetchStatus } from "./lib/api";
import type { HealthResponse } from "./lib/types";
import { useCandidateStore } from "./stores/useCandidateStore";

declare global {
  interface Window {
    __TAURI__?: unknown;
  }
}

async function startBackendSidecar(): Promise<Child | null> {
  if (!window.__TAURI__) {
    return null;
  }
  try {
    const command = Command.sidecar("binaries/backend");
    return await command.spawn();
  } catch (error) {
    console.error("Unable to start backend sidecar", error);
    return null;
  }
}

export default function App() {
  const fetchCandidates = useCandidateStore((state) => state.fetchCandidates);
  const filters = useCandidateStore((state) => state.filters);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [backendReachable, setBackendReachable] = useState(false);
  const [pending, setPending] = useState(0);
  const sidecarRef = useRef<Child | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      sidecarRef.current = await startBackendSidecar();
      for (let attempt = 0; attempt < 24; attempt += 1) {
        try {
          const payload = await fetchHealth();
          if (cancelled) {
            return;
          }
          setHealth(payload);
          setBackendReachable(true);
          setChecking(false);
          return;
        } catch {
          await new Promise((resolve) => window.setTimeout(resolve, 1000));
        }
      }
      if (!cancelled) {
        setChecking(false);
        setBackendReachable(false);
      }
    }

    void boot();

    const cleanup = () => {
      if (sidecarRef.current) {
        void sidecarRef.current.kill();
      }
    };
    window.addEventListener("beforeunload", cleanup);

    return () => {
      cancelled = true;
      window.removeEventListener("beforeunload", cleanup);
      cleanup();
    };
  }, [fetchCandidates]);

  // Fetch candidates whenever the backend is reachable or filters change.
  // No longer gated on Ollama — already-indexed candidates are always viewable.
  useEffect(() => {
    if (backendReachable) {
      void fetchCandidates();
    }
  }, [backendReachable, fetchCandidates, filters.maxExperience, filters.minExperience, filters.selectedSkills]);

  // Poll queue depth every 2 s; auto-refresh candidate list when the queue drains.
  useEffect(() => {
    if (!backendReachable) return;
    let prev = 0;
    const id = setInterval(() => {
      void fetchStatus()
        .then(({ pending: next }) => {
          if (prev > 0 && next === 0) void fetchCandidates();
          prev = next;
          setPending(next);
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(id);
  }, [backendReachable, fetchCandidates]);

  if (checking || !backendReachable) {
    return <HealthOverlay health={health} backendReachable={backendReachable} checking={checking} />;
  }

  return (
    <div className="flex h-screen min-h-[680px] flex-col overflow-hidden max-lg:block max-lg:h-auto max-lg:min-h-screen max-lg:overflow-visible">
      {health && !health.ollama && (
        <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Ollama offline — new CVs won&apos;t be extracted until Ollama is running.
        </div>
      )}
      {pending > 0 && (
        <div className="flex shrink-0 items-center gap-2 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-800">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          Processing {pending} {pending === 1 ? "CV" : "CVs"}&hellip;
        </div>
      )}
      <main className="grid min-h-0 flex-1 grid-cols-[280px_minmax(520px,1fr)_430px] overflow-hidden bg-surface text-ink max-xl:grid-cols-[250px_minmax(460px,1fr)_390px] max-lg:min-h-0 max-lg:flex-none max-lg:h-auto max-lg:grid-cols-1 max-lg:overflow-auto">
        <SidebarFilters />
        <CandidateTable />
        <CandidateDetail />
      </main>
    </div>
  );
}
