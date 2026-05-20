import axios from "axios";
import type { Candidate, CandidateFilters, CandidateListResponse, CandidateNote, Collection, FacetCounts, HealthResponse, MatchResponse, ProcessingStatus, SetupStatus, SmartRules, SpotlightResult, Tag, UserSettings } from "./types";

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8771";

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
});

export async function fetchHealth(): Promise<HealthResponse> {
  const response = await api.get<HealthResponse>("/api/health");
  return response.data;
}

export async function fetchCandidates(params: {
  minExperience?: number;
  maxExperience?: number;
  skills?: string[];
  status?: string[];
  tagIds?: string[];
  collectionId?: string | null;
  q?: string;
  locationContains?: string[];
  seniority?: string[];
  parsedAfter?: string | null;
  parsedBefore?: string | null;
  hasEmail?: boolean | null;
  hasPhone?: boolean | null;
  roleCategory?: string[];
  cvLanguage?: string[];
  duplicatesOnly?: boolean | null;
  needsReviewOnly?: boolean | null;
  favoritesOnly?: boolean | null;
  skillsMatchAny?: boolean;
  diplomaLevels?: string[];
  companyContains?: string;
  hasWorkHistory?: boolean | null;
  excludeArchived?: boolean;
  sort?: string;
  deletedOnly?: boolean;
}): Promise<CandidateListResponse> {
  const response = await api.get<CandidateListResponse>("/api/candidates", {
    params: {
      min_experience: params.minExperience,
      max_experience: params.maxExperience,
      skills: params.skills,
      status: params.status,
      tag_ids: params.tagIds,
      collection_id: params.collectionId ?? undefined,
      q: params.q,
      location_contains: params.locationContains,
      seniority: params.seniority,
      parsed_after: params.parsedAfter ?? undefined,
      parsed_before: params.parsedBefore ?? undefined,
      has_email: params.hasEmail ?? undefined,
      has_phone: params.hasPhone ?? undefined,
      role_category: params.roleCategory,
      cv_language: params.cvLanguage,
      duplicates_only: params.duplicatesOnly ?? undefined,
      needs_review: params.needsReviewOnly ?? undefined,
      favorites_only: params.favoritesOnly ?? undefined,
      skills_match_any: params.skillsMatchAny ? true : undefined,
      diploma_levels: params.diplomaLevels,
      company_contains: params.companyContains?.trim() || undefined,
      has_work_history: params.hasWorkHistory ?? undefined,
      exclude_archived: params.excludeArchived ? true : undefined,
      sort: params.sort && params.sort !== "recent" ? params.sort : undefined,
      deleted_only: params.deletedOnly ? true : undefined,
    },
    paramsSerializer: { indexes: null },
  });
  return response.data;
}

export async function matchJD(
  jd: string,
  topK: number = 25,
  filters?: Partial<{
    min_experience: number;
    max_experience: number;
    skills: string[];
    status: string[];
    tag_ids: string[];
    collection_id: string | null;
    location_contains: string[];
    seniority: string[];
    parsed_after: string;
    parsed_before: string;
    has_email: boolean;
    has_phone: boolean;
  }>,
): Promise<MatchResponse> {
  const response = await api.post<MatchResponse>("/api/match", {
    jd,
    top_k: topK,
    filters: filters ?? null,
  });
  return response.data;
}

export async function fetchSimilarCandidates(candidateId: string): Promise<Candidate[]> {
  const response = await api.get<Candidate[]>(`/api/candidates/${candidateId}/similar`);
  return response.data;
}

export async function patchCandidate(
  candidateId: string,
  data: Partial<Pick<Candidate, "first_name" | "last_name" | "location" | "years_of_experience" | "seniority_level" | "status" | "needs_review" | "is_favorite">>,
): Promise<Candidate> {
  const response = await api.patch<Candidate>(`/api/candidates/${candidateId}`, data);
  return response.data;
}

export async function deleteCandidate(candidateId: string): Promise<void> {
  // Soft delete — backend moves it to "recently deleted".
  await api.delete(`/api/candidates/${candidateId}`);
}

export async function restoreCandidate(candidateId: string): Promise<void> {
  await api.post(`/api/candidates/${candidateId}/restore`);
}

export async function purgeCandidate(candidateId: string): Promise<void> {
  await api.delete(`/api/candidates/${candidateId}/purge`);
}

