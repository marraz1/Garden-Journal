"use client";

import { createContext, useContext, useState } from "react";
import type { ObjectKind } from "@/db/schema";

export interface PlanListState {
  query: string;
  setQuery: (query: string) => void;
  expanded: ReadonlySet<ObjectKind>;
  setExpanded: (updater: (prev: ReadonlySet<ObjectKind>) => ReadonlySet<ObjectKind>) => void;
}

/**
 * The shell unmounts the list when the map is shown; keeping the search text
 * and expanded groups above it lets them survive the toggle. Without a
 * provider the list falls back to its own state.
 */
export const PlanListStateContext = createContext<PlanListState | null>(null);

export function usePlanListStateStore(): PlanListState {
  const [query, setQuery] = useState("");
  const [expanded, setExpandedState] = useState<ReadonlySet<ObjectKind>>(new Set());
  return { query, setQuery, expanded, setExpanded: (fn) => setExpandedState(fn) };
}

export function useListState(): PlanListState {
  const shared = useContext(PlanListStateContext);
  const local = usePlanListStateStore();
  return shared ?? local;
}
