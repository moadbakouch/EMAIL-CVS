import axios from "axios";
import type { Candidate, CandidateListResponse, HealthResponse, UserSettings } from "./types";

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";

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
}): Promise<CandidateListResponse> {
  const response = await api.get<CandidateListResponse>("/api/candidates", {
    params: {
      min_experience: params.minExperience,
      max_experience: params.maxExperience,
      skills: params.skills,
    },
    paramsSerializer: {
      indexes: null,
    },
  });
  return response.data;
}

export async function fetchSimilarCandidates(candidateId: string): Promise<Candidate[]> {
  const response = await api.get<Candidate[]>(`/api/candidates/${candidateId}/similar`);
  return response.data;
}

export async function triggerIndexing(): Promise<{ queued: number }> {
  const response = await api.post<{ queued: number }>("/api/index");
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

export async function fetchStatus(): Promise<{ pending: number; totalFiles: number }> {
  const response = await api.get<{ pending: number; total_files: number }>("/api/status");
  return { pending: response.data.pending, totalFiles: response.data.total_files };
}

export function documentUrl(documentPath: string): string {
  const filename = documentPath.split("/").pop() ?? documentPath;
  return `${API_BASE_URL}/api/documents/${encodeURIComponent(filename)}`;
}

export async function fetchSettings(): Promise<UserSettings> {
  const response = await api.get<UserSettings>("/api/settings");
  return response.data;
}

export async function saveSettings(geminiApiKey: string | null): Promise<UserSettings> {
  const response = await api.post<UserSettings>("/api/settings", {
    gemini_api_key: geminiApiKey,
  });
  return response.data;
}

export async function startGmailAuth(): Promise<{ auth_url: string }> {
  const response = await api.post<{ auth_url: string }>("/api/auth/google/start");
  return response.data;
}

export async function disconnectGmail(): Promise<void> {
  await api.delete("/api/auth/google");
}
