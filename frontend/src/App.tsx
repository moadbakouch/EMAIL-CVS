import { Child, Command } from "@tauri-apps/api/shell";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ActiveFilterChips } from "./components/ActiveFilterChips";
import { CandidateTable } from "./components/CandidateTable";
import { CommandPalette } from "./components/CommandPalette";
import { ConsultantProfile } from "./components/ConsultantProfile";
import { DuplicatesView } from "./components/DuplicatesView";
import { HealthOverlay } from "./components/HealthOverlay";
import { PreviewPane } from "./components/PreviewPane";
import { SetupScreen } from "./components/SetupScreen";
import { SidebarFilters } from "./components/SidebarFilters";
import { fetchHealth, fetchSettings, fetchSetupStatus, fetchStatus, restartWorkers } from "./lib/api";
import type { HealthResponse, ProcessingStatus, SetupStatus } from "./lib/types";
import { useCandidateStore } from "./stores/useCandidateStore";

function clamp(val: number, min: number, max: number) {
  return Math.max(min, Math.min(max, val));
}

function DragHandle({ onDrag }: { onDrag: (dx: number) => void }) {
  return (
    <div
      className="group flex w-3 shrink-0 cursor-ew-resize items-center justify-center"
      onMouseDown={(e) => {
        e.preventDefault();
        let lastX = e.clientX;
        const onMove = (ev: MouseEvent) => { const dx = ev.clientX - lastX; lastX = ev.clientX; onDrag(dx); };
        const onUp = () => { document.removeEventListener("mousemove", onMove); document.removeEventListener("mouseup", onUp); };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
      }}
    >
      <div className="h-16 w-0.5 rounded-full bg-zinc-300/60 group-hover:bg-brand-400/70 transition-colors" />
    </div>
  );
}

declare global {
  interface Window {
    __TAURI__?: unknown;
  }
}

