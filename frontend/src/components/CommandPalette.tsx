import * as Dialog from "@radix-ui/react-dialog";
import { Download, Loader2, RefreshCw, RotateCcw, Search, UserRound } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { restartWorkers, triggerIndexing } from "../lib/api";
import type { Candidate } from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";
import { fullName } from "../lib/utils";

interface Action {
  id: string;
  label: string;
  description?: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
}

function matches(text: string, q: string): boolean {
  return text.toLowerCase().includes(q.toLowerCase());
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const candidates = useCandidateStore((s) => s.candidates);
  const selectCandidate = useCandidateStore((s) => s.selectCandidate);
  const resetFilters = useCandidateStore((s) => s.resetFilters);
  const exportCurrent = useCandidateStore((s) => s.exportCurrent);
  const refreshAfterIndexing = useCandidateStore((s) => s.refreshAfterIndexing);

  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [scanning, setScanning] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) { setQuery(""); setActive(0); }
  }, [open]);

  const actions: Action[] = useMemo(() => [
    {
      id: "reset-filters",
      label: "Réinitialiser les filtres",
      description: "Effacer tous les filtres actifs",
      icon: <RotateCcw className="h-4 w-4" />,
      run: () => { resetFilters(); onClose(); },
    },
    {
      id: "export",
      label: "Exporter en CSV",
      description: "Télécharger la liste actuelle",
      icon: <Download className="h-4 w-4" />,
      run: async () => { await exportCurrent(); onClose(); },
    },
    {
      id: "scan",
      label: "Scanner le dossier",
      description: "Mettre en file d'attente les CVs non indexés",
      icon: scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />,
      run: async () => {
        setScanning(true);
        try {
          const { queued } = await triggerIndexing();
          if (queued > 0) {
            void restartWorkers().catch((err: unknown) => {
              console.warn("Worker restart failed after command palette scan:", err);
            });
          }
          refreshAfterIndexing();
        } finally { setScanning(false); }
        onClose();
      },
    },
  ], [resetFilters, exportCurrent, onClose, scanning, refreshAfterIndexing]);

  const filteredActions = useMemo(
    () => (query ? actions.filter((a) => matches(a.label + " " + (a.description ?? ""), query)) : actions),
    [actions, query],
  );

  const filteredCandidates = useMemo(() => {
    if (!query) return [];
    return candidates.filter((c) => {
      const name = fullName(c);
      const title = c.work_history[0]?.job_title ?? c.seniority_level ?? "";
      const company = c.work_history[0]?.company_name ?? "";
      return (
        matches(name, query) ||
        matches(c.email ?? "", query) ||
        matches(title, query) ||
        matches(company, query) ||
        c.skills.some((s) => matches(s.name, query))
      );
    }).slice(0, 8);
  }, [candidates, query]);

  const items = [
    ...filteredActions.map((a) => ({ type: "action" as const, action: a })),
    ...filteredCandidates.map((c) => ({ type: "candidate" as const, candidate: c })),
  ];

  useEffect(() => { setActive(0); }, [query]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((n) => Math.min(n + 1, items.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((n) => Math.max(n - 1, 0)); }
    if (e.key === "Enter" && items[active]) { void runItem(items[active]); }
  }

  async function runItem(item: (typeof items)[number]) {
    if (item.type === "action") {
      await item.action.run();
    } else {
      selectCandidate(item.candidate.id);
      onClose();
    }
  }

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-active="true"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <Dialog.Root open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/20 backdrop-blur-md" />
        <Dialog.Content
          className="fixed left-1/2 top-[20%] z-50 w-full max-w-xl -translate-x-1/2 rounded-3xl border border-line/50 bg-white/90 backdrop-blur-3xl shadow-float focus:outline-none overflow-hidden"
          onKeyDown={onKeyDown}
        >
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <Search className="h-4 w-4 shrink-0 text-zinc-400" />
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher des candidats ou une commande…"
              className="flex-1 bg-transparent text-sm focus:outline-none placeholder-zinc-400"
            />
            <kbd className="shrink-0 rounded border border-line px-1.5 py-0.5 text-xs text-zinc-400">Esc</kbd>
          </div>

          <div ref={listRef} className="max-h-80 overflow-y-auto py-1">
            {items.length === 0 && (
              <p className="px-4 py-6 text-center text-sm text-zinc-500">Aucun résultat</p>
            )}
            {!query && (
              <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Actions</p>
            )}
            {filteredActions.length > 0 && query && (
              <p className="px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-400">Actions</p>
            )}
            {filteredActions.map((action, i) => (
              <button
                key={action.id}
                type="button"
                data-active={active === i}
                onClick={() => void action.run()}
                onMouseEnter={() => setActive(i)}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                  active === i ? "bg-brand-50 text-brand-700" : "text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                <span className={active === i ? "text-brand-600" : "text-zinc-400"}>{action.icon}</span>
                <div>
                  <div className="font-medium">{action.label}</div>
                  {action.description && <div className="text-xs text-zinc-500">{action.description}</div>}
                </div>
              </button>
            ))}

            {filteredCandidates.length > 0 && (
              <p className="mt-1 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-400 border-t border-line">
                Candidats
              </p>
            )}
            {filteredCandidates.map((c, i) => {
              const idx = filteredActions.length + i;
              const title = c.work_history[0]?.job_title ?? c.seniority_level ?? "";
              return (
                <button
                  key={c.id}
                  type="button"
                  data-active={active === idx}
                  onClick={() => { selectCandidate(c.id); onClose(); }}
                  onMouseEnter={() => setActive(idx)}
                  className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                    active === idx ? "bg-brand-50 text-brand-700" : "text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  <UserRound className={`h-4 w-4 shrink-0 ${active === idx ? "text-brand-600" : "text-zinc-400"}`} />
                  <div className="min-w-0">
                    <div className="font-medium truncate">{fullName(c)}</div>
                    <div className="truncate text-xs text-zinc-500">{title}{c.location ? ` · ${c.location}` : ""}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="border-t border-line px-4 py-2 flex items-center gap-4 text-xs text-zinc-400">
            <span><kbd className="border border-line rounded px-1">↑↓</kbd> naviguer</span>
            <span><kbd className="border border-line rounded px-1">↵</kbd> sélectionner</span>
            <span><kbd className="border border-line rounded px-1">Esc</kbd> fermer</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
