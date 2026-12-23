"use client";

import { useDeferredValue, useId, useMemo } from "react";
import { SearchX, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ObjectKind } from "@/db/schema";
import { Link } from "@/i18n/navigation";
import { OBJECT_CATALOG } from "@/lib/garden-objects";
import {
  buildListItems,
  filterItems,
  formatArea,
  formatMetres,
  groupItems,
  summarizeAreas,
  type ListItem,
  type ListSize,
  type ListSourceObject,
  type PlanListInfo,
} from "@/lib/plan/list-view";
import { cn } from "@/lib/utils";
import { usePlanLayer } from "./plan-layer-context";
import { useListState } from "./plan-list-state";

/** Rows shown per group before "Show all"; a search shows every match. */
const COLLAPSED_ROWS = 8;

export interface PlanListProps {
  objects: readonly ListSourceObject[];
  info?: Readonly<Record<string, PlanListInfo>>;
  /** Garden boundary area in m² (`gardens.area_m2`). */
  gardenAreaM2: number | null;
  /** Active type filters; null = every type. Omitted = follow the plan shell's filters. */
  visibleKinds?: ReadonlySet<ObjectKind> | null;
}

/**
 * List alternative to the map (R2.5): search, groups by type with counts and
 * an area summary. Plain links, headings and lists so it works with keyboard
 * and screen readers. Filtering is client-side over precomputed strings.
 */
