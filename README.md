# Route Five

A small, installable, mobile-first timetable and live vehicle viewer for Arriva Route 5 (Maidstone–Hawkhurst), using official Department for Transport Bus Open Data Service (BODS) data.

### App
Once Pages is enabled: https://olaojo15.github.io/route-five/

### Enable GitHub Pages
In this repository's **Settings → Pages**, set Source to **GitHub Actions**. In Actions, run **Publish Route Five and refresh timetable** if the first deployment has not run. The initial timetable is included, so no API key is needed to see scheduled journeys.

The first-time setup asks for a regular boarding stop and one or two destinations. These are kept only in device-local storage. The selected stop names, preferred dates and times, and device preferences never enter the public repository or the live feed request. The app does not use device GPS.

### Timetable refresh
The repository contains an extract of the official South East GTFS feed. The daily GitHub Actions workflow refreshes it and verifies it before committing. Enable Actions if necessary. GitHub scheduled workflows can be delayed or disabled on inactive repositories, so the date range and feed version are shown in-app. Run the workflow manually to refresh. The same workflow deploys the newly verified data directly to Pages, so it does not depend on a second push-triggered deployment.

### Live vehicle setup

The frontend works independently as a **scheduled timetable**. Real-time positions are not available until a backend is deployed and a BODS API key is installed in its secret store.

The included Cloudflare Worker only queries public Route 5 vehicles and returns a small normalised JSON feed, cached for 25 seconds. It will not return the key. Register for an API key at https://data.bus-data.dft.gov.uk/.

For an existing Cloudflare account, a developer can deploy it:

```sh
cd worker
npm ci
npx wrangler login
npx wrangler secret put BODS_API_KEY
npx wrangler deploy
```

Enter the key into the secure Wrangler prompt on the owner's computer, **never into a commit, URL, or browser storage**. It is also possible to use Cloudflare's dashboard to add an encrypted Worker secret. Choose the free Workers plan unless the owner elects otherwise. Verify the resulting HTTPS /vehicles response against real journeys before enabling the live route view. In Route Five, open Settings → Live data connection and enter the Worker base URL (not the secret).

CORS limits browser requests to the GitHub Pages origin. It is not authentication: the Worker provides only public bus positions, has a fixed operator and route filter and a short cache. A public endpoint can still be hit by scripts; review traffic quotas before enabling it. The backend never receives saved journey preferences. The current worker implementation has tests with representative SIRI XML, not a live credential test.

### Limits
- No fabricated arrival times. BODS supplies vehicle positions; provider expected times appear only when fresh and matched to a specific scheduled trip and stop. If such predictions are not available, the app clearly displays scheduled departures, even while showing live positions.
- The satnav view uses MapLibre with OpenFreeMap tiles (OpenStreetMap data). Movement is a replay of the road between the last two GPS reports, never a guess ahead. `docs/road.json` holds road shapes between stops, built by hand with `scripts/build_road.py` from OpenStreetMap data (ODbL) because BODS has no shape for this route; any missing leg is drawn as a straight line. Maidstone's bus-only streets are kept in `scripts/bus_only_legs.json`. Times marked "~" are this app's estimates, used where the feed repeats one time for a run of stops. Lateness is this app's estimate from the latest report and the timetable. A simple diagram and the stop list remain if the map cannot load.
- Service alerts link to the operator's official notice page; automatic disruption ingestion and push notifications are not implemented.
- Settings and saved journeys are device-local, not synchronised between devices.
- No personal location is requested. Public code contains all stops on the public route, not individual travel arrangements.
- Local timetable and Worker parsing are tested; live API authentication and deployed environment must be verified after setup.

### Sources
- https://www.gov.uk/guidance/find-and-use-bus-open-data
- https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/south_east/
- https://www.arrivabus.co.uk/services/AKS_MD_5
- Public sector information licensed under Open Government Licence v3.0.
