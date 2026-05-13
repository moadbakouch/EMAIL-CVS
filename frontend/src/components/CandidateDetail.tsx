import { Document, Page, pdfjs } from "react-pdf";
import { FileText, GitCompareArrows, Mail, Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { documentUrl } from "../lib/api";
import { useCandidateStore } from "../stores/useCandidateStore";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

const SKILLS_PREVIEW = 10;

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

function formatName(firstName: string | null, lastName: string | null, email: string | null): string {
  const name = [firstName, lastName].filter(Boolean).join(" ");
  return name || email || "Unknown candidate";
}

function formatDate(value: string | null): string {
  if (!value) {
    return "Present";
  }
  return new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" }).format(new Date(value));
}

export function CandidateDetail() {
  const candidates = useCandidateStore((state) => state.candidates);
  const selectedCandidateId = useCandidateStore((state) => state.selectedCandidateId);
  const findSimilar = useCandidateStore((state) => state.findSimilar);
  const candidate = candidates.find((item) => item.id === selectedCandidateId) ?? null;
  const [showAllSkills, setShowAllSkills] = useState(false);
  useEffect(() => { setShowAllSkills(false); }, [selectedCandidateId]);

  if (!candidate) {
    return (
      <aside className="grid min-h-0 place-items-center border-l border-line bg-white text-sm text-zinc-500">
        Select a candidate
      </aside>
    );
  }

  return (
    <aside className="flex min-h-0 flex-col border-l border-line bg-white">
      <div className="flex h-14 items-center justify-between border-b border-line px-4">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold">
            {formatName(candidate.first_name, candidate.last_name, candidate.email)}
          </h2>
          <p className="truncate text-xs text-zinc-500">{candidate.seniority_level ?? "Seniority unknown"}</p>
        </div>
        <button
          type="button"
          onClick={() => void findSimilar()}
          className="grid h-8 w-8 place-items-center border border-line text-zinc-700 hover:bg-zinc-50"
          title="Find similar candidates"
          aria-label="Find similar candidates"
        >
          <GitCompareArrows className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <section className="border-b border-line p-4">
          <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
            <div className="min-w-0">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Experience</div>
              <div className="font-medium">{candidate.years_of_experience ?? "-"} yrs</div>
            </div>
            <div className="min-w-0">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Location</div>
              <div className="truncate font-medium">{candidate.location ?? "-"}</div>
            </div>
          </div>

          <div className="mb-4 space-y-2 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              <Mail className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">{candidate.email ?? "-"}</span>
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <Phone className="h-4 w-4 shrink-0 text-zinc-400" />
              <span className="truncate">{candidate.phone ?? "-"}</span>
            </div>
          </div>

          <div className="mb-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Skills</div>
            {candidate.skills.length > 0 ? (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {(showAllSkills ? candidate.skills : candidate.skills.slice(0, SKILLS_PREVIEW)).map((skill) => (
                    <span key={skill.id} className="border border-brand-100 bg-brand-50 px-2 py-1 text-xs font-medium text-brand-700">
                      {skill.name}
                    </span>
                  ))}
                </div>
                {candidate.skills.length > SKILLS_PREVIEW && (
                  <button
                    type="button"
                    onClick={() => setShowAllSkills((v) => !v)}
                    className="mt-2 text-xs text-zinc-500 hover:text-zinc-700"
                  >
                    {showAllSkills
                      ? "Show less"
                      : `+${candidate.skills.length - SKILLS_PREVIEW} more`}
                  </button>
                )}
              </>
            ) : (
              <span className="text-sm text-zinc-500">No skills parsed</span>
            )}
          </div>

          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Work History</div>
            <div className="space-y-3">
              {candidate.work_history.length > 0 ? (
                candidate.work_history.map((item) => (
                  <div key={item.id} className="border-l-2 border-brand-100 pl-3">
                    <div className="text-sm font-medium">{item.job_title ?? "Untitled role"}</div>
                    <div className="truncate text-sm text-zinc-600">{item.company_name ?? "Unknown company"}</div>
                    <div className="text-xs text-zinc-500">
                      {formatDate(item.start_date)} - {formatDate(item.end_date)}
                    </div>
                  </div>
                ))
              ) : (
                <span className="text-sm text-zinc-500">No work history parsed</span>
              )}
            </div>
          </div>
        </section>

        <section className="p-4">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <FileText className="h-4 w-4" />
            Document
          </div>
          <div className="max-h-[52vh] overflow-auto border border-line bg-zinc-100">
            <Document
              file={documentUrl(candidate.document_path)}
              loading={<div className="p-4 text-sm text-zinc-500">Loading PDF</div>}
              error={<div className="p-4 text-sm text-signal-red">PDF unavailable</div>}
            >
              <Page pageNumber={1} width={360} />
            </Document>
          </div>
        </section>
      </div>
    </aside>
  );
}
