---
name: world-map
description: Build the Jarvis world map (Phase 6) - a worldmonitor-style MapLibre map with many toggleable layers, linked both ways to news and to Sahaj's holdings and watchlist. Use for anything in the Map section, map layer fetchers in jobs/, map/layers/*.geojson, or map-news-stock links.
---

# World map

Purpose (Sahaj's words): see world news at a glance **and** help make stock decisions.
Reference for scope and feel: worldmonitor.app (open source, koala73/worldmonitor). Copy
the idea and layer list, not its code or branding. Spec: `docs/spec/phase-6.md`.

## Layers (every one toggleable, choice saved per device)
**On by default:** economic shocks, natural disasters, conflicts.
All layers, as many as free data allows:
| Layer | Free source (refresh) |
|---|---|
| Conflicts | GDELT events/GEO API (hourly); ACLED only if free access is granted |
| Hotspots (rising tension) | clusters of conflict + geopolitics stories with `geo` from our news (hourly) |
| Military bases | OSM `military=*` extract (static, yearly) |
| Military activity | news stories tagged military with `geo` (no live ship/plane tracking: not free) |
| Nuclear sites | IAEA PRIS power reactors + known weapons sites from public lists (static) |
| Natural disasters | GDACS, NASA EONET (hourly) |
| Earthquakes | USGS GeoJSON feed M4.5+ (15 min) |
| Weather alerts | severe alerts from free national feeds (BoM, NWS) (hourly) |
| Internet outages | IODA (hourly) |
| Waterways / chokepoints | static: Hormuz, Malacca, Suez, Panama, Bab-el-Mandeb, Bosphorus, Taiwan Strait, Cape |
| Economic shocks | finance stories with `geo` (rates, currency, defaults, market crashes) |
| Sanctions | static by country from OFAC/EU/UN/DFAT lists (monthly) |
| **My stocks** | holdings/watchlist HQs and key sites (mines, fabs, ports) from filings, each with source |
Fetchers are plain code in `jobs/` writing `map/layers/{layer}.geojson`; every feature has
`what, where, when, source, url`. Missing source → layer shows "No data: reason".

## Stock decision links (the trading side)
- Each event pin lists **"Exposed:"** holdings/watchlist names nearby or tied to it (same
  country, sites within ~300 km, routes through an affected chokepoint, sector match e.g.
  oil + Hormuz). This is a link, never advice; label "Possible exposure, research only".
- Clicking an exposed ticker opens its stock page; the stock page has a mini-map of its sites.
- Time range control: 24h / 7d / 30d (default 7d).

## Look and behaviour
MapLibre GL, OpenFreeMap or Protomaps tiles, dark style in app tokens, accent `#F26B2B`
for selected. Layer panel on the left, legend bottom-left. Pin click → card (what, where,
when, source) + its stories; story click → fly to pin. Phone home screen: static preview
image, full map on tap. Cluster dense pins. Keep under ~2 MB of GeoJSON per layer.

## Tests
Each layer toggles and persists; a pin shows source and time; Hormuz event lists an oil
holding as exposed; a stale layer shows its last update time.
