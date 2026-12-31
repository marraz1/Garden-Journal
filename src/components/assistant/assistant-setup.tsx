"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ExternalLink, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  browserConnectDeps,
  startConnect,
  isConnectAvailable,
  type ConnectDeps,
} from "@/lib/assistant/ai-connect";
import {
  AI_PROVIDERS,
  DEFAULT_PROVIDER_ID,
  getProvider,
  normalizeRouter,
} from "@/lib/assistant/ai-providers";
import { saveSetup, type AiSetup } from "@/lib/assistant/ai-storage";
import {
  testConnection,
  validateKey,
  type TestFailure,
  type TestRequestDeps,
} from "@/lib/assistant/ai-test-request";
import { setConnectOutcome, useConnectOutcome } from "./ai-connect-outcome";

export type Translate = ReturnType<typeof useTranslations>;

const OTHER_MODEL = "__other__";

export type FormError = "emptyKey" | "invalidUrl" | "emptyModel" | "storage" | TestFailure;

export interface AssistantSetupProps {
  /** Called after a pasted key passed the test request and was saved. */
  onSaved?: (setup: AiSetup) => void;
  /** Injection points for tests; the browser's own are used otherwise. */
  testDeps?: TestRequestDeps;
  connectDeps?: () => ConnectDeps;
}

const SELECT_CLASS =
  "h-11 w-full appearance-none rounded-lg border border-input bg-card px-2.5 pr-9 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * First-run screen of the assistant window (AI-05, R2). Self-contained: it reads and
 * writes only the app's own setup storage and talks only to the chosen provider.
 */
