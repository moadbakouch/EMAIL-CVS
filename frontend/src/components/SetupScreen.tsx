import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Cloud,
  Cpu,
  Loader2,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  downloadOllamaStream,
  fetchSetupStatus,
  pullModelStream,
  saveSettings,
  startOllama,
  validateGemini,
} from "../lib/api";
import type { SetupStatus } from "../lib/types";

interface Props {
  status: SetupStatus;
  onComplete: () => void;
  onDismiss: () => void;
  onRestart?: () => void;
}

type Screen = "choose" | "gemini" | "ollama";
type Phase = "idle" | "downloading" | "starting" | "pulling" | "done" | "error";

const MODELS = [
  {
    id: "qwen2.5-coder:7b",
    label: "Qwen 2.5 Coder",
    size: "~4,5 Go",
    desc: "Recommandé — meilleure précision d'extraction",
  },
  {
    id: "llama3.2:3b",
    label: "Llama 3.2",
    size: "~2 Go",
    desc: "Plus léger et rapide, précision moindre",
  },
];

const PHASE_ORDER: Phase[] = ["downloading", "starting", "pulling"];

function downloadOllamaP(
  onPct: (n: number) => void,
  registerAbort: (fn: () => void) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = downloadOllamaStream((d) => {
      if (d.error) reject(new Error(d.error));
      else if (d.done) resolve();
      else if (d.progress !== undefined) onPct(d.progress);
    });
    registerAbort(abort);
  });
}

function pullModelP(
  model: string,
  onPct: (n: number) => void,
  onStatus: (s: string) => void,
  registerAbort: (fn: () => void) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = pullModelStream(model, (d) => {
      if (d.error) reject(new Error(d.error));
      else if (d.done) resolve();
      else {
        if (d.status) onStatus(d.status);
        if (d.completed !== undefined && d.total) {
          onPct(Math.round((d.completed / d.total) * 100));
        }
      }
    });
    registerAbort(abort);
  });
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
      <div
        className="h-full rounded-full bg-brand-600 transition-all duration-300 ease-out"
        style={{ width: `${value}%` }}
      />
    </div>
  );
}

