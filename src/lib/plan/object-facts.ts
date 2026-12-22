/** Numbers shown on an object's peek card (V2-20). Plain JSON: crosses the server boundary. */
export interface ObjectFacts {
  /** Species name for tree / bush / plant objects (localised). */
  catalogName: string | null;
  openTasks: number;
  entries: number;
  /** Harvest of the most recent year that has any, in kg. */
  harvest: { year: number; kg: number } | null;
}

export const EMPTY_FACTS: ObjectFacts = {
  catalogName: null,
  openTasks: 0,
  entries: 0,
  harvest: null,
};