export function AssistantSetup({ onSaved, testDeps, connectDeps }: AssistantSetupProps) {
  const t = useTranslations("assistant.setup");
  const outcome = useConnectOutcome();
  const ids = useId();
  const keyRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Closing the window unmounts this screen; a test request still running must not save afterwards.
  useEffect(() => () => abortRef.current?.abort(), []);

  const [providerId, setProviderId] = useState(DEFAULT_PROVIDER_ID);
  const provider = getProvider(providerId)!;
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [modelChoice, setModelChoice] = useState("");
  const [otherModel, setOtherModel] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [error, setError] = useState<FormError | null>(null);
  const [busy, setBusy] = useState<"test" | "connect" | null>(null);
  const [connectProblem, setConnectProblem] = useState<"unavailable" | "storage" | null>(null);

  const custom = Boolean(provider.custom);
  const useOther = custom || modelChoice === OTHER_MODEL;
  const model = useOther ? otherModel.trim() : provider.model;
  const connectAvailable = typeof window !== "undefined" && isConnectAvailable();

  function resolveTarget(): { router: string; model: string } | FormError {
    const router = custom ? normalizeRouter(customUrl) : provider.router;
    if (!router) return "invalidUrl";
    if (!model) return "emptyModel";
    return { router, model };
  }

  async function onSubmit(e: FormEvent) {
    // Never let the form submit natively: a key must not end up in a URL or request body to us.
    e.preventDefault();
    if (busy) return;
    setConnectOutcome(null);
    const trimmed = key.trim();
    if (!trimmed) {
      setError("emptyKey");
      keyRef.current?.focus();
      return; // no request
    }
    const keyProblem = validateKey(trimmed);
    if (keyProblem) {
      setError(keyProblem);
      keyRef.current?.focus();
      return;
    }
    const target = resolveTarget();
    if (typeof target === "string") {
      setError(target);
      return;
    }
    setError(null);
    setBusy("test");
    const controller = new AbortController();
    abortRef.current = controller;
    const result = await testConnection(
      { ...target, key: trimmed },
      { ...testDeps, signal: controller.signal },
    );
    // The window was closed while the request ran: show nothing and never save.
    if (controller.signal.aborted) return;
    abortRef.current = null;
    setBusy(null);
    if (!result.ok) {
      setError(result.reason); // values stay in the form
      return;
    }
    const setup: AiSetup = {
      providerId: provider.id,
      providerName: custom ? new URL(target.router).host : provider.name,
      router: target.router,
      model: target.model,
      key: trimmed,
    };
    if (!saveSetup(setup)) {
      setError("storage");
      return;
    }
    onSaved?.(setup);
  }

  async function onConnect() {
    if (busy || !provider.connect) return;
    setConnectOutcome(null);
    setConnectProblem(null);
    if (!model) {
      setError("emptyModel");
      return;
    }
    setError(null);
    setBusy("connect");
    const result = await startConnect(
      provider.connect,
      model,
      (connectDeps ?? browserConnectDeps)(),
    );
    if (!result.ok) {
      setBusy(null);
      setConnectProblem(result.reason);
    }
    // On success the browser is leaving the page; keep the busy state until it does.
  }

  const errorText = error ? reasonText(t, error) : null;
  const providerLabel = (p: (typeof AI_PROVIDERS)[number]) =>
    p.custom ? t("providerCustom") : p.id === "otari" ? t("providerOtari") : p.name;
  const outcomeText = outcome
    ? outcome.status === "cancelled"
      ? t("outcome.cancelled")
      : outcomeReasonText(t, outcome.reason)
    : null;
  const keyErrorId = `${ids}-key-error`;
  const keyInvalid =
    error === "emptyKey" ||
    error === "invalidKey" ||
    error === "keyChars" ||
    error === "keyTooLong";

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      data-testid="assistant-setup"
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 text-base"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{t("title")}</h2>
        <p className="text-muted-foreground">{t("intro")}</p>
      </div>

      {outcomeText && (
        <p
          role="alert"
          data-testid="assistant-setup-outcome"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive-text"
        >
          {outcomeText}
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-provider`} className="text-base">
          {t("provider")}
        </Label>
        <div className="relative">
          <select
            id={`${ids}-provider`}
            value={providerId}
            onChange={(e) => {
              setProviderId(e.target.value);
              setModelChoice("");
              setError(null);
              setConnectProblem(null);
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
            {t("customUrl")}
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
          <p className="text-muted-foreground">{t("customUrlHint")}</p>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={`${ids}-key`} className="text-base">
            {t("key")}
          </Label>
          {provider.keyUrl && (
            <a
              href={provider.keyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 text-primary underline-offset-4 hover:underline"
            >
              {t("getKey")}
              <ExternalLink className="size-4" aria-hidden />
            </a>
          )}
        </div>
        <div className="relative">
          <Input
            ref={keyRef}
            id={`${ids}-key`}
            type={showKey ? "text" : "password"}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={t("keyPlaceholder")}
            aria-invalid={keyInvalid || undefined}
            aria-describedby={keyInvalid ? keyErrorId : undefined}
            className="bg-card pr-12"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? t("hideKey") : t("showKey")}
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
        {keyInvalid && (
          <p
            id={keyErrorId}
            role="alert"
            data-testid="assistant-setup-key-error"
            className="text-destructive"
          >
            {errorText}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${ids}-model`} className="text-base">
          {t("model")}
        </Label>
        {!custom && (
          <div className="relative">
            <select
              id={`${ids}-model`}
              value={useOther ? OTHER_MODEL : provider.model}
              onChange={(e) => setModelChoice(e.target.value === OTHER_MODEL ? OTHER_MODEL : "")}
              className={SELECT_CLASS}
            >
              <option value={provider.model}>{provider.model}</option>
              <option value={OTHER_MODEL}>{t("otherModel")}</option>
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
            aria-label={custom ? undefined : t("otherModelName")}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={otherModel}
            onChange={(e) => setOtherModel(e.target.value)}
            aria-invalid={error === "emptyModel" || undefined}
          />
        )}
        <p className="text-muted-foreground">{t("modelHint")}</p>
      </div>

      {error && !keyInvalid && (
        <p
          role="alert"
          data-testid="assistant-setup-error"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive-text"
        >
          {errorText}
        </p>
      )}

      <Button type="submit" size="touch" disabled={busy !== null} aria-busy={busy === "test"}>
        {busy === "test" ? t("checking") : t("saveAndStart")}
      </Button>

      {provider.connect && (
        <>
          <Button
            type="button"
            variant="outline"
            size="touch"
            disabled={busy !== null || !connectAvailable}
            onClick={onConnect}
          >
            {busy === "connect" ? t("opening") : t("connect", { provider: provider.name })}
          </Button>
          {(connectProblem || !connectAvailable) && (
            <p role="status" className="text-muted-foreground">
              {connectProblem === "storage" ? t("connectStorage") : t("connectUnavailable")}
            </p>
          )}
        </>
      )}

      <div className="flex items-start gap-2.5 text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div className="flex flex-col gap-2">
          <p>{t("privacyKey")}</p>
          <p data-testid="assistant-setup-data-notice">{t("privacyData")}</p>
          <p data-testid="assistant-setup-cost-notice">{t("privacyCost")}</p>
        </div>
      </div>
    </form>
  );
}

// Literal calls, so the unused-key scan can see every message.
export function reasonText(t: Translate, error: FormError): string {
  switch (error) {
    case "emptyKey":
      return t("error.emptyKey");
    case "invalidKey":
      return t("error.invalidKey");
    case "keyChars":
      return t("error.keyChars");
    case "keyTooLong":
      return t("error.keyTooLong");
    case "badAnswer":
      return t("error.badAnswer");
    case "invalidUrl":
      return t("error.invalidUrl");
    case "emptyModel":
      return t("error.emptyModel");
    case "storage":
      return t("error.storage");
    case "ownOrigin":
      return t("error.ownOrigin");
    case "unauthorized":
      return t("error.unauthorized");
    case "forbidden":
      return t("error.forbidden");
    case "notFound":
      return t("error.notFound");
    case "wrongRegion":
      return t("error.wrongRegion");
    case "rateLimited":
      return t("error.rateLimited");
    case "serverError":
      return t("error.serverError");
    case "timeout":
      return t("error.timeout");
    case "network":
      return t("error.network");
    default:
      return t("error.unexpected");
  }
}

function outcomeReasonText(t: Translate, reason: string): string {
  switch (reason) {
    case "stateMismatch":
      return t("outcome.stateMismatch");
    case "wrongIssuer":
      return t("outcome.wrongIssuer");
    case "expired":
      return t("outcome.expired");
    case "network":
      return t("outcome.network");
    case "storage":
      return t("outcome.storage");
    default:
      return t("outcome.refused");
  }
}