function PhaseTracker({
  phase,
  ollamaAlreadyUp,
  downloadPct,
  pullPct,
  pullStatus,
}: {
  phase: Phase;
  ollamaAlreadyUp: boolean;
  downloadPct: number;
  pullPct: number;
  pullStatus: string;
}) {
  const currentIdx = PHASE_ORDER.indexOf(phase);
  const steps: { key: Phase; label: string; pct?: number; sub?: string }[] = [
    { key: "downloading", label: "Téléchargement d'Ollama", pct: downloadPct },
    { key: "starting", label: "Démarrage du service" },
    {
      key: "pulling",
      label: "Téléchargement du modèle IA",
      pct: pullPct,
      sub: pullStatus,
    },
  ];

  return (
    <ol className="space-y-3">
      {steps.map((step) => {
        const stepIdx = PHASE_ORDER.indexOf(step.key);
        const skipped =
          ollamaAlreadyUp && (step.key === "downloading" || step.key === "starting");
        const done = phase === "done" || skipped || (currentIdx > -1 && currentIdx > stepIdx);
        const active = !skipped && phase === step.key;
        return (
          <li key={step.key} className="flex items-start gap-3 text-sm">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
              {done ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              ) : active ? (
                <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
              ) : (
                <Circle className="h-5 w-5 text-zinc-300" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={
                    active
                      ? "font-medium text-ink"
                      : done
                        ? "text-zinc-400"
                        : "text-zinc-500"
                  }
                >
                  {step.label}
                  {skipped && " — déjà actif"}
                </span>
                {active && step.pct !== undefined && (
                  <span className="shrink-0 text-xs text-zinc-500">{step.pct}%</span>
                )}
              </div>
              {active && step.pct !== undefined && (
                <div className="mt-1.5">
                  <ProgressBar value={step.pct} />
                </div>
              )}
              {active && step.sub && (
                <p className="mt-1 truncate text-xs text-zinc-400">{step.sub}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function SetupScreen({ status, onComplete, onDismiss }: Props) {
  const [screen, setScreen] = useState<Screen>("choose");

  // Ollama auto-chain state
  const [phase, setPhase] = useState<Phase>("idle");
  const [downloadPct, setDownloadPct] = useState(0);
  const [pullPct, setPullPct] = useState(0);
  const [pullStatus, setPullStatus] = useState("");
  const [selectedModel, setSelectedModel] = useState(MODELS[0].id);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortsRef = useRef<(() => void)[]>([]);

  // Gemini state
  const [geminiKey, setGeminiKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);

  const registerAbort = (fn: () => void) => {
    abortsRef.current.push(fn);
  };

  async function startInstall() {
    setErrorMsg(null);
    abortsRef.current = [];
    try {
      if (!status.ollama_ready) {
        setPhase("downloading");
        setDownloadPct(0);
        await downloadOllamaP(setDownloadPct, registerAbort);

        setPhase("starting");
        await startOllama();
      }

      setPhase("pulling");
      setPullPct(0);
      setPullStatus("Préparation…");
      await pullModelP(selectedModel, setPullPct, setPullStatus, registerAbort);

      setPhase("done");
      onComplete();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Échec de l'installation.");
      setPhase("error");
    }
  }

  async function handleSaveGeminiKey() {
    if (!geminiKey.trim()) return;
    setSavingKey(true);
    setKeyError(null);
    try {
      // Validate with a real test call BEFORE accepting — catches invalid keys
      // and zero-quota keys now instead of silently failing on the first CV.
      const check = await validateGemini(geminiKey.trim());
      if (!check.valid) {
        setKeyError(check.message);
        return;
      }
      await saveSettings(geminiKey.trim());
      const updated = await fetchSetupStatus();
      if (!updated.needs_setup) {
        onComplete();
      } else {
        setKeyError("Clé enregistrée mais configuration incomplète. Réessayez.");
      }
    } catch {
      setKeyError("Erreur réseau lors de la validation de la clé.");
    } finally {
      setSavingKey(false);
    }
  }

  const running =
    phase === "downloading" || phase === "starting" || phase === "pulling";

  return (
    <div className="grid min-h-screen place-items-center bg-surface px-4 text-ink">
      <div className="w-full max-w-lg rounded-3xl border border-line/50 bg-white/95 p-8 shadow-float backdrop-blur-3xl">
        {/* Header */}
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            <Cpu className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold">Configurer le moteur IA</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Pour analyser les CVs, choisissez une option ci-dessous.
          </p>
        </div>

        {/* ── Provider choice ── */}
        {screen === "choose" && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setScreen("gemini")}
              className="flex w-full items-start gap-3 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 text-left transition-colors hover:border-brand-400 hover:bg-brand-50"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand-700">
                <Cloud className="h-4 w-4" />
              </div>
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">Clé API Gemini</span>
                  <span className="rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-medium text-white">
                    Recommandé
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Instantané, aucun téléchargement. Clé gratuite sur Google AI Studio.
                </p>
              </div>
              <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-zinc-400" />
            </button>

            <button
              type="button"
              onClick={() => setScreen("ollama")}
              className="flex w-full items-start gap-3 rounded-2xl border border-line p-4 text-left transition-colors hover:border-brand-400 hover:bg-zinc-50"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-700">
                <Cpu className="h-4 w-4" />
              </div>
              <div className="flex-1">
                <span className="text-sm font-semibold">Ollama (local)</span>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Fonctionne 100 % hors ligne. Installation automatique en un clic
                  (~4,5 Go).
                </p>
              </div>
              <ChevronRight className="mt-2 h-4 w-4 shrink-0 text-zinc-400" />
            </button>
          </div>
        )}

        {/* ── Gemini path ── */}
        {screen === "gemini" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-zinc-50 p-4">
              <p className="mb-1 text-sm font-medium">Clé API Gemini</p>
              <p className="mb-3 text-xs text-zinc-500">
                Obtenez une clé gratuite sur{" "}
                <span className="font-medium text-zinc-700">
                  aistudio.google.com/apikey
                </span>
                . Les CVs seront analysés dans le cloud (Gemini 2.0 Flash).
              </p>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIza…"
                autoFocus
                className="h-10 w-full rounded-xl border border-line/60 bg-white px-3 font-mono text-sm outline-none transition-all focus:border-brand-700 focus:ring-2 focus:ring-brand-500/30"
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSaveGeminiKey();
                }}
              />
              {keyError && <p className="mt-2 text-xs text-red-600">{keyError}</p>}
            </div>
            <button
              type="button"
              onClick={() => void handleSaveGeminiKey()}
              disabled={!geminiKey.trim() || savingKey}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-700 text-sm font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {savingKey ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {savingKey ? "Enregistrement…" : "Enregistrer la clé"}
            </button>
            <button
              type="button"
              onClick={() => setScreen("choose")}
              className="flex items-center gap-1 text-xs text-zinc-400 transition-colors hover:text-zinc-600"
            >
              <ArrowLeft className="h-3 w-3" />
              Retour
            </button>
          </div>
        )}

        {/* ── Ollama path ── */}
        {screen === "ollama" && (
          <div className="space-y-4">
            {phase === "idle" && (
              <>
                <div>
                  <p className="mb-2 text-sm font-medium">Choisir un modèle</p>
                  <div className="space-y-2">
                    {MODELS.map((m) => {
                      const active = selectedModel === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedModel(m.id)}
                          className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                            active
                              ? "border-brand-500 bg-brand-50"
                              : "border-line hover:border-brand-300 hover:bg-zinc-50"
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              active
                                ? "border-brand-600 bg-brand-600"
                                : "border-zinc-300"
                            }`}
                          >
                            {active && (
                              <span className="h-1.5 w-1.5 rounded-full bg-white" />
                            )}
                          </span>
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium">{m.label}</span>
                              <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-500">
                                {m.size}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-500">{m.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void startInstall()}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-700 text-sm font-medium text-white transition-colors hover:bg-brand-800"
                >
                  Installer automatiquement
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setScreen("choose")}
                  className="flex items-center gap-1 text-xs text-zinc-400 transition-colors hover:text-zinc-600"
                >
                  <ArrowLeft className="h-3 w-3" />
                  Retour
                </button>
              </>
            )}

            {(running || phase === "error") && (
              <div className="rounded-xl border border-line bg-zinc-50 p-5">
                <PhaseTracker
                  phase={phase}
                  ollamaAlreadyUp={status.ollama_ready}
                  downloadPct={downloadPct}
                  pullPct={pullPct}
                  pullStatus={pullStatus}
                />
                {phase === "error" && (
                  <div className="mt-4 space-y-3">
                    <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                      {errorMsg}
                    </p>
                    <button
                      type="button"
                      onClick={() => void startInstall()}
                      className="flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-brand-700 text-sm font-medium text-white transition-colors hover:bg-brand-800"
                    >
                      Réessayer
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        {!running && (
          <div className="mt-6 border-t border-line pt-4 text-center">
            <button
              type="button"
              onClick={onDismiss}
              className="text-xs text-zinc-400 transition-colors hover:text-zinc-600"
            >
              Continuer sans IA — les CVs ne seront pas analysés automatiquement
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
