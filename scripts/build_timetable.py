"""Extract only the public Arriva Kent & Surrey Route 5 from BODS GTFS."""
import csv, io, json, zipfile, argparse, datetime as dt, pathlib, urllib.request, tempfile, shutil
URL="https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/south_east/"
def build(src,out):
    with zipfile.ZipFile(src) as z:
        def rows(n):
            with z.open(n+'.txt') as f:
                yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig'))
        agencies={r['agency_id'] for r in rows('agency') if r.get('agency_noc')=='AKSS'}
        routes={r['route_id'] for r in rows('routes') if r['agency_id'] in agencies and r['route_short_name']=='5'}
        candidates={r['trip_id']:r for r in rows('trips') if r['route_id'] in routes}
        allstops={r['stop_id']:r for r in rows('stops')}
        matching={}
        for r in rows('stop_times'):
            if r['trip_id'] in candidates: matching.setdefault(r['trip_id'],[]).append(r)
        def valid(times):
            names={allstops[t['stop_id']]['stop_name'] for t in times if t['stop_id'] in allstops}
            return 'Chequers Bus Station' in names and 'The Eight Bells' in names
        route_matches={candidates[k]['route_id'] for k,v in matching.items() if valid(v)}
        if not route_matches: raise ValueError("No Route 5 service detected in the Maidstone–Hawkhurst corridor")
        keys={k for k,r in candidates.items() if r['route_id'] in route_matches and k in matching}
        services={candidates[k]['service_id'] for k in keys}
        calendar={r.pop('service_id'):r for r in rows('calendar') if r['service_id'] in services}
        exceptions={}
        for r in rows('calendar_dates'):
            if r['service_id'] in services: exceptions.setdefault(r['service_id'],{})[r['date']]=r['exception_type']
        def sec(s):
            h,m,s=map(int,s.split(':'));return h*3600+m*60+s
        stop_ids=set()
        trips=[]
        for k in sorted(keys):
            r=candidates[k]; times=sorted(matching[k],key=lambda t:int(t['stop_sequence']))
            stop_ids.update(t['stop_id'] for t in times)
            trips.append(dict(id=k,service=r['service_id'],headsign=r['trip_headsign'],direction=int(r['direction_id']),journey=r.get('vehicle_journey_code',''),route=r['route_id'],times=[[t['stop_id'],sec(t['departure_time']),sec(t['arrival_time']),int(t['pickup_type'] or 0),int(t['drop_off_type'] or 0)] for t in times]))
        stops={k:dict(name=allstops[k]['stop_name'],lat=float(allstops[k]['stop_lat']),lon=float(allstops[k]['stop_lon']),code=allstops[k]['stop_code']) for k in sorted(stop_ids)}
        info=next(rows('feed_info'))
        result=dict(source="Department for Transport Bus Open Data Service (OGL v3)",feedVersion=info['feed_version'],validFrom=info['feed_start_date'],validUntil=info['feed_end_date'],generatedAt=dt.datetime.now(dt.timezone.utc).isoformat(),operator='AKSS',routeIds=sorted(route_matches),stops=stops,calendar=calendar,exceptions=exceptions,trips=trips)
        if len(trips)<10 or len(stops)<20: raise ValueError('Unexpectedly incomplete timetable')
        p=pathlib.Path(out); p.parent.mkdir(parents=True,exist_ok=True)
        tmp=p.with_suffix('.tmp');tmp.write_text(json.dumps(result,separators=(',',':')));tmp.replace(p)
        print(f"{len(trips)} trips, {len(stops)} stops, route {result['routeIds']}, feed {result['feedVersion']}")
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--zip');ap.add_argument('--output',default='docs/data.json');a=ap.parse_args()
    if a.zip:build(a.zip,a.output)
    else:
        with tempfile.TemporaryDirectory() as t:
            p=pathlib.Path(t)/'bods.zip'
            with urllib.request.urlopen(URL,timeout=120) as response,p.open('wb') as f:shutil.copyfileobj(response,f)
            build(p,a.output)
