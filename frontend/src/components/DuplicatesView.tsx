import * as Dialog from "@radix-ui/react-dialog";
import { Copy, Loader2, Merge, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { fetchCandidates } from "../lib/api";
import type { Candidate } from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";
import { fullName } from "../lib/utils";

interface Cluster {
  root: Candidate;
  dupes: Candidate[];
}

function line(c: Candidate): string {
  const title = c.work_history[0]?.job_title ?? c.seniority_level ?? "";
  return [title, c.location, c.email, c.phone].filter(Boolean).join(" · ") || "—";
}

export function DuplicatesView() {
  const open = useCandidateStore((s) => s.duplicatesOpen);
  const setOpen = useCandidateStore((s) => s.setDuplicatesOpen);
  const merge = useCandidateStore((s) => s.mergeCandidate);
  const selectCandidate = useCandidateStore((s) => s.selectCandidate);

  const [loading, setLoading] = useState(false);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [merging, setMerging] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dupRes, allRes] = await Promise.all([
        fetchCandidates({ duplicatesOnly: true }),
        fetchCandidates({}),
      ]);
      const byId = new Map(allRes.candidates.map((c) => [c.id, c]));
      const grouped = new Map<string, Candidate[]>();
      for (const d of dupRes.candidates) {
        if (!d.duplicate_of) continue;
        const arr = grouped.get(d.duplicate_of) ?? [];
        arr.push(d);
        grouped.set(d.duplicate_of, arr);
      }
      const out: Cluster[] = [];
      for (const [rootId, dupes] of grouped) {
        const root = byId.get(rootId);
        if (root) out.push({ root, dupes });
      }
      setClusters(out);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  async function doMerge(dupId: string, rootId: string) {
    setMerging(dupId);
    try {
      await merge(dupId, rootId);
      await load();
    } finally {
      setMerging(null);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[80vh] w-[90vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-3xl border border-line/50 bg-white shadow-float focus:outline-none">
          <div className="flex items-center gap-2 border-b border-line px-5 py-4">
            <Copy className="h-4 w-4 text-zinc-400" />
            <Dialog.Title className="text-sm font-semibold text-zinc-800">
              Doublons à vérifier
            </Dialog.Title>
            <span className="text-xs text-zinc-400">
              {clusters.length} groupe{clusters.length === 1 ? "" : "s"}
            </span>
            <Dialog.Close className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-100">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            {loading && (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Chargement…
              </div>
            )}
            {!loading && clusters.length === 0 && (
              <p className="py-12 text-center text-sm text-zinc-500">
                Aucun doublon détecté. 🎉
              </p>
            )}
            {!loading &&
              clusters.map(({ root, dupes }) => (
                <div
                  key={root.id}
                  className="mb-4 rounded-2xl border border-line/70 p-4"
                >
                  <button
                    type="button"
                    onClick={() => {
                      selectCandidate(root.id);
                      setOpen(false);
                    }}
                    className="block w-full text-left"
                  >
                    <div className="text-sm font-semibold text-zinc-900">
                      {fullName(root)}{" "}
                      <span className="rounded bg-green-50 px-1.5 py-0.5 text-xs font-medium text-green-700">
                        principal
                      </span>
                    </div>
                    <div className="truncate text-xs text-zinc-500">{line(root)}</div>
                  </button>
                  <div className="mt-3 space-y-2">
                    {dupes.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center gap-3 rounded-xl bg-zinc-50 px-3 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            selectCandidate(d.id);
                            setOpen(false);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-sm text-zinc-800">
                            {fullName(d)}
                          </div>
                          <div className="truncate text-xs text-zinc-500">{line(d)}</div>
                        </button>
                        <button
                          type="button"
                          disabled={merging === d.id}
                          onClick={() => void doMerge(d.id, root.id)}
                          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50"
                        >
                          {merging === d.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Merge className="h-3.5 w-3.5" />
                          )}
                          Fusionner
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
