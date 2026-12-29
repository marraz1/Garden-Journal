import type { Pt } from "@/lib/plan/image-camera";

export interface ActivePointer {
  pos: Pt;
  start: Pt;
  /** Last pointerdown or move, ms (Date.now): lets a pointer that never got up or cancel expire. */
  seen: number;
}

export interface PointerHub {
  /** Every pointer that is down on the plan, whichever element it landed on. */
  pointers: Map<number, ActivePointer>;
  /** `multi`: a second finger joined, so nothing in this gesture is a tap. */
  gesture: { moved: boolean; multi: boolean };
}

const hubs = new WeakMap<object, PointerHub>();

/**
 * One pointer registry per camera. The image viewport and the object layer are SIBLINGS in
 * the DOM, so each only hears the fingers that land on it; both report into the hub of the
 * camera they share, so a pinch is seen whole (one finger on a point and one on empty map
 * included) and a finger that took part in a pinch is never a tap. Both coordinate spaces
 * are local to a box that fills the same parent, so positions are directly comparable.
 */
export function pointerHubFor(camera: object): PointerHub {
  let hub = hubs.get(camera);
  if (!hub) {
    hub = { pointers: new Map(), gesture: { moved: false, multi: false } };
    hubs.set(camera, hub);
  }
  return hub;
}

/**
 * A pointer with no move or up for this long is taken to have been lost (its up or cancel never
 * arrived). Generous so a slow two-finger hold still pinches; only a NEW pointerdown or move
 * ever evicts, so an idle plan keeps nothing in motion.
 */
export const STALE_POINTER_MS = 10_000;

/** Drops pointers other than `except` that have been silent for {@link STALE_POINTER_MS}. */
export function evictStale(hub: PointerHub, except: number, now = Date.now()) {
  for (const [id, a] of hub.pointers) {
    if (id !== except && now - a.seen > STALE_POINTER_MS) hub.pointers.delete(id);
  }
}

/**
 * Registers a pointerdown. Anything that cannot still be part of this gesture goes first: a
 * mouse cannot pinch, so a mouse press means every other pointer is stale; a repeated id
 * replaces its old entry; silent pointers expire.
 */
export function registerPointer(
  hub: PointerHub,
  id: number,
  p: Pt,
  pointerType: string,
  now = Date.now(),
) {
  if (pointerType === "mouse") {
    for (const other of [...hub.pointers.keys()]) if (other !== id) hub.pointers.delete(other);
  } else {
    evictStale(hub, id, now);
  }
  hub.pointers.delete(id);
  if (hub.pointers.size === 0) Object.assign(hub.gesture, { moved: false, multi: false });
  hub.pointers.set(id, { pos: p, start: p, seen: now });
  if (hub.pointers.size > 1) hub.gesture.multi = true;
}

/** Marks a pointer alive on move, and expires silent ones. Returns the pointer, or undefined. */
export function touchPointer(hub: PointerHub, id: number, now = Date.now()) {
  const a = hub.pointers.get(id);
  if (!a) return undefined;
  a.seen = now;
  evictStale(hub, id, now);
  return a;
}
