import type { Candidate } from "./types";

export function fullName(c: Pick<Candidate, "first_name" | "last_name" | "email">): string {
  const name = [c.first_name, c.last_name].filter(Boolean).join(" ");
  // Empty (not "Unknown") so missing names sort last and the cell can flag them.
  return name || c.email || "";
}

export function hasDisplayName(
  c: Pick<Candidate, "first_name" | "last_name" | "email">,
): boolean {
  return Boolean(c.first_name || c.last_name || c.email);
}

export function buildSummary(c: Candidate): string {
  const role = c.work_history[0]?.job_title ?? c.seniority_level ?? "Consultant";
  const years =
    c.years_of_experience != null
      ? `${c.years_of_experience} ans d'expérience`
      : "une expérience étendue";
  const company = c.work_history[0]?.company_name
    ? ` chez ${c.work_history[0].company_name}`
    : "";
  const location = c.location ? ` Basé à ${c.location}.` : "";
  const topSkills = c.skills.slice(0, 4).map((s) => s.name);
  const skillLine = topSkills.length ? ` Compétences clés : ${topSkills.join(", ")}.` : "";
  return `${role} avec ${years}, dernièrement${company}.${location}${skillLine}`;
}
