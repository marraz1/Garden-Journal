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
| Bad key, referrer denied, API not enabled | `window.gm_authFailure` (installed by `MapProvider`; the library does not report it) | notice; the map is hidden (`PlanMapLayer`) and reported as no map, so Google's error overlay is not shown and the plan runs as in the no-map state |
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

## Terms check (V2-33, spec section 8.1)

**Status: NOT cleared. Needs a decision from the product owner.** This section
is an engineering reading of the published terms, not legal advice and not a
legal conclusion.

- Checked on: **2026-12-22**, by fetching the pages below.
- Sources: Google Maps Platform Terms of Service
  <https://cloud.google.com/maps-platform/terms> (page states "Last modified
  August 26, 2026"); Maps JavaScript API policies
  <https://developers.google.com/maps/documentation/javascript/policies>;
  Maps Service Specific Terms
  <https://cloud.google.com/maps-platform/terms/maps-service-terms>.
- Limits of the check: the fetch tool returned the first ~100k characters of
  each long page (terms: 162k, service terms: 128k) through a summarising
  model, and the quotes below were relayed that way. The tail of both pages
  was **not read**, and the Maps JavaScript API specific terms were not found
  in the part that was read. **Re-read the quoted clauses on the live pages
  before relying on them.**

### (a) Users tracing their own plot and objects over satellite imagery

Relevant clause, Terms section 3.2.3(c) "No Creating Content From Google Maps
Content":

> Customer will not create content based on Google Maps Content. For example,
> Customer will not: (i) trace or digitize roadways, building outlines,
> utility posts, or electrical lines from the Maps JavaScript API Satellite
> base map type; ...

The JavaScript API policies page repeats it: "Don't create content based on
Google Maps Content" and "don't trace or digitize features from satellite
imagery". "Google Maps Content" (section 20) includes "imagery".

Interpretation:

- Our feature stores a garden boundary polygon, an origin lat/lng and object
  geometry (trees, beds, buildings) that the **user draws by hand** while
  looking at the satellite layer. We store no Google imagery or tiles
  (see "Cost and behaviour rules").
- The listed examples are roads, building outlines, utility posts and
  electrical lines. A plot boundary is not listed, but the list is "for
  example", and our `building` objects and boundary are drawn from the
  satellite view. A reader could say this is tracing/digitizing from
  satellite imagery. A different reader could say the user is recording their
  own property, not extracting map features for reuse.
- We found no clause in the part we read that expressly permits or forbids
  end users drawing their own shapes on a Google map. Section 6.1 only says the
  Customer keeps IP in the Customer Application.

Open risk: **not clearly allowed.** Highest-risk elements are `building`
polygons and the exported/derived data (areas, lawn geometry) being persisted
in our database.

### (b) Translucent veil with logo and attribution kept on top

Relevant clauses:

> Terms 3.2.2(b): Customer will display all attribution that (i) Google
> provides through the Services (including branding, logos, and copyright and
> trademark notices) ... Customer will not modify, obscure, or delete such
> attribution.

> JS API policies: "Don't alter, hide, or obscure the attribution and make
> sure it is clearly visible against the background." and "When making visual
> modifications, you must adhere to all Google Maps attribution requirements."

Interpretation: the policies have **no explicit rule on overlaying or
dimming the imagery**; they only require attribution to stay unaltered and
clearly visible. Our design keeps the veil masked out of the bottom
`MAP_ATTRIBUTION_SAFE_PX` strip and keeps UI off it (see "Overlay contract").
That satisfies the attribution requirement as we read it. Residual risk: a
reviewer could argue a veil changes how the imagery is presented
("clearly visible against the background" is about attribution, not imagery),
and the dark-mode veil (`--map-veil` 0.35) and the opaque bottom bar
placement have not been checked against Google's visual requirements by
anyone at Google. Status: **probably allowed as read, not confirmed.**

### Decision needed from the product owner (before V2-14 ships)

1. Confirm in writing with Google (Maps Platform support / sales contact) that
   end users drawing their own plot boundary and objects over the satellite
   base map is permitted, **or** accept the risk knowingly.
2. If not accepted or not confirmed, choose one:
   - **Scope change:** drop `building` and other outline-like objects from
     the satellite-traced set; keep only point objects (trees, plants) and the
     user's own plot boundary; or
   - **Imagery change:** use the roadmap/hybrid layer, or a source with a
     licence that permits tracing (spec section 8.5 already notes a different
     imagery source for any automatic suggestion), or let the user enter the
     plot without a map background (the plan already works with
     `showBackground` off); or
   - **Veil change:** if the veil is objected to, remove it or lower it and
     keep attribution clear, or replace it by dimming only our own
     objects/labels.
3. Record the decision and date here.

Decision: **pending.**

## Imagery offset (spec section 8.3)

Satellite imagery can be 1-3 m off the real ground. UX mitigation (verified
by reading the code, not by a browser run):

- Every object is movable after placement (`updateObject` in
  `src/actions/objects.ts`; move handling in `src/components/plan/`).
- The boundary is editable after creation (`src/components/boundary/`
  editor, wizard review and the garden settings page).
- Objects and boundary are stored in local metres from the garden origin, so
  a boundary correction does not require re-drawing objects.

Not done: there is no in-product copy that tells the user imagery may be
offset. Add a hint to the wizard or plan help if the owner wants one.

## Privacy and coordinates (spec section 8.4)

- Coordinates (`gardens.origin_lat/lng`, `gardens.boundary`, object geometry)
  are read only in member-guarded pages and actions (`requireGardenAccess`).
  The public `/join/[token]` page uses `getInvitePreview`, which selects only
  garden name and invite role/status. `src/lib/public-surface.test.ts` fails
  if a public page, API route or the invite query references origin,
  boundary or geometry.
- **There is no privacy policy page or copy in the app** (no route and no
  message keys). Nothing was invented. The owner must publish a policy; it
  must state that map requests are sent to Google (Terms 4.4(a): Google
  receives search terms, IP addresses and latitude/longitude from end users
  and may use it under the Google Privacy Policy). Suggested wording to add
  to that policy:
  - en: "The garden map is provided by Google Maps. When you open a map,
    your browser sends requests to Google, which may receive your IP address
    and the map area or place you look at. Google handles this under its
    Privacy Policy (https://policies.google.com/privacy)."
  - lt: "Sodo žemėlapį teikia Google Maps. Atidarius žemėlapį jūsų
    naršyklė siunčia užklausas Google, kuris gali gauti jūsų IP adresą ir
    peržiūrimą žemėlapio vietą. Google šiuos duomenis tvarko pagal savo
    privatumo politiką (https://policies.google.com/privacy)."
  Add these under `messages/lt.json` and `messages/en.json` (same key) when the
  policy page exists.

## Owner checklist: external console settings (V2-33)

**These are NOT done and cannot be done from code.** Tick them off when done
and do not paste the key anywhere.

- [ ] Application restriction on the browser key: Websites (HTTP referrers)
      only: production domain, preview pattern if needed, `localhost` on the
      dev key only.
- [ ] API restriction on the key: Maps JavaScript API, Places API (New) and
      Geocoding API only (add Maps Static API only when mini maps use it).
- [ ] Budget with email alerts at 50 %, 90 %, 100 % (see "Budget alert"
      above); optional per-API quotas.
- [ ] Verify: a request from a non-allowed referrer is refused; the key is not
      committed (`.env.local` is untracked) and exists only in Vercel env.
- [ ] Record the budget name and the date in the V2-09 / V2-33 tickets.
- [ ] Terms decision above recorded.
- [ ] Privacy policy published with the Google sentence.
