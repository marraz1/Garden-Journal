import type { PlanCamera } from "@/lib/plan/plan-camera";

/** Wraps a live Google map as a PlanCamera. Pure adaptation: no behaviour of its own beyond the tilt lock. */
export function googlePlanCamera(map: google.maps.Map): PlanCamera {
  return {
    getCenter() {
      const c = map.getCenter();
      return c ? { lat: c.lat(), lng: c.lng() } : undefined;
    },
    getZoom: () => map.getZoom(),
    getHeading: () => map.getHeading(),
    setZoom: (zoom) => map.setZoom(zoom),
    panTo: (position) => map.panTo(position),
    onMove(cb) {
      const listeners: google.maps.MapsEventListener[] = [];
      for (const ev of ["bounds_changed", "center_changed", "zoom_changed", "heading_changed"]) {
        listeners.push(map.addListener(ev, cb));
      }
      // The projection is flat: keep the camera untilted even if a gesture or
      // the API slips past `tiltInteractionEnabled: false`.
      listeners.push(
        map.addListener("tilt_changed", () => {
          if ((map.getTilt?.() ?? 0) !== 0) map.setTilt?.(0);
        }),
      );
      return () => listeners.forEach((l) => l.remove());
    },
    onClick(cb) {
      const l = map.addListener("click", (e: google.maps.MapMouseEvent) => {
        const ll = e.latLng;
        if (ll) cb({ lat: ll.lat(), lng: ll.lng() });
      });
      return () => l.remove();
    },
  };
}
