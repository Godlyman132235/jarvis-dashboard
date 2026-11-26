---
name: world-map
description: Build the world map of the Jarvis dashboard (Phase 6, worldmonitor-style): the verified free data sources and endpoints for each layer, limits and licences, layer file shapes, untrusted-data rules, and what is NOT available free. Use for anything in jobs/map.ts, map/layers, the map page or panel, the Worker map route, gazetteer or hotspot code.
---

# World map (Phase 6)

Goal: Bloomberg-style situational awareness for free. Every pin has what, where, when,
source. Never invent a number; missing → `[NO DATA: reason]`; failed fetch → last good
file + "stale". Research only. Verified live 26 Nov 2026; re-check statuses in 6a and
write the real field names into the "Recorded fields" section below.

## Sources (all keyless unless noted)
| Layer | Endpoint | Notes |
|---|---|---|
| Quakes | `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson` (`_week`) | updates every minute; coords `[lon,lat,depth]`; `properties.time` ms epoch, `mag`, `place`, `url`, `alert`, `tsunami` |
| Disasters | `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ,TC,FL,VO,WF,DR&alertlevel=Orange;Red` (MAP form takes ONE eventtype) | alert levels Green/Orange/Red; USGS wins on quakes |
| Natural events | `https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=open&days=7` | JSON despite RSS content-type; categories wildfires, severeStorms, volcanoes, floods, drought, landslides, seaLakeIce |
| Fires (optional) | `https://firms.modaps.eosdis.nasa.gov/api/area/csv/<MAP_KEY>/VIIRS_SNPP_NRT/<west,south,east,north>/1` | free MAP_KEY by email; 5,000 req/10 min; key stays server-side |
| US weather | `https://api.weather.gov/alerts/active?status=actual&severity=Severe,Extreme` | needs a User-Agent; 1.3 MB unfiltered; open data |
| Australia weather | none free and automatable (BoM RSS 404, FTP 403) | show `[NO DATA]` + link to bom.gov.au/australia/warnings |
| Outages | `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events?entityType=country&from=<unix>&until=<unix>` (also `/alerts`) | 200 on 26 Nov; Cloudflare Radar outages need a free token (optional) |
| Conflicts | `http://data.gdeltproject.org/gdeltv2/lastupdate.txt` → 15-min `export.CSV.zip` files | keep CAMEO root 18/19/20 with a location, cells of 0.5°; **DOC API = 1 request / 5 s (429), GEO API gone (404): don't use** |
| Conflicts+ | UCDP GED candidate `ucdpapi.pcr.uu.se/api/gedevents/<ver>` header `x-ucdp-access-token` | token by email (3–5 days), 5,000/day, server-side only |
| Military aircraft | `https://api.adsb.lol/v2/mil` (ODbL) | ~35 KB; fields `hex,flight,r,t,lat,lon,alt_baro,gs,track,seen,dbFlags`; ADS-B broadcasters only |
| Ships (optional) | `wss://stream.aisstream.io/v0/stream` | free key via GitHub login; server-side only; subscribe within 3 s with `APIKey`+`BoundingBoxes`; sample ~60 s; warships mostly silent |
| Chokepoints | IMF PortWatch ArcGIS: `https://services9.arcgis.com/weJ1QsnbMYJlCHdG/ArcGIS/rest/services?f=json` | find the chokepoint daily-transits service in 6a; licence to confirm; no figure without it |
| Bases, nuclear | Wikidata SPARQL `https://query.wikidata.org/sparql` (CC0; User-Agent + gzip) | OSM `military=*` via Overpass mirror as fill (ODbL; main server 502'd; max 10k queries/day); cap points |
| Sanctions | `https://www.treasury.gov/ofac/downloads/sdn.csv`, `add.csv` | US only; map OFAC programme → country by a hand table with source link; OpenSanctions optional (non-commercial) |
| Shapes/places | Natural Earth 110m countries GeoJSON (public domain) | for sanctions fill and the gazetteer |
| Basemap | `https://tiles.openfreemap.org/styles/dark` (also liberty/bright/positron) | no key; attribution shown by MapLibre; glyphs come from the style |
| Point weather | Open-Meteo (CC BY 4.0, 10,000/day) | forecasts only; no alerts endpoint |
**Not used:** ACLED (free Gmail accounts have no API; terms bar AI use), worldmonitor code
(AGPL-3.0), airplanes.live (403), Smithsonian/NHC feeds (403), GDELT GEO.

## Layer file shape (`map/layers/{layer}.geojson`, ≤ 900 KB)
FeatureCollection; `properties`: `layer, id, title, place, time (UTC ISO), severity 0–3,
value?, unit?, source, sourceUrl, asOf`. `map/meta.json`: per layer `{asOf, ok, count,
source, licence, stale?, error?, gdeltCursor?}`. Static layers carry `built`.

## Rules
- Popups are plain text; links http(s) only; strip unknown properties; cap features.
- Dedupe: quakes by USGS id/time/place within 0.5° and 10 min; keep GDACS alert level.
- Time windows 24h/48h/7d from `time`, never from fetch time.
- Conflict wording: "media-reported events (GDELT)", never casualty claims; hotspot score
  shows its parts, "activity score, not a forecast".
- Gazetteer → `geo` only when one place dominates; ties → null.
- Holdings overlay: factual ("near", distance, source, AWST time); no advice words.
- GDELT job fetches only files newer than `gdeltCursor`; back off on 429.
- Keys (AISSTREAM_KEY, UCDP_TOKEN, FIRMS_MAP_KEY, CF_RADAR_TOKEN): Actions secrets only.
- Keep Actions minutes under ~1,400/month total; map job every 3 h.
- MapLibre: lazy chunk, docs via Context7; skills maplibre-tile-sources,
  maplibre-source-wiring, maplibre-cartography, maplibre-fonts-glyphs.

## Recorded fields (fill in 6a from real fixtures)
(none yet)
