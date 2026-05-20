import { create } from "zustand";
import {
  addCandidateToCollection,
  addTagToCandidate,
  createCollection as apiCreateCollection,
  createSmartCollection as apiCreateSmartCollection,
  createTag as apiCreateTag,
  deleteCandidate as apiDeleteCandidate,
  deleteCollection as apiDeleteCollection,
  deleteTag as apiDeleteTag,
  exportCandidates as apiExport,
  fetchCandidates,
  fetchCollections as apiFetchCollections,
  fetchFacets as apiFetchFacets,
  fetchSimilarCandidates,
  fetchTags as apiFetchTags,
  matchJD,
  mergeCandidate as apiMergeCandidate,
  patchCandidate as apiPatch,
  purgeCandidate as apiPurgeCandidate,
  removeCandidateFromCollection,
  removeTagFromCandidate,
  restoreCandidate as apiRestoreCandidate,
} from "../lib/api";
import type { Candidate, CandidateFilters, Collection, FacetCounts, SmartRules, SortMode, Tag } from "../lib/types";

function rulesFromFilters(f: CandidateFilters): SmartRules {
  const r: SmartRules = {};
  if (f.selectedSkills.length) r.skills = f.selectedSkills;
  if (f.selectedStatuses.length) r.status = f.selectedStatuses;
  if (f.selectedSeniorities.length) r.seniority = f.selectedSeniorities;
  if (f.selectedRoles.length) r.role_category = f.selectedRoles;
  if (f.selectedLanguages.length) r.cv_language = f.selectedLanguages;
  if (f.locationContains.length) r.location_contains = f.locationContains;
  if (f.minExperience > 0) r.min_experience = f.minExperience;
  if (f.maxExperience < 30) r.max_experience = f.maxExperience;
  if (f.hasEmail !== null) r.has_email = f.hasEmail;
  if (f.hasPhone !== null) r.has_phone = f.hasPhone;
  if (f.needsReviewOnly !== null) r.needs_review = f.needsReviewOnly;
  if (f.favoritesOnly !== null) r.favorites_only = f.favoritesOnly;
  if (f.skillsMatchAny) r.skills_match_any = true;
  if (f.diplomaLevels.length) r.diploma_levels = f.diplomaLevels;
  if (f.companyContains.trim()) r.company_contains = f.companyContains.trim();
  if (f.hasWorkHistory !== null) r.has_work_history = f.hasWorkHistory;
  if (f.excludeArchived) r.exclude_archived = true;
  return r;
}

export type ViewMode = "list" | "profile";

interface CandidateState {
  candidates: Candidate[];
  totalCandidates: number | null;
  skills: string[];
  allTags: Tag[];
  allCollections: Collection[];
  facets: FacetCounts | null;
  filters: CandidateFilters;
  searchQuery: string;
  selectedCandidateId: string | null;
  selectedIds: string[];
  selectionAnchorId: string | null;
  // Row ids in the order the table currently displays them (after client
  // sort). Kept in sync by CandidateTable so the export can number rows
  // ("Code") in visible order.
  tableOrder: string[];
  setTableOrder: (ids: string[]) => void;
  viewMode: ViewMode;
  loading: boolean;
  error: string | null;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  duplicatesOpen: boolean;
  setDuplicatesOpen: (open: boolean) => void;

  fetchCandidates: () => Promise<void>;
  fetchTags: () => Promise<void>;
  fetchCollections: () => Promise<void>;
  findSimilar: () => Promise<void>;
  matchByJD: (jd: string) => Promise<void>;
  refreshAfterIndexing: () => void;

  setSearchQuery: (q: string) => void;
  setExperienceRange: (range: [number, number]) => void;
  toggleSkill: (skill: string) => void;
  toggleStatus: (status: string) => void;
  toggleTagFilter: (tagId: string) => void;
  setCollectionFilter: (collectionId: string | null) => void;
  toggleLocation: (location: string) => void;
  toggleSeniority: (level: string) => void;
  setParsedRange: (after: string | null, before: string | null) => void;
  cycleHasEmail: () => void;
  cycleHasPhone: () => void;
  toggleRole: (role: string) => void;
  toggleLanguage: (lang: string) => void;
  cycleDuplicatesOnly: () => void;
  cycleNeedsReviewOnly: () => void;
  cycleFavoritesOnly: () => void;
  toggleSkillsMatchAny: () => void;
  toggleDiplomaLevel: (level: string) => void;
  setCompanyContains: (q: string) => void;
  cycleHasWorkHistory: () => void;
  toggleExcludeArchived: () => void;
  setSort: (sort: SortMode) => void;
  toggleFavorite: (candidateId: string) => Promise<void>;
  resetFilters: () => void;

