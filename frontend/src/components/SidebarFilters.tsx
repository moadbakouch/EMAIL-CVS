import * as Checkbox from "@radix-ui/react-checkbox";
import * as Popover from "@radix-ui/react-popover";
import * as Slider from "@radix-ui/react-slider";
import {
  Check,
  Filter,
  FolderOpen,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Tag as TagIcon,
  Trash2,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { restartWorkers, triggerIndexing } from "../lib/api";
import { useCvUpload } from "../hooks/useCvUpload";
import { ALL_STATUSES, STATUS_CONFIG } from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";
import { SettingsPanel } from "./SettingsPanel";

type IndexState = "idle" | "loading" | { queued: number };

interface SidebarFiltersProps {
  onRestartBackend?: () => void;
}

export function SidebarFilters({ onRestartBackend }: SidebarFiltersProps) {
  const filters = useCandidateStore((s) => s.filters);
  const skills = useCandidateStore((s) => s.skills);
  const allTags = useCandidateStore((s) => s.allTags);
  const allCollections = useCandidateStore((s) => s.allCollections);
  const setExperienceRange = useCandidateStore((s) => s.setExperienceRange);
  const toggleSkill = useCandidateStore((s) => s.toggleSkill);
  const toggleStatus = useCandidateStore((s) => s.toggleStatus);
  const toggleTagFilter = useCandidateStore((s) => s.toggleTagFilter);
  const setCollectionFilter = useCandidateStore((s) => s.setCollectionFilter);
  const fetchCandidates = useCandidateStore((s) => s.fetchCandidates);
  const resetFilters = useCandidateStore((s) => s.resetFilters);
  const deleteCollection = useCandidateStore((s) => s.deleteCollection);
  const deleteTag = useCandidateStore((s) => s.deleteTag);
  const [indexState, setIndexState] = useState<IndexState>("idle");
  const [restarting, setRestarting] = useState(false);
  const { state: uploadState, upload } = useCvUpload();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeFilterCount =
    (filters.minExperience > 0 ? 1 : 0) +
    (filters.maxExperience < 30 ? 1 : 0) +
    filters.selectedSkills.length +
    filters.selectedStatuses.length +
    filters.selectedTagIds.length +
    (filters.collectionId ? 1 : 0);

  async function handleIndex() {
    setIndexState("loading");
    try {
      const { queued } = await triggerIndexing();
      setIndexState({ queued });
      if (queued > 0) {
        void restartWorkers().catch(() => undefined);
      }
      void fetchCandidates();
      setTimeout(() => setIndexState("idle"), 3000);
    } catch {
      setIndexState("idle");
    }
  }

  return (
    <aside className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 items-center justify-between border-b border-line/60 px-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Filter className="h-4 w-4 text-brand-700" />
          Filtres
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-brand-700 px-1.5 py-0.5 text-xs font-semibold text-white leading-none">
              {activeFilterCount}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={resetFilters}
          className="grid h-8 w-8 place-items-center rounded-xl border border-line text-zinc-600 hover:bg-black/5 transition-colors"
          title="Réinitialiser les filtres"
          aria-label="Réinitialiser les filtres"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-5 overflow-y-auto p-4">
        {/* Experience range */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Expérience</label>
            <span className="text-xs font-medium text-ink">
              {filters.minExperience}–{filters.maxExperience} yrs
            </span>
          </div>
          <Slider.Root
            value={[filters.minExperience, filters.maxExperience]}
            min={0} max={30} step={1} minStepsBetweenThumbs={1}
            onValueChange={(v) => setExperienceRange([v[0], v[1]])}
            onValueCommit={() => void fetchCandidates()}
            className="relative flex h-6 w-full touch-none select-none items-center"
          >
            <Slider.Track className="relative h-1 grow bg-zinc-200">
              <Slider.Range className="absolute h-full bg-brand-500" />
            </Slider.Track>
            <Slider.Thumb className="block h-4 w-4 border border-brand-700 bg-white shadow-pane outline-none focus:ring-2 focus:ring-brand-100" />
            <Slider.Thumb className="block h-4 w-4 border border-brand-700 bg-white shadow-pane outline-none focus:ring-2 focus:ring-brand-100" />
          </Slider.Root>
        </section>

        {/* Status filter */}
        <section>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Statut</div>
          <div className="space-y-1">
            {ALL_STATUSES.map((s) => {
              const cfg = STATUS_CONFIG[s];
              const checked = filters.selectedStatuses.includes(s);
              return (
                <label key={s} className="flex cursor-pointer items-center gap-2 py-0.5 text-sm hover:text-zinc-900">
                  <Checkbox.Root
                    checked={checked}
                    onCheckedChange={() => { toggleStatus(s); void fetchCandidates(); }}
                    className="grid h-4 w-4 place-items-center border border-line bg-white data-[state=checked]:border-brand-700 data-[state=checked]:bg-brand-700"
                  >
                    <Checkbox.Indicator><Check className="h-3 w-3 text-white" /></Checkbox.Indicator>
                  </Checkbox.Root>
                  <span className={`h-2 w-2 rounded-full ${cfg.dot}`} />
                  <span className="text-zinc-700">{cfg.label}</span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Skills filter */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Compétences</label>
            {filters.selectedSkills.length > 0 && (
              <span className="text-xs font-medium text-brand-700">{filters.selectedSkills.length}</span>
            )}
          </div>
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="flex h-9 w-full items-center justify-between rounded-xl border border-line bg-white/60 px-3 text-left text-sm hover:bg-white/80 transition-colors"
              >
                <span className="truncate text-zinc-600">
                  {filters.selectedSkills.length > 0 ? filters.selectedSkills.join(", ") : "Toutes"}
                </span>
                <SlidersHorizontal className="h-4 w-4 shrink-0 text-zinc-400" />
              </button>
            </Popover.Trigger>
            <Popover.Content align="start" className="z-20 max-h-60 w-56 overflow-y-auto rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl p-2 shadow-float">
              {skills.length === 0 ? (
                <div className="px-2 py-2 text-sm text-zinc-500">Aucune compétence indexée</div>
              ) : (
                skills.map((skill) => {
                  const checked = filters.selectedSkills.includes(skill);
                  return (
                    <label key={skill} className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm hover:bg-zinc-50">
                      <Checkbox.Root
                        checked={checked}
                        onCheckedChange={() => { toggleSkill(skill); void fetchCandidates(); }}
                        className="grid h-4 w-4 place-items-center border border-line bg-white data-[state=checked]:border-brand-700 data-[state=checked]:bg-brand-700"
                      >
                        <Checkbox.Indicator><Check className="h-3 w-3 text-white" /></Checkbox.Indicator>
                      </Checkbox.Root>
                      <span className="truncate">{skill}</span>
                    </label>
                  );
                })
              )}
            </Popover.Content>
          </Popover.Root>
        </section>

        {/* Tags filter */}
        {allTags.length > 0 && (
          <section>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              <TagIcon className="h-3 w-3" /> Étiquettes
              {filters.selectedTagIds.length > 0 && (
                <span className="ml-auto text-brand-700">{filters.selectedTagIds.length}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {allTags.map((tag) => {
                const active = filters.selectedTagIds.includes(tag.id);
                return (
                  <div key={tag.id} className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => { toggleTagFilter(tag.id); void fetchCandidates(); }}
                      className="rounded-full px-2 py-0.5 text-xs font-medium border transition-colors"
                      style={active
                        ? { backgroundColor: tag.colour + "33", color: tag.colour, borderColor: tag.colour + "66" }
                        : { backgroundColor: "transparent", color: "#71717a", borderColor: "#e4e4e7" }
                      }
                    >
                      {tag.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteTag(tag.id)}
                      className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-red-500 p-0.5"
                      title="Supprimer l'étiquette"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Collections */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <FolderOpen className="h-3 w-3" /> Collections
          </div>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => { setCollectionFilter(null); void fetchCandidates(); }}
              className={`w-full rounded px-2 py-1.5 text-left text-sm transition-colors ${
                filters.collectionId === null ? "bg-brand-50 text-brand-700 font-medium" : "text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              Tous les candidats
            </button>
            {allCollections.map((col) => (
              <div key={col.id} className="group flex items-center">
                <button
                  type="button"
                  onClick={() => { setCollectionFilter(col.id === filters.collectionId ? null : col.id); void fetchCandidates(); }}
                  className={`flex-1 rounded px-2 py-1.5 text-left text-sm transition-colors ${
                    filters.collectionId === col.id ? "bg-brand-50 text-brand-700 font-medium" : "text-zinc-600 hover:bg-zinc-50"
                  }`}
                >
                  {col.name}
                </button>
                <button
                  type="button"
                  onClick={() => void deleteCollection(col.id)}
                  className="mr-1 rounded p-1 text-zinc-300 opacity-0 group-hover:opacity-100 hover:text-red-500"
                  title="Supprimer la collection"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            <NewCollectionRow />
          </div>
        </section>
      </div>

      {/* Actions */}
      <div className="mt-auto space-y-2 border-t border-line/60 p-4">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="hidden"
          onChange={(e) => { void upload(e.target.files); e.target.value = ""; }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadState.kind === "uploading"}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-brand-700 bg-brand-700 text-sm font-medium text-white hover:bg-brand-800 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        >
          {uploadState.kind === "uploading" ? (
            <><Loader2 className="h-4 w-4 animate-spin" /> Téléchargement {uploadState.total}…</>
          ) : (
            <><Upload className="h-4 w-4" /> Ajouter des CVs</>
          )}
        </button>
        {uploadState.kind === "done" && (
          <p className="text-center text-xs text-zinc-500">
            {uploadState.saved > 0 ? `${uploadState.saved} CV${uploadState.saved === 1 ? "" : "s"} ajouté${uploadState.saved === 1 ? "" : "s"}` : "Aucun PDF téléchargé"}
            {uploadState.skipped > 0 && ` · ${uploadState.skipped} ignoré${uploadState.skipped === 1 ? "" : "s"}`}
          </p>
        )}
        {uploadState.kind === "error" && (
          <p className="text-center text-xs text-signal-red">{uploadState.message}</p>
        )}
        <button
          type="button"
          onClick={() => void handleIndex()}
          disabled={indexState === "loading"}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium text-zinc-700 hover:bg-black/5 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        >
          {indexState === "loading" ? (
            <><Loader2 className="h-4 w-4 animate-spin" /> Scan en cours…</>
          ) : (
            <><RefreshCw className="h-4 w-4" /> Scanner le dossier</>
          )}
        </button>
        {typeof indexState === "object" && (
          <p className="text-center text-xs text-zinc-500">
            {indexState.queued === 0 ? "Tous les CVs déjà indexés" : `${indexState.queued} CV${indexState.queued === 1 ? "" : "s"} en file d'attente`}
          </p>
        )}
        {onRestartBackend && (
          <button
            type="button"
            disabled={restarting}
            onClick={async () => {
              setRestarting(true);
              try { await Promise.resolve(onRestartBackend()); } catch { /* ignore */ }
              setRestarting(false);
            }}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium text-zinc-600 hover:bg-black/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {restarting
              ? <><Loader2 className="h-4 w-4 animate-spin" /> Relance en cours…</>
              : <><Power className="h-4 w-4" /> Redémarrer le backend</>
            }
          </button>
        )}
        <SettingsPanel />
      </div>
    </aside>
  );
}

function NewCollectionRow() {
  const createCollection = useCandidateStore((s) => s.createCollection);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  async function submit() {
    if (!name.trim()) { setAdding(false); return; }
    await createCollection(name.trim());
    setName("");
    setAdding(false);
  }

  if (adding) {
    return (
      <div className="flex gap-1">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void submit()}
          onKeyDown={(e) => { if (e.key === "Enter") void submit(); if (e.key === "Escape") setAdding(false); }}
          placeholder="Nom de la collection"
          className="flex-1 border border-line px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-brand-300"
        />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setAdding(true)}
      className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-xs text-zinc-400 hover:text-zinc-700"
    >
      <Plus className="h-3 w-3" /> Nouvelle collection
    </button>
  );
}