export async function addTagToCandidate(candidateId: string, tagId: string): Promise<Candidate> {
  const response = await api.post<Candidate>(`/api/candidates/${candidateId}/tags/${tagId}`);
  return response.data;
}

export async function removeTagFromCandidate(candidateId: string, tagId: string): Promise<void> {
  await api.delete(`/api/candidates/${candidateId}/tags/${tagId}`);
}

export async function addCandidateToCollection(candidateId: string, collectionId: string): Promise<Candidate> {
  const response = await api.post<Candidate>(`/api/candidates/${candidateId}/collections/${collectionId}`);
  return response.data;
}

export async function removeCandidateFromCollection(candidateId: string, collectionId: string): Promise<void> {
  await api.delete(`/api/candidates/${candidateId}/collections/${collectionId}`);
}

export async function triggerIndexing(): Promise<{ queued: number }> {
  const response = await api.post<{ queued: number }>("/api/index");
  return response.data;
}

export async function restartWorkers(): Promise<{ ok: boolean; requeued: number; workers_restarted: number }> {
  const response = await api.post<{ ok: boolean; requeued: number; workers_restarted: number }>("/api/restart-workers");
  return response.data;
}

export interface UploadResult {
  saved: string[];
  skipped: string[];
  count: number;
}

export async function uploadCvs(files: File[]): Promise<UploadResult> {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const response = await api.post<UploadResult>("/api/upload", form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 120_000,
  });
  return response.data;
}

export async function fetchStatus(): Promise<ProcessingStatus> {
  const response = await api.get<{
    pending: number;
    total_files: number;
    candidate_count?: number;
    ingested_files?: number;
    rejected_files?: number;
    resumes_dir?: string;
    rejected_dir?: string;
    last_error?: string | null;
    last_error_file?: string | null;
  }>("/api/status");
  return {
    pending: response.data.pending,
    totalFiles: response.data.total_files,
    candidateCount: response.data.candidate_count,
    ingestedFiles: response.data.ingested_files,
    rejectedFiles: response.data.rejected_files,
    resumesDir: response.data.resumes_dir,
    rejectedDir: response.data.rejected_dir,
    lastError: response.data.last_error,
    lastErrorFile: response.data.last_error_file,
  };
}

export function documentUrl(documentPath: string): string {
  const filename = documentPath.split("/").pop() ?? documentPath;
  return `${API_BASE_URL}/api/documents/${encodeURIComponent(filename)}`;
}