  selectCandidate: (candidateId: string) => void;
  deselectCandidate: () => void;
  toggleInSelection: (candidateId: string) => void;
  selectRange: (orderedIds: string[], toId: string) => void;
  selectAll: (orderedIds: string[]) => void;
  clearSelection: () => void;
  openProfile: (candidateId?: string) => void;
  closeProfile: () => void;
  setSelectedCandidateId: (candidateId: string | null) => void;

  patchCandidate: (candidateId: string, data: Partial<Candidate>) => Promise<void>;
  replaceCandidate: (updated: Candidate) => void;
  deleteCandidate: (candidateId: string) => Promise<void>;
  restoreCandidate: (candidateId: string) => Promise<void>;
  purgeCandidate: (candidateId: string) => Promise<void>;
  trashView: boolean;
  setTrashView: (on: boolean) => void;
  addTag: (candidateId: string, tagId: string) => Promise<void>;
  removeTag: (candidateId: string, tagId: string) => Promise<void>;
  addToCollection: (candidateId: string, collectionId: string) => Promise<void>;
  removeFromCollection: (candidateId: string, collectionId: string) => Promise<void>;
  createTag: (name: string, colour: string) => Promise<Tag>;
  deleteTag: (tagId: string) => Promise<void>;
  createCollection: (name: string) => Promise<Collection>;
  createSmartFolder: (name: string) => Promise<Collection>;
  deleteCollection: (collectionId: string) => Promise<void>;
  mergeCandidate: (sourceId: string, intoId: string) => Promise<void>;
  fetchFacets: () => Promise<void>;
  exportCurrent: () => Promise<void>;
}

const DEFAULT_FILTERS: CandidateFilters = {
  minExperience: 0,
  maxExperience: 30,
  selectedSkills: [],
  selectedStatuses: [],
  selectedTagIds: [],
  collectionId: null,
  locationContains: [],
  selectedSeniorities: [],
  parsedAfter: null,
  parsedBefore: null,
  hasEmail: null,
  hasPhone: null,
  selectedRoles: [],
  selectedLanguages: [],
  duplicatesOnly: null,
  needsReviewOnly: null,
  favoritesOnly: null,
  skillsMatchAny: false,
  diplomaLevels: [],
  companyContains: "",
  hasWorkHistory: null,
  excludeArchived: false,
  sort: "recent",
};

let searchDebounce: ReturnType<typeof setTimeout> | null = null;
let companyDebounce: ReturnType<typeof setTimeout> | null = null;
let indexingRefreshTimers: ReturnType<typeof setTimeout>[] = [];

function updateCandidate(candidates: Candidate[], updated: Candidate): Candidate[] {
  return candidates.map((c) => (c.id === updated.id ? updated : c));
}

