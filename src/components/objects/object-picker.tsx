"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { ArrowLeft, Check, ChevronsUpDown, MapPin, Search, SearchX, Sprout, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { loadObjectPickerData, type ObjectPickerData } from "@/actions/object-picker";
import { PlanLayerContext } from "@/components/plan/plan-layer-context";
import { PlanMapLayer } from "@/components/plan/plan-map-layer";
import { useGoogleCamera } from "@/components/plan/use-google-camera";
import { ImageViewport } from "@/components/plan/image-viewport";
import type { ImageCamera } from "@/lib/plan/image-camera";
import { PlanObjectLayer } from "@/components/plan/plan-object-layer";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { MapsConfig } from "@/lib/maps/config";
import type { PlanCamera } from "@/lib/plan/plan-camera";
import { buildListItems, filterItems, groupItems, type ListItem } from "@/lib/plan/list-view";
import { cn } from "@/lib/utils";

export interface ObjectPickerProps {
  /** Only this garden's objects are ever offered (the server query is scoped and guarded). */
  gardenId: string;
  /** Selected object id, or null for none. Controlled. */
  value: string | null;
  onChange: (objectId: string | null) => void;
  /** `id` of the trigger, so a form `<Label htmlFor>` points at it. */
  id?: string;
  /** Accessible name when no external label is attached. */
  "aria-label"?: string;
  disabled?: boolean;
  /** Override for tests; defaults to the NEXT_PUBLIC_GOOGLE_MAPS_* env. */
  mapsConfig?: MapsConfig | null;
}

type Load =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: ObjectPickerData };

/**
 * One way to choose a map object, wherever a form needs one (R6.3): a field
 * that opens a dialog with search, results grouped by type and "Pick on map".
 *
 * Data is loaded on first use (or on mount when a value needs its name), not
 * with every form. Search is a combobox over a listbox with
 * `aria-activedescendant`, so focus stays in the input while arrows move.
 */
