export interface Skill {
  id: string;
  name: string;
}

export interface WorkHistory {
  id: string;
  company_name: string | null;
  job_title: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface Tag {
  id: string;
  name: string;
  colour: string;
}

export interface Collection {
  id: string;
  name: string;
  created_at: string;
}

export interface Candidate {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  years_of_experience: number | null;
  seniority_level: string | null;
  document_path: string;
  parsed_at: string;
  status: string;
  skills: Skill[];
  work_history: WorkHistory[];
  tags: Tag[];
  collections: Collection[];
}

export interface CandidateListResponse {
  candidates: Candidate[];
  skills: string[];
}

export interface HealthResponse {
  status: "ok" | "degraded";
  database: boolean;
  ollama: boolean;
  ollama_message: string | null;
  embedding_model: boolean;
}

export interface CandidateFilters {
  minExperience: number;
  maxExperience: number;
  selectedSkills: string[];
  selectedStatuses: string[];
  selectedTagIds: string[];
  collectionId: string | null;
}

export interface CandidateNote {
  id: string;
  candidate_id: string;
  content: string;
  created_at: string;
}

export interface UserSettings {
  gemini_api_key: string | null;
  provider: "gemini" | "ollama";
  gmail_connected: boolean;
  gmail_user_email: string | null;
  font_size: "small" | "medium" | "large";
}

export const STATUS_CONFIG: Record<string, { bg: string; text: string; dot: string; label: string }> = {
  new:         { bg: "bg-zinc-100",  text: "text-zinc-600",   dot: "bg-zinc-400",   label: "Nouveau" },
  reviewed:    { bg: "bg-blue-50",   text: "text-blue-700",   dot: "bg-blue-500",   label: "Examiné" },
  shortlisted: { bg: "bg-green-50",  text: "text-green-700",  dot: "bg-green-500",  label: "Présélectionné" },
  presented:   { bg: "bg-purple-50", text: "text-purple-700", dot: "bg-purple-500", label: "Présenté" },
  archived:    { bg: "bg-red-50",    text: "text-red-600",    dot: "bg-red-400",    label: "Archivé" },
};

export const ALL_STATUSES = ["new", "reviewed", "shortlisted", "presented", "archived"] as const;

export interface SetupStatus {
  needs_setup: boolean;
  ollama_ready: boolean;
  models: string[];
  gemini_configured: boolean;
}

export const TAG_PALETTE = [
  "#6366f1", "#8b5cf6", "#ec4899", "#f43f5e",
  "#f97316", "#eab308", "#22c55e", "#06b6d4",
  "#3b82f6", "#64748b",
] as const;
