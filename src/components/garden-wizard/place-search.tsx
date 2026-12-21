"use client";

import { MapPinIcon, SearchIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  fetchPlaceLocation,
  MIN_QUERY_LENGTH,
  searchPlaces,
  type PlaceLocation,
  type PlaceSuggestion,
} from "@/lib/garden-wizard/locate";

type SearchState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "results"; suggestions: PlaceSuggestion[] }
  | { kind: "notFound" }
  | { kind: "unavailable" };

const DEBOUNCE_MS = 300;

/**
 * Address search (Places Autocomplete). Reports a chosen place via
 * `onSelect`; "not found" and "unavailable" are shown inline and never block
 * the rest of the step (the map can always be panned by hand).
 */
export function PlaceSearch({
  apiKey,
  languageCode,
  onSelect,
  onProblem,
  onOpenChange,
  showUnavailable = true,
}: {
  /** null = no Maps key: search is disabled and reports `unavailable`. */
  apiKey: string | null;
  languageCode?: string;
  onSelect: (place: PlaceLocation) => void;
  /** Lets the parent mirror the problem (e.g. to hint at panning by hand). */
  onProblem?: (problem: "notFound" | "unavailable" | null) => void;
  /** True while the dropdown or a message card is visible (parent hides floating controls). */
  onOpenChange?: (open: boolean) => void;
  /** False when the parent already shows the unavailable alert (avoids two identical alerts). */
  showUnavailable?: boolean;
}) {
  const t = useTranslations("gardenWizard");
  const tErr = useTranslations("errors");
  const listId = useId();
  const [query, setQuery] = useState("");
  const [state, setState] = useState<SearchState>({ kind: "idle" });
  const [active, setActive] = useState(-1);
  const sessionRef = useRef<string>("");
  const abortRef = useRef<AbortController | null>(null);
  // Set when the query changed because the user picked a suggestion: that
  // change must not start another (billed) autocomplete request.
  const justSelectedRef = useRef(false);

  const newSession = () => {
    sessionRef.current = crypto.randomUUID();
  };

  const report = useCallback(
    (s: SearchState) => {
      setState(s);
      setActive(-1);
      onProblem?.(s.kind === "notFound" || s.kind === "unavailable" ? s.kind : null);
      onOpenChange?.(s.kind === "results" || s.kind === "notFound" || s.kind === "unavailable");
    },
    [onProblem, onOpenChange],
  );

  const run = useCallback(
    async (q: string) => {
      abortRef.current?.abort();
      if (q.trim().length < MIN_QUERY_LENGTH) {
        report({ kind: "idle" });
        return;
      }
      if (!apiKey) {
        report({ kind: "unavailable" });
        return;
      }
      if (!sessionRef.current) newSession();
      const controller = new AbortController();
      abortRef.current = controller;
      setState({ kind: "loading" });
      try {
        const res = await searchPlaces({
          query: q,
          apiKey,
          sessionToken: sessionRef.current,
          languageCode,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!res.ok) report({ kind: "unavailable" });
        else if (res.suggestions.length === 0) report({ kind: "notFound" });
        else report({ kind: "results", suggestions: res.suggestions });
      } catch {
        // Aborted by a newer keystroke: the newer run owns the state.
      }
    },
    [apiKey, languageCode, report],
  );

  useEffect(() => {
    if (justSelectedRef.current) {
      justSelectedRef.current = false;
      return;
    }
    const id = setTimeout(() => void run(query), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [query, run]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function choose(s: PlaceSuggestion) {
    if (!apiKey) return;
    abortRef.current?.abort();
    justSelectedRef.current = true;
    setQuery(s.text);
    setState({ kind: "loading" });
    const res = await fetchPlaceLocation({
      placeId: s.placeId,
      apiKey,
      sessionToken: sessionRef.current || (newSession(), sessionRef.current),
      languageCode,
    });
    newSession(); // The session ends with the details request.
    if (!res.ok) {
      report({ kind: "unavailable" });
      return;
    }
    report({ kind: "idle" });
    onSelect({ location: res.place.location, address: res.place.address ?? s.text });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const list = state.kind === "results" ? state.suggestions : [];
    if (e.key === "ArrowDown" && list.length) {
      e.preventDefault();
      setActive((i) => (i + 1) % list.length);
    } else if (e.key === "ArrowUp" && list.length) {
      e.preventDefault();
      setActive((i) => (i <= 0 ? list.length - 1 : i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (list.length) void choose(list[active >= 0 ? active : 0]);
      else void run(query);
    } else if (e.key === "Escape") {
      report({ kind: "idle" });
    }
  }

  const expanded = state.kind === "results";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-11 items-center gap-2 rounded-2xl border border-border/70 glass px-3">
        <SearchIcon
          className={`size-4 shrink-0 text-muted-foreground ${state.kind === "loading" ? "animate-pulse" : ""}`}
          aria-hidden
        />
        <input
          type="text"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          maxLength={200}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {state.kind === "results" ? t("resultCount", { count: state.suggestions.length }) : ""}
      </p>

      {state.kind === "results" && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t("searchResults")}
          className="pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-border/70 glass shadow-lg"
        >
          {state.suggestions.map((s, i) => (
            <li
              key={s.placeId}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void choose(s)}
              className="flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 text-base aria-selected:bg-accent"
            >
              <MapPinIcon className="size-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.main}</span>
                {s.secondary && (
                  <span className="block truncate text-muted-foreground">{s.secondary}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {state.kind === "notFound" && (
        <div
          role="status"
          className="pointer-events-auto flex flex-col gap-0.5 rounded-2xl border border-border/70 glass p-3 shadow-lg"
        >
          <p className="text-base font-medium">{tErr("addressNotFound")}</p>
          <p className="text-base text-muted-foreground">{t("moveByHand")}</p>
        </div>
      )}
      {state.kind === "unavailable" && showUnavailable && (
        <div
          role="alert"
          className="pointer-events-auto rounded-2xl border border-border/70 glass p-3 text-base font-medium shadow-lg"
        >
          {tErr("mapUnavailable")}
        </div>
      )}
    </div>
  );
}