export function ObjectPicker({
  gardenId,
  value,
  onChange,
  id,
  "aria-label": ariaLabel,
  disabled,
  mapsConfig,
}: ObjectPickerProps) {
  const t = useTranslations("objectPicker");
  const tKind = useTranslations("objectKinds");
  const tGroups = useTranslations("planList.groups");
  const locale = useLocale();
  const uid = useId();
  const listId = `${uid}-list`;

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"list" | "map">("list");
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [googleMap, setMap] = useGoogleCamera();
  const [imageCamera, setImageCamera] = useState<ImageCamera | null>(null);
  // A saved value needs its name before the dialog is ever opened.
  const [load, setLoad] = useState<Load>(value ? { status: "loading" } : { status: "idle" });
  const alive = useRef(true);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const fetchData = useCallback(async () => {
    let next: Load;
    try {
      const res = await loadObjectPickerData(gardenId, locale);
      next = res.ok ? { status: "ready", data: res.data } : { status: "error" };
    } catch {
      next = { status: "error" };
    }
    if (alive.current) setLoad(next);
  }, [gardenId, locale]);

  const start = useCallback(() => {
    setLoad({ status: "loading" });
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (value) void fetchData();
    // Once per mount: a later `value` is always one the user just picked from loaded data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = load.status === "ready" ? load.data : null;
  const items = useMemo(
    () => (data ? buildListItems(data.objects, data.info, (k) => tKind(k), locale) : []),
    [data, tKind, locale],
  );
  const matches = useMemo(() => filterItems(items, query), [items, query]);
  const groups = useMemo(() => groupItems(matches), [matches]);
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  // The listbox only exists once there are matches to show.
  const listShown = load.status === "ready" && matches.length > 0;
  const selected = value ? (items.find((i) => i.id === value) ?? null) : null;

  const optionId = (itemId: string) => `${uid}-opt-${itemId}`;
  const active = flat.find((i) => i.id === activeId) ?? null;

  function openDialog() {
    setQuery("");
    setActiveId(value);
    setMode("list");
    setOpen(true);
    if (load.status === "idle" || load.status === "error") start();
  }

  function pick(objectId: string) {
    onChange(objectId);
    setOpen(false);
  }

  function onSearchKey(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (flat.length === 0) return;
    const i = active ? flat.indexOf(active) : -1;
    let next: number | null = null;
    if (e.key === "ArrowDown") next = Math.min(flat.length - 1, i + 1);
    else if (e.key === "ArrowUp") next = i <= 0 ? 0 : i - 1;
    else if (e.key === "Home" && e.ctrlKey) next = 0;
    else if (e.key === "End" && e.ctrlKey) next = flat.length - 1;
    else if (e.key === "Enter") {
      if (active) {
        e.preventDefault();
        pick(active.id);
      }
      return;
    } else return;
    e.preventDefault();
    const target = flat[next];
    setActiveId(target.id);
    document.getElementById(optionId(target.id))?.scrollIntoView?.({ block: "nearest" });
  }

  /** The pickable objects over whatever camera is underneath. */
  const objectLayer = (camera: PlanCamera | null) =>
    data?.map && (
      <PlanLayerContext.Provider value={{ map: camera, showNames: true, visibleKinds: null }}>
        <PlanObjectLayer
          objects={data.objects.filter((o) => o.kind !== "lawn")}
          origin={data.map.origin}
          initialCamera={{
            center: data.map.center,
            zoom: data.map.zoom,
            heading: data.map.heading,
          }}
          selectedId={value}
          onSelect={pick}
        />
      </PlanLayerContext.Provider>
    );

  const triggerLabel = selected
    ? selected.title
    : value && load.status === "loading"
      ? t("loadingValue")
      : value
        ? t("unknownObject")
        : t("placeholder");

  return (
    <div className="flex items-center gap-2">
      <Button
        ref={triggerRef}
        id={id}
        type="button"
        variant="outline"
        size="touch"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        onClick={openDialog}
        className="min-w-0 flex-1 justify-between font-normal"
      >
        <span className={cn("truncate", !selected && "text-muted-foreground")}>{triggerLabel}</span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Button>
      {value && !disabled && (
        <Button
          type="button"
          variant="ghost"
          size="icon-touch"
          aria-label={t("clear")}
          onClick={() => onChange(null)}
        >
          <X className="size-4" aria-hidden />
        </Button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          // Radix restores focus only to its own trigger; ours is outside the Dialog tree.
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            triggerRef.current?.focus();
          }}
          className={cn(
            "max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)] overflow-hidden",
            mode === "map" && "h-[90dvh] sm:h-[80dvh] sm:max-w-3xl",
          )}
        >
          {mode === "list" ? (
            <>
              <DialogHeader>
                <DialogTitle>{t("title")}</DialogTitle>
                <DialogDescription className="sr-only">{t("description")}</DialogDescription>
              </DialogHeader>
              <div className="flex min-h-0 flex-col gap-3">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <input
                    type="text"
                    role="combobox"
                    aria-label={t("searchLabel")}
                    aria-expanded={listShown}
                    aria-controls={listShown ? listId : undefined}
                    aria-autocomplete="list"
                    aria-activedescendant={active ? optionId(active.id) : undefined}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={t("searchPlaceholder")}
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActiveId(null);
                    }}
                    onKeyDown={onSearchKey}
                    className="h-11 w-full rounded-xl border border-input bg-background pr-3 pl-9 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                </div>

                <Body
                  load={load}
                  total={items.length}
                  query={query}
                  count={matches.length}
                  onRetry={start}
                  listId={listId}
                  label={t("listLabel")}
                >
                  {groups.map((g) => {
                    const headingId = `${uid}-g-${g.kind}`;
                    return (
                      <div key={g.kind} role="group" aria-labelledby={headingId}>
                        <p
                          id={headingId}
                          className="px-2 pt-3 pb-1 text-sm font-medium text-muted-foreground"
                        >
                          {tGroups(g.kind)} · {g.items.length}
                        </p>
                        {g.items.map((item) => (
                          <Option
                            key={item.id}
                            item={item}
                            domId={optionId(item.id)}
                            kindLabel={tKind(item.kind)}
                            chosen={item.id === value}
                            active={item.id === activeId}
                            onPick={pick}
                          />
                        ))}
                      </div>
                    );
                  })}
                </Body>

                {data?.map && items.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="touch"
                    onClick={() => setMode("map")}
                    className="shrink-0"
                  >
                    <MapPin className="size-4" aria-hidden />
                    {t("pickOnMap")}
                  </Button>
                )}
              </div>
            </>
          ) : (
            data?.map && (
              <>
                <DialogHeader>
                  <DialogTitle>{t("mapTitle")}</DialogTitle>
                  <DialogDescription>{t("mapHint")}</DialogDescription>
                </DialogHeader>
                <div className="flex min-h-0 flex-col gap-3">
                  <div
                    data-testid="object-picker-map"
                    className="relative min-h-0 flex-1 overflow-hidden rounded-xl bg-muted"
                  >
                    {data.image ? (
                      // Image garden: the viewport replaces Google; no Maps code is imported or loaded.
                      <div className="relative size-full overflow-hidden">
                        <ImageViewport
                          src={data.image.src}
                          widthPx={data.image.widthPx}
                          heightPx={data.image.heightPx}
                          mpp={data.image.mpp}
                          onCamera={setImageCamera}
                        />
                        <div className="pointer-events-none absolute inset-0 z-10">
                          {objectLayer(imageCamera)}
                        </div>
                      </div>
                    ) : (
                      <PlanMapLayer
                        showBackground
                        center={data.map.center}
                        zoom={data.map.zoom}
                        bearing={data.map.heading}
                        pinTilt
                        scaleControl
                        config={mapsConfig}
                        onMapChange={setMap}
                        noticeClassName="left-3 right-3 top-3"
                      >
                        {objectLayer(googleMap)}
                      </PlanMapLayer>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="touch"
                    onClick={() => setMode("list")}
                    className="shrink-0"
                  >
                    <ArrowLeft className="size-4" aria-hidden />
                    {t("backToList")}
                  </Button>
                </div>
              </>
            )
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Option({
  item,
  domId,
  kindLabel,
  chosen,
  active,
  onPick,
}: {
  item: ListItem;
  domId: string;
  kindLabel: string;
  chosen: boolean;
  active: boolean;
  onPick: (id: string) => void;
}) {
  const sub = [...(item.unnamed ? [] : [kindLabel]), ...item.detail].join(" · ");
  return (
    <div
      id={domId}
      role="option"
      aria-selected={chosen}
      data-active={active || undefined}
      // Keep focus in the search input; the click still reaches `onClick`.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick(item.id)}
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-base",
        active ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{item.title}</span>
        {sub && <span className="block truncate text-sm text-muted-foreground">{sub}</span>}
      </span>
      {chosen && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
    </div>
  );
}

/** Listbox plus its loading, error, empty and no-match states. */
function Body({
  load,
  total,
  query,
  count,
  onRetry,
  listId,
  label,
  children,
}: {
  load: Load;
  total: number;
  query: string;
  count: number;
  onRetry: () => void;
  listId: string;
  label: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("objectPicker");

  if (load.status === "loading" || load.status === "idle") {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <p role="status" className="sr-only">
          {t("loading")}
        </p>
        {[0, 1, 2].map((n) => (
          <Skeleton key={n} className="h-11 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-6 text-center">
        <p className="text-base text-balance">{t("loadFailed")}</p>
        <Button type="button" variant="outline" size="touch" onClick={onRetry}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (total === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <Sprout className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-base font-medium">{t("emptyTitle")}</p>
        <p className="text-base text-balance text-muted-foreground">{t("emptyBody")}</p>
      </div>
    );
  }
  return (
    <>
      <p role="status" className="sr-only">
        {t("resultCount", { count })}
      </p>
      {count === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <SearchX className="size-8 text-muted-foreground" aria-hidden />
          <p className="text-base font-medium">{t("noResultsTitle", { query: query.trim() })}</p>
          <p className="text-base text-balance text-muted-foreground">{t("noResultsBody")}</p>
        </div>
      ) : (
        <div id={listId} role="listbox" aria-label={label} className="min-h-0 overflow-y-auto">
          {children}
        </div>
      )}
    </>
  );
}
