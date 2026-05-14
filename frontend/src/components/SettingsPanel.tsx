import * as Dialog from "@radix-ui/react-dialog";
import { Check, Mail, Settings, Type, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { disconnectGmail, fetchSettings, saveSettings, startGmailAuth } from "../lib/api";
import type { UserSettings } from "../lib/types";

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
  const [gmailConnecting, setGmailConnecting] = useState(false);
  const gmailPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!open) return;
    void fetchSettings().then((s) => {
      setSettings(s);
      setKeyInput("");
      setFontSize(s.font_size ?? "medium");
      applyFontSize(s.font_size ?? "medium");
    });
    return () => {
      if (gmailPollRef.current) clearInterval(gmailPollRef.current);
    };
  }, [open]);

  async function handleSave() {
    setSaving(true);
    try {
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
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-line/50 bg-white/92 backdrop-blur-3xl p-6 shadow-float focus:outline-none">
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
            <p className="text-xs text-zinc-400">
              Obtenez votre clé sur{" "}
              <span className="font-medium text-zinc-600">aistudio.google.com/apikey</span>.
              Avec cette clé, les CVs sont traités par Gemini 1.5 Pro au lieu d'Ollama.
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