export function PlanList({ objects, info, gardenAreaM2, visibleKinds: kindsProp }: PlanListProps) {
  // Server-composed, so the shell's filter state arrives through context.
  const layer = usePlanLayer();
  const visibleKinds = kindsProp === undefined ? layer.visibleKinds : kindsProp;
  const t = useTranslations("planList");
  const tKind = useTranslations("objectKinds");
  const locale = useLocale();
  const searchId = useId();
  const { query, setQuery, expanded, setExpanded } = useListState();
  const deferredQuery = useDeferredValue(query);

  const items = useMemo(
    () => buildListItems(objects, info ?? {}, (k) => tKind(k), locale),
    [objects, info, tKind, locale],
  );
  const filtered = useMemo(
    () => (visibleKinds ? items.filter((i) => visibleKinds.has(i.kind)) : items),
    [items, visibleKinds],
  );
  const matches = useMemo(() => filterItems(filtered, deferredQuery), [filtered, deferredQuery]);
  const groups = useMemo(() => groupItems(matches), [matches]);
  const summary = useMemo(
    () => summarizeAreas(objects, gardenAreaM2, visibleKinds),
    [objects, gardenAreaM2, visibleKinds],
  );

  const searching = deferredQuery.trim() !== "";
  const sizeText = (size: ListSize): string => {
    switch (size.type) {
      case "rect":
        return t("sizeRect", { w: formatMetres(size.w, locale), h: formatMetres(size.h, locale) });
      case "area":
        return t("sizeArea", { m2: formatArea(size.m2, locale).m2 });
      case "crown":
        return t("sizeCrown", { d: formatMetres(size.diameter, locale) });
      case "length":
        return t("sizeLength", { m: formatMetres(size.m, locale) });
    }
  };
  const areaText = (m2: number) => {
    const a = formatArea(m2, locale);
    return t("areaValue", { m2: a.m2, ares: a.ares });
  };

  const stats: { key: string; label: string; value: string }[] = [
    ...(summary.gardenM2 !== null
      ? [{ key: "garden", label: t("summaryGarden"), value: areaText(summary.gardenM2) }]
      : []),
    { key: "objects", label: t("summaryObjects"), value: areaText(summary.objectsM2) },
    { key: "lawn", label: t("summaryLawn"), value: areaText(summary.lawnM2) },
  ];

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div role="search" className="flex flex-col gap-1.5">
        <label htmlFor={searchId} className="sr-only">
          {t("searchLabel")}
        </label>
        <div className="relative">
          <input
            id={searchId}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="h-11 w-full rounded-xl border border-input bg-card px-3 pr-11 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:hidden"
          />
          {query !== "" && (
            <button
              type="button"
              aria-label={t("clearSearch")}
              onClick={() => setQuery("")}
              className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-xl text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <X className="size-5" aria-hidden />
            </button>
          )}
        </div>
        <p role="status" aria-live="polite" className="text-base text-muted-foreground">
          {items.length === 0 ? "" : t("resultCount", { count: matches.length })}
        </p>
        {visibleKinds && <p className="text-base text-muted-foreground">{t("filteredNote")}</p>}
      </div>

      <dl
        aria-label={t("summaryLabel")}
        className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-card p-3"
      >
        {stats.map((s) => (
          <div key={s.key} className="min-w-0">
            <dt className="text-base text-muted-foreground">{s.label}</dt>
            <dd className="text-base font-medium">{s.value}</dd>
          </div>
        ))}
        <div className="col-span-full text-base text-muted-foreground">
          {t("objectCount", { count: summary.objectCount })}
        </div>
      </dl>

      {items.length === 0 ? (
        <Empty title={t("emptyTitle")} body={t("emptyBody")} />
      ) : matches.length === 0 ? (
        <Empty
          title={t("noResultsTitle", { query: deferredQuery.trim() })}
          body={t("noResultsBody")}
          action={
            <button
              type="button"
              onClick={() => setQuery("")}
              className="tap-target rounded-xl border border-border px-4 text-base font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              {t("clearSearch")}
            </button>
          }
        />
      ) : (
        groups.map((group) => {
          const def = OBJECT_CATALOG[group.kind];
          const Icon = def.icon;
          const open = searching || expanded.has(group.kind);
          const shown = open ? group.items : group.items.slice(0, COLLAPSED_ROWS);
          const headingId = `${searchId}-${group.kind}`;
          return (
            <section key={group.kind} aria-labelledby={headingId} className="flex flex-col gap-1">
              <h2 id={headingId} className="flex items-center gap-2 text-base font-semibold">
                <Icon className="size-5" style={{ color: def.colorVar }} aria-hidden />
                <span>
                  {t(`groups.${group.kind}`)} · {group.items.length}
                </span>
                {group.areaM2 > 0 && (
                  <span className="ml-auto text-base font-normal text-muted-foreground">
                    {t("sizeArea", { m2: formatArea(group.areaM2, locale).m2 })}
                  </span>
                )}
              </h2>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                {shown.map((item) => (
                  <Row key={item.id} item={item} sizeText={sizeText} />
                ))}
              </ul>
              {group.items.length > COLLAPSED_ROWS && !searching && (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(group.kind)) next.delete(group.kind);
                      else next.add(group.kind);
                      return next;
                    })
                  }
                  className="tap-target self-start rounded-xl px-3 text-base font-medium text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  {open ? t("showFewer") : t("showAll", { count: group.items.length })}
                </button>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}

function Row({ item, sizeText }: { item: ListItem; sizeText: (s: ListSize) => string }) {
  const Icon = OBJECT_CATALOG[item.kind].icon;
  const sub = [...item.detail, ...(item.size ? [sizeText(item.size)] : [])].join(" · ");
  return (
    <li>
      <Link
        href={`/objects/${item.id}`}
        className={cn(
          "flex min-h-11 items-center gap-3 px-3 py-2 text-base outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
        )}
      >
        <Icon
          className="size-5 shrink-0"
          style={{ color: OBJECT_CATALOG[item.kind].colorVar }}
          aria-hidden
        />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{item.title}</span>
          {sub && <span className="truncate text-base text-muted-foreground">{sub}</span>}
        </span>
      </Link>
    </li>
  );
}

function Empty({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-center">
      <SearchX className="size-8 text-muted-foreground" aria-hidden />
      <p className="max-w-full text-base font-medium text-balance break-words">{title}</p>
      <p className="text-base text-balance text-muted-foreground">{body}</p>
      {action}
    </div>
  );
}
