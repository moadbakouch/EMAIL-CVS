import { create } from "zustand";
import { fetchCandidates, fetchSimilarCandidates } from "../lib/api";
import type { Candidate, CandidateFilters } from "../lib/types";

export type ViewMode = "list" | "profile";

interface CandidateState {
  candidates: Candidate[];
  skills: string[];
  filters: CandidateFilters;
  selectedCandidateId: string | null;
  viewMode: ViewMode;
  loading: boolean;
  error: string | null;
  fetchCandidates: () => Promise<void>;
  findSimilar: () => Promise<void>;
  setExperienceRange: (range: [number, number]) => void;
  toggleSkill: (skill: string) => void;
  setSelectedCandidateId: (candidateId: string | null) => void;
  openProfile: (candidateId: string) => void;
  closeProfile: () => void;
}

export const useCandidateStore = create<CandidateState>((set, get) => ({
  candidates: [],
  skills: [],
  filters: {
    minExperience: 0,
    maxExperience: 30,
    selectedSkills: [],
  },
  selectedCandidateId: null,
  viewMode: "list",
  loading: false,
  error: null,
  fetchCandidates: async () => {
    const { filters } = get();
    set({ loading: true, error: null });
    try {
      const payload = await fetchCandidates({
        minExperience: filters.minExperience,
        maxExperience: filters.maxExperience,
        skills: filters.selectedSkills,
      });
      set((state) => ({
        candidates: payload.candidates,
        skills: payload.skills,
        loading: false,
        selectedCandidateId:
          state.selectedCandidateId && payload.candidates.some((item) => item.id === state.selectedCandidateId)
            ? state.selectedCandidateId
            : payload.candidates[0]?.id ?? null,
      }));
    } catch (error) {
      set({
        loading: false,
        error: error instanceof Error ? error.message : "Unable to fetch candidates.",
      });
    }
  },
  findSimilar: async () => {
    const { selectedCandidateId } = get();
    if (!selectedCandidateId) {
      return;
    }
    set({ loading: true, error: null });
    try {
      const candidates = await fetchSimilarCandidates(selectedCandidateId);
      set({
        candidates,
        loading: false,
        selectedCandidateId: candidates[0]?.id ?? selectedCandidateId,
      });
    } catch (error) {
      set({
        loading: false,
        error: error instanceof Error ? error.message : "Unable to fetch similar candidates.",
      });
    }
  },
  setExperienceRange: ([minExperience, maxExperience]) =>
    set((state) => ({
      filters: { ...state.filters, minExperience, maxExperience },
    })),
  toggleSkill: (skill) =>
    set((state) => {
      const exists = state.filters.selectedSkills.includes(skill);
      return {
        filters: {
          ...state.filters,
          selectedSkills: exists
            ? state.filters.selectedSkills.filter((item) => item !== skill)
            : [...state.filters.selectedSkills, skill],
        },
      };
    }),
  setSelectedCandidateId: (candidateId) => set({ selectedCandidateId: candidateId }),
  openProfile: (candidateId) => set({ selectedCandidateId: candidateId, viewMode: "profile" }),
  closeProfile: () => set({ viewMode: "list" }),
}));
