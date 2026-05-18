import * as Popover from "@radix-ui/react-popover";
import { Briefcase, ChevronRight, Loader2, Mail, MapPin, MessageSquare, Phone, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { createNote, deleteNote, documentUrl, fetchNotes } from "../lib/api";
import { ALL_STATUSES, STATUS_CONFIG, TAG_PALETTE, formatExperience, type Candidate, type CandidateNote } from "../lib/types";
import { useCandidateStore } from "../stores/useCandidateStore";
import { buildSummary, fullName, hasDisplayName } from "../lib/utils";
import { Missing } from "./Missing";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

export function PreviewPane() {
  const candidates = useCandidateStore((s) => s.candidates);
  const selectedCandidateId = useCandidateStore((s) => s.selectedCandidateId);
  const allTags = useCandidateStore((s) => s.allTags);
  const allCollections = useCandidateStore((s) => s.allCollections);
  const deselectCandidate = useCandidateStore((s) => s.deselectCandidate);
  const openProfile = useCandidateStore((s) => s.openProfile);
  const patchCandidate = useCandidateStore((s) => s.patchCandidate);
  const addTag = useCandidateStore((s) => s.addTag);
  const removeTag = useCandidateStore((s) => s.removeTag);
  const addToCollection = useCandidateStore((s) => s.addToCollection);
  const removeFromCollection = useCandidateStore((s) => s.removeFromCollection);
  const createTag = useCandidateStore((s) => s.createTag);
  const createCollection = useCandidateStore((s) => s.createCollection);

  const candidate = candidates.find((c) => c.id === selectedCandidateId) ?? null;
  const [numPages, setNumPages] = useState(0);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColour, setNewTagColour] = useState<string>(TAG_PALETTE[0]);
  const [newColName, setNewColName] = useState("");
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [notes, setNotes] = useState<CandidateNote[]>([]);
  const [noteInput, setNoteInput] = useState("");
  const [addingTag, setAddingTag] = useState(false);
  const [addingCollection, setAddingCollection] = useState(false);
  const [changingStatus, setChangingStatus] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNumPages(0);
    setNotes([]);
    setNoteInput("");
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    if (!selectedCandidateId) return;
    void fetchNotes(selectedCandidateId).then(setNotes);
  }, [selectedCandidateId]);

  async function handleAddNote() {
    if (!candidate || !noteInput.trim()) return;
    const note = await createNote(candidate.id, noteInput.trim());
    setNotes((prev) => [note, ...prev]);
    setNoteInput("");
  }

  async function handleDeleteNote(noteId: string) {
    if (!candidate) return;
    await deleteNote(candidate.id, noteId);
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
  }

  async function handleStatusChange(status: string) {
    if (!candidate || changingStatus) return;
    setChangingStatus(status);
    try {
      await patchCandidate(candidate.id, { status });
    } finally {
      setChangingStatus(null);
    }
  }

  async function handleAddTag() {
    if (!candidate || !newTagName.trim() || addingTag) return;
    setAddingTag(true);
    try {
      const tag = await createTag(newTagName.trim(), newTagColour);
      await addTag(candidate.id, tag.id);
      setNewTagName("");
    } finally {
      setAddingTag(false);
    }
  }

  async function handleAddCollection() {
    if (!candidate || !newColName.trim() || addingCollection) return;
    setAddingCollection(true);
    try {
      const col = await createCollection(newColName.trim());
      await addToCollection(candidate.id, col.id);
      setNewColName("");
    } finally {
      setAddingCollection(false);
    }
  }

  function startEdit(field: string, value: string) {
    setEditingField(field);
    setEditValue(value);
  }

  async function commitEdit() {
    if (!candidate || !editingField) return;
    const patch: Record<string, string | number | null> = {};
    if (editingField === "name") {
      const parts = editValue.trim().split(" ");
      patch.first_name = parts[0] ?? null;
      patch.last_name = parts.slice(1).join(" ") || null;
    } else if (editingField === "years") {
      const n = parseFloat(editValue);
      patch.years_of_experience = isNaN(n) ? null : n;
    } else if (editingField === "location") {
      patch.location = editValue.trim() || null;
    }
    await patchCandidate(candidate.id, patch as Partial<Candidate>);
    setEditingField(null);
  }

  if (!candidate) return null;

  const cfg = STATUS_CONFIG[candidate.status] ?? STATUS_CONFIG.new;
  const summary = buildSummary(candidate);
  const attachedTagIds = new Set(candidate.tags.map((t) => t.id));
  const attachedCollectionIds = new Set(candidate.collections.map((c) => c.id));
  const availableTags = allTags.filter((t) => !attachedTagIds.has(t.id));
  const availableCollections = allCollections.filter((c) => !attachedCollectionIds.has(c.id));

  return (
    <aside className="flex h-full w-full min-h-0 flex-col">
      {/* Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line/60 px-3 gap-2">
        <div className="min-w-0 flex-1">
          {editingField === "name" ? (
            <input
              autoFocus
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={() => void commitEdit()}
              onKeyDown={(e) => { if (e.key === "Enter") void commitEdit(); if (e.key === "Escape") setEditingField(null); }}
              className="w-full border-b border-brand-300 bg-transparent text-sm font-semibold focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => startEdit("name", fullName(candidate))}
              className="block truncate text-left text-sm font-semibold hover:text-brand-700"
              title="Click to edit name"
            >
              {hasDisplayName(candidate) ? fullName(candidate) : <Missing />}
            </button>
          )}
          <p className="truncate text-xs text-zinc-500">
            {candidate.work_history[0]?.job_title ?? candidate.seniority_level ?? "Role unknown"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => openProfile()}
            className="flex h-7 items-center gap-1 rounded-xl border border-brand-200 bg-brand-50 px-2 text-xs font-medium text-brand-700 hover:bg-brand-100 transition-colors"
            title="Ouvrir le profil complet"
          >
            Ouvrir <ChevronRight className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={deselectCandidate}
            className="grid h-7 w-7 place-items-center text-zinc-500 hover:text-zinc-800"
            aria-label="Fermer l'aperçu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        {/* Status + contact */}
        <div className="border-b border-line/50 px-3 py-3 space-y-3">
          {/* Status row */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-500 shrink-0">Statut</span>
            <div className="flex flex-wrap gap-1">
              {ALL_STATUSES.map((s) => {
                const c = STATUS_CONFIG[s];
                const active = candidate.status === s;
                const pending = changingStatus === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void handleStatusChange(s)}
                    disabled={!!changingStatus}
                    className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium border transition-colors disabled:opacity-60 ${
                      active ? `${c.bg} ${c.text} border-transparent` : "border-line bg-white text-zinc-500 hover:bg-zinc-50"
                    }`}
                  >
                    {pending
                      ? <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      : active && <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
                    }
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Contact */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-zinc-700">
            <ContactRow icon={<Mail className="h-3 w-3" />} value={candidate.email} />
            <ContactRow icon={<Phone className="h-3 w-3" />} value={candidate.phone} />
            <button
              type="button"
              onClick={() => startEdit("location", candidate.location ?? "")}
              className="col-span-2 flex items-center gap-1.5 text-left hover:text-brand-700"
              title="Click to edit"
            >
              <MapPin className="h-3 w-3 shrink-0 text-zinc-400" />
              {editingField === "location" ? (
                <input
                  autoFocus
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onBlur={() => void commitEdit()}
                  onKeyDown={(e) => { if (e.key === "Enter") void commitEdit(); if (e.key === "Escape") setEditingField(null); }}
                  className="flex-1 border-b border-brand-300 bg-transparent focus:outline-none"
                />
              ) : (
                <span>{candidate.location ? candidate.location : <Missing />}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => startEdit("years", String(candidate.years_of_experience ?? ""))}
              className="col-span-2 flex items-center gap-1.5 text-left hover:text-brand-700"
              title="Click to edit"
            >
              <Briefcase className="h-3 w-3 shrink-0 text-zinc-400" />
              {editingField === "years" ? (
                <input
                  autoFocus
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onBlur={() => void commitEdit()}
                  onKeyDown={(e) => { if (e.key === "Enter") void commitEdit(); if (e.key === "Escape") setEditingField(null); }}
                  className="w-16 border-b border-brand-300 bg-transparent focus:outline-none"
                />
              ) : (
                <span>{candidate.years_of_experience != null ? `${formatExperience(candidate.years_of_experience)} yrs exp` : <Missing />}</span>
              )}
            </button>
          </div>
        </div>

        {/* AI summary */}
        <div className="border-b border-line/50 px-3 py-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-brand-700">
            <Sparkles className="h-3 w-3" /> Résumé IA
          </div>
          <p className="text-xs leading-relaxed text-zinc-700">{summary}</p>
        </div>

        {/* Skills */}
        {candidate.skills.length > 0 && (
          <div className="border-b border-line/50 px-3 py-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Compétences</div>
            <div className="flex flex-wrap gap-1">
              {candidate.skills.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => openProfile()}
                  className="border border-brand-100 bg-brand-50 px-2 py-0.5 text-xs text-brand-700 hover:bg-brand-100"
                  title="Ouvrir le profil pour localiser dans le CV"
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Tags */}
        <div className="border-b border-line/50 px-3 py-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Étiquettes</div>
          <div className="flex flex-wrap gap-1">
            {candidate.tags.map((tag) => (
              <span
                key={tag.id}
                className="flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                style={{ backgroundColor: tag.colour + "22", color: tag.colour }}
              >
                {tag.name}
                <button
                  type="button"
                  onClick={() => void removeTag(candidate.id, tag.id)}
                  className="ml-0.5 opacity-60 hover:opacity-100"
                  aria-label={`Retirer ${tag.name}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-0.5 rounded-full border border-dashed border-zinc-300 px-2 py-0.5 text-xs text-zinc-500 hover:border-zinc-400 hover:text-zinc-700"
                >
                  <Plus className="h-3 w-3" /> Étiquette
                </button>
              </Popover.Trigger>
              <Popover.Content align="start" className="z-30 w-56 rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl p-3 shadow-float space-y-2">
                {availableTags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {availableTags.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => void addTag(candidate.id, t.id)}
                        className="rounded-full px-2 py-0.5 text-xs font-medium hover:opacity-80"
                        style={{ backgroundColor: t.colour + "22", color: t.colour }}
                      >
                        {t.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="border-t border-line pt-2">
                  <p className="mb-1 text-xs text-zinc-500">Créer une étiquette</p>
                  <div className="flex flex-wrap gap-1 mb-1.5">
                    {TAG_PALETTE.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewTagColour(c)}
                        className="h-4 w-4 rounded-full border-2 transition-transform hover:scale-110"
                        style={{ backgroundColor: c, borderColor: newTagColour === c ? c : "transparent" }}
                      />
                    ))}
                  </div>
                  <div className="flex gap-1">
                    <input
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") void handleAddTag(); }}
                      placeholder="Nom de l'étiquette"
                      className="flex-1 border border-line px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-brand-300"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddTag()}
                      disabled={addingTag || !newTagName.trim()}
                      className="border border-line px-2 py-1 text-xs hover:bg-zinc-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {addingTag ? <Loader2 className="h-3 w-3 animate-spin" /> : "Ajouter"}
                    </button>
                  </div>
                </div>
              </Popover.Content>
            </Popover.Root>
          </div>
        </div>

        {/* Collections */}
        <div className="border-b border-line/50 px-3 py-3">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Collections</div>
          <div className="flex flex-wrap gap-1">
            {candidate.collections.map((col) => (
              <span key={col.id} className="flex items-center gap-1 border border-line px-2 py-0.5 text-xs text-zinc-700">
                {col.name}
                <button
                  type="button"
                  onClick={() => void removeFromCollection(candidate.id, col.id)}
                  className="opacity-50 hover:opacity-100"
                  aria-label={`Retirer de ${col.name}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-0.5 border border-dashed border-zinc-300 px-2 py-0.5 text-xs text-zinc-500 hover:border-zinc-400 hover:text-zinc-700"
                >
                  <Plus className="h-3 w-3" /> Collection
                </button>
              </Popover.Trigger>
              <Popover.Content align="start" className="z-30 w-56 rounded-2xl border border-line/60 bg-white/95 backdrop-blur-xl p-3 shadow-float space-y-2">
                {availableCollections.length > 0 && (
                  <div className="space-y-1">
                    {availableCollections.map((col) => (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => void addToCollection(candidate.id, col.id)}
                        className="w-full rounded px-2 py-1.5 text-left text-xs hover:bg-zinc-50"
                      >
                        {col.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className={availableCollections.length > 0 ? "border-t border-line pt-2" : ""}>
                  <p className="mb-1 text-xs text-zinc-500">Nouvelle collection</p>
                  <div className="flex gap-1">
                    <input
                      value={newColName}
                      onChange={(e) => setNewColName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") void handleAddCollection(); }}
                      placeholder="Nom de la collection"
                      className="flex-1 border border-line px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-brand-300"
                    />
                    <button
                      type="button"
                      onClick={() => void handleAddCollection()}
                      disabled={addingCollection || !newColName.trim()}
                      className="border border-line px-2 py-1 text-xs hover:bg-zinc-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {addingCollection ? <Loader2 className="h-3 w-3 animate-spin" /> : "Ajouter"}
                    </button>
                  </div>
                </div>
              </Popover.Content>
            </Popover.Root>
          </div>
        </div>

        {/* Notes */}
        <div className="border-b border-line/50 px-3 py-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <MessageSquare className="h-3 w-3" /> Notes
            {notes.length > 0 && <span className="ml-auto text-zinc-400">{notes.length}</span>}
          </div>
          <div className="flex gap-1 mb-2">
            <input
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void handleAddNote(); } }}
              placeholder="Ajouter une note… (Entrée pour sauvegarder)"
              className="flex-1 rounded-lg border border-line/60 bg-white/60 px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-brand-300"
            />
            <button
              type="button"
              onClick={() => void handleAddNote()}
              disabled={!noteInput.trim()}
              className="grid h-7 w-7 place-items-center rounded-lg border border-line text-zinc-500 hover:bg-zinc-50 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          {notes.length > 0 && (
            <div className="space-y-1.5">
              {notes.map((note) => (
                <div key={note.id} className="group flex items-start gap-1.5 rounded-lg bg-zinc-50 px-2 py-1.5">
                  <p className="flex-1 text-xs leading-relaxed text-zinc-700 whitespace-pre-wrap break-words">{note.content}</p>
                  <button
                    type="button"
                    onClick={() => void handleDeleteNote(note.id)}
                    className="mt-0.5 shrink-0 opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-signal-red transition-opacity"
                    aria-label="Delete note"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Mini PDF preview */}
        {candidate.document_path && (
          <div className="px-3 py-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Aperçu du CV</span>
              <button
                type="button"
                onClick={() => openProfile()}
                className="text-xs text-brand-700 hover:underline"
              >
                Voir complet →
              </button>
            </div>
            <div className="overflow-hidden border border-line bg-zinc-50">
              <Document
                file={documentUrl(candidate.document_path)}
                onLoadSuccess={({ numPages: n }) => setNumPages(n)}
                loading={<div className="p-3 text-xs text-zinc-500">Chargement…</div>}
                error={<div className="p-3 text-xs text-zinc-400">PDF indisponible</div>}
                className="space-y-2 p-2"
              >
                {Array.from({ length: Math.min(numPages, 2) }, (_, i) => (
                  <div key={i + 1} className="border border-line bg-white shadow-sm">
                    <Page pageNumber={i + 1} width={316} renderAnnotationLayer={false} renderTextLayer={false} />
                  </div>
                ))}
              </Document>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function ContactRow({ icon, value }: { icon: React.ReactNode; value: string | null }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-zinc-400">{icon}</span>
      <span className="truncate">{value ? value : <Missing />}</span>
    </div>
  );
}