async function startBackendSidecar(): Promise<Child | null> {
  if (!window.__TAURI__) return null;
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
    <div className="shrink-0 rounded-xl border border-blue-200/60 bg-blue-50/90 px-4 py-2 text-sm text-blue-900 shadow-pane">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
          <span className="font-medium">Indexation des CVs par IA</span>
          <span className="text-blue-600">{processed}&nbsp;/&nbsp;{totalFiles}</span>
        </div>
        <span className="tabular-nums text-blue-600">{pct}%</span>
      </div>
      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-blue-200">
        <div className="h-full rounded-full bg-blue-600 transition-all duration-700 ease-out" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function App() {
  const fetchCandidates = useCandidateStore((s) => s.fetchCandidates);
  const fetchTags = useCandidateStore((s) => s.fetchTags);
  const fetchCollections = useCandidateStore((s) => s.fetchCollections);
  const filters = useCandidateStore((s) => s.filters);
  const viewMode = useCandidateStore((s) => s.viewMode);
  const selectedCandidateId = useCandidateStore((s) => s.selectedCandidateId);
  const setSettingsOpen = useCandidateStore((s) => s.setSettingsOpen);

  // Native macOS menu: "Réglages…" (Cmd+,) emits this from the Rust side.
  useEffect(() => {
    if (!window.__TAURI__) return;
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("open-settings", () => setSettingsOpen(true)).then((u) => {
        unlisten = u;
      }),
    );
    return () => unlisten?.();
  }, [setSettingsOpen]);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [backendReachable, setBackendReachable] = useState(false);
  const [setupStatus, setSetupStatus] = useState<SetupStatus | null>(null);
  const [setupDismissed, setSetupDismissed] = useState(false);
  const [procStatus, setProcStatus] = useState<ProcessingStatus>({ pending: 0, totalFiles: 0 });
  const [rejectedDismissedAt, setRejectedDismissedAt] = useState(0);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(240);
  const [previewWidth, setPreviewWidth] = useState(360);
  const sidecarRef = useRef<Child | null>(null);

  async function restartBackend() {
    // Try light restart first: restart dead workers + re-queue stuck files
    try {
      await restartWorkers();
      void fetchCandidates();
      return;
    } catch {
      // Backend unreachable — fall through to full sidecar restart (Tauri only)
    }

    if (!window.__TAURI__) return;

    setChecking(true);
    setBackendReachable(false);
    if (sidecarRef.current) {
      try { await sidecarRef.current.kill(); } catch { /* ignore */ }
      sidecarRef.current = null;
    }
    await new Promise((r) => window.setTimeout(r, 1200));
    sidecarRef.current = await startBackendSidecar();
    for (let i = 0; i < 60; i++) {
      try {
        const payload = await fetchHealth();
        setHealth(payload);
        setBackendReachable(true);
        setChecking(false);
        void fetchCandidates();
        void fetchTags();
        void fetchCollections();
        void fetchSetupStatus().then(setSetupStatus);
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
      for (let i = 0; i < 60; i++) {
        try {
          const payload = await fetchHealth();
          if (cancelled) return;
          setHealth(payload);
          setBackendReachable(true);
          setChecking(false);
          void fetchSetupStatus().then(setSetupStatus);
          return;
        } catch {
          await new Promise((r) => window.setTimeout(r, 1000));
        }
      }
      if (!cancelled) { setChecking(false); setBackendReachable(false); }
    }
    void boot();
    const cleanup = () => { if (sidecarRef.current) void sidecarRef.current.kill(); };
    window.addEventListener("beforeunload", cleanup);
    return () => { cancelled = true; window.removeEventListener("beforeunload", cleanup); cleanup(); };
  }, [fetchCandidates]);

  useEffect(() => {
    if (backendReachable) {
      void fetchCandidates();
      void fetchTags();
      void fetchCollections();
      void fetchSettings().then((s) => {
        const sizeMap: Record<string, string> = { small: "14px", medium: "16px", large: "18px" };
        document.documentElement.style.setProperty("--app-font-size", sizeMap[s.font_size] ?? "16px");
      });
    }
  }, [backendReachable, fetchCandidates, fetchTags, fetchCollections, filters.maxExperience, filters.minExperience, filters.selectedSkills, filters.selectedStatuses, filters.selectedTagIds, filters.collectionId]);

  useEffect(() => {
    if (!backendReachable) return;
    let prevPending = -1;
    let prevCandidateCount: number | null = null;
    const id = setInterval(() => {
      void fetchStatus().then((s) => {
        const firstPoll = prevPending === -1;
        const drained = prevPending > 0 && s.pending === 0;
        const candidateCountChanged =
          typeof s.candidateCount === "number" &&
          prevCandidateCount !== null &&
          s.candidateCount !== prevCandidateCount;
        if ((firstPoll && s.pending === 0) || drained || candidateCountChanged) void fetchCandidates();
        prevPending = s.pending;
        if (typeof s.candidateCount === "number") {
          prevCandidateCount = s.candidateCount;
        }
        setProcStatus(s);
      }).catch(() => undefined);
    }, 2000);
    return () => clearInterval(id);
  }, [backendReachable, fetchCandidates]);

  // Re-poll health so transient states (Ollama starting, model pulling) clear
  // from the UI once resolved instead of freezing the boot-time snapshot.
  useEffect(() => {
    if (!backendReachable) return;
    const id = setInterval(() => {
      void fetchHealth().then(setHealth).catch(() => undefined);
    }, 5000);
    return () => clearInterval(id);
  }, [backendReachable]);

  // Native OS notification when a new processing error appears (in addition to
  // the in-app banner) so failures are noticed even when the app isn't focused.
  const notifiedErrorRef = useRef<string | null>(null);
  useEffect(() => {
    const err = procStatus.lastError;
    if (!err || err === notifiedErrorRef.current) return;
    notifiedErrorRef.current = err;
    if (!window.__TAURI__) return;
    void import("@tauri-apps/api/notification")
      .then(async (n) => {
        let granted = await n.isPermissionGranted();
        if (!granted) granted = (await n.requestPermission()) === "granted";
        if (granted) {
          n.sendNotification({
            title: "AICV — échec du traitement IA",
            body: err,
          });
        }
      })
      .catch(() => undefined);
  }, [procStatus.lastError]);

  // Cmd+K to open command palette
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setCmdOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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

  if (setupStatus?.needs_setup && !setupDismissed) {
    return (
      <SetupScreen
        status={setupStatus}
        onComplete={() => void fetchSetupStatus().then(setSetupStatus)}
        onDismiss={() => setSetupDismissed(true)}
        onRestart={window.__TAURI__ ? () => void restartBackend() : undefined}
      />
    );
  }

  return (
    <div className="flex h-screen min-h-[680px] flex-col overflow-hidden bg-surface">
      {health && !health.ollama && (
        <div className="flex shrink-0 items-center gap-2 mx-2 mt-2 rounded-xl border border-amber-200/60 bg-amber-50/90 px-4 py-2 text-sm text-amber-800 shadow-pane">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Ollama hors ligne — les nouveaux CVs ne seront pas traités avant le redémarrage d&apos;Ollama.
        </div>
      )}
      {procStatus.lastError && dismissedError !== procStatus.lastError && (
        <div className="flex shrink-0 items-start justify-between gap-3 mx-2 mt-2 rounded-xl border border-red-200/70 bg-red-50/90 px-4 py-2.5 text-sm text-red-800 shadow-pane">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <span className="font-medium">Échec du traitement IA</span>
              {procStatus.lastErrorFile && (
                <span className="text-red-600"> — {procStatus.lastErrorFile}</span>
              )}
              <p className="mt-0.5 text-xs text-red-700">{procStatus.lastError}</p>
              <p className="mt-0.5 text-xs text-red-500">
                Ouvrez « Paramètres » pour vérifier qu&apos;Ollama et un modèle sont bien installés.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Ignorer"
            className="text-red-400 hover:text-red-700"
            onClick={() => setDismissedError(procStatus.lastError ?? null)}
          >
            ✕
          </button>
        </div>
      )}
      {procStatus.rejectedFiles !== undefined &&
        procStatus.rejectedFiles > 0 &&
        rejectedDismissedAt < procStatus.rejectedFiles && (
          <div className="flex shrink-0 items-center justify-between gap-2 mx-2 mt-2 rounded-xl border border-amber-200/60 bg-amber-50/90 px-4 py-2 text-sm text-amber-800 shadow-pane">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {procStatus.rejectedFiles} fichier(s) non reconnu(s) comme CV et ignoré(s).
            </div>
            <div className="flex items-center gap-3">
              {procStatus.rejectedDir && !!window.__TAURI__ && (
                <button
                  type="button"
                  className="font-medium underline underline-offset-2 hover:text-amber-900"
                  onClick={() => {
                    const dir = procStatus.rejectedDir;
                    if (dir) void import("@tauri-apps/api/shell").then(({ open }) => open(dir));
                  }}
                >
                  Ouvrir le dossier
                </button>
              )}
              <button
                type="button"
                aria-label="Ignorer"
                className="text-amber-500 hover:text-amber-800"
                onClick={() => setRejectedDismissedAt(procStatus.rejectedFiles ?? 0)}
              >
                ✕
              </button>
            </div>
          </div>
        )}
      {procStatus.pending > 0 && (
        <div className="mx-2 mt-2">
          <IndexingBanner pending={procStatus.pending} totalFiles={procStatus.totalFiles} />
        </div>
      )}

      {viewMode === "profile" ? (
        <main className="min-h-0 flex-1 overflow-hidden p-2">
          <div className="h-full rounded-2xl overflow-hidden shadow-panel glass-light">
            <ConsultantProfile />
          </div>
        </main>
      ) : (
        <>
        <ActiveFilterChips />
        <main className="min-h-0 flex-1 overflow-hidden flex items-stretch p-2">
          <div
            style={{ width: sidebarWidth, minWidth: sidebarWidth }}
            className="min-h-0 rounded-2xl overflow-hidden shadow-panel glass shrink-0"
          >
            <SidebarFilters resumesDir={procStatus.resumesDir} />
          </div>
          <DragHandle onDrag={(dx) => setSidebarWidth((w) => clamp(w + dx, 160, 420))} />
          <div className="min-h-0 flex-1 rounded-2xl overflow-hidden shadow-panel glass-light min-w-0">
            <CandidateTable />
          </div>
          {selectedCandidateId && (
            <>
              <DragHandle onDrag={(dx) => setPreviewWidth((w) => clamp(w - dx, 240, 560))} />
              <div
                style={{ width: previewWidth, minWidth: previewWidth }}
                className="min-h-0 rounded-2xl overflow-hidden shadow-panel glass-light shrink-0"
              >
                <PreviewPane />
              </div>
            </>
          )}
        </main>
        </>
      )}

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <DuplicatesView />
    </div>
  );
}
