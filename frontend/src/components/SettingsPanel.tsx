import * as Dialog from "@radix-ui/react-dialog";
import { Check, CheckCircle2, ChevronDown, Circle, Download, Loader2, Mail, Play, Settings, Type, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { disconnectGmail, downloadOllamaStream, fetchSettings, fetchSetupStatus, pullModelStream, saveOllamaModel, saveSettings, startGmailAuth, startOllama, validateGemini } from "../lib/api";
import type { SetupStatus, UserSettings } from "../lib/types";

const PULL_MODELS = [
  { id: "qwen2.5-coder:7b", label: "Qwen 2.5 Coder 7B", size: "~4,5 Go" },
  { id: "llama3.2:3b", label: "Llama 3.2 3B", size: "~2 Go" },
];

type OllamaPhase = "idle" | "downloading" | "starting" | "pulling" | "done" | "error";

const FONT_SIZE_MAP: Record<string, string> = { small: "14px", medium: "16px", large: "18px" };

function applyFontSize(size: string) {
  document.documentElement.style.setProperty("--app-font-size", FONT_SIZE_MAP[size] ?? "16px");
}

export function SettingsPanel() {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [fontSize, setFontSize] = useState<"small" | "medium" | "large">("medium");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [keyTest, setKeyTest] = useState<{ valid: boolean; message: string } | null>(null);
  const [gmailConnecting, setGmailConnecting] = useState(false);
  const gmailPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Ollama state
  const [setupStatus, setSetupStatus] = useState<SetupStatus | null>(null);
  const [ollamaPhase, setOllamaPhase] = useState<OllamaPhase>("idle");
  const [downloadPct, setDownloadPct] = useState(0);
  const [pullPct, setPullPct] = useState(0);
  const [pullStatusMsg, setPullStatusMsg] = useState("");
  const [selectedPullModel, setSelectedPullModel] = useState(PULL_MODELS[0].id);
  const [ollamaError, setOllamaError] = useState<string | null>(null);
  const [showModelPull, setShowModelPull] = useState(false);
  const ollamaAbortsRef = useRef<(() => void)[]>([]);

  useEffect(() => {
    if (!open) return;
    void fetchSettings().then((s) => {
      setSettings(s);
      setKeyInput("");
      setFontSize(s.font_size ?? "medium");
      applyFontSize(s.font_size ?? "medium");
    });
    void fetchSetupStatus().then(setSetupStatus);
    return () => {
      if (gmailPollRef.current) clearInterval(gmailPollRef.current);
    };
  }, [open]);

  async function handleDownloadOllama() {
    setOllamaError(null);
    ollamaAbortsRef.current = [];
    try {
      setOllamaPhase("downloading");
      setDownloadPct(0);
      await new Promise<void>((resolve, reject) => {
        const abort = downloadOllamaStream((d) => {
          if (d.error) reject(new Error(d.error));
          else if (d.done) resolve();
          else if (d.progress !== undefined) setDownloadPct(d.progress);
        });
        ollamaAbortsRef.current.push(abort);
      });
      setOllamaPhase("starting");
      await startOllama();
      const updated = await fetchSetupStatus();
      setSetupStatus(updated);
      setOllamaPhase("idle");
    } catch (e) {
      setOllamaError(e instanceof Error ? e.message : "Échec du téléchargement.");
      setOllamaPhase("error");
    }
  }

  async function handleStartOllama() {
    setOllamaError(null);
    try {
      setOllamaPhase("starting");
      await startOllama();
      const updated = await fetchSetupStatus();
      setSetupStatus(updated);
      setOllamaPhase("idle");
    } catch (e) {
      setOllamaError(e instanceof Error ? e.message : "Impossible de démarrer Ollama.");
      setOllamaPhase("error");
    }
  }

  async function handlePullModel() {
    setOllamaError(null);
    ollamaAbortsRef.current = [];
    try {
      setOllamaPhase("pulling");
      setPullPct(0);
      setPullStatusMsg("Préparation…");
      await new Promise<void>((resolve, reject) => {
        const abort = pullModelStream(selectedPullModel, (d) => {
          if (d.error) reject(new Error(d.error));
          else if (d.done) resolve();
          else {
            if (d.status) setPullStatusMsg(d.status);
            if (d.completed !== undefined && d.total) setPullPct(Math.round((d.completed / d.total) * 100));
          }
        });
        ollamaAbortsRef.current.push(abort);
      });
      const updated = await fetchSetupStatus();
      setSetupStatus(updated);
      setOllamaPhase("idle");
      setShowModelPull(false);
    } catch (e) {
      setOllamaError(e instanceof Error ? e.message : "Échec du téléchargement du modèle.");
      setOllamaPhase("error");
    }
  }

  const ollamaBusy = ollamaPhase === "downloading" || ollamaPhase === "starting" || ollamaPhase === "pulling";

  async function handleSelectModel(model: string) {
    if (settings?.ollama_model === model) return;
    try {
      const updated = await saveOllamaModel(model);
      setSettings(updated);
    } catch {
      // ignore — model still saved on next explicit save
    }
  }

  async function handleTestKey() {
    setTestingKey(true);
    setKeyTest(null);
    try {
      const r = await validateGemini(keyInput.trim() || undefined);
      setKeyTest(r);
    } catch {
      setKeyTest({ valid: false, message: "Erreur réseau lors de la validation." });
    } finally {
      setTestingKey(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      // Mandatory validity check: never persist a Gemini key that doesn't work.
      if (keyInput.trim()) {
        const r = await validateGemini(keyInput.trim());
        setKeyTest(r);
        if (!r.valid) {
          setSaving(false);
          return;
        }
      }
      const updated = await saveSettings(keyInput.trim() || null, fontSize);
      setSettings(updated);
      setKeyInput("");
      applyFontSize(fontSize);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } finally {
      setSaving(false);
    }
  }

  const provider = settings?.provider ?? "ollama";

  async function handleConnectGmail() {
    setGmailConnecting(true);
    try {
      const { auth_url } = await startGmailAuth();
      window.open(auth_url, "_blank");
      // Poll until the backend confirms the token was stored
      let attempts = 0;
      gmailPollRef.current = setInterval(() => {
        attempts++;
        void fetchSettings().then((s) => {
          if (s.gmail_connected) {
            setSettings(s);
            setGmailConnecting(false);
            if (gmailPollRef.current) clearInterval(gmailPollRef.current);
          } else if (attempts >= 80) {
            // ~2 min timeout
            setGmailConnecting(false);
            if (gmailPollRef.current) clearInterval(gmailPollRef.current);
          }
        });
      }, 1500);
    } catch {
      setGmailConnecting(false);
    }
  }

  async function handleDisconnectGmail() {
    await disconnectGmail();
    const updated = await fetchSettings();
    setSettings(updated);
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="flex h-10 w-full items-center justify-center gap-2 border border-line text-sm font-medium text-zinc-600 hover:bg-zinc-50"
        >
          <Settings className="h-4 w-4" />
          Paramètres
        </button>
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/20 backdrop-blur-md" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-line/50 bg-white/92 backdrop-blur-3xl p-6 shadow-float focus:outline-none max-h-[90vh] overflow-y-auto">
          <div className="mb-5 flex items-center justify-between">
            <Dialog.Title className="text-base font-semibold">Paramètres</Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="grid h-7 w-7 place-items-center text-zinc-500 hover:text-zinc-800">
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* Provider status */}
          <div className="mb-5 flex items-center gap-2 rounded border border-line bg-zinc-50 px-3 py-2 text-sm">
            <span className={`h-2 w-2 rounded-full ${provider === "gemini" ? "bg-green-500" : "bg-zinc-400"}`} />
            <span className="text-zinc-700">
              {provider === "gemini" ? "Utilise Gemini 2.0 Flash" : "Utilise Ollama en local"}
            </span>
          </div>

          {/* Ollama section */}
          <div className="mb-5 space-y-3 rounded-xl border border-line bg-zinc-50/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Ollama (IA locale)</span>
              {setupStatus && (
                <span className={`flex items-center gap-1.5 text-xs font-medium ${setupStatus.ollama_ready ? "text-green-700" : "text-zinc-500"}`}>
                  {setupStatus.ollama_ready
                    ? <><CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> Actif</>
                    : <><Circle className="h-3.5 w-3.5" /> Inactif</>}
                </span>
              )}
            </div>

            {/* Models list — click to set as active */}
            {setupStatus && setupStatus.models.length > 0 && (
              <div className="space-y-1">
                {setupStatus.models.map((m) => {
                  const isActive = settings?.ollama_model === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => void handleSelectModel(m)}
                      className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs text-left transition-colors ${
                        isActive
                          ? "border-brand-300 bg-brand-50 text-brand-800"
                          : "border-line bg-white text-zinc-700 hover:bg-zinc-50"
                      }`}
                    >
                      <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-brand-600" : "text-emerald-600"}`} />
                      <span className="font-mono flex-1">{m}</span>
                      {isActive && <span className="text-[10px] font-semibold text-brand-600">Actif</span>}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Error */}
            {ollamaError && ollamaPhase === "error" && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{ollamaError}</p>
            )}

            {/* In-progress feedback */}
            {ollamaBusy && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-zinc-600">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />
                  {ollamaPhase === "downloading" && `Téléchargement d'Ollama… ${downloadPct}%`}
                  {ollamaPhase === "starting" && "Démarrage d'Ollama…"}
                  {ollamaPhase === "pulling" && `Téléchargement du modèle… ${pullPct}% — ${pullStatusMsg}`}
                </div>
                {(ollamaPhase === "downloading" || ollamaPhase === "pulling") && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
                    <div
                      className="h-full rounded-full bg-brand-600 transition-all duration-300 ease-out"
                      style={{ width: `${ollamaPhase === "downloading" ? downloadPct : pullPct}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Actions */}
            {!ollamaBusy && setupStatus && (
              <div className="space-y-2">
                {!setupStatus.ollama_ready && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleDownloadOllama()}
                      className="flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-brand-700 text-xs font-medium text-white hover:bg-brand-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Télécharger Ollama (~300 Mo)
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStartOllama()}
                      className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border border-line text-xs text-zinc-600 hover:bg-white"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Démarrer Ollama (déjà installé)
                    </button>
                  </>
                )}
                {setupStatus.ollama_ready && !showModelPull && (
                  <button
                    type="button"
                    onClick={() => setShowModelPull(true)}
                    className="flex h-8 w-full items-center justify-center gap-1.5 rounded-xl border border-line text-xs font-medium text-zinc-600 hover:bg-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Télécharger un modèle
                    <ChevronDown className="h-3 w-3" />
                  </button>
                )}
                {setupStatus.ollama_ready && showModelPull && (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      {PULL_MODELS.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedPullModel(m.id)}
                          className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${selectedPullModel === m.id ? "border-brand-500 bg-brand-50 text-brand-800" : "border-line text-zinc-600 hover:bg-white"}`}
                        >
                          <span className={`h-3 w-3 shrink-0 rounded-full border ${selectedPullModel === m.id ? "border-brand-600 bg-brand-600" : "border-zinc-300"}`} />
                          <span className="font-mono font-medium">{m.label}</span>
                          <span className="ml-auto text-zinc-400">{m.size}</span>
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePullModel()}
                        className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-700 text-xs font-medium text-white hover:bg-brand-800"
                      >
                        <Play className="h-3 w-3" />
                        Télécharger
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowModelPull(false)}
                        className="flex h-8 items-center justify-center rounded-xl border border-line px-3 text-xs text-zinc-500 hover:bg-white"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Gemini key section */}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Clé API Gemini
            </label>
            {settings?.gemini_api_key && (
              <p className="text-xs text-zinc-500">
                Actuelle : <span className="font-mono">{settings.gemini_api_key}</span>
              </p>
            )}
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={settings?.gemini_api_key ? "Nouvelle clé pour remplacer…" : "AIza…"}
              className="h-10 w-full rounded-xl border border-line/60 bg-white/70 px-3 text-sm font-mono outline-none focus:border-brand-700 focus:ring-2 focus:ring-brand-500/30 transition-all"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleTestKey()}
                disabled={testingKey || (!keyInput.trim() && !settings?.gemini_api_key)}
                className="flex h-8 items-center gap-1.5 rounded-xl border border-line px-3 text-xs font-medium text-zinc-600 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                {testingKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {testingKey ? "Test en cours…" : "Tester la clé"}
              </button>
              {keyTest && (
                <span className={`text-xs ${keyTest.valid ? "text-green-600" : "text-red-600"}`}>
                  {keyTest.valid ? "✓ " : "✕ "}
                  {keyTest.message}
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              Obtenez votre clé sur{" "}
              <span className="font-medium text-zinc-600">aistudio.google.com/apikey</span>.
              Avec cette clé, les CVs sont traités par Gemini 2.0 Flash au lieu d'Ollama.
            </p>
          </div>

          {/* Font size section */}
          <div className="mt-5 space-y-2 border-t border-line pt-5">
            <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500 flex items-center gap-1.5">
              <Type className="h-3.5 w-3.5" /> Taille du texte
            </label>
            <div className="flex gap-1">
              {(["small", "medium", "large"] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setFontSize(size)}
                  className={`flex-1 rounded-xl border py-1.5 text-sm transition-colors ${
                    fontSize === size
                      ? "border-brand-700 bg-brand-50 text-brand-700 font-medium"
                      : "border-line text-zinc-600 hover:bg-zinc-50"
                  }`}
                  style={{ fontSize: size === "small" ? "12px" : size === "large" ? "15px" : "13px" }}
                >
                  {size === "small" ? "Petite" : size === "medium" ? "Moyenne" : "Grande"}
                </button>
              ))}
            </div>
          </div>

          {/* Gmail section */}
          <div className="mt-5 space-y-2 border-t border-line pt-5">
            <label className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Source d'e-mails
            </label>
            {settings?.gmail_connected ? (
              <div className="flex items-center justify-between rounded border border-line bg-zinc-50 px-3 py-2">
                <div className="flex items-center gap-2 text-sm">
                  <Mail className="h-4 w-4 text-green-600" />
                  <span className="font-medium text-green-700">{settings.gmail_user_email}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDisconnectGmail()}
                  className="text-xs text-zinc-500 hover:text-signal-red"
                >
                  Déconnecter
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnectGmail()}
                disabled={gmailConnecting}
                className="flex h-10 w-full items-center justify-center gap-2 border border-line text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Mail className="h-4 w-4" />
                {gmailConnecting ? "En attente de Google…" : "Connecter un compte Gmail"}
              </button>
            )}
            <p className="text-xs text-zinc-400">
              Vérifie votre boîte toutes les 10 min pour les e-mails avec pièces jointes PDF. Nécessite{" "}
              <span className="font-medium text-zinc-600">GOOGLE_CLIENT_ID</span> et{" "}
              <span className="font-medium text-zinc-600">GOOGLE_CLIENT_SECRET</span> dans .env.
            </p>
          </div>

          <div className="mt-5 flex items-center justify-between">
            {settings?.gemini_api_key && (
              <button
                type="button"
                onClick={() => { setKeyInput(""); void saveSettings(null, fontSize).then((s) => { setSettings(s); applyFontSize(fontSize); }); }}
                className="text-xs text-zinc-500 hover:text-signal-red"
              >
                Supprimer la clé (utiliser Ollama)
              </button>
            )}
            <div className="ml-auto flex items-center gap-2">
              {saved && (
                <span className="flex items-center gap-1 text-xs text-green-600">
                  <Check className="h-3.5 w-3.5" /> Enregistré
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving || (!keyInput.trim() && fontSize === (settings?.font_size ?? "medium"))}
                className="flex h-9 items-center gap-2 border border-brand-700 px-4 text-sm font-medium text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? "Enregistrement…" : "Enregistrer"}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
