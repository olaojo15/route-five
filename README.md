# Route Five

A small, installable, mobile-first timetable and live vehicle viewer for Arriva Route 5 (Maidstone–Hawkhurst), using official Department for Transport Bus Open Data Service (BODS) data.

### App
https://olaojo15.github.io/route-five/

The first-time setup asks for a regular boarding stop and one or two destinations. These are kept only in device-local storage. The selected stop names, preferred dates and times, and device preferences never enter the public repository or the live feed request. The app does not use device GPS.

### Timetable refresh
The repository contains an extract of the official South East GTFS feed. The daily GitHub Actions workflow refreshes it and verifies it before committing. The date range and feed version are shown in the app.

### Live buses
A small backend passes on public Route 5 vehicle positions. It never receives saved journeys or preferences. The timetable still works if live positions are unavailable.

### Limits
- No fabricated arrival times. BODS supplies vehicle positions; provider expected times appear only when fresh and matched to a specific scheduled trip and stop. If such predictions are not available, the app clearly displays scheduled departures, even while showing live positions.
- The satnav view uses MapLibre with OpenFreeMap tiles (OpenStreetMap data). Movement is a replay of the road between the last two GPS reports, never a guess ahead. `docs/road.json` holds road shapes between stops, built by hand with `scripts/build_road.py` from OpenStreetMap data (ODbL) because BODS has no shape for this route; any missing leg is drawn as a straight line. Maidstone's bus-only streets are kept in `scripts/bus_only_legs.json`. Times marked "~" are this app's estimates, used where the feed repeats one time for a run of stops. Lateness is this app's estimate from the latest report and the timetable. A simple diagram and the stop list remain if the map cannot load.
- Service alerts link to the operator's official notice page; automatic disruption ingestion and push notifications are not implemented.
- Settings and saved journeys are device-local, not synchronised between devices.
- No personal location is requested. Public code contains all stops on the public route, not individual travel arrangements.

### Sources
- https://www.gov.uk/guidance/find-and-use-bus-open-data
- https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/south_east/
- https://www.arrivabus.co.uk/services/AKS_MD_5
- Public sector information licensed under Open Government Licence v3.0.