export const useCandidateStore = create<CandidateState>((set, get) => ({
  candidates: [],
  totalCandidates: null,
  skills: [],
  allTags: [],
  allCollections: [],
  facets: null,
  filters: { ...DEFAULT_FILTERS },
  searchQuery: "",
  selectedCandidateId: null,
  selectedIds: [],
  selectionAnchorId: null,
  tableOrder: [],
  viewMode: "list",
  loading: false,
  error: null,
  settingsOpen: false,
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  duplicatesOpen: false,
  setDuplicatesOpen: (open) => set({ duplicatesOpen: open }),
  trashView: false,

  setTrashView: (on) => {
    set({ trashView: on, selectedIds: [], selectionAnchorId: null });
    void get().fetchCandidates();
  },

  fetchCandidates: async () => {
    const { filters, searchQuery, trashView } = get();
    set({ loading: true, error: null });
    try {
      const payload = await fetchCandidates({
        minExperience: filters.minExperience > 0 ? filters.minExperience : undefined,
        maxExperience: filters.maxExperience < 30 ? filters.maxExperience : undefined,
        skills: filters.selectedSkills.length > 0 ? filters.selectedSkills : undefined,
        status: filters.selectedStatuses.length > 0 ? filters.selectedStatuses : undefined,
        tagIds: filters.selectedTagIds.length > 0 ? filters.selectedTagIds : undefined,
        collectionId: filters.collectionId,
        q: searchQuery.trim() || undefined,
        locationContains:
          filters.locationContains.length > 0 ? filters.locationContains : undefined,
        seniority:
          filters.selectedSeniorities.length > 0 ? filters.selectedSeniorities : undefined,
        parsedAfter: filters.parsedAfter,
        parsedBefore: filters.parsedBefore,
        hasEmail: filters.hasEmail,
        hasPhone: filters.hasPhone,
        roleCategory: filters.selectedRoles.length > 0 ? filters.selectedRoles : undefined,
        cvLanguage: filters.selectedLanguages.length > 0 ? filters.selectedLanguages : undefined,
        duplicatesOnly: filters.duplicatesOnly,
        needsReviewOnly: filters.needsReviewOnly,
        favoritesOnly: filters.favoritesOnly,
        skillsMatchAny: filters.skillsMatchAny,
        diplomaLevels: filters.diplomaLevels.length > 0 ? filters.diplomaLevels : undefined,
        companyContains: filters.companyContains.trim() || undefined,
        hasWorkHistory: filters.hasWorkHistory,
        excludeArchived: filters.excludeArchived,
        sort: filters.sort,
        deletedOnly: trashView,
      });
      set((state) => {
        const present = new Set(payload.candidates.map((c) => c.id));
        const selectedIds = state.selectedIds.filter((id) => present.has(id));
        return {
          candidates: payload.candidates,
          totalCandidates: payload.total_candidates ?? payload.candidates.length,
          skills: payload.skills,
          loading: false,
          selectedCandidateId:
            state.selectedCandidateId && present.has(state.selectedCandidateId)
              ? state.selectedCandidateId
              : null,
          selectedIds,
          selectionAnchorId:
            state.selectionAnchorId && present.has(state.selectionAnchorId)
              ? state.selectionAnchorId
              : null,
        };
      });
      void get().fetchFacets();
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : "Unable to fetch candidates." });
    }
  },

  fetchFacets: async () => {
    const { filters, searchQuery, trashView } = get();
    if (trashView) {
      set({ facets: null });
      return;
    }
    try {
      const facets = await apiFetchFacets(filters, searchQuery);
      set({ facets });
    } catch (err) {
      console.warn("Failed to fetch facets:", err);
    }
  },

  fetchTags: async () => {
    try {
      const tags = await apiFetchTags();
      set({ allTags: tags });
    } catch (err) {
      console.warn("Failed to fetch tags:", err);
    }
  },

  fetchCollections: async () => {
    try {
      const collections = await apiFetchCollections();
      set({ allCollections: collections });
    } catch (err) {
      console.warn("Failed to fetch collections:", err);
    }
  },

  findSimilar: async () => {
    const { selectedCandidateId } = get();
    if (!selectedCandidateId) return;
    set({ loading: true, error: null });
    try {
      const candidates = await fetchSimilarCandidates(selectedCandidateId);
      set({ candidates, loading: false, selectedCandidateId: candidates[0]?.id ?? selectedCandidateId });
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : "Unable to fetch similar candidates." });
    }
  },

  matchByJD: async (jd: string) => {
    set({ loading: true, error: null });
    try {
      const response = await matchJD(jd);
      const candidates = response.results.map((r) => r.candidate);
      set({ candidates, loading: false, totalCandidates: null });
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : "Recherche par fiche de poste échouée." });
    }
  },

  refreshAfterIndexing: () => {
    indexingRefreshTimers.forEach((timer) => clearTimeout(timer));
    const run = () => {
      void get().fetchCandidates();
      void get().fetchTags();
    };
    run();
    indexingRefreshTimers = [2500, 7000, 15000, 30000, 60000].map((delay) =>
      setTimeout(run, delay),
    );
  },

  setSearchQuery: (q) => {
    set({ searchQuery: q });
    if (searchDebounce) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      void get().fetchCandidates();
    }, 300);
  },

  setExperienceRange: ([minExperience, maxExperience]) =>
    set((state) => ({ filters: { ...state.filters, minExperience, maxExperience } })),

  toggleSkill: (skill) =>
    set((state) => {
      const exists = state.filters.selectedSkills.includes(skill);
      return {
        filters: {
          ...state.filters,
          selectedSkills: exists
            ? state.filters.selectedSkills.filter((s) => s !== skill)
            : [...state.filters.selectedSkills, skill],
        },
      };
    }),

  toggleStatus: (status) =>
    set((state) => {
      const exists = state.filters.selectedStatuses.includes(status);
      return {
        filters: {
          ...state.filters,
          selectedStatuses: exists
            ? state.filters.selectedStatuses.filter((s) => s !== status)
            : [...state.filters.selectedStatuses, status],
        },
      };
    }),

  toggleTagFilter: (tagId) =>
    set((state) => {
      const exists = state.filters.selectedTagIds.includes(tagId);
      return {
        filters: {
          ...state.filters,
          selectedTagIds: exists
            ? state.filters.selectedTagIds.filter((id) => id !== tagId)
            : [...state.filters.selectedTagIds, tagId],
        },
      };
    }),

  setCollectionFilter: (collectionId) =>
    set((state) => ({ filters: { ...state.filters, collectionId } })),

  toggleLocation: (location) =>
    set((state) => {
      const exists = state.filters.locationContains.includes(location);
      return {
        filters: {
          ...state.filters,
          locationContains: exists
            ? state.filters.locationContains.filter((l) => l !== location)
            : [...state.filters.locationContains, location],
        },
      };
    }),

  toggleSeniority: (level) =>
    set((state) => {
      const exists = state.filters.selectedSeniorities.includes(level);
      return {
        filters: {
          ...state.filters,
          selectedSeniorities: exists
            ? state.filters.selectedSeniorities.filter((l) => l !== level)
            : [...state.filters.selectedSeniorities, level],
        },
      };
    }),

  setParsedRange: (after, before) =>
    set((state) => ({
      filters: { ...state.filters, parsedAfter: after, parsedBefore: before },
    })),

  cycleHasEmail: () =>
    set((state) => ({
      filters: {
        ...state.filters,
        hasEmail:
          state.filters.hasEmail === null
            ? true
            : state.filters.hasEmail === true
              ? false
              : null,
      },
    })),

  cycleHasPhone: () =>
    set((state) => ({
      filters: {
        ...state.filters,
        hasPhone:
          state.filters.hasPhone === null
            ? true
            : state.filters.hasPhone === true
              ? false
              : null,
      },
    })),

  toggleRole: (role) =>
    set((state) => {
      const exists = state.filters.selectedRoles.includes(role);
      return {
        filters: {
          ...state.filters,
          selectedRoles: exists
            ? state.filters.selectedRoles.filter((r) => r !== role)
            : [...state.filters.selectedRoles, role],
        },
      };
    }),

  toggleLanguage: (lang) =>
    set((state) => {
      const exists = state.filters.selectedLanguages.includes(lang);
      return {
        filters: {
          ...state.filters,
          selectedLanguages: exists
            ? state.filters.selectedLanguages.filter((l) => l !== lang)
            : [...state.filters.selectedLanguages, lang],
        },
      };
    }),

  cycleDuplicatesOnly: () =>
    set((state) => ({
      filters: {
        ...state.filters,
        duplicatesOnly:
          state.filters.duplicatesOnly === null
            ? true
            : state.filters.duplicatesOnly === true
              ? false
              : null,
      },
    })),

  cycleNeedsReviewOnly: () =>
    set((state) => ({
      filters: {
        ...state.filters,
        needsReviewOnly:
          state.filters.needsReviewOnly === null
            ? true
            : state.filters.needsReviewOnly === true
              ? false
              : null,
      },
    })),

  cycleFavoritesOnly: () =>
    set((state) => ({
      filters: {
        ...state.filters,
        favoritesOnly:
          state.filters.favoritesOnly === null
            ? true
            : state.filters.favoritesOnly === true
              ? false
              : null,
      },
    })),

  toggleSkillsMatchAny: () =>
    set((state) => ({
      filters: { ...state.filters, skillsMatchAny: !state.filters.skillsMatchAny },
    })),

  toggleDiplomaLevel: (level) =>
    set((state) => {
      const exists = state.filters.diplomaLevels.includes(level);
      return {
        filters: {
          ...state.filters,
          diplomaLevels: exists
            ? state.filters.diplomaLevels.filter((l) => l !== level)
            : [...state.filters.diplomaLevels, level],
        },
      };
    }),

  setCompanyContains: (q) => {
    set((state) => ({ filters: { ...state.filters, companyContains: q } }));
    if (companyDebounce) clearTimeout(companyDebounce);
    companyDebounce = setTimeout(() => {
      void get().fetchCandidates();
    }, 300);
  },

  cycleHasWorkHistory: () =>
    set((state) => ({
      filters: {
        ...state.filters,
        hasWorkHistory:
          state.filters.hasWorkHistory === null
            ? true
            : state.filters.hasWorkHistory === true
              ? false
              : null,
      },
    })),

  toggleExcludeArchived: () =>
    set((state) => ({
      filters: { ...state.filters, excludeArchived: !state.filters.excludeArchived },
    })),

  setSort: (sort) =>
    set((state) => ({ filters: { ...state.filters, sort } })),

  toggleFavorite: async (candidateId) => {
    const current = get().candidates.find((c) => c.id === candidateId);
    const next = !(current?.is_favorite ?? false);
    // Optimistic flip so the star reacts instantly.
    set((state) => ({
      candidates: state.candidates.map((c) =>
        c.id === candidateId ? { ...c, is_favorite: next } : c,
      ),
    }));
    try {
      const updated = await apiPatch(candidateId, { is_favorite: next });
      set((state) => ({ candidates: updateCandidate(state.candidates, updated) }));
    } catch {
      set((state) => ({
        candidates: state.candidates.map((c) =>
          c.id === candidateId ? { ...c, is_favorite: !next } : c,
        ),
      }));
    }
  },

  resetFilters: () => {
    set({ filters: { ...DEFAULT_FILTERS }, searchQuery: "" });
    void get().fetchCandidates();
  },

  // A plain click only sets the *active* (previewed) row — it must NOT add
  // to selectedIds. Bulk selection (which drives the bottom action bar) is
  // checkbox-only now, so a single click can never trigger it.
  selectCandidate: (candidateId) =>
    set({
      selectedCandidateId: candidateId,
      selectionAnchorId: candidateId,
      viewMode: "list",
    }),
  deselectCandidate: () =>
    set({
      selectedCandidateId: null,
      selectedIds: [],
      selectionAnchorId: null,
      viewMode: "list",
    }),
  toggleInSelection: (candidateId) =>
    set((state) => {
      const has = state.selectedIds.includes(candidateId);
      const selectedIds = has
        ? state.selectedIds.filter((id) => id !== candidateId)
        : [...state.selectedIds, candidateId];
      const selectedCandidateId = has
        ? selectedIds[selectedIds.length - 1] ?? null
        : candidateId;
      return {
        selectedIds,
        selectedCandidateId,
        selectionAnchorId: has ? state.selectionAnchorId : candidateId,
        viewMode: "list",
      };
    }),
  selectRange: (orderedIds, toId) =>
    set((state) => {
      const anchor = state.selectionAnchorId ?? state.selectedCandidateId ?? toId;
      const a = orderedIds.indexOf(anchor);
      const b = orderedIds.indexOf(toId);
      if (a === -1 || b === -1) {
        return {
          selectedIds: [toId],
          selectedCandidateId: toId,
          selectionAnchorId: toId,
          viewMode: "list",
        };
      }
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      return {
        selectedIds: orderedIds.slice(lo, hi + 1),
        selectedCandidateId: toId,
        selectionAnchorId: anchor,
        viewMode: "list",
      };
    }),
  selectAll: (orderedIds) =>
    set((state) => ({
      selectedIds: orderedIds,
      selectedCandidateId:
        state.selectedCandidateId ?? orderedIds[orderedIds.length - 1] ?? null,
      selectionAnchorId: state.selectionAnchorId ?? orderedIds[0] ?? null,
      viewMode: "list",
    })),
  // Clears only the bulk (checkbox) selection — the active/previewed row is
  // independent and stays put so the preview pane doesn't flicker shut.
  setTableOrder: (ids) => set({ tableOrder: ids }),

  clearSelection: () => set({ selectedIds: [], selectionAnchorId: null }),
  openProfile: (candidateId) =>
    set((state) => ({
      viewMode: "profile",
      selectedCandidateId: candidateId ?? state.selectedCandidateId,
    })),
  closeProfile: () => set({ viewMode: "list" }),
  setSelectedCandidateId: (candidateId) => set({ selectedCandidateId: candidateId }),

  patchCandidate: async (candidateId, data) => {
    const updated = await apiPatch(candidateId, data as Parameters<typeof apiPatch>[1]);
    set((state) => ({ candidates: updateCandidate(state.candidates, updated) }));
  },

  replaceCandidate: (updated) => {
    set((state) => ({ candidates: updateCandidate(state.candidates, updated) }));
  },

  deleteCandidate: async (candidateId) => {
    await apiDeleteCandidate(candidateId);
    set((state) => ({
      candidates: state.candidates.filter((c) => c.id !== candidateId),
      selectedCandidateId: state.selectedCandidateId === candidateId ? null : state.selectedCandidateId,
      selectedIds: state.selectedIds.filter((id) => id !== candidateId),
      selectionAnchorId: state.selectionAnchorId === candidateId ? null : state.selectionAnchorId,
    }));
  },

  restoreCandidate: async (candidateId) => {
    await apiRestoreCandidate(candidateId);
    set((state) => ({
      candidates: state.candidates.filter((c) => c.id !== candidateId),
      selectedCandidateId: state.selectedCandidateId === candidateId ? null : state.selectedCandidateId,
      selectedIds: state.selectedIds.filter((id) => id !== candidateId),
      selectionAnchorId: state.selectionAnchorId === candidateId ? null : state.selectionAnchorId,
    }));
  },

  purgeCandidate: async (candidateId) => {
    await apiPurgeCandidate(candidateId);
    set((state) => ({
      candidates: state.candidates.filter((c) => c.id !== candidateId),
      selectedCandidateId: state.selectedCandidateId === candidateId ? null : state.selectedCandidateId,
      selectedIds: state.selectedIds.filter((id) => id !== candidateId),
      selectionAnchorId: state.selectionAnchorId === candidateId ? null : state.selectionAnchorId,
    }));
  },

  addTag: async (candidateId, tagId) => {
    const updated = await addTagToCandidate(candidateId, tagId);
    set((state) => ({ candidates: updateCandidate(state.candidates, updated) }));
  },

  removeTag: async (candidateId, tagId) => {
    await removeTagFromCandidate(candidateId, tagId);
    set((state) => ({
      candidates: state.candidates.map((c) =>
        c.id === candidateId ? { ...c, tags: c.tags.filter((t) => t.id !== tagId) } : c,
      ),
    }));
  },

  addToCollection: async (candidateId, collectionId) => {
    const updated = await addCandidateToCollection(candidateId, collectionId);
    set((state) => ({ candidates: updateCandidate(state.candidates, updated) }));
  },

  removeFromCollection: async (candidateId, collectionId) => {
    await removeCandidateFromCollection(candidateId, collectionId);
    set((state) => ({
      candidates: state.candidates.map((c) =>
        c.id === candidateId
          ? { ...c, collections: c.collections.filter((col) => col.id !== collectionId) }
          : c,
      ),
    }));
  },

  createTag: async (name, colour) => {
    const tag = await apiCreateTag(name, colour);
    set((state) => ({ allTags: [...state.allTags.filter((t) => t.id !== tag.id), tag].sort((a, b) => a.name.localeCompare(b.name)) }));
    return tag;
  },

  deleteTag: async (tagId) => {
    await apiDeleteTag(tagId);
    set((state) => ({
      allTags: state.allTags.filter((t) => t.id !== tagId),
      candidates: state.candidates.map((c) => ({ ...c, tags: c.tags.filter((t) => t.id !== tagId) })),
    }));
  },

  createCollection: async (name) => {
    const col = await apiCreateCollection(name);
    set((state) => ({ allCollections: [...state.allCollections, col].sort((a, b) => a.name.localeCompare(b.name)) }));
    return col;
  },

  createSmartFolder: async (name) => {
    const col = await apiCreateSmartCollection(name, rulesFromFilters(get().filters));
    set((state) => ({ allCollections: [...state.allCollections, col].sort((a, b) => a.name.localeCompare(b.name)) }));
    return col;
  },

  mergeCandidate: async (sourceId, intoId) => {
    const target = await apiMergeCandidate(sourceId, intoId);
    set((state) => ({
      candidates: state.candidates
        .filter((c) => c.id !== sourceId)
        .map((c) => (c.id === target.id ? target : c)),
      selectedIds: state.selectedIds.filter((id) => id !== sourceId),
      selectedCandidateId:
        state.selectedCandidateId === sourceId ? target.id : state.selectedCandidateId,
    }));
    void get().fetchCandidates();
  },

  deleteCollection: async (collectionId) => {
    await apiDeleteCollection(collectionId);
    set((state) => ({
      allCollections: state.allCollections.filter((c) => c.id !== collectionId),
      candidates: state.candidates.map((c) => ({ ...c, collections: c.collections.filter((col) => col.id !== collectionId) })),
      filters: state.filters.collectionId === collectionId
        ? { ...state.filters, collectionId: null }
        : state.filters,
    }));
  },

  exportCurrent: async () => {
    const { filters, searchQuery } = get();
    try {
      await apiExport(filters, searchQuery);
    } catch (err) {
      set({ error: err instanceof Error ? err.message : "Échec de l'export CSV." });
    }
  },
}));
