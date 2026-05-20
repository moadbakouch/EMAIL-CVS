import { RotateCcw, X } from "lucide-react";
import { useMemo } from "react";
import { CV_LANGUAGE_LABELS, type CvLanguage } from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";

interface Chip {
  key: string;
  label: string;
  clear: () => void;
}

/** A removable summary of every active filter, shown above the table so the
 * user always sees (and can undo) what is narrowing the list. */
export function ActiveFilterChips() {
  const filters = useCandidateStore((s) => s.filters);
  const searchQuery = useCandidateStore((s) => s.searchQuery);
  const allTags = useCandidateStore((s) => s.allTags);
  const allCollections = useCandidateStore((s) => s.allCollections);
  const trashView = useCandidateStore((s) => s.trashView);
  const s = useCandidateStore.getState;

  const refresh = () => void useCandidateStore.getState().fetchCandidates();

  // Tri-state filters cycle null→true→false→null; to clear we cycle back to
  // null (2 steps from `true`, 1 from `false`).
  const clearTri = (value: boolean | null, cycle: () => void) => {
    const steps = value === true ? 2 : value === false ? 1 : 0;
    for (let i = 0; i < steps; i++) cycle();
    refresh();
  };

  const chips = useMemo<Chip[]>(() => {
    const out: Chip[] = [];
    const st = s();

    if (searchQuery.trim()) {
      out.push({
        key: "q",
        label: `« ${searchQuery.trim()} »`,
        clear: () => st.setSearchQuery(""),
      });
    }
    if (filters.collectionId) {
      const col = allCollections.find((c) => c.id === filters.collectionId);
      out.push({
        key: "col",
        label: `Dossier : ${col?.name ?? "—"}`,
        clear: () => { st.setCollectionFilter(null); refresh(); },
      });
    }
    if (filters.minExperience > 0 || filters.maxExperience < 30) {
      out.push({
        key: "exp",
        label: `Exp. ${filters.minExperience}–${filters.maxExperience} ans`,
        clear: () => { st.setExperienceRange([0, 30]); refresh(); },
      });
    }
    for (const sk of filters.selectedSkills) {
      out.push({ key: `sk:${sk}`, label: sk, clear: () => { st.toggleSkill(sk); refresh(); } });
    }
    if (filters.selectedSkills.length > 1) {
      out.push({
        key: "skmode",
        label: filters.skillsMatchAny ? "Compétences : au moins une" : "Compétences : toutes",
        clear: () => { if (st.filters.skillsMatchAny) { st.toggleSkillsMatchAny(); refresh(); } },
      });
    }
    for (const st2 of filters.selectedStatuses) {
      out.push({ key: `stat:${st2}`, label: `Statut : ${st2}`, clear: () => { st.toggleStatus(st2); refresh(); } });
    }
    for (const r of filters.selectedRoles) {
      out.push({ key: `role:${r}`, label: r, clear: () => { st.toggleRole(r); refresh(); } });
    }
    for (const lv of filters.selectedSeniorities) {
      out.push({ key: `sen:${lv}`, label: lv, clear: () => { st.toggleSeniority(lv); refresh(); } });
    }
    for (const d of filters.diplomaLevels) {
      out.push({ key: `dip:${d}`, label: d, clear: () => { st.toggleDiplomaLevel(d); refresh(); } });
    }
    for (const lg of filters.selectedLanguages) {
      out.push({
        key: `lng:${lg}`,
        label: CV_LANGUAGE_LABELS[lg as CvLanguage] ?? lg,
        clear: () => { st.toggleLanguage(lg); refresh(); },
      });
    }
    for (const loc of filters.locationContains) {
      out.push({ key: `loc:${loc}`, label: loc, clear: () => { st.toggleLocation(loc); refresh(); } });
    }
    for (const tid of filters.selectedTagIds) {
      const t = allTags.find((x) => x.id === tid);
      out.push({ key: `tag:${tid}`, label: t?.name ?? "étiquette", clear: () => { st.toggleTagFilter(tid); refresh(); } });
    }
    if (filters.companyContains.trim()) {
      out.push({
        key: "company",
        label: `Entreprise : ${filters.companyContains.trim()}`,
        clear: () => st.setCompanyContains(""),
      });
    }
    if (filters.parsedAfter || filters.parsedBefore) {
      out.push({
        key: "date",
        label: `Ajout : ${filters.parsedAfter ?? "…"} → ${filters.parsedBefore ?? "…"}`,
        clear: () => { st.setParsedRange(null, null); refresh(); },
      });
    }
    if (filters.favoritesOnly !== null) {
      out.push({
        key: "fav",
        label: filters.favoritesOnly ? "Favoris" : "Non favoris",
        clear: () => clearTri(filters.favoritesOnly, st.cycleFavoritesOnly),
      });
    }
    if (filters.hasWorkHistory !== null) {
      out.push({
        key: "wh",
        label: filters.hasWorkHistory ? "Avec expérience" : "Sans expérience",
        clear: () => clearTri(filters.hasWorkHistory, st.cycleHasWorkHistory),
      });
    }
    if (filters.needsReviewOnly !== null) {
      out.push({
        key: "rev",
        label: filters.needsReviewOnly ? "À revoir" : "OK (pas à revoir)",
        clear: () => clearTri(filters.needsReviewOnly, st.cycleNeedsReviewOnly),
      });
    }
    if (filters.duplicatesOnly !== null) {
      out.push({
        key: "dup",
        label: filters.duplicatesOnly ? "Doublons" : "Sans doublon",
        clear: () => clearTri(filters.duplicatesOnly, st.cycleDuplicatesOnly),
      });
    }
    if (filters.hasEmail !== null) {
      out.push({
        key: "email",
        label: filters.hasEmail ? "A un email" : "Sans email",
        clear: () => clearTri(filters.hasEmail, st.cycleHasEmail),
      });
    }
    if (filters.hasPhone !== null) {
      out.push({
        key: "phone",
        label: filters.hasPhone ? "A un téléphone" : "Sans téléphone",
        clear: () => clearTri(filters.hasPhone, st.cycleHasPhone),
      });
    }
    if (filters.excludeArchived) {
      out.push({
        key: "noarch",
        label: "Archivés masqués",
        clear: () => { st.toggleExcludeArchived(); refresh(); },
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, searchQuery, allTags, allCollections]);

  if (trashView || chips.length === 0) return null;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 mx-2 mt-2 rounded-xl border border-line/60 bg-white/70 px-3 py-2 shadow-pane">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
        Filtres
      </span>
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={chip.clear}
          className="group flex items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-100 transition-colors"
          title="Retirer ce filtre"
        >
          <span className="max-w-[180px] truncate">{chip.label}</span>
          <X className="h-3 w-3 shrink-0 opacity-60 group-hover:opacity-100" />
        </button>
      ))}
      <button
        type="button"
        onClick={() => useCandidateStore.getState().resetFilters()}
        className="ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 transition-colors"
      >
        <RotateCcw className="h-3 w-3" /> Tout effacer
      </button>
    </div>
  );
}
