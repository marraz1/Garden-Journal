"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { searchCatalog, type CatalogOption } from "@/actions/plants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type Species = { id: string; name: string; latinName: string | null };

const DEBOUNCE_MS = 250;
const MAX_QUERY = 100;

type Results =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "list"; options: CatalogOption[] }
  | { kind: "error" };

/**
 * Catalog species picker (ARIA 1.2 combobox with a listbox popup). The catalog
 * is searched server-side (`searchCatalog`: LT, EN and Latin names, all
 * categories). The chosen species is shown below the field with a clear
 * button; typing never silently changes it.
 */
export function SpeciesCombobox({
  value,
  onChange,
  locale,
  disabled,
}: {
  value: Species | null;
  onChange: (species: Species | null) => void;
  locale: string;
  disabled?: boolean;
}) {
  const t = useTranslations("objectEdit");
  const id = useId();
  const listId = `${id}-list`;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Results>({ kind: "idle" });
  const [active, setActive] = useState(-1);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      setResults((r) => (r.kind === "list" ? r : { kind: "loading" }));
      searchCatalog(query, locale).then(
        (options) => {
          // A slower, older response must not overwrite a newer one.
          if (mine !== seq.current) return;
          setResults({ kind: "list", options });
          setActive(options.length > 0 ? 0 : -1);
        },
        () => {
          if (mine === seq.current) setResults({ kind: "error" });
        },
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, open, locale]);

  const options = results.kind === "list" ? results.options : [];

  // Keyboard navigation can move the active option out of the scrolled list.
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [active, open, listId, results]);

  function choose(option: CatalogOption) {
    onChange({ id: option.id, name: option.name, latinName: option.latinName });
    setQuery("");
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (options.length) setActive((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp" && open && options.length) {
      e.preventDefault();
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (e.key === "Enter" && open && active >= 0 && options[active]) {
      // Enter picks the highlighted option instead of submitting the form.
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  }

  const expanded = open && results.kind !== "idle";

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${id}-input`}>{t("speciesLabel")}</Label>
      <Input
        id={`${id}-input`}
        type="text"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        aria-describedby={`${id}-hint`}
        autoComplete="off"
        maxLength={MAX_QUERY}
        disabled={disabled}
        placeholder={t("speciesPlaceholder")}
        value={query}
        className="h-11"
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      <p id={`${id}-hint`} className="text-base text-muted-foreground">
        {t("speciesHint")}
      </p>

      <p className="sr-only" role="status" aria-live="polite">
        {results.kind === "list" && open ? t("resultCount", { count: options.length }) : ""}
      </p>

      <ul
        id={listId}
        role="listbox"
        aria-label={t("resultsLabel")}
        hidden={!expanded || options.length === 0}
        className="flex max-h-64 flex-col overflow-y-auto rounded-2xl border border-border/70 bg-popover shadow-lg"
      >
        {options.map((o, i) => (
          <li
            key={o.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // mousedown fires before blur; without this the list would close first.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(o)}
            className="flex min-h-11 cursor-pointer flex-col justify-center px-3 py-2 text-base aria-selected:bg-accent"
          >
            <span className="font-medium">{o.name}</span>
            {o.latinName && (
              <span className="text-base text-muted-foreground italic">{o.latinName}</span>
            )}
          </li>
        ))}
      </ul>
      {expanded && results.kind === "list" && options.length === 0 && (
        <p className="text-base text-muted-foreground">{t("noResults")}</p>
      )}
      {expanded && results.kind === "error" && (
        <p role="alert" className="text-base text-destructive">
          {t("searchFailed")}
        </p>
      )}

      <div className="flex min-h-11 items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card px-3 py-1">
        {value ? (
          <>
            <span className="min-w-0 text-base">
              <span className="font-medium">{value.name}</span>
              {value.latinName && (
                <span className="text-muted-foreground italic"> · {value.latinName}</span>
              )}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-touch"
              className="shrink-0"
              aria-label={t("speciesClear")}
              disabled={disabled}
              onClick={() => onChange(null)}
            >
              <X className="size-4" aria-hidden />
            </Button>
          </>
        ) : (
          <span className="text-base text-muted-foreground">{t("speciesNone")}</span>
        )}
      </div>
    </div>
  );
}
