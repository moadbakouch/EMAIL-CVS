import { Check, ChevronRight, Cloud, Cpu, Loader2 } from "lucide-react";
import { useState } from "react";
import { downloadOllamaStream, fetchSetupStatus, pullModelStream, saveSettings } from "../lib/api";
import type { SetupStatus } from "../lib/types";

interface Props {
  status: SetupStatus;
  onComplete: () => void;
  onDismiss: () => void;
  onRestart?: () => void;
}

type Provider = "ollama" | "gemini";

const MODELS = [
  { id: "llama3.2:3b", label: "Llama 3.2 — Léger", size: "~2 Go", desc: "Rapide, idéal pour débuter" },
  { id: "qwen2.5-coder:7b", label: "Qwen 2.5 Coder — Précis", size: "~4,5 Go", desc: "Recommandé pour l'extraction de CVs" },
];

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

export function SetupScreen({ status, onComplete, onDismiss, onRestart }: Props) {
  const [provider, setProvider] = useState<Provider>("ollama");

  // Ollama sub-states
  const [downloadingOllama, setDownloadingOllama] = useState(false);
  const [ollamaProgress, setOllamaProgress] = useState(0);
  const [ollamaError, setOllamaError] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);

  const [selectedModel, setSelectedModel] = useState<string | null>(null);
  const [pullingModel, setPullingModel] = useState(false);
  const [modelProgress, setModelProgress] = useState(0);
  const [modelStatus, setModelStatus] = useState("");
  const [modelError, setModelError] = useState<string | null>(null);

  // Gemini sub-states
  const [geminiKey, setGeminiKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);

  function handleDownloadOllama() {
    setDownloadingOllama(true);
    setOllamaError(null);
    setOllamaProgress(0);
    downloadOllamaStream((data) => {
      if (data.progress !== undefined) setOllamaProgress(data.progress);
      if (data.error) {
        setOllamaError(data.error);
        setDownloadingOllama(false);
      }
      if (data.done) {
        setDownloadingOllama(false);
        setRestarting(true);
        // Restart the backend so run.py finds the new binary and starts Ollama
        if (onRestart) {
          onRestart();
          // After restart, onComplete will re-fetch status and re-render this screen
          // at the "choose model" step (ollama_ready: true, models: [])
          setTimeout(() => {
            setRestarting(false);
            onComplete();
          }, 3000);
        } else {
          setRestarting(false);
          onComplete();
        }
      }
    });
  }

  function handlePullModel(modelId: string) {
    setSelectedModel(modelId);
    setPullingModel(true);
    setModelError(null);
    setModelProgress(0);
    setModelStatus("Démarrage…");
    pullModelStream(modelId, (data) => {
      if (data.error) {
        setModelError(data.error);
        setPullingModel(false);
        return;
      }
      if (data.status) setModelStatus(data.status);
      if (data.completed !== undefined && data.total) {
        setModelProgress(Math.round((data.completed / data.total) * 100));
      }
      if (data.done) {
        setPullingModel(false);
        onComplete();
      }
    });
  }

  async function handleSaveGeminiKey() {
    if (!geminiKey.trim()) return;
    setSavingKey(true);
    setKeyError(null);
    try {
      await saveSettings(geminiKey.trim());
      // Verify the key was accepted by re-checking setup status
      const updated = await fetchSetupStatus();
      if (!updated.needs_setup) {
        onComplete();
      } else {
        setKeyError("Clé non reconnue, vérifiez le format (commence par AIza…).");
      }
    } catch {
      setKeyError("Erreur lors de l'enregistrement de la clé.");
    } finally {
      setSavingKey(false);
    }
  }

  // Determine which Ollama sub-step to show
  const ollamaStep: "download" | "choose-model" | "pulling" | "done" =
    pullingModel ? "pulling"
    : selectedModel && !modelError ? "done"
    : status.ollama_ready ? "choose-model"
    : "download";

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
            Choisissez comment les CVs seront analysés par l&apos;IA.
          </p>
        </div>

        {/* Provider toggle */}
        <div className="mb-6 flex gap-2 rounded-xl border border-line bg-zinc-50 p-1">
          <button
            type="button"
            onClick={() => setProvider("ollama")}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition-colors ${
              provider === "ollama"
                ? "bg-white text-brand-700 shadow-sm"
                : "text-zinc-500 hover:text-zinc-700"
            }`}
          >
            <Cpu className="h-4 w-4" />
            Ollama (local)
          </button>
          <button
            type="button"
            onClick={() => setProvider("gemini")}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition-colors ${
              provider === "gemini"
                ? "bg-white text-brand-700 shadow-sm"
                : "text-zinc-500 hover:text-zinc-700"
            }`}
          >
            <Cloud className="h-4 w-4" />
            Gemini (cloud)
          </button>
        </div>

        {/* ── Ollama path ── */}
        {provider === "ollama" && (
          <div className="space-y-4">

            {/* Step 1: Download Ollama */}
            {ollamaStep === "download" && !restarting && (
              <div className="rounded-xl border border-line bg-zinc-50 p-4">
                <p className="mb-1 text-sm font-medium">Étape 1 — Installer Ollama</p>
                <p className="mb-4 text-xs text-zinc-500">
                  Ollama fait tourner les modèles IA en local. Le téléchargement est d&apos;environ 120 Mo.
                </p>
                {downloadingOllama ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-zinc-600">
                      <span>Téléchargement…</span>
                      <span>{ollamaProgress}%</span>
                    </div>
                    <ProgressBar value={ollamaProgress} />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleDownloadOllama}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-700 text-sm font-medium text-white hover:bg-brand-800 transition-colors"
                  >
                    Télécharger Ollama
                    <ChevronRight className="h-4 w-4" />
                  </button>
                )}
                {ollamaError && (
                  <p className="mt-2 text-xs text-red-600">{ollamaError}</p>
                )}
              </div>
            )}

            {restarting && (
              <div className="flex flex-col items-center gap-3 py-8 text-sm text-zinc-600">
                <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
                <span>Redémarrage du service…</span>
              </div>
            )}

            {/* Step 2: Choose model */}
            {ollamaStep === "choose-model" && (
              <div className="space-y-3">
                <p className="text-sm font-medium">Étape 2 — Choisir un modèle IA</p>
                <p className="text-xs text-zinc-500">
                  Le modèle sera téléchargé une seule fois sur votre machine.
                </p>
                {MODELS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handlePullModel(m.id)}
                    className="flex w-full items-start gap-3 rounded-xl border border-line p-3 text-left hover:border-brand-400 hover:bg-brand-50 transition-colors"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{m.label}</span>
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-500">{m.size}</span>
                      </div>
                      <p className="text-xs text-zinc-500">{m.desc}</p>
                    </div>
                    <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  </button>
                ))}
                {status.models.length > 0 && (
                  <button
                    type="button"
                    onClick={onComplete}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-brand-700 text-sm font-medium text-brand-700 hover:bg-brand-50 transition-colors"
                  >
                    <Check className="h-4 w-4" />
                    Utiliser {status.models[0]}
                  </button>
                )}
              </div>
            )}

            {/* Step 3: Pulling model */}
            {ollamaStep === "pulling" && (
              <div className="rounded-xl border border-line bg-zinc-50 p-4 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">Téléchargement du modèle</span>
                  <span className="text-zinc-500">{modelProgress}%</span>
                </div>
                <ProgressBar value={modelProgress} />
                <p className="text-xs text-zinc-500 truncate">{modelStatus}</p>
                {modelError && <p className="text-xs text-red-600">{modelError}</p>}
              </div>
            )}
          </div>
        )}

        {/* ── Gemini path ── */}
        {provider === "gemini" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-zinc-50 p-4">
              <p className="mb-1 text-sm font-medium">Clé API Gemini</p>
              <p className="mb-3 text-xs text-zinc-500">
                Obtenez une clé gratuite sur{" "}
                <span className="font-medium text-zinc-700">aistudio.google.com/apikey</span>.
                Les CVs seront analysés dans le cloud (Gemini 2.0 Flash).
              </p>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder="AIza…"
                className="h-10 w-full rounded-xl border border-line/60 bg-white px-3 text-sm font-mono outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-500/30 transition-all"
                onKeyDown={(e) => { if (e.key === "Enter") void handleSaveGeminiKey(); }}
              />
              {keyError && <p className="mt-2 text-xs text-red-600">{keyError}</p>}
            </div>
            <button
              type="button"
              onClick={() => void handleSaveGeminiKey()}
              disabled={!geminiKey.trim() || savingKey}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-700 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              {savingKey ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {savingKey ? "Enregistrement…" : "Enregistrer la clé"}
            </button>
          </div>
        )}

        {/* Footer */}
        <div className="mt-6 border-t border-line pt-4 text-center">
          <button
            type="button"
            onClick={onDismiss}
            className="text-xs text-zinc-400 hover:text-zinc-600 transition-colors"
          >
            Continuer sans IA — les CVs ne seront pas analysés automatiquement
          </button>
        </div>
      </div>
    </div>
  );
}
