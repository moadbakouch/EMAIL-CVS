import { Child, Command } from "@tauri-apps/api/shell";
import { useEffect, useRef, useState } from "react";
import { CandidateDetail } from "./components/CandidateDetail";
import { CandidateTable } from "./components/CandidateTable";
import { HealthOverlay } from "./components/HealthOverlay";
import { SidebarFilters } from "./components/SidebarFilters";
import { fetchHealth } from "./lib/api";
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

  useEffect(() => {
    if (backendReachable && health?.ollama) {
      void fetchCandidates();
    }
  }, [backendReachable, fetchCandidates, filters.maxExperience, filters.minExperience, filters.selectedSkills, health]);

  const overlay = (
    <HealthOverlay health={health} backendReachable={backendReachable} checking={checking} />
  );

  if (checking || !backendReachable || health?.ollama === false) {
    return overlay;
  }

  return (
    <main className="grid h-screen min-h-[680px] grid-cols-[280px_minmax(520px,1fr)_430px] overflow-hidden bg-surface text-ink max-xl:grid-cols-[250px_minmax(460px,1fr)_390px] max-lg:h-auto max-lg:min-h-screen max-lg:grid-cols-1 max-lg:overflow-auto">
      <SidebarFilters />
      <CandidateTable />
      <CandidateDetail />
    </main>
  );
}
