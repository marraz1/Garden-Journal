# Google Maps setup

The V2 plan draws objects over Google satellite imagery
(`src/components/plan/`). The key is a `NEXT_PUBLIC_*` variable, so it ships to
the browser: **restriction is the only protection**.

## Environment

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Browser key. Empty or missing = plan renders without background and shows the "map unavailable" notice. |
| `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | Optional cloud map style id (required later for Advanced Markers). |

Set them in `.env.local` and in Vercel (Production / Preview). `NEXT_PUBLIC_*`
values are inlined at build time, so redeploy after changing them.

## Google Cloud checklist (owner, manual)

1. Create or pick a Google Cloud project and **enable billing** on it (Maps
   Platform does not work without it).
2. **Enable the APIs** on that project: Maps JavaScript API, Places API (New),
   Geocoding API.
3. **Create a Map ID** (Google Maps Platform -> Map Management): map type
   JavaScript, Raster is fine for satellite imagery. Put it in
   `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`.
4. **Create the API key** (Credentials) and restrict it (below). Using two keys
   is fine and recommended: one for production/previews, one for local
   development (`http://localhost:3000/*`). Both are browser keys restricted
   by HTTP referrer.

### Key restrictions

1. **Application restriction: Websites (HTTP referrers)**, only:
   - production domain, e.g. `https://<your-domain>/*`
   - `https://*-<team>.vercel.app/*` for previews (omit if previews do not need maps)
   - `http://localhost:3000/*` on the **development** key only
2. **API restriction: Restrict key**, select only Maps JavaScript API,
   Places API (New) and Geocoding API.
   Maps Static API is planned for mini maps (spec section 8.2): enable it **later,
   when mini maps are built**, and restrict the key the same way.

### Budget alert (V2-09 AC-8: manual step, cannot be done in code)

Google Cloud Console -> Billing -> select the billing account -> Budgets & alerts
-> Create budget:

1. Scope: the project that owns the key; services: Maps JavaScript API,
   Places API, Geocoding API.
2. Amount: the monthly amount you accept paying. Google's free usage is now
   per SKU and changes; check current Maps Platform pricing before choosing.
3. Thresholds: 50 %, 90 %, 100 % actual; optionally 100 % forecast.
4. Notifications: email the billing admins and the owner.
5. Optionally set per-API quotas under APIs & Services -> Quotas to hard-cap
   daily usage.

Then note the budget name in the V2-09 ticket.

## Cost and behaviour rules (spec section 8)

- **Billing counts map instantiation** (`new google.maps.Map`), not just the
  script download. Toggling `showBackground` false -> true, or unmounting and
  remounting `PlanMapLayer`, creates a **new billed map**.
- Caller contract: keep `PlanMapLayer` mounted across tab/list switches and use
  `backgroundHidden` to hide the map (it stays mounted, same Map instance).
  Use `showBackground={false}` only for "background off" (a deliberate user
  choice), which renders no Maps code at all.
- `PlanMapLayer` loads Maps code lazily, only when `showBackground` is true and
  a key exists; the library injects the script once per page.
- Nothing returned by Google (imagery, place data) is stored in our database.

## Failure handling

| Cause | Detected how | Result |
|---|---|---|
| No key | env empty | notice, no Maps code loaded |
| Script blocked / network error | loader status `FAILED` | notice |
| Offline before load | `navigator.onLine` | notice |
| Bad key, referrer denied, API not enabled | `window.gm_authFailure` (installed by `MapProvider`; the library does not report it) | notice; Google's own error overlay may still be visible under it |
| Quota / billing exhausted (OverQuotaMapError) | **not verified**: not known to call `gm_authFailure` | possibly no notice; needs a real-key check |

There is no automatic retry. After a load failure (offline, blocked script, bad
key) the library cannot recover within the session: **the user must reload the
page to try again**. Coming back online does not re-load the map.

## Overlay contract (Google logo and attribution, R1.8)

Google draws its logo (bottom-left) and copyright text (bottom-right) inside the
bottom strip of the map box. Never cover it:

- The veil is masked out of the bottom `MAP_ATTRIBUTION_SAFE_PX` (32 px, in
  `src/lib/maps/layout.ts`).
- Floating UI (sheets, cards, bottom nav) must not overlap that strip. For a
  full-screen map under a bottom bar, pass `insetBottom={barHeight}` to
  `PlanMapLayer` so the map box ends above the bar (the design shows the
  attribution about 96 px above the screen bottom).
- The objects slot is `pointer-events-none`; children opt in with
  `pointer-events-auto`.

## Veil

Default strength is the CSS variable `--map-veil` (`:root` 0.55, `.dark` 0.35,
in `src/app/globals.css`). `veilOpacity` (0..100) overrides it inline.
