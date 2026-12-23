"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { createProgressLog } from "@/actions/progress";
import { ObjectPicker } from "@/components/objects/object-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { todayInAppZone } from "@/lib/dates";
import { MAX_HARVEST_KG, MAX_HEIGHT_CM } from "@/lib/validation";
import { buildProgressInput, hasInvalidMetric } from "@/lib/progress-form";
import { PhotoUploader, type UploadedPhoto } from "./photo-uploader";

export function ProgressFormDialog({
  gardenId,
  open,
  onOpenChange,
}: {
  gardenId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("progress");
  const tc = useTranslations("common");
  const tErr = useTranslations("errors");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [note, setNote] = useState("");
  const [occurredAt, setOccurredAt] = useState(todayInAppZone());
  const [photos, setPhotos] = useState<UploadedPhoto[]>([]);
  const [objectId, setObjectId] = useState<string | null>(null);
  const [harvestKg, setHarvestKg] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [metricError, setMetricError] = useState(false);

  const canSubmit = Boolean(note.trim()) || photos.length > 0;

  function submit(event: React.FormEvent) {
    event.preventDefault();

    // Never drop a typed measurement silently: stop and say what is wrong.
    if (hasInvalidMetric({ harvestKg, heightCm })) {
      setMetricError(true);
      setShowMore(true);
      return;
    }
    setMetricError(false);

    startTransition(async () => {
      const result = await createProgressLog(
        gardenId,
        buildProgressInput({ note, occurredAt, objectId, harvestKg, heightCm, photos }),
      );

      if (!result.ok) {
        toast.error(tErr(result.error));
        return;
      }

      setNote("");
      setPhotos([]);
      setHarvestKg("");
      setHeightCm("");
      setObjectId(null);
      onOpenChange(false);
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // A stale metric error must not greet the next opening.
        setMetricError(false);
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("add")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={submit} className="flex flex-col gap-4">
          <PhotoUploader gardenId={gardenId} onChange={setPhotos} />

          <div className="flex flex-col gap-2">
            <Label htmlFor="progress-note">{t("note")}</Label>
            <Textarea
              id="progress-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={t("notePlaceholder")}
              maxLength={2000}
              rows={3}
              className="text-base"
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="progress-object">{t("object")}</Label>
            <ObjectPicker
              id="progress-object"
              gardenId={gardenId}
              value={objectId}
              onChange={setObjectId}
            />
          </div>

          <button
            type="button"
            onClick={() => setShowMore((value) => !value)}
            className="flex min-h-11 items-center gap-1 self-start text-base font-medium text-muted-foreground hover:text-foreground"
          >
            <ChevronDown
              className={`size-4 transition-transform ${showMore ? "rotate-180" : ""}`}
              aria-hidden
            />
            {showMore ? tc("less") : tc("more")}
          </button>

          {showMore && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="progress-date">{t("date")}</Label>
                <Input
                  id="progress-date"
                  type="date"
                  value={occurredAt}
                  onChange={(event) => setOccurredAt(event.target.value)}
                  className="h-11 text-base"
                />
              </div>

              <fieldset className="grid grid-cols-2 gap-3">
                <legend className="mb-2 text-base font-medium">{t("metrics")}</legend>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="metric-harvest">{t("metricHarvestKg")}</Label>
                  <Input
                    id="metric-harvest"
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min={0}
                    value={harvestKg}
                    aria-invalid={metricError || undefined}
                    aria-describedby={metricError ? "metric-error" : undefined}
                    onChange={(event) => {
                      setHarvestKg(event.target.value);
                      setMetricError(false);
                    }}
                    className="h-11 text-base"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="metric-height">{t("metricHeightCm")}</Label>
                  <Input
                    id="metric-height"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={heightCm}
                    aria-invalid={metricError || undefined}
                    aria-describedby={metricError ? "metric-error" : undefined}
                    onChange={(event) => {
                      setHeightCm(event.target.value);
                      setMetricError(false);
                    }}
                    className="h-11 text-base"
                  />
                </div>
                {metricError && (
                  <p
                    id="metric-error"
                    role="alert"
                    className="col-span-2 text-base text-destructive"
                  >
                    {t("metricInvalid", { harvest: MAX_HARVEST_KG, height: MAX_HEIGHT_CM })}
                  </p>
                )}
              </fieldset>
            </div>
          )}

          <DialogFooter>
            <Button type="submit" size="touch" disabled={pending || !canSubmit}>
              {pending ? tc("loading") : tc("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
