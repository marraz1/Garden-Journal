"use client";

import { ImageIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  prepareBackgroundImage,
  BackgroundImageError,
  type PreparedBackground,
} from "@/lib/images";
import { cn } from "@/lib/utils";
import { WizardActions, WizardNav } from "./wizard-nav";

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif";

/**
 * Wizard step 1: pick the picture. It is only decoded and shrunk here
 * (`prepareBackgroundImage`); it is uploaded at the review step, so quitting
 * the wizard leaves nothing in blob storage.
 */
export function ImageStep({
  image,
  onImage,
  onNext,
  prepare = prepareBackgroundImage,
  nav,
  footer,
}: {
  image: PreparedBackground | null;
  onImage: (image: PreparedBackground) => void;
  onNext?: () => void;
  /** Replaces the "Step 1 of 4" header. */
  nav?: ReactNode;
  /** Replaces the Next row; sticks to the bottom of the scrolling dialog it sits in. */
  footer?: ReactNode;
  /** Override for tests (jsdom cannot decode images). */
  prepare?: (file: File) => Promise<PreparedBackground>;
}) {
  const t = useTranslations("imageWizard.image");
  const tErr = useTranslations("errors");
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<"imageUnreadable" | "imageTooSmall" | "imageTooLarge" | null>(
    null,
  );

  async function take(file: File | undefined) {
    if (!file) return;
    const ticket = ++latest.current;
    setBusy(true);
    setError(null);
    try {
      const prepared = await prepare(file);
      if (ticket !== latest.current) {
        URL.revokeObjectURL(prepared.previewUrl);
        return;
      }
      onImage(prepared);
    } catch (e) {
      if (ticket !== latest.current) return;
      setError(e instanceof BackgroundImageError ? e.code : "imageUnreadable");
    } finally {
      if (ticket === latest.current) setBusy(false);
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setOver(false);
    void take(e.dataTransfer.files?.[0]);
  }

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-4 py-4">
      {nav === undefined ? <WizardNav step="image" /> : nav}
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <p className="text-base text-muted-foreground">{t("hint")}</p>

      <div
        data-testid="image-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-border bg-card p-4 text-center",
          over && "border-primary bg-primary/10",
        )}
      >
        {image ? (
          // A blob: URL of the user's own file; next/image cannot optimise it.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image.previewUrl}
            alt={t("previewLabel")}
            className="max-h-64 w-full rounded-2xl bg-muted object-contain"
          />
        ) : (
          <ImageIcon className="size-10 text-muted-foreground" aria-hidden />
        )}
        {image && (
          <p className="text-base text-muted-foreground">
            {t("size", { width: image.widthPx, height: image.heightPx })}
          </p>
        )}
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          tabIndex={-1}
          aria-hidden
          className="hidden"
          data-testid="image-file-input"
          onChange={(e) => {
            void take(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          variant={image ? "outline" : "default"}
          className="h-11 text-base"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {image ? t("replace") : t("choose")}
        </Button>
        <p className="text-base text-muted-foreground">
          {over ? t("dropActive") : image ? t("formats") : `${t("drop")}. ${t("formats")}`}
        </p>
      </div>

      <p className="text-base text-muted-foreground">{t("privacyNote")}</p>

      <p role="status" aria-live="polite" className="text-base text-muted-foreground">
        {busy ? t("preparing") : ""}
      </p>
      {error && (
        <p
          role="alert"
          className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-base font-medium text-destructive"
        >
          {tErr(error)}
        </p>
      )}

      {footer ? (
        <div className="sticky bottom-0 -mx-1 bg-background px-1 pt-2 pb-1">{footer}</div>
      ) : (
        <WizardActions onNext={onNext ?? (() => {})} nextDisabled={!image || busy} />
      )}
    </section>
  );
}
