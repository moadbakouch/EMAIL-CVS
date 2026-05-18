import { useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import {
  ArrowLeft,
  Briefcase,
  GitCompareArrows,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { documentUrl, synthesizeCandidate } from "../lib/api";
import { useCandidateStore } from "../stores/useCandidateStore";
import { formatExperience, type Candidate } from "../lib/types";
import { fullName, hasDisplayName } from "../lib/utils";
import { Missing } from "./Missing";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

type Tab = "overview" | "history";

function formatDate(value: string | null): string {
  if (!value) return "Présent";
  return new Intl.DateTimeFormat("fr-FR", { month: "short", year: "numeric" }).format(new Date(value));
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function ConsultantProfile() {
  const candidates = useCandidateStore((s) => s.candidates);
  const selectedCandidateId = useCandidateStore((s) => s.selectedCandidateId);
  const findSimilar = useCandidateStore((s) => s.findSimilar);
  const closeProfile = useCandidateStore((s) => s.closeProfile);

  const candidate = candidates.find((c) => c.id === selectedCandidateId) ?? null;
  const [tab, setTab] = useState<Tab>("overview");
  const [highlightTerm, setHighlightTerm] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const pdfContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHighlightTerm(null);
    setTab("overview");
    if (pdfContainerRef.current) pdfContainerRef.current.scrollTop = 0;
  }, [selectedCandidateId]);

  // Scroll to the first highlighted mark as soon as react-pdf inserts it into the DOM
  useEffect(() => {
    if (!highlightTerm || !pdfContainerRef.current) return;
    const container = pdfContainerRef.current;

    function tryScroll() {
      const mark = container.querySelector<HTMLElement>("mark[data-cv-hit]");
      if (mark) { mark.scrollIntoView({ behavior: "smooth", block: "center" }); return true; }
      return false;
    }

    if (tryScroll()) return;

    const observer = new MutationObserver(() => { if (tryScroll()) observer.disconnect(); });
    observer.observe(container, { childList: true, subtree: true });
    const timeout = window.setTimeout(() => observer.disconnect(), 5000);
    return () => { observer.disconnect(); window.clearTimeout(timeout); };
  }, [highlightTerm]);

  const textRenderer = useMemo(() => {
    if (!highlightTerm) return undefined;
    const pattern = new RegExp(`(${escapeRegex(highlightTerm)})`, "gi");
    return ({ str }: { str: string }) =>
      str.replace(pattern, '<mark data-cv-hit class="cv-highlight">$1</mark>');
  }, [highlightTerm]);

  if (!candidate) {
    return (
      <div className="grid h-full place-items-center bg-white text-sm text-zinc-500">
        <div className="flex flex-col items-center gap-3">
          <span>Aucun candidat sélectionné.</span>
          <button
            type="button"
            onClick={closeProfile}
            className="border border-line px-3 py-1.5 text-sm hover:bg-zinc-50"
          >
            Retour à la liste
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-line/60 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={closeProfile}
            className="grid h-8 w-8 place-items-center rounded-xl border border-line/60 text-zinc-700 hover:bg-black/5 transition-colors"
            aria-label="Retour à la liste"
            title="Retour à la liste"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold">{hasDisplayName(candidate) ? fullName(candidate) : <Missing />}</h1>
            <p className="truncate text-xs text-zinc-500">
              {candidate.work_history[0]?.job_title ?? candidate.seniority_level ?? <Missing />}
              {candidate.years_of_experience != null ? ` · ${formatExperience(candidate.years_of_experience)} yrs` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await findSimilar();
              closeProfile();
            }}
            className="flex h-8 items-center gap-2 rounded-xl border border-line/60 px-3 text-sm text-zinc-700 hover:bg-black/5 transition-colors"
            title="Trouver des profils similaires"
          >
            <GitCompareArrows className="h-4 w-4" />
            Profils similaires
          </button>
        </div>
      </header>

      {/* Tabs */}
      <nav className="flex shrink-0 items-center gap-1 border-b border-line/60 bg-white/30 px-4">
        {[
          { id: "overview" as const, label: "Aperçu" },
          { id: "history" as const, label: "Parcours" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`relative h-10 px-4 text-sm font-medium transition-colors ${
              tab === t.id ? "text-brand-700" : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            {t.label}
            {tab === t.id && <span className="absolute inset-x-3 -bottom-px h-0.5 bg-brand-700" />}
          </button>
        ))}
      </nav>

      {/* Split view */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(360px,1fr)_minmax(480px,1.4fr)] overflow-hidden max-xl:grid-cols-1 max-xl:grid-rows-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Left: intelligence */}
        <section className="min-h-0 overflow-y-auto border-r border-line">
          {tab === "overview" ? (
            <OverviewPane
              candidate={candidate}
              highlightTerm={highlightTerm}
              onHighlight={setHighlightTerm}
            />
          ) : (
            <HistoryPane candidate={candidate} />
          )}
        </section>

        {/* Right: PDF */}
        <section className="flex min-h-0 flex-col bg-black/[0.025]">
          {highlightTerm && (
            <div className="flex shrink-0 items-center justify-between border-b border-line bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
              <span>
                Mise en évidence de <span className="font-mono font-semibold">{highlightTerm}</span> dans le CV
              </span>
              <button
                type="button"
                onClick={() => setHighlightTerm(null)}
                className="grid h-5 w-5 place-items-center text-amber-700 hover:text-amber-900"
                aria-label="Effacer la mise en évidence"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div ref={pdfContainerRef} className="min-h-0 flex-1 overflow-auto p-4">
            <Document
              file={documentUrl(candidate.document_path)}
              onLoadSuccess={({ numPages: n }) => setNumPages(n)}
              loading={<div className="p-4 text-sm text-zinc-500">Chargement du PDF…</div>}
              error={<div className="p-4 text-sm text-signal-red">PDF indisponible</div>}
              className="space-y-3"
            >
              {Array.from({ length: numPages }, (_, i) => (
                <div key={i + 1} className="border border-line bg-white shadow-sm">
                  <Page
                    pageNumber={i + 1}
                    width={580}
                    customTextRenderer={textRenderer}
                    renderAnnotationLayer={false}
                  />
                </div>
              ))}
            </Document>
          </div>
        </section>
      </div>
    </div>
  );
}

function AIField({
  candidate,
  field,
  label,
  rows,
  placeholder,
}: {
  candidate: Candidate;
  field: "diploma" | "positioning" | "profile_summary" | "key_competencies";
  label: string;
  rows: number;
  placeholder: string;
}) {
  const patchCandidate = useCandidateStore((s) => s.patchCandidate);
  const replaceCandidate = useCandidateStore((s) => s.replaceCandidate);
  const [value, setValue] = useState(candidate[field] ?? "");
  const [busy, setBusy] = useState(false);

  // Re-sync when the candidate or its server value changes (e.g. after a
  // regenerate or switching candidates).
  useEffect(() => {
    setValue(candidate[field] ?? "");
  }, [candidate.id, candidate[field], field]);

  const save = () => {
    const next = value.trim() || null;
    if (next !== (candidate[field] ?? null)) {
      void patchCandidate(candidate.id, { [field]: next } as Partial<Candidate>);
    }
  };

  const regenerate = async () => {
    setBusy(true);
    try {
      const updated = await synthesizeCandidate(candidate.id, field);
      replaceCandidate(updated);
      setValue(updated[field] ?? "");
    } catch {
      // Surfaced by the global error handling; keep the current text.
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border border-brand-100 bg-brand-50/40 p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-brand-700">
          <Sparkles className="h-3.5 w-3.5" />
          {label}
        </div>
        <button
          type="button"
          onClick={() => void regenerate()}
          disabled={busy}
          title="Régénérer ce champ avec l'IA"
          className="flex items-center gap-1.5 rounded-lg border border-brand-200 px-2 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50 transition-colors"
        >
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Wand2 className="h-3 w-3" />
          )}
          {busy ? "Génération…" : "Régénérer (IA)"}
        </button>
      </div>
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        rows={rows}
        placeholder={placeholder}
        className="selectable w-full resize-y rounded-lg border border-line/60 bg-white/80 px-3 py-2 text-sm leading-relaxed text-zinc-800 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
      />
    </div>
  );
}

function OverviewPane({
  candidate,
  highlightTerm,
  onHighlight,
}: {
  candidate: Candidate;
  highlightTerm: string | null;
  onHighlight: (term: string | null) => void;
}) {
  return (
    <div className="space-y-6 p-6">
      {/* AI export fields (KL-teams template) — editable, per-field regen */}
      <div className="space-y-3">
        <AIField
          candidate={candidate}
          field="profile_summary"
          label="Description détaillée du profil"
          rows={5}
          placeholder="Synthèse IA du profil — générée à l'ingestion, modifiable ici."
        />
        <AIField
          candidate={candidate}
          field="positioning"
          label="Recommandation KL-teams (positionnement)"
          rows={3}
          placeholder="Positionnement principal : …&#10;Positionnement secondaire : …"
        />
        <div className="grid grid-cols-1 gap-3">
          <AIField
            candidate={candidate}
            field="diploma"
            label="Diplôme"
            rows={1}
            placeholder="Ex : Bac + 5 (double diplôme)"
          />
        </div>
        <AIField
          candidate={candidate}
          field="key_competencies"
          label="Compétences clés"
          rows={6}
          placeholder="Domaine : élément, élément&#10;Domaine : élément, élément"
        />
      </div>

      {/* Contact strip */}
      <div className="grid grid-cols-2 gap-3 text-sm">
        <ContactRow icon={<Mail className="h-3.5 w-3.5" />} value={candidate.email} />
        <ContactRow icon={<Phone className="h-3.5 w-3.5" />} value={candidate.phone} />
        <ContactRow icon={<MapPin className="h-3.5 w-3.5" />} value={candidate.location} />
        <ContactRow
          icon={<Briefcase className="h-3.5 w-3.5" />}
          value={candidate.years_of_experience != null ? `${formatExperience(candidate.years_of_experience)} yrs experience` : null}
        />
      </div>

      {/* Skills */}
      <div>
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Compétences</h3>
          <span className="text-[11px] text-zinc-400">Cliquer pour localiser dans le CV</span>
        </div>
        {candidate.skills.length === 0 ? (
          <p className="text-sm text-zinc-500">Aucune compétence extraite.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {candidate.skills.map((s) => {
              const active = highlightTerm?.toLowerCase() === s.name.toLowerCase();
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onHighlight(active ? null : s.name)}
                  className={`border px-2 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-amber-400 bg-amber-100 text-amber-900"
                      : "border-brand-100 bg-brand-50 text-brand-700 hover:border-brand-200 hover:bg-brand-100"
                  }`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Current role */}
      {candidate.work_history[0] && (
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Poste actuel</h3>
          <div className="border-l-2 border-brand-200 pl-3">
            <div className="text-sm font-medium">{candidate.work_history[0].job_title ?? "Poste non renseigné"}</div>
            <div className="text-sm text-zinc-600">{candidate.work_history[0].company_name ?? "Entreprise inconnue"}</div>
            <div className="text-xs text-zinc-500">
              {formatDate(candidate.work_history[0].start_date)} – {formatDate(candidate.work_history[0].end_date)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function HistoryPane({ candidate }: { candidate: Candidate }) {
  if (candidate.work_history.length === 0) {
    return <div className="p-6 text-sm text-zinc-500">Aucun historique professionnel extrait.</div>;
  }
  return (
    <div className="p-6">
      <h3 className="mb-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">
        Parcours · {candidate.work_history.length} poste{candidate.work_history.length === 1 ? "" : "s"}
      </h3>
      <ol className="relative space-y-5 border-l-2 border-line pl-5">
        {candidate.work_history.map((item) => (
          <li key={item.id} className="relative">
            <span className="absolute -left-[26px] top-1.5 grid h-3 w-3 place-items-center rounded-full border-2 border-brand-200 bg-white">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-600" />
            </span>
            <div className="text-sm font-medium">{item.job_title ?? "Poste non renseigné"}</div>
            <div className="text-sm text-zinc-600">{item.company_name ?? "Entreprise inconnue"}</div>
            <div className="text-xs text-zinc-500">
              {formatDate(item.start_date)} – {formatDate(item.end_date)}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function ContactRow({ icon, value }: { icon: React.ReactNode; value: string | null }) {
  return (
    <div className="flex min-w-0 items-center gap-2 text-zinc-700">
      <span className="text-zinc-400">{icon}</span>
      <span className="truncate">{value ? value : <Missing />}</span>
    </div>
  );
}
