# Phase 6 — Map

MapLibre, dark style matching the tokens. Layers, each toggleable, saved per device:
military bases (OSM `military=*` extract, static), conflicts (GDELT/ACLED if free access
granted), disasters (GDACS, NASA EONET), earthquakes (USGS), weather alerts, internet
outages (IODA), sanctions (static by country), shipping chokepoints (static), economic
shocks (from news stories with `geo`).

**No live ship or aircraft tracking** (not available free).

Phone home screen: static preview image, full map on tap. Pin click → stories; story
click → fly to pin.

**Checks (Sahaj):**
- [ ] each layer toggles
- [ ] pin shows what / where / when / source
- [ ] map ↔ news link works both ways