export async function exportCandidates(filters: CandidateFilters, searchQuery?: string): Promise<void> {
  const response = await api.get("/api/candidates/export", {
    params: {
      min_experience: filters.minExperience > 0 ? filters.minExperience : undefined,
      max_experience: filters.maxExperience < 30 ? filters.maxExperience : undefined,
      skills: filters.selectedSkills,
      status: filters.selectedStatuses,
      tag_ids: filters.selectedTagIds,
      collection_id: filters.collectionId ?? undefined,
      q: searchQuery?.trim() || undefined,
      location_contains: filters.locationContains,
      seniority: filters.selectedSeniorities,
      parsed_after: filters.parsedAfter ?? undefined,
      parsed_before: filters.parsedBefore ?? undefined,
      has_email: filters.hasEmail ?? undefined,
      has_phone: filters.hasPhone ?? undefined,
      role_category: filters.selectedRoles,
      cv_language: filters.selectedLanguages,
      duplicates_only: filters.duplicatesOnly ?? undefined,
      needs_review: filters.needsReviewOnly ?? undefined,
      favorites_only: filters.favoritesOnly ?? undefined,
      skills_match_any: filters.skillsMatchAny ? true : undefined,
      diploma_levels: filters.diplomaLevels,
      company_contains: filters.companyContains?.trim() || undefined,
      has_work_history: filters.hasWorkHistory ?? undefined,
      exclude_archived: filters.excludeArchived ? true : undefined,
      sort: filters.sort && filters.sort !== "recent" ? filters.sort : undefined,
    },
    paramsSerializer: { indexes: null },
    responseType: "blob",
  });
  const url = URL.createObjectURL(new Blob([response.data as BlobPart], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "candidates.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export async function synthesizeCandidate(
  candidateId: string,
  field?: "diploma" | "positioning" | "profile_summary" | "key_competencies",
): Promise<Candidate> {
  const response = await api.post<Candidate>(
    `/api/candidates/${candidateId}/synthesize`,
    null,
    { params: field ? { field } : undefined },
  );
  return response.data;
}

export async function synthesizeMissing(): Promise<{ queued: number }> {
  const response = await api.post<{ queued: number }>("/api/candidates/synthesize-missing");
  return response.data;
}

interface ExportResult {
  filename: string;
  xlsx_b64: string;
  csv_text: string;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function browserDownload(name: string, data: BlobPart, mime: string): void {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Build + save the KL-teams selection export (.xlsx + .csv) for the given
 * candidate ids in order. In the Tauri app a native dialog picks the .xlsx
 * destination and the .csv is written alongside it; in a browser both files
 * download. Returns the saved base filename, or null if the user cancelled.
 */
export async function exportSelection(ids: string[], title: string): Promise<string | null> {
  const { data } = await api.post<ExportResult>("/api/candidates/export", { ids, title });
  const xlsxBytes = base64ToBytes(data.xlsx_b64);
  // UTF-8 BOM so French Excel opens accented multi-line cells correctly.
  const csvText = "﻿" + data.csv_text;

  if (window.__TAURI__) {
    const { save } = await import("@tauri-apps/api/dialog");
    const target = await save({
      defaultPath: `${data.filename}.xlsx`,
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
    });
    if (!target) return null;
    const xlsxPath = target.endsWith(".xlsx") ? target : `${target}.xlsx`;
    const csvPath = xlsxPath.replace(/\.xlsx$/i, ".csv");
    const { writeBinaryFile, writeTextFile } = await import("@tauri-apps/api/fs");
    await writeBinaryFile(xlsxPath, xlsxBytes);
    await writeTextFile(csvPath, csvText);
    return data.filename;
  }

  browserDownload(
    `${data.filename}.xlsx`,
    xlsxBytes.buffer as ArrayBuffer,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  browserDownload(`${data.filename}.csv`, csvText, "text/csv;charset=utf-8");
  return data.filename;
}

// Tags
export async function fetchTags(): Promise<Tag[]> {
  const response = await api.get<Tag[]>("/api/tags");
  return response.data;
}

export async function createTag(name: string, colour: string): Promise<Tag> {
  const response = await api.post<Tag>("/api/tags", { name, colour });
  return response.data;
}

export async function deleteTag(tagId: string): Promise<void> {
  await api.delete(`/api/tags/${tagId}`);
}

// Collections
export async function fetchCollections(): Promise<Collection[]> {
  const response = await api.get<Collection[]>("/api/collections");
  return response.data;
}

export async function createCollection(name: string): Promise<Collection> {
  const response = await api.post<Collection>("/api/collections", { name });
  return response.data;
}

export async function createSmartCollection(name: string, rules: SmartRules): Promise<Collection> {
  const response = await api.post<Collection>("/api/collections", {
    name,
    kind: "smart",
    rules,
  });
  return response.data;
}

export async function updateSmartCollectionRules(
  collectionId: string,
  name: string,
  rules: SmartRules,
): Promise<Collection> {
  const response = await api.patch<Collection>(`/api/collections/${collectionId}`, {
    name,
    rules,
  });
  return response.data;
}

export async function deleteCollection(collectionId: string): Promise<void> {
  await api.delete(`/api/collections/${collectionId}`);
}

// Spotlight search + facets + merge
export async function spotlightSearch(q: string, limit = 20): Promise<SpotlightResult> {
  const response = await api.get<SpotlightResult>("/api/candidates/search", {
    params: { q, limit },
  });
  return response.data;
}

export async function fetchFacets(filters: CandidateFilters, searchQuery?: string): Promise<FacetCounts> {
  const response = await api.get<FacetCounts>("/api/candidates/facets", {
    params: {
      min_experience: filters.minExperience > 0 ? filters.minExperience : undefined,
      max_experience: filters.maxExperience < 30 ? filters.maxExperience : undefined,
      skills: filters.selectedSkills,
      status: filters.selectedStatuses,
      tag_ids: filters.selectedTagIds,
      collection_id: filters.collectionId ?? undefined,
      q: searchQuery?.trim() || undefined,
      location_contains: filters.locationContains,
      seniority: filters.selectedSeniorities,
      role_category: filters.selectedRoles,
      cv_language: filters.selectedLanguages,
      has_email: filters.hasEmail ?? undefined,
      has_phone: filters.hasPhone ?? undefined,
      needs_review: filters.needsReviewOnly ?? undefined,
      favorites_only: filters.favoritesOnly ?? undefined,
      skills_match_any: filters.skillsMatchAny ? true : undefined,
      diploma_levels: filters.diplomaLevels,
      company_contains: filters.companyContains?.trim() || undefined,
      has_work_history: filters.hasWorkHistory ?? undefined,
      exclude_archived: filters.excludeArchived ? true : undefined,
    },
    paramsSerializer: { indexes: null },
  });
  return response.data;
}

export async function mergeCandidate(sourceId: string, intoId: string): Promise<Candidate> {
  const response = await api.post<Candidate>(
    `/api/candidates/${sourceId}/merge`,
    null,
    { params: { into: intoId } },
  );
  return response.data;
}

// Settings / Auth
export async function fetchSettings(): Promise<UserSettings> {
  const response = await api.get<UserSettings>("/api/settings");
  return response.data;
}

export async function saveSettings(fontSize?: string): Promise<UserSettings> {
  const response = await api.post<UserSettings>("/api/settings", {
    font_size: fontSize,
  });
  return response.data;
}

export async function saveOllamaModel(model: string): Promise<UserSettings> {
  const response = await api.post<UserSettings>("/api/settings", { ollama_model: model });
  return response.data;
}

// Notes
export async function fetchNotes(candidateId: string): Promise<CandidateNote[]> {
  const response = await api.get<CandidateNote[]>(`/api/candidates/${candidateId}/notes`);
  return response.data;
}

export async function createNote(candidateId: string, content: string): Promise<CandidateNote> {
  const response = await api.post<CandidateNote>(`/api/candidates/${candidateId}/notes`, { content });
  return response.data;
}

export async function deleteNote(candidateId: string, noteId: string): Promise<void> {
  await api.delete(`/api/candidates/${candidateId}/notes/${noteId}`);
}

export async function startGmailAuth(): Promise<{ auth_url: string }> {
  const response = await api.post<{ auth_url: string }>("/api/auth/google/start");
  return response.data;
}

export async function disconnectGmail(): Promise<void> {
  await api.delete("/api/auth/google");
}

export async function saveGoogleOAuth(clientId: string, clientSecret: string): Promise<UserSettings> {
  const response = await api.post<UserSettings>("/api/settings/google-oauth", {
    client_id: clientId,
    client_secret: clientSecret,
  });
  return response.data;
}

export async function clearGoogleOAuth(): Promise<UserSettings> {
  const response = await api.delete<UserSettings>("/api/settings/google-oauth");
  return response.data;
}

// Setup
export async function fetchSetupStatus(): Promise<SetupStatus> {
  const response = await api.get<SetupStatus>("/api/setup/status");
  return response.data;
}

export async function startOllama(): Promise<{ ok: boolean; ollama_url: string; already_running?: boolean }> {
  const response = await api.post<{ ok: boolean; ollama_url: string; already_running?: boolean }>(
    "/api/setup/start-ollama",
  );
  return response.data;
}

export function downloadOllamaStream(
  onProgress: (data: { progress?: number; done?: boolean; error?: string }) => void,
): () => void {
  const ctrl = new AbortController();
  fetch(`${API_BASE_URL}/api/setup/download-ollama`, {
    method: "POST",
    signal: ctrl.signal,
  }).then(async (res) => {
    const reader = res.body?.getReader();
    const decoder = new TextDecoder();
    if (!reader) return;
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("data: ")) {
          try { onProgress(JSON.parse(line.slice(6))); } catch { /* skip */ }
        }
      }
    }
  }).catch(() => { /* aborted or network error */ });
  return () => ctrl.abort();
}

export function pullModelStream(
  model: string,
  onProgress: (data: { status?: string; completed?: number; total?: number; error?: string; done?: boolean }) => void,
): () => void {
  const ctrl = new AbortController();
  fetch(`${API_BASE_URL}/api/setup/pull-model`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
    signal: ctrl.signal,
  }).then(async (res) => {
    const reader = res.body?.getReader();
    const decoder = new TextDecoder();
    if (!reader) return;
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("data: ")) {
          try { onProgress(JSON.parse(line.slice(6))); } catch { /* skip */ }
        }
      }
    }
  }).catch(() => { /* aborted or network error */ });
  return () => ctrl.abort();
}
