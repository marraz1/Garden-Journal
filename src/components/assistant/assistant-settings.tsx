"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ChevronDown, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AI_PROVIDERS, getProvider, normalizeRouter } from "@/lib/assistant/ai-providers";
import {
  maskKey,
  removeAllAppStorage,
  saveSetup,
  savePrefs,
  type AiSetup,
} from "@/lib/assistant/ai-storage";
import { testConnection, validateKey, type TestRequestDeps } from "@/lib/assistant/ai-test-request";
import { reasonText, type FormError } from "./assistant-setup";
import { useAiPrefs } from "./use-ai-prefs";

const OTHER_MODEL = "__other__";
const SELECT_CLASS =
  "h-11 w-full appearance-none rounded-lg border border-input bg-card px-2.5 pr-9 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export interface AssistantSettingsProps {
  setup: AiSetup;
  /** Back to the chat (same conversation: the chat stays mounted behind this screen). */
  onBack: () => void;
  /** The key and settings are gone; the window shows the setup screen. */
  onDeleted: () => void;
  /** Injection point for tests; the browser's own fetch is used otherwise. */
  testDeps?: TestRequestDeps;
  /** Injection point for tests. */
  removeStorage?: () => boolean;
  /** Tells the window while the delete confirmation is open, so Esc cancels only that. */
  onConfirmingChange?: (confirming: boolean) => void;
}

/**
 * Settings of the assistant window (AI-06, R2.4 to R2.8). Reads and writes only the app's
 * own `gj-ai-*` storage and talks only to the chosen provider. The stored key is never
 * rendered in full: only its last four characters, and a replacement key is typed blind.
 */
