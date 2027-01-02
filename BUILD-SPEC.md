# Route Five — implementation handover

Describes v5.6, 2 January 2027.

## Purpose
A personal, installable Route 5 tracker, with one regular boarding stop and up to two destinations selected privately by each device. No hard-coded personal journey settings or school travel times. The public source contains only published bus information.

## Architecture
- GitHub Pages serves `docs/`; no client framework, no build step.
- `docs/engine.js` handles date exceptions, weekly calendars, UK time, pickup/drop-off restrictions, direction from stop ordering, and next departures.
- `docs/data.json` generated from BODS GTFS static data; public route ID is discovered from current AKSS agency and route 5 serving Maidstone/Hawkhurst end stops. Feed timestamps and calendar exceptions retained. Never silently reuse invalid dates.
- `docs/app.js` runs the page: journey choice, matching live reports to trips, and the tracker panel's words.
- `docs/tracker.js` draws the satnav map (MapLibre, OpenFreeMap tiles) and the sliding stop list.
- `docs/road.js` is pure geometry: the road for one trip, the bus's place on it, lateness, replay between reports and estimated times.
- `docs/live.js` keeps recent reports and decides whether a bus is before or after a stop. `docs/motion.js` labels movement. `docs/stops.js` finds stops by name, village or landmark.
- `docs/road.json` holds the road between each pair of stops. `scripts/build_road.py` builds it from OSRM, which only knows car routes. `scripts/bus_only_legs.json` holds the five Maidstone town centre legs traced from OpenStreetMap's bus access rules, and the script adds them back on each rebuild.
- Device-local storage holds favourites, selected destination, date-specific saved journeys, theme and non-secret backend URL. No shared account or personal data in GitHub.
- Service worker network-first with offline cached timetable; external Worker requests are not cached by it.
- `worker/` optional Cloudflare Worker with BODS_API_KEY secret, fixed upstream, operator and corridor filtering, 25s cache, CORS restricted to owner origin. Parse fresh SIRI XML only. No personal trip parameters are sent.
- Predictions require fresh vehicle report and exact scheduled journey/departure matching plus provider expected call time at boarding stop. Otherwise use "Scheduled". Do not infer precise arrival time just from a dot on a map.

## Journey display rules
- The heading, map, "Whole way" and stop list must all describe the same journey: from the bus, through the boarding stop, to the destination. Never end any of them at the boarding stop. v5.0 to v5.4 did when a live bus was showing.
- Follow view stays close behind the bus. "Whole way" frames everything from the bus to the destination, or from the boarding stop when there is no live bus.
- The boarding stop is marked "Your stop" and the destination "Get off". Each stays pinned below the list when its row is out of view.
- Movement is a replay between the last two real reports, never a guess ahead.

## Following a bus on board
- The app does not use device location, so it cannot know who boarded. "On the 10:09? Follow it to …" appears when a matched bus is within 500 m before the boarding stop, or between it and 100 m short of the destination.
- Once tapped, the destination becomes the target for stops to go, distance and lateness. The choice lasts for that browser tab.
- Following ends when the person stops it, about two minutes after arrival, or 45 minutes after the timetabled arrival.

## Estimated times
- Some published trips, such as the weekday 14:27 from Cranbrook School, give a run of stops one identical time. The first stop of a run is treated as the real time.
- Where a run covers more than 1 km, the other stops are spread by road distance up to the next real time and rounded down to the minute. They show "~" in the stop list and "Estimated" elsewhere. `docs/data.json` keeps the published times.

## Operations
- Pages enablement, live Worker deployment and secret entry are owner steps if administrative access is unavailable.
- GitHub workflow daily downloads official regional GTFS (large archive), validates before writing filtered data. Do not commit raw regional archive or credentials. Confirm deployment refresh after action; see README.
- Run root tests after installing Worker dependencies: `cd worker && npm ci && cd .. && npm test`.
- When app files change, raise the version in `docs/index.html`, the cache name and file list in `docs/sw.js`, and the `?v=` on every import of a changed file.
- Check map changes both with a live bus and without one: they take different paths through `tracker.js`. The automated tests do not cover the map or the stop list.
- Next development: verify live sample at actual service time; confirm trip matching and nearest bus-stop distinctions, investigate provider's disruption data and more advanced arrival estimation if needed. Push alerts are backlog.
