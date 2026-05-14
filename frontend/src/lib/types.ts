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
  skills: Skill[];
  work_history: WorkHistory[];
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
}

export interface UserSettings {
  gemini_api_key: string | null; // masked value from server
  provider: "gemini" | "ollama";
  gmail_connected: boolean;
  gmail_user_email: string | null;
}
