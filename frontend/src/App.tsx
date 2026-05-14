import { Child, Command } from "@tauri-apps/api/shell";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CandidateTable } from "./components/CandidateTable";
import { ConsultantProfile } from "./components/ConsultantProfile";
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

function IndexingBanner({ pending, totalFiles }: { pending: number; totalFiles: number }) {
  const processed = Math.max(0, totalFiles - pending);
  const pct = totalFiles > 0 ? Math.round((processed / totalFiles) * 100) : 0;
  return (
    <div className="shrink-0 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span className="font-medium">Indexing CVs with AI</span>
          <span className="text-blue-600">
            {processed}&nbsp;/&nbsp;{totalFiles}
          </span>
        </div>
        <span className="tabular-nums text-blue-600">{pct}%</span>
      </div>
      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-blue-200">
        <div
          className="h-full rounded-full bg-blue-600 transition-all duration-700 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function App() {
  const fetchCandidates = useCandidateStore((state) => state.fetchCandidates);
  const filters = useCandidateStore((state) => state.filters);
  const viewMode = useCandidateStore((state) => state.viewMode);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [backendReachable, setBackendReachable] = useState(false);
  const [procStatus, setProcStatus] = useState<{ pending: number; totalFiles: number }>({
    pending: 0,
    totalFiles: 0,
  });
  const sidecarRef = useRef<Child | null>(null);

  async function restartBackend() {
    setChecking(true);
    setBackendReachable(false);
    if (sidecarRef.current) {
      try { await sidecarRef.current.kill(); } catch { /* ignore */ }
      sidecarRef.current = null;
    }
    await new Promise((r) => window.setTimeout(r, 800));
    sidecarRef.current = await startBackendSidecar();
    for (let attempt = 0; attempt < 24; attempt += 1) {
      try {
        const payload = await fetchHealth();
        setHealth(payload);
        setBackendReachable(true);
        setChecking(false);
        void fetchCandidates();
        return;
      } catch {
        await new Promise((r) => window.setTimeout(r, 1000));
      }
    }
    setChecking(false);
    setBackendReachable(false);
  }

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

  // Poll queue depth every 2 s.
  // prevPending starts at -1 (sentinel) so the first poll at pending=0 still
  // triggers a candidate refetch — this covers the case where processing
  // finishes before the first interval fires.
  useEffect(() => {
    if (!backendReachable) return;
    let prevPending = -1;
    const id = setInterval(() => {
      void fetchStatus()
        .then((s) => {
          const firstPoll = prevPending === -1;
          const drained = prevPending > 0 && s.pending === 0;
          if ((firstPoll && s.pending === 0) || drained) void fetchCandidates();
          prevPending = s.pending;
          setProcStatus(s);
        })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(id);
  }, [backendReachable, fetchCandidates]);

  if (checking || !backendReachable) {
    return (
      <HealthOverlay
        health={health}
        backendReachable={backendReachable}
        checking={checking}
        onRestart={window.__TAURI__ ? () => void restartBackend() : undefined}
      />
    );
  }

  return (
    <div className="flex h-screen min-h-[680px] flex-col overflow-hidden max-lg:block max-lg:h-auto max-lg:min-h-screen max-lg:overflow-visible">
      {health && !health.ollama && (
        <div className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Ollama offline — new CVs won&apos;t be extracted until Ollama is running.
        </div>
      )}
      {procStatus.pending > 0 && (
        <IndexingBanner pending={procStatus.pending} totalFiles={procStatus.totalFiles} />
      )}
      {viewMode === "profile" ? (
        <main className="min-h-0 flex-1 overflow-hidden bg-surface text-ink">
          <ConsultantProfile />
        </main>
      ) : (
        <main className="grid min-h-0 flex-1 grid-cols-[280px_minmax(520px,1fr)] overflow-hidden bg-surface text-ink max-xl:grid-cols-[250px_minmax(460px,1fr)] max-lg:min-h-0 max-lg:flex-none max-lg:h-auto max-lg:grid-cols-1 max-lg:overflow-auto">
          <SidebarFilters onRestartBackend={window.__TAURI__ ? () => void restartBackend() : undefined} />
          <CandidateTable />
        </main>
      )}
    </div>
  );
}
