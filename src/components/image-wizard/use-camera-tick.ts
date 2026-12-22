import { useEffect, useReducer } from "react";
import type { ImageCamera } from "@/lib/plan/image-camera";

/** Re-renders the caller on every camera move (and once on mount, in case the camera got ready before we subscribed). */
export function useCameraTick(camera: ImageCamera): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const off = camera.onMove(bump);
    bump();
    return off;
  }, [camera]);
}
