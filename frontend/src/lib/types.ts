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

export interface SmartRules {
  skills?: string[];
  status?: string[];
  seniority?: string[];
  role_category?: string[];
  cv_language?: string[];
  location_contains?: string[];
  min_experience?: number;
  max_experience?: number;
  has_email?: boolean | null;
  has_phone?: boolean | null;
  needs_review?: boolean | null;
  favorites_only?: boolean | null;
  skills_match_any?: boolean;
  diploma_levels?: string[];
  company_contains?: string;
  has_work_history?: boolean | null;
  exclude_archived?: boolean;
}

export interface Collection {
  id: string;
  name: string;
  created_at: string;
  kind: "manual" | "smart";
  rules: SmartRules | null;
}

export interface SpotlightFacet {
  value: string;
  count: number;
}

export interface SpotlightCandidate {
  id: string;
  name: string;
  title: string;
  location: string | null;
  role_category: string | null;
  snippet: string;
}

export interface SpotlightResult {
  candidats: SpotlightCandidate[];
  postes: SpotlightFacet[];
  competences: SpotlightFacet[];
  parcours: SpotlightFacet[];
}

export interface FacetCounts {
  total: SpotlightFacet[];
  postes: SpotlightFacet[];
  statuts: SpotlightFacet[];
  seniorites: SpotlightFacet[];
  competences: SpotlightFacet[];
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
  role_category: string | null;
  cv_language: string | null;
  duplicate_of: string | null;
  needs_review: boolean;
  is_favorite: boolean;
  diploma: string | null;
  positioning: string | null;
  profile_summary: string | null;
  key_competencies: string | null;
  skills: Skill[];
  work_history: WorkHistory[];
  tags: Tag[];
  collections: Collection[];
}

export const ROLE_CATEGORIES = [
  "Frontend",
  "Backend",
  "Full-Stack",
  "Mobile",
  "Embedded/IoT",
  "Game Developer",
  "Data Engineer",
  "Data Scientist",
  "ML Engineer",
  "AI Engineer",
  "Data Analyst",
  "BI Engineer",
  "DevOps",
  "SRE",
  "Cloud Engineer",
  "Software Architect",
  "Solutions Architect",
  "Tech Lead",
  "Engineering Manager",
  "QA",
  "Security",
  "Database Administrator",
  "Network Engineer",
  "System Administrator",
  "IT Support",
  "Product Manager",
  "Product Owner",
  "Scrum Master",
  "Project Manager",
  "Business Analyst",
  "UX/UI Designer",
  "Graphic Designer",
  "IT Consultant",
  "ERP/SAP Consultant",
  "CRM Consultant",
  "Technical Writer",
  "Other",
] as const;
export type RoleCategory = (typeof ROLE_CATEGORIES)[number];

export const CV_LANGUAGES = ["fr", "en"] as const;
export type CvLanguage = (typeof CV_LANGUAGES)[number];

export const CV_LANGUAGE_LABELS: Record<CvLanguage, string> = {
  fr: "Français",
  en: "Anglais",
};

export interface CandidateListResponse {
  candidates: Candidate[];
  skills: string[];
  total_candidates?: number;
  filtered_candidates?: number;
}

/** Display experience as rounded integer years; sub-year → "<1". */
export function formatExperience(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n <= 0) return "0";
  if (n < 1) return "<1";
  return String(Math.round(n));
}

export interface ProcessingStatus {
  pending: number;
  totalFiles: number;
  candidateCount?: number;
  ingestedFiles?: number;
  rejectedFiles?: number;
  resumesDir?: string;
  rejectedDir?: string;
  lastError?: string | null;
  lastErrorFile?: string | null;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  database: boolean;
  ollama: boolean;
  ollama_message: string | null;
  embedding_model: boolean;
  provider: "ollama";
}

export interface CandidateFilters {
  minExperience: number;
  maxExperience: number;
  selectedSkills: string[];
  selectedStatuses: string[];
  selectedTagIds: string[];
  collectionId: string | null;
  locationContains: string[];
  selectedSeniorities: string[];
  parsedAfter: string | null;
  parsedBefore: string | null;
  hasEmail: boolean | null;
  hasPhone: boolean | null;
  selectedRoles: string[];
  selectedLanguages: string[];
  duplicatesOnly: boolean | null;
  needsReviewOnly: boolean | null;
  favoritesOnly: boolean | null;
  skillsMatchAny: boolean;
  diplomaLevels: string[];
  companyContains: string;
  hasWorkHistory: boolean | null;
  excludeArchived: boolean;
  sort: SortMode;
}

export const SORT_MODES = ["recent", "exp_desc", "exp_asc", "name"] as const;
export type SortMode = (typeof SORT_MODES)[number];

export const SORT_LABELS: Record<SortMode, string> = {
  recent: "Plus récents",
  exp_desc: "Expérience ↓",
  exp_asc: "Expérience ↑",
  name: "Nom (A→Z)",
};

/** Highest-diploma buckets, matching the synthesized `diploma` field
 * ("Bac + 3", "Bac + 5", "Bac + 5 (double diplôme)", …). */
export const DIPLOMA_LEVELS = [
  "Bac + 2",
  "Bac + 3",
  "Bac + 4",
  "Bac + 5",
  "Bac + 6",
  "Bac + 8",
] as const;

export const SENIORITY_LEVELS = ["Junior", "Mid", "Senior", "Lead"] as const;
export type SeniorityLevel = (typeof SENIORITY_LEVELS)[number];

export interface MatchResult {
  candidate: Candidate;
  score: number;
}

export interface MatchResponse {
  results: MatchResult[];
}

export interface CandidateNote {
  id: string;
  candidate_id: string;
  content: string;
  created_at: string;
}

export interface UserSettings {
  provider: "ollama";
  gmail_connected: boolean;
  gmail_user_email: string | null;
  font_size: "small" | "medium" | "large";
  ollama_model: string | null;
  google_oauth_configured: boolean;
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
}

export const TAG_PALETTE = [
  "#6366f1", "#8b5cf6", "#ec4899", "#f43f5e",
  "#f97316", "#eab308", "#22c55e", "#06b6d4",
  "#3b82f6", "#64748b",
] as const;
