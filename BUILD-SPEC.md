# Route Five — implementation handover

## Purpose
A personal, installable Route 5 tracker, with one regular boarding stop and up to two destinations selected privately by each device. No hard-coded personal journey settings or school travel times. The public source contains only published bus information.

## Architecture
- GitHub Pages serves `docs/`; no client framework, no build step.
- `docs/engine.js` handles date exceptions, weekly calendars, UK time, pickup/drop-off restrictions, direction from stop ordering, and next departures.
- `docs/data.json` generated from BODS GTFS static data; public route ID is discovered from current AKSS agency and route 5 serving Maidstone/Hawkhurst end stops. Feed timestamps and calendar exceptions retained. Never silently reuse invalid dates.
- Device-local storage holds favourites, selected destination, date-specific saved journeys, theme and non-secret backend URL. No shared account or personal data in GitHub.
- Service worker network-first with offline cached timetable; external Worker requests are not cached by it.
- `worker/` optional Cloudflare Worker with BODS_API_KEY secret, fixed upstream, operator and corridor filtering, 25s cache, CORS restricted to owner origin. Parse fresh SIRI XML only. No personal trip parameters are sent.
- Predictions require fresh vehicle report and exact scheduled journey/departure matching plus provider expected call time at boarding stop. Otherwise use "Scheduled". Do not infer precise arrival time just from a dot on a map.

## Operations
- Pages enablement, live Worker deployment and secret entry are owner steps if administrative access is unavailable.
- GitHub workflow daily downloads official regional GTFS (large archive), validates before writing filtered data. Do not commit raw regional archive or credentials. Confirm deployment refresh after action; see README.
- Run root tests after installing Worker dependencies: `cd worker && npm ci && cd .. && npm test`.
- Next development: verify live sample at actual service time; confirm trip matching and nearest bus-stop distinctions, investigate provider's disruption data and more advanced arrival estimation if needed. Push alert support and detailed street maps are backlog.
