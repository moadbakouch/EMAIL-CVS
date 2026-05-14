import * as Checkbox from "@radix-ui/react-checkbox";
import * as Popover from "@radix-ui/react-popover";
import * as Slider from "@radix-ui/react-slider";
import { Check, Filter, Loader2, Power, RefreshCw, RotateCcw, SlidersHorizontal, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { triggerIndexing } from "../lib/api";
import { useCvUpload } from "../hooks/useCvUpload";
import { useCandidateStore } from "../stores/useCandidateStore";
import { SettingsPanel } from "./SettingsPanel";

type IndexState = "idle" | "loading" | { queued: number };

interface SidebarFiltersProps {
  onRestartBackend?: () => void;
}

export function SidebarFilters({ onRestartBackend }: SidebarFiltersProps) {
  const filters = useCandidateStore((state) => state.filters);
  const skills = useCandidateStore((state) => state.skills);
  const setExperienceRange = useCandidateStore((state) => state.setExperienceRange);
  const toggleSkill = useCandidateStore((state) => state.toggleSkill);
  const fetchCandidates = useCandidateStore((state) => state.fetchCandidates);
  const [indexState, setIndexState] = useState<IndexState>("idle");
  const { state: uploadState, upload } = useCvUpload();
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleIndex() {
    setIndexState("loading");
    try {
      const { queued } = await triggerIndexing();
      setIndexState({ queued });
      setTimeout(() => setIndexState("idle"), 3000);
    } catch {
      setIndexState("idle");
    }
  }

  const resetFilters = () => {
    useCandidateStore.setState({
      filters: {
        minExperience: 0,
        maxExperience: 30,
        selectedSkills: [],
      },
    });
    void fetchCandidates();
  };

  return (
    <aside className="flex min-h-0 flex-col border-r border-line bg-white">
      <div className="flex h-14 items-center justify-between border-b border-line px-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Filter className="h-4 w-4 text-brand-700" />
          Filters
        </div>
        <button
          type="button"
          onClick={resetFilters}
          className="grid h-8 w-8 place-items-center border border-line text-zinc-600 hover:bg-zinc-50"
          title="Reset filters"
          aria-label="Reset filters"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-6 overflow-y-auto p-4">
        <section>
          <div className="mb-4 flex items-center justify-between">
            <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Experience</label>
            <span className="text-xs font-medium text-ink">
              {filters.minExperience}-{filters.maxExperience} yrs
            </span>
          </div>
          <Slider.Root
            value={[filters.minExperience, filters.maxExperience]}
            min={0}
            max={30}
            step={1}
            minStepsBetweenThumbs={1}
            onValueChange={(value) => setExperienceRange([value[0], value[1]])}
            onValueCommit={() => void fetchCandidates()}
            className="relative flex h-6 w-full touch-none select-none items-center"
          >
            <Slider.Track className="relative h-1 grow bg-zinc-200">
              <Slider.Range className="absolute h-full bg-brand-500" />
            </Slider.Track>
            <Slider.Thumb className="block h-4 w-4 border border-brand-700 bg-white shadow-pane outline-none focus:ring-2 focus:ring-brand-100" />
            <Slider.Thumb className="block h-4 w-4 border border-brand-700 bg-white shadow-pane outline-none focus:ring-2 focus:ring-brand-100" />
          </Slider.Root>
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Skills</label>
            <span className="text-xs font-medium text-ink">{filters.selectedSkills.length}</span>
          </div>
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="flex h-10 w-full items-center justify-between border border-line bg-white px-3 text-left text-sm hover:bg-zinc-50"
              >
                <span className="truncate">
                  {filters.selectedSkills.length > 0 ? filters.selectedSkills.join(", ") : "Any skill"}
                </span>
                <SlidersHorizontal className="h-4 w-4 shrink-0 text-zinc-500" />
              </button>
            </Popover.Trigger>
            <Popover.Content
              align="start"
              className="z-20 max-h-72 w-64 overflow-y-auto border border-line bg-white p-2 shadow-pane"
            >
              {skills.length === 0 ? (
                <div className="px-2 py-3 text-sm text-zinc-500">No skills indexed</div>
              ) : (
                skills.map((skill) => {
                  const checked = filters.selectedSkills.includes(skill);
                  return (
                    <label
                      key={skill}
                      className="flex cursor-pointer items-center gap-2 px-2 py-2 text-sm hover:bg-zinc-50"
                    >
                      <Checkbox.Root
                        checked={checked}
                        onCheckedChange={() => {
                          toggleSkill(skill);
                          void fetchCandidates();
                        }}
                        className="grid h-4 w-4 place-items-center border border-line bg-white data-[state=checked]:border-brand-700 data-[state=checked]:bg-brand-700"
                      >
                        <Checkbox.Indicator>
                          <Check className="h-3 w-3 text-white" />
                        </Checkbox.Indicator>
                      </Checkbox.Root>
                      <span className="truncate">{skill}</span>
                    </label>
                  );
                })
              )}
            </Popover.Content>
          </Popover.Root>
        </section>
      </div>

      <div className="mt-auto border-t border-line p-4 space-y-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            void upload(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadState.kind === "uploading"}
          className="flex h-10 w-full items-center justify-center gap-2 border border-brand-700 bg-brand-700 text-sm font-medium text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {uploadState.kind === "uploading" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Uploading {uploadState.total}…
            </>
          ) : (
            <>
              <Upload className="h-4 w-4" />
              Add CVs
            </>
          )}
        </button>
        {uploadState.kind === "done" && (
          <p className="text-center text-xs text-zinc-500">
            {uploadState.saved > 0
              ? `${uploadState.saved} CV${uploadState.saved === 1 ? "" : "s"} added`
              : "No PDFs uploaded"}
            {uploadState.skipped > 0 && ` · ${uploadState.skipped} skipped (not PDF)`}
          </p>
        )}
        {uploadState.kind === "error" && (
          <p className="text-center text-xs text-signal-red">{uploadState.message}</p>
        )}
        <button
          type="button"
          onClick={() => void handleIndex()}
          disabled={indexState === "loading"}
          className="flex h-10 w-full items-center justify-center gap-2 border border-line text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {indexState === "loading" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Scanning…
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4" />
              Scan folder
            </>
          )}
        </button>
        {typeof indexState === "object" && (
          <p className="text-center text-xs text-zinc-500">
            {indexState.queued === 0
              ? "All CVs already indexed"
              : `${indexState.queued} CV${indexState.queued === 1 ? "" : "s"} queued for indexing`}
          </p>
        )}
        {onRestartBackend && (
          <button
            type="button"
            onClick={onRestartBackend}
            className="flex h-10 w-full items-center justify-center gap-2 border border-line text-sm font-medium text-zinc-600 hover:bg-zinc-50"
          >
            <Power className="h-4 w-4" />
            Restart Backend
          </button>
        )}
        <SettingsPanel />
      </div>
    </aside>
  );
}
