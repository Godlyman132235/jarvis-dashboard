# Phase 6 — Map (worldmonitor-style)

Full plan and reasoning: vault note "Phase plans/Phase 6 Plan"; problems to fix first:
"Phase plans/Phases 1-5 Audit". Skill: `world-map` (verified sources, field names,
rules). **Order: sessions H1 and H2 (fix-first, from the audit), then 6a–6f.**
Research only, never advice. Free sources only. Every pin: what, where, when, source.

## Map
MapLibre GL (new package, lazy chunk only; main bundle must not grow; confirm version and
globe option with Context7 first). Basemap OpenFreeMap `styles/dark` restyled to tokens
(page/container `#0b0b10`; basemap: the `background` layer is the land `#262838`, water `#0e0f16` (a shade above space, so the globe edge shows), buildings `#2e3042`, borders `#62668a` sharp, 0.6→2.2 px by zoom; Part 5, 30 Nov 2026: borders/coasts were too faint; values in `app/src/map/style.ts`; ember
`#f26b2b` conflict/alerts, `#e5484d` severe, `#9a9aa8` static). Labels use OpenFreeMap
glyphs. Attribution "OpenFreeMap © OpenMapTiles Data from OpenStreetMap".
Home panel id `map` (replace `MapGhost`); full page behind the title. **Phone: no MapLibre
on home; a light SVG world with top hotspots, tap → full map.** Limit the full-page
swipe-to-close (`App.tsx` ~122-131) to the header or it fights map panning.

## Layers (toggle per device, device-only state like `setGlow`; time range 24h/48h/7d)
1 natural: USGS 4.5+ quakes, GDACS Orange/Red, NASA EONET (fires, storms, volcanoes,
floods); dedupe quakes (USGS wins). 2 weather: NWS Severe/Extreme (US); Australia
`[NO DATA]` + link (no free feed). 3 outages: IODA country events. 4 conflicts: **current wars only** (Part 4a, 29 Nov 2026):
Wikipedia "Major wars" list in `jobs/wars.json` (hand-refreshed) shown while GDELT has fighting in
its theatre in the last 14 days, plus auto-detected wars between countries (10+ of 14 days, 30+
outlets, 50+ combat events); rule in `app/src/map/wars.ts`, state `map/wars-state.json`; GDELT 2.0
files, 0.5° cells per war, rolling 7 days; UCDP if a token exists; **ACLED not used**.
**Importance (Part 4b):** every dot carries `importance` 1–5 and `why` from `app/src/map/importance.ts`
(1 + people + economy + other, each 0–2; our rule, not a fact, said in the popup); context = Natural
Earth cities and country population/GDP (2019) in the gazetteer, chokepoints, current-war dots. Live
quakes/aircraft are rated in the app with the same code. Bases capped at the 2,000 most important. 5 hotspots: top-10 activity scores with their parts shown
("not a forecast"). 6 military: adsb.lol `/v2/mil` live via Worker. 7 bases, 8 nuclear:
Wikidata (CC0) + OSM fill, static, show build date. 9 sanctions: OFAC (US only), country
fill. 10 waterways: 13 chokepoints + IMF PortWatch transits (source + time or none).
11 economic: stories with topic economy and `geo`. 12 ships (optional, 6f): AISStream
sampled server-side, counts near chokepoints. Source table, endpoints and limits: skill
`world-map`.

## Rules
- Plain code, no model-written code; popups are plain text, http(s) links only; cap
  features per layer; each layer file ≤ 900 KB (and read big files with the raw media
  type, fixed in H1).
- Layer data in `jarvis-data/map/layers/{layer}.geojson`, freshness in `map/meta.json`;
  schema `map.layer`: properties `layer,id,title,place,time,severity 0–3,value?,unit?,
  source,sourceUrl,asOf`. Failed fetch → last good + "stale"; missing → `[NO DATA: reason]`.
- `jobs/map.ts` + `map.yml` every 3 h; live-while-open for quakes and aircraft via a new
  Worker route `/api/map/live?layer=quakes|mil` (allow-list, fixed hosts, 60 s cache).
  Keep Actions minutes under ~1,400/month in total. No 5-minute cron in Actions.
- Story → place: gazetteer from Natural Earth; set `geo` only when one place clearly
  dominates, else null; add `geo?` to `Story` in `app/src/news/core.ts`.
- Link both ways: copy `pickTicker` (`news/data.ts`) as `pickPin`. Pin → filters World
  news; story → flies to pin.
- Holdings overlay: factual lines only ("TSM, Taiwan: M6.1 quake 120 km away, USGS 14:02
  AWST"); never advice words.
- Jarvis: MCP `get_map_events`, `get_hotspots`; snapshot adds ≤3 lines.
- Show licences in-app (OSM/OpenFreeMap ODbL, adsb.lol ODbL, Open-Meteo CC BY 4.0, NWS,
  USGS/NASA/GDACS, GDELT, Natural Earth, Wikidata CC0, OFAC, PortWatch).
- worldmonitor is AGPL-3.0: ideas only, never copy its code.

## Sub-steps
H1 deploy/jobs/limits; H2 phone UI and speed (see audit); 6a foundation (schema, tests,
`lib/map.ts`, job skeleton, real fixtures, gazetteer); 6b map view + natural/weather/
outages/military + home panel + phone preview; 6c static layers (bases, nuclear,
sanctions, waterways); 6d conflicts + hotspots + "what changed" feed; 6e links, economic
layer, holdings overlay, Jarvis tools; 6f optional ships and FIRMS fires.

**Built 26 Nov 2026 (notes):** H1, H2, 6a–6e done in one session; 6f (ships, FIRMS) waits for free keys.
Map job `.github/workflows/map.yml` (every 3 h; needs JARVIS_GITHUB_TOKEN). Hotspot score
(conflict = current-war combat events only, since Part 4a):
log2(1+conflict 24 h) + 6 × rise over the country's own daily baseline (capped 5×; none until 2 days
are collected) + 4 × GDACS red + 2 × orange + 2 × outages + news stories (≤10). Holdings overlay
matches by listing country (ASX → Australia, US → United States), not head office.

**Checks (Sahaj):**
- [ ] each layer toggles; choices stay after reload on the same device
- [ ] a pin shows what / where / when / source; a quake never appears twice
- [ ] each layer shows "updated" and a limits line; Australia weather says `[NO DATA]`
- [ ] military aircraft move after a minute; popup shows callsign and last seen
- [ ] sanctions says "US sanctions only"; chokepoints show transits with source and time
- [ ] map ↔ news link works both ways
- [ ] hotspot list shows its parts; no advice or forecast words
- [ ] phone: SVG preview on home, full map on tap, page scroll doesn't move the map