export function AssistantSettings({
  setup,
  onBack,
  onDeleted,
  testDeps,
  removeStorage = removeAllAppStorage,
  onConfirmingChange,
}: AssistantSettingsProps) {
  const t = useTranslations("assistant.settings");
  const te = useTranslations("assistant.setup");
  const prefs = useAiPrefs();
  const ids = useId();
  const backRef = useRef<HTMLButtonElement>(null);
  const keyRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    backRef.current?.focus();
    return () => abortRef.current?.abort();
  }, []);

  const [confirming, setConfirming] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);
  const refocusDelete = useRef(false);
  // Cancel or Esc unmounts the focused confirmation; hand focus back to the Delete button.
  useEffect(() => {
    if (!confirming && refocusDelete.current) {
      refocusDelete.current = false;
      deleteBtnRef.current?.focus();
    }
  }, [confirming]);
  // The window skips its own Esc-to-close while confirming (it reads this via the callback).
  useEffect(() => {
    onConfirmingChange?.(confirming);
    if (!confirming) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        refocusDelete.current = true;
        setConfirming(false);
        setDeleteFailed(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      onConfirmingChange?.(false);
    };
  }, [confirming, onConfirmingChange]);
  const savedProvider = getProvider(setup.providerId) ?? AI_PROVIDERS[0];
  const [providerId, setProviderId] = useState(savedProvider.id);
  const provider = getProvider(providerId) ?? savedProvider;
  const custom = Boolean(provider.custom);
  const savedIsDefaultModel = provider.id === savedProvider.id && setup.model === provider.model;
  const [modelChoice, setModelChoice] = useState(custom || savedIsDefaultModel ? "" : OTHER_MODEL);
  const [otherModel, setOtherModel] = useState(savedIsDefaultModel ? "" : setup.model);
  const [customUrl, setCustomUrl] = useState(savedProvider.custom ? setup.router : "");
  const [replacing, setReplacing] = useState(false);
  // Focus the key field once it exists (it is not mounted until `replacing` flips).
  useEffect(() => {
    if (replacing) keyRef.current?.focus();
  }, [replacing]);
  const [newKey, setNewKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<FormError | "needKey" | null>(null);
  const [status, setStatus] = useState<"checked" | "saved" | null>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);

  const useOther = custom || modelChoice === OTHER_MODEL;
  const model = useOther ? otherModel.trim() : provider.model;

  /** The values to test and save, or the reason they cannot be used. */
  function resolve(): { router: string; model: string; key: string } | FormError | "needKey" {
    const router = custom ? normalizeRouter(customUrl) : provider.router;
    if (!router) return "invalidUrl";
    if (!model) return "emptyModel";
    const sameProvider = provider.id === savedProvider.id && router === setup.router;
    let key = setup.key;
    if (replacing || !sameProvider) {
      key = newKey.trim();
      if (!key) {
        setReplacing(true);
        return sameProvider ? "emptyKey" : "needKey";
      }
      const problem = validateKey(key);
      if (problem) return problem;
    }
    return { router, model, key };
  }

  async function run(kind: "check" | "save") {
    if (busy) return;
    setStatus(null);
    const target = resolve();
    if (typeof target === "string") {
      setError(target);
      if (target === "emptyKey" || target === "needKey") keyRef.current?.focus();
      return;
    }
    setError(null);
    setBusy(kind);
    const controller = new AbortController();
    abortRef.current = controller;
    const result = await testConnection(target, { ...testDeps, signal: controller.signal });
    if (controller.signal.aborted) return; // left the screen: show nothing, never save
    abortRef.current = null;
    setBusy(null);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    if (kind === "check") {
      setStatus("checked");
      return;
    }
    const next: AiSetup = {
      providerId: provider.id,
      providerName: custom ? new URL(target.router).host : provider.name,
      router: target.router,
      model: target.model,
      key: target.key,
    };
    if (!saveSetup(next)) {
      setError("storage");
      return;
    }
    setReplacing(false);
    setNewKey("");
    setShowKey(false);
    setStatus("saved");
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault(); // a key must never be submitted natively (URL or body to our server)
    void run("save");
  }

  function onDelete() {
    abortRef.current?.abort();
    if (!removeStorage()) {
      setDeleteFailed(true);
      return;
    }
    onDeleted();
  }

  const keyInvalid =
    error === "emptyKey" ||
    error === "needKey" ||
    error === "invalidKey" ||
    error === "keyChars" ||
    error === "keyTooLong";
  const errorText = error ? (error === "needKey" ? t("needKey") : reasonText(te, error)) : null;
  const keyErrorId = `${ids}-key-error`;
  const providerLabel = (p: (typeof AI_PROVIDERS)[number]) =>
    p.custom ? te("providerCustom") : p.id === "otari" ? te("providerOtari") : p.name;

  return (
    <div data-testid="assistant-settings" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-1.5">
        <button
          ref={backRef}
          type="button"
          onClick={onBack}
          aria-label={t("back")}
          data-testid="assistant-settings-back"
          className="flex size-11 shrink-0 items-center justify-center rounded-[14px] text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{t("title")}</h2>
      </div>

      <form
        onSubmit={onSubmit}
        noValidate
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 text-base [&>*]:shrink-0"
      >
        <p className="text-muted-foreground">{t("connected", { provider: setup.providerName })}</p>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-provider`} className="text-base">
            {te("provider")}
          </Label>
          <div className="relative">
            <select
              id={`${ids}-provider`}
              value={providerId}
              onChange={(e) => {
                setProviderId(e.target.value);
                setModelChoice("");
                setError(null);
                setStatus(null);
              }}
              className={SELECT_CLASS}
            >
              {AI_PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {providerLabel(p)}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-3.5 right-3 size-4 text-muted-foreground"
              aria-hidden
            />
          </div>
        </div>

        {custom && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${ids}-url`} className="text-base">
              {te("customUrl")}
            </Label>
            <Input
              id={`${ids}-url`}
              type="url"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://"
              aria-invalid={error === "invalidUrl" || undefined}
            />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={replacing ? `${ids}-key` : undefined} className="text-base">
            {te("key")}
          </Label>
          {replacing ? (
            <>
              <div className="relative">
                <Input
                  ref={keyRef}
                  id={`${ids}-key`}
                  type={showKey ? "text" : "password"}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder={t("newKeyPlaceholder")}
                  aria-invalid={keyInvalid || undefined}
                  aria-describedby={keyInvalid ? keyErrorId : undefined}
                  className="bg-card pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? te("hideKey") : te("showKey")}
                  aria-pressed={showKey}
                  className="absolute top-0 right-0 flex size-11 items-center justify-center text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {showKey ? (
                    <EyeOff className="size-5" aria-hidden />
                  ) : (
                    <Eye className="size-5" aria-hidden />
                  )}
                </button>
              </div>
              {provider.id === savedProvider.id && (
                <Button
                  type="button"
                  variant="ghost"
                  size="touch"
                  onClick={() => {
                    setReplacing(false);
                    setNewKey("");
                    setShowKey(false);
                    setError(null);
                  }}
                >
                  {t("cancelReplace")}
                </Button>
              )}
            </>
          ) : (
            <div className="flex items-center gap-2">
              <span
                role="img"
                data-testid="assistant-settings-key-mask"
                aria-label={t("keyMaskLabel", { last: setup.key.slice(-4) })}
                className="flex h-11 min-w-0 flex-1 items-center rounded-lg border border-input bg-card px-2.5 font-mono"
              >
                <span aria-hidden>{maskKey(setup.key)}</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="touch"
                onClick={() => {
                  setReplacing(true);
                  setStatus(null);
                }}
              >
                {t("replace")}
              </Button>
            </div>
          )}
          {keyInvalid && (
            <p
              id={keyErrorId}
              role="alert"
              data-testid="assistant-settings-key-error"
              className="text-destructive"
            >
              {errorText}
            </p>
          )}
          <p className="text-muted-foreground" data-testid="assistant-settings-key-notice">
            {t("keyNotice")}
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${ids}-model`} className="text-base">
            {te("model")}
          </Label>
          {!custom && (
            <div className="relative">
              <select
                id={`${ids}-model`}
                value={useOther ? OTHER_MODEL : provider.model}
                onChange={(e) => {
                  setModelChoice(e.target.value === OTHER_MODEL ? OTHER_MODEL : "");
                  setStatus(null);
                }}
                className={SELECT_CLASS}
              >
                <option value={provider.model}>{provider.model}</option>
                <option value={OTHER_MODEL}>{te("otherModel")}</option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute top-3.5 right-3 size-4 text-muted-foreground"
                aria-hidden
              />
            </div>
          )}
          {useOther && (
            <Input
              id={custom ? `${ids}-model` : undefined}
              aria-label={custom ? undefined : te("otherModelName")}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={otherModel}
              onChange={(e) => {
                setOtherModel(e.target.value);
                setStatus(null);
              }}
              aria-invalid={error === "emptyModel" || undefined}
            />
          )}
        </div>

        {error && !keyInvalid && (
          <p
            role="alert"
            data-testid="assistant-settings-error"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive-text"
          >
            {errorText}
          </p>
        )}
        {status && (
          <p
            role="status"
            data-testid="assistant-settings-status"
            className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2"
          >
            {status === "saved" ? t("saved") : t("checkOk")}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            size="touch"
            disabled={busy !== null}
            aria-busy={busy === "check"}
            onClick={() => void run("check")}
            className="shrink-0 sm:flex-1"
          >
            {busy === "check" ? te("checking") : t("check")}
          </Button>
          <Button
            type="submit"
            size="touch"
            disabled={busy !== null}
            aria-busy={busy === "save"}
            className="shrink-0 sm:flex-1"
          >
            {busy === "save" ? te("checking") : t("save")}
          </Button>
        </div>

        {/* The whole row is the label, so the click target is the row (>= 44 px), not the 32x18 switch. */}
        <label
          htmlFor={`${ids}-ask`}
          data-testid="assistant-settings-ask-row"
          className="flex min-h-11 cursor-pointer items-start justify-between gap-3 border-t border-border pt-4"
        >
          <span className="flex min-w-0 flex-col gap-1">
            <span id={`${ids}-ask-label`} className="font-medium">
              {t("askBefore")}
            </span>
            <span id={`${ids}-ask-hint`} className="text-muted-foreground">
              {t("askBeforeHint")}
            </span>
          </span>
          <Switch
            id={`${ids}-ask`}
            aria-labelledby={`${ids}-ask-label`}
            aria-describedby={`${ids}-ask-hint`}
            checked={prefs.askBeforeChange}
            onCheckedChange={(checked) => savePrefs({ askBeforeChange: checked })}
            className="mt-1"
          />
        </label>

        <div className="flex items-start gap-2.5 text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
          <p>{te("privacyKey")}</p>
        </div>

        <div className="border-t border-border pt-4">
          {confirming ? (
            <div
              role="alertdialog"
              aria-labelledby={`${ids}-del-title`}
              aria-describedby={`${ids}-del-desc`}
              data-testid="assistant-settings-confirm"
              className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
            >
              <p id={`${ids}-del-title`} className="font-semibold">
                {t("deleteConfirmTitle")}
              </p>
              <p id={`${ids}-del-desc`}>{t("deleteConfirmBody")}</p>
              {deleteFailed && (
                <p role="alert" className="text-destructive">
                  {t("deleteFailed")}
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="touch"
                  autoFocus
                  onClick={() => {
                    refocusDelete.current = true;
                    setConfirming(false);
                    setDeleteFailed(false);
                  }}
                  className="flex-1"
                >
                  {t("cancel")}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="touch"
                  onClick={onDelete}
                  data-testid="assistant-settings-confirm-delete"
                  className="flex-1"
                >
                  {t("deleteConfirm")}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              ref={deleteBtnRef}
              type="button"
              variant="outline"
              size="touch"
              onClick={() => setConfirming(true)}
              className="w-full text-destructive-text"
            >
              {t("delete")}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
