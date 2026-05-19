import * as Checkbox from "@radix-ui/react-checkbox";
import * as Popover from "@radix-ui/react-popover";
import * as Slider from "@radix-ui/react-slider";
import {
  AlertTriangle,
  Award,
  Briefcase,
  Calendar as CalendarIcon,
  Check,
  Copy,
  ExternalLink,
  Filter,
  FolderOpen,
  Globe,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { restartWorkers, triggerIndexing } from "../lib/api";
import { useCvUpload } from "../hooks/useCvUpload";
import {
  ALL_STATUSES,
  CV_LANGUAGES,
  CV_LANGUAGE_LABELS,
  ROLE_CATEGORIES,
  SENIORITY_LEVELS,
  STATUS_CONFIG,
  TAG_PALETTE,
  type CvLanguage,
} from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";
import { SettingsPanel } from "./SettingsPanel";

type IndexState = "idle" | "loading" | { queued: number };

interface SidebarFiltersProps {
  resumesDir?: string;
}

export function SidebarFilters({ resumesDir }: SidebarFiltersProps) {
  const filters = useCandidateStore((s) => s.filters);
  const skills = useCandidateStore((s) => s.skills);
  const candidates = useCandidateStore((s) => s.candidates);
  const trashView = useCandidateStore((s) => s.trashView);
  const setTrashView = useCandidateStore((s) => s.setTrashView);
  const allTags = useCandidateStore((s) => s.allTags);
  const allCollections = useCandidateStore((s) => s.allCollections);
  const setExperienceRange = useCandidateStore((s) => s.setExperienceRange);
  const toggleSkill = useCandidateStore((s) => s.toggleSkill);
  const toggleStatus = useCandidateStore((s) => s.toggleStatus);
  const toggleTagFilter = useCandidateStore((s) => s.toggleTagFilter);
  const setCollectionFilter = useCandidateStore((s) => s.setCollectionFilter);
  const toggleLocation = useCandidateStore((s) => s.toggleLocation);
  const toggleSeniority = useCandidateStore((s) => s.toggleSeniority);
  const setParsedRange = useCandidateStore((s) => s.setParsedRange);
  const cycleHasEmail = useCandidateStore((s) => s.cycleHasEmail);
  const cycleHasPhone = useCandidateStore((s) => s.cycleHasPhone);
  const toggleRole = useCandidateStore((s) => s.toggleRole);
  const toggleLanguage = useCandidateStore((s) => s.toggleLanguage);
  const cycleDuplicatesOnly = useCandidateStore((s) => s.cycleDuplicatesOnly);
  const cycleNeedsReviewOnly = useCandidateStore((s) => s.cycleNeedsReviewOnly);
  const fetchCandidates = useCandidateStore((s) => s.fetchCandidates);
  const refreshAfterIndexing = useCandidateStore((s) => s.refreshAfterIndexing);
  const resetFilters = useCandidateStore((s) => s.resetFilters);
  const deleteCollection = useCandidateStore((s) => s.deleteCollection);
  const deleteTag = useCandidateStore((s) => s.deleteTag);
  const facets = useCandidateStore((s) => s.facets);
  const createSmartFolder = useCandidateStore((s) => s.createSmartFolder);
  const setDuplicatesOpen = useCandidateStore((s) => s.setDuplicatesOpen);

  const posteCounts = useMemo(
    () => Object.fromEntries((facets?.postes ?? []).map((f) => [f.value, f.count])),
    [facets],
  );
  const statutCounts = useMemo(
    () => Object.fromEntries((facets?.statuts ?? []).map((f) => [f.value, f.count])),
    [facets],
  );
  const skillCounts = useMemo(
    () => Object.fromEntries((facets?.competences ?? []).map((f) => [f.value, f.count])),
    [facets],
  );
  const hasActiveFilters = useMemo(
    () =>
      filters.selectedSkills.length > 0 ||
      filters.selectedStatuses.length > 0 ||
      filters.selectedSeniorities.length > 0 ||
      filters.selectedRoles.length > 0 ||
      filters.selectedLanguages.length > 0 ||
      filters.locationContains.length > 0 ||
      filters.minExperience > 0 ||
      filters.maxExperience < 30 ||
      filters.hasEmail !== null ||
      filters.hasPhone !== null ||
      filters.needsReviewOnly !== null,
    [filters],
  );

  async function handleSaveSmartFolder() {
    const name = window.prompt("Nom du dossier intelligent :");
    if (!name || !name.trim()) return;
    await createSmartFolder(name.trim());
  }
  const [indexState, setIndexState] = useState<IndexState>("idle");
  const [customDateOpen, setCustomDateOpen] = useState(false);
  const { state: uploadState, upload } = useCvUpload();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const locationOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of candidates) {
      const loc = (c.location ?? "").trim();
      if (!loc) continue;
      counts.set(loc, (counts.get(loc) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 20)
      .map(([name]) => name);
  }, [candidates]);

  const activeFilterCount =
    (filters.minExperience > 0 ? 1 : 0) +
    (filters.maxExperience < 30 ? 1 : 0) +
    filters.selectedSkills.length +
    filters.selectedStatuses.length +
    filters.selectedTagIds.length +
    (filters.collectionId ? 1 : 0) +
    filters.locationContains.length +
    filters.selectedSeniorities.length +
    (filters.parsedAfter || filters.parsedBefore ? 1 : 0) +
    (filters.hasEmail !== null ? 1 : 0) +
    (filters.hasPhone !== null ? 1 : 0) +
    filters.selectedRoles.length +
    filters.selectedLanguages.length +
    (filters.duplicatesOnly !== null ? 1 : 0) +
    (filters.needsReviewOnly !== null ? 1 : 0);

  function applyRecencyPreset(months: number | null) {
    if (months === null) {
      setParsedRange(null, null);
      setCustomDateOpen(false);
      void fetchCandidates();
      return;
    }
    const after = new Date();
    after.setMonth(after.getMonth() - months);
    const iso = after.toISOString().slice(0, 10);
    setParsedRange(iso, null);
    setCustomDateOpen(false);
    void fetchCandidates();
  }

  function applyWeekPreset() {
    const after = new Date();
    after.setDate(after.getDate() - 7);
    setParsedRange(after.toISOString().slice(0, 10), null);
    setCustomDateOpen(false);
    void fetchCandidates();
  }

  const [indexError, setIndexError] = useState<string | null>(null);

  async function handleIndex() {
    setIndexState("loading");
    setIndexError(null);
    try {
      const { queued } = await triggerIndexing();
      setIndexState({ queued });
      if (queued > 0) {
        void restartWorkers().catch((err: unknown) => {
          console.warn("Worker restart failed after scan:", err);
        });
      }
      refreshAfterIndexing();
      setTimeout(() => setIndexState("idle"), 3000);
    } catch (err) {
      setIndexState("idle");
      setIndexError(err instanceof Error ? err.message : "Échec du scan.");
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
                  {statutCounts[s] != null && (
                    <span className="ml-auto text-xs text-zinc-400">{statutCounts[s]}</span>
                  )}
                </label>
              );
            })}
          </div>
        </section>

        {/* Role filter */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <Briefcase className="h-3 w-3" /> Rôle
            {filters.selectedRoles.length > 0 && (
              <span className="ml-auto text-brand-700">{filters.selectedRoles.length}</span>
            )}
          </div>
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="flex h-9 w-full items-center justify-between rounded-xl border border-line bg-white/60 px-3 text-left text-sm hover:bg-white/80 transition-colors"
              >
                <span className="truncate text-zinc-600">
                  {filters.selectedRoles.length > 0 ? filters.selectedRoles.join(", ") : "Tous"}
                </span>
                <SlidersHorizontal className="h-4 w-4 shrink-0 text-zinc-400" />
              </button>
            </Popover.Trigger>
            <Popover.Content align="start" className="z-20 max-h-60 w-56 overflow-y-auto rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl p-2 shadow-float">
              {ROLE_CATEGORIES.map((role) => {
                const checked = filters.selectedRoles.includes(role);
                return (
                  <label key={role} className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm hover:bg-zinc-50">
                    <Checkbox.Root
                      checked={checked}
                      onCheckedChange={() => { toggleRole(role); void fetchCandidates(); }}
                      className="grid h-4 w-4 place-items-center border border-line bg-white data-[state=checked]:border-brand-700 data-[state=checked]:bg-brand-700"
                    >
                      <Checkbox.Indicator><Check className="h-3 w-3 text-white" /></Checkbox.Indicator>
                    </Checkbox.Root>
                    <span>{role}</span>
                    <span className="ml-auto text-xs text-zinc-400">{posteCounts[role] ?? 0}</span>
                  </label>
                );
              })}
            </Popover.Content>
          </Popover.Root>
        </section>

        {/* Language filter */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <Globe className="h-3 w-3" /> Langue
            {filters.selectedLanguages.length > 0 && (
              <span className="ml-auto text-brand-700">{filters.selectedLanguages.length}</span>
            )}
          </div>
          <div className="flex gap-2">
            {CV_LANGUAGES.map((lang: CvLanguage) => {
              const checked = filters.selectedLanguages.includes(lang);
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => { toggleLanguage(lang); void fetchCandidates(); }}
                  className={`flex-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                    checked
                      ? "bg-brand-50 text-brand-700 border-brand-300"
                      : "bg-transparent text-zinc-600 border-line hover:bg-zinc-50"
                  }`}
                >
                  {CV_LANGUAGE_LABELS[lang]}
                </button>
              );
            })}
          </div>
        </section>

        {/* Seniority filter */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <Award className="h-3 w-3" /> Niveau
            {filters.selectedSeniorities.length > 0 && (
              <span className="ml-auto text-brand-700">{filters.selectedSeniorities.length}</span>
            )}
          </div>
          <div className="space-y-1">
            {SENIORITY_LEVELS.map((level) => {
              const checked = filters.selectedSeniorities.includes(level);
              return (
                <label key={level} className="flex cursor-pointer items-center gap-2 py-0.5 text-sm hover:text-zinc-900">
                  <Checkbox.Root
                    checked={checked}
                    onCheckedChange={() => { toggleSeniority(level); void fetchCandidates(); }}
                    className="grid h-4 w-4 place-items-center border border-line bg-white data-[state=checked]:border-brand-700 data-[state=checked]:bg-brand-700"
                  >
                    <Checkbox.Indicator><Check className="h-3 w-3 text-white" /></Checkbox.Indicator>
                  </Checkbox.Root>
                  <span className="text-zinc-700">{level}</span>
                </label>
              );
            })}
          </div>
        </section>

        {/* Locations filter */}
        {locationOptions.length > 0 && (
          <section>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              <MapPin className="h-3 w-3" /> Lieux
              {filters.locationContains.length > 0 && (
                <span className="ml-auto text-brand-700">{filters.locationContains.length}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {locationOptions.map((loc) => {
                const active = filters.locationContains.includes(loc);
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => { toggleLocation(loc); void fetchCandidates(); }}
                    className={`rounded-full px-2 py-0.5 text-xs font-medium border transition-colors ${
                      active
                        ? "bg-brand-50 text-brand-700 border-brand-300"
                        : "bg-transparent text-zinc-600 border-line hover:bg-zinc-50"
                    }`}
                  >
                    {loc}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Recency filter */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <CalendarIcon className="h-3 w-3" /> Date d'ajout
            {(filters.parsedAfter || filters.parsedBefore) && (
              <span className="ml-auto text-brand-700">•</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {[
              { label: "Tout", action: () => applyRecencyPreset(null) },
              { label: "Cette semaine", action: applyWeekPreset },
              { label: "Ce mois", action: () => applyRecencyPreset(1) },
              { label: "Ce trimestre", action: () => applyRecencyPreset(3) },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={preset.action}
                className="rounded-full border border-line bg-transparent px-2 py-0.5 text-xs text-zinc-600 hover:bg-zinc-50"
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCustomDateOpen((v) => !v)}
              className={`rounded-full border px-2 py-0.5 text-xs ${
                customDateOpen ? "bg-brand-50 text-brand-700 border-brand-300" : "border-line text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              Personnalisé
            </button>
          </div>
          {customDateOpen && (
            <div className="mt-2 space-y-1">
              <label className="flex items-center gap-2 text-xs text-zinc-600">
                Du
                <input
                  type="date"
                  value={filters.parsedAfter ?? ""}
                  onChange={(e) => { setParsedRange(e.target.value || null, filters.parsedBefore); void fetchCandidates(); }}
                  className="flex-1 border border-line bg-white px-2 py-1 text-xs"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-zinc-600">
                Au
                <input
                  type="date"
                  value={filters.parsedBefore ?? ""}
                  onChange={(e) => { setParsedRange(filters.parsedAfter, e.target.value || null); void fetchCandidates(); }}
                  className="flex-1 border border-line bg-white px-2 py-1 text-xs"
                />
              </label>
            </div>
          )}
        </section>

        {/* Has email / phone filter */}
        <section>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Coordonnées</div>
          <div className="space-y-1">
            <TriStateRow
              icon={<Mail className="h-3.5 w-3.5" />}
              label="A un email"
              value={filters.hasEmail}
              onCycle={() => { cycleHasEmail(); void fetchCandidates(); }}
            />
            <TriStateRow
              icon={<Phone className="h-3.5 w-3.5" />}
              label="A un téléphone"
              value={filters.hasPhone}
              onCycle={() => { cycleHasPhone(); void fetchCandidates(); }}
            />
          </div>
        </section>

        {/* Quality filter */}
        <section>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Qualité</div>
          <div className="space-y-1">
            <TriStateRow
              icon={<AlertTriangle className="h-3.5 w-3.5" />}
              label="À revoir"
              value={filters.needsReviewOnly}
              onCycle={() => { cycleNeedsReviewOnly(); void fetchCandidates(); }}
            />
            <TriStateRow
              icon={<Copy className="h-3.5 w-3.5" />}
              label="Doublons"
              value={filters.duplicatesOnly}
              onCycle={() => { cycleDuplicatesOnly(); void fetchCandidates(); }}
            />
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
                      {skillCounts[skill] != null && (
                        <span className="ml-auto shrink-0 text-xs text-zinc-400">{skillCounts[skill]}</span>
                      )}
                    </label>
                  );
                })
              )}
            </Popover.Content>
          </Popover.Root>
        </section>

        {/* Tags filter */}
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
                <div key={tag.id} className="group/tag flex items-center gap-0.5">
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
                    className="opacity-30 group-hover/tag:opacity-100 text-zinc-400 hover:text-red-500 p-0.5 transition-opacity"
                    title="Supprimer l'étiquette"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                </div>
              );
            })}
          </div>
          <NewTagRow />
        </section>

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
                  className={`flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-left text-sm transition-colors ${
                    filters.collectionId === col.id ? "bg-brand-50 text-brand-700 font-medium" : "text-zinc-600 hover:bg-zinc-50"
                  }`}
                  title={col.kind === "smart" ? "Dossier intelligent (auto-rempli par règles)" : undefined}
                >
                  {col.kind === "smart" && (
                    <Sparkles className="h-3 w-3 shrink-0 text-brand-500" />
                  )}
                  <span className="truncate">{col.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void deleteCollection(col.id)}
                  className="mr-1 rounded p-1 text-zinc-300 opacity-30 group-hover:opacity-100 hover:text-red-500 transition-opacity"
                  title="Supprimer la collection"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
            <NewCollectionRow />
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => void handleSaveSmartFolder()}
                className="mt-1 flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs font-medium text-brand-700 hover:bg-brand-50 transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" /> Enregistrer comme dossier intelligent
              </button>
            )}
          </div>
        </section>

        {/* Duplicate review */}
        <section>
          <button
            type="button"
            onClick={() => setDuplicatesOpen(true)}
            className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-sm text-zinc-600 hover:bg-zinc-50 transition-colors"
          >
            <Copy className="h-3.5 w-3.5 text-zinc-400" /> Doublons à vérifier
          </button>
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
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void handleIndex()}
            disabled={indexState === "loading"}
            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-line text-sm font-medium text-zinc-700 hover:bg-black/5 transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            {indexState === "loading" ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Scan en cours…</>
            ) : (
              <><RefreshCw className="h-4 w-4" /> Scanner le dossier</>
            )}
          </button>
          {resumesDir && !!window.__TAURI__ && (
            <button
              type="button"
              title={resumesDir}
              onClick={() => {
                void import("@tauri-apps/api/shell").then(({ open }) => open(resumesDir));
              }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line text-zinc-500 hover:bg-black/5 transition-colors"
            >
              <ExternalLink className="h-4 w-4" />
            </button>
          )}
        </div>
        {typeof indexState === "object" && (
          <p className="text-center text-xs text-zinc-500">
            {indexState.queued === 0 ? "Tous les CVs déjà indexés" : `${indexState.queued} CV${indexState.queued === 1 ? "" : "s"} en file d'attente`}
          </p>
        )}
        {resumesDir && (
          <p className="truncate text-center text-xs text-zinc-400" title={resumesDir}>
            {resumesDir.replace(/^.*[/\\]([^/\\]+[/\\][^/\\]+)$/, "…/$1")}
          </p>
        )}
        {indexError && (
          <p className="text-center text-xs text-red-600">{indexError}</p>
        )}
        <button
          type="button"
          onClick={() => setTrashView(!trashView)}
          className={`flex h-10 w-full items-center justify-center gap-2 rounded-xl border text-sm font-medium transition-colors ${
            trashView
              ? "border-brand-600 bg-brand-50 text-brand-700"
              : "border-line text-zinc-600 hover:bg-black/5"
          }`}
          title="Candidats supprimés — restaurer ou supprimer définitivement"
        >
          {trashView ? (
            <><RotateCcw className="h-4 w-4" /> Retour à la liste</>
          ) : (
            <><Trash2 className="h-4 w-4" /> Récemment supprimés</>
          )}
        </button>
        <SettingsPanel />
      </div>
    </aside>
  );
}

function TriStateRow({
  icon,
  label,
  value,
  onCycle,
}: {
  icon: React.ReactNode;
  label: string;
  value: boolean | null;
  onCycle: () => void;
}) {
  const stateLabel =
    value === null ? "Indifférent" : value ? "Oui" : "Non";
  const stateClass =
    value === null
      ? "text-zinc-500"
      : value
        ? "text-green-700 font-medium"
        : "text-red-600 font-medium";
  return (
    <button
      type="button"
      onClick={onCycle}
      className="flex w-full items-center justify-between rounded px-2 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50"
    >
      <span className="flex items-center gap-2 text-zinc-700">
        <span className="text-zinc-400">{icon}</span>
        {label}
      </span>
      <span className={`text-xs ${stateClass}`}>{stateLabel}</span>
    </button>
  );
}

function NewTagRow() {
  const createTag = useCandidateStore((s) => s.createTag);
  const fetchCandidates = useCandidateStore((s) => s.fetchCandidates);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [colour, setColour] = useState<string>(TAG_PALETTE[0]);
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!name.trim()) { setAdding(false); return; }
    setSaving(true);
    try {
      await createTag(name.trim(), colour);
      void fetchCandidates();
    } finally {
      setName("");
      setColour(TAG_PALETTE[0]);
      setAdding(false);
      setSaving(false);
    }
  }

  if (adding) {
    return (
      <div className="mt-1.5 space-y-1.5">
        <div className="flex flex-wrap gap-1">
          {TAG_PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColour(c)}
              className="h-3.5 w-3.5 rounded-full border-2 transition-transform hover:scale-110"
              style={{ backgroundColor: c, borderColor: colour === c ? c : "transparent" }}
            />
          ))}
        </div>
        <div className="flex items-center gap-1">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => void submit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void submit();
              if (e.key === "Escape") setAdding(false);
            }}
            placeholder="Nom de l'étiquette"
            className="flex-1 border border-line px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-brand-300"
          />
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-brand-500" />}
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setAdding(true)}
      className="mt-1 flex items-center gap-1 rounded px-2 py-1 text-xs text-zinc-400 hover:text-zinc-700"
    >
      <Plus className="h-3 w-3" /> Nouvelle étiquette
    </button>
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
