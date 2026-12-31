"""Extract only the public Arriva Kent & Surrey Route 5 from BODS GTFS."""
import math, csv, io, json, zipfile, argparse, datetime as dt, pathlib, urllib.request, tempfile, shutil
LAT,LON=111200,70000
def _simplify(pts,tol=2.5):
    """Douglas-Peucker in local metres."""
    if len(pts)<3:return pts
    (ay,ax),(by,bx)=pts[0],pts[-1];dx,dy=(bx-ax)*LON,(by-ay)*LAT;n=dx*dx+dy*dy or 1;best=(0,0)
    for i in range(1,len(pts)-1):
        px,py=(pts[i][1]-ax)*LON,(pts[i][0]-ay)*LAT;t=max(0,min(1,(px*dx+py*dy)/n))
        best=max(best,(math.hypot(px-t*dx,py-t*dy),i))
    if best[0]<=tol:return [pts[0],pts[-1]]
    i=best[1];return _simplify(pts[:i+1],tol)[:-1]+_simplify(pts[i:],tol)
def road_legs(shape,stops,reach=80):
    """Cut one route shape at its stops. Stops must fall in order along the
    shape, so loops and out-and-back roads resolve to the right pass.
    Returns None unless every stop lies within reach of the road."""
    cum=[0]
    for a,b in zip(shape,shape[1:]):cum.append(cum[-1]+math.hypot((a[0]-b[0])*LAT,(a[1]-b[1])*LON))
    options=[]
    for lat,lon in stops:
        near=[]
        for i,(a,b) in enumerate(zip(shape,shape[1:])):
            ax,ay,dx,dy=(a[1]-lon)*LON,(a[0]-lat)*LAT,(b[1]-a[1])*LON,(b[0]-a[0])*LAT
            t=max(0,min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy or 1)));off=math.hypot(ax+t*dx,ay+t*dy)
            if off<=reach:near.append((cum[i]+t*(cum[i+1]-cum[i]),off,(a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])),i))
        if not near:return None
        options.append(near)
    best=[(o[1],None) for o in options[0]];trail=[best]
    for k in range(1,len(options)):
        prev=options[k-1];rank=sorted(range(len(prev)),key=lambda j:prev[j][0]);now=[]
        order=sorted(range(len(options[k])),key=lambda j:options[k][j][0]);got={};p=0;low=(math.inf,None)
        for j in order:
            while p<len(rank) and prev[rank[p]][0]<=options[k][j][0]:
                low=min(low,(trail[-1][rank[p]][0],rank[p]),key=lambda x:x[0]);p+=1
            got[j]=(low[0]+options[k][j][1],low[1])
        trail.append([got[j] for j in range(len(options[k]))])
    j=min(range(len(trail[-1])),key=lambda i:trail[-1][i][0])
    if math.isinf(trail[-1][j][0]):return None
    chosen=[]
    for k in range(len(options)-1,-1,-1):chosen.append(options[k][j]);j=trail[k][j][1]
    chosen.reverse();legs=[]
    for a,b in zip(chosen,chosen[1:]):
        line=[a[2],*(shape[i] for i in range(a[3]+1,b[3]+1)),b[2]]
        legs.append([[round(y,5),round(x,5)] for y,x in _simplify(line)])
    return legs
URL="https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/south_east/"
def write_road(z,rows,candidates,keys,trips,stops,out):
    """Road shapes are a bonus. Any gap leaves the last good file in place."""
    try:
        want={candidates[k].get('shape_id') for k in keys}-{None,''}
        if not want or 'shapes.txt' not in z.namelist():print('No road shapes in this feed');return
        points={}
        for r in rows('shapes'):
            if r['shape_id'] in want:points.setdefault(r['shape_id'],[]).append((int(r['shape_pt_sequence']),float(r['shape_pt_lat']),float(r['shape_pt_lon'])))
        legs,done,failed={},set(),0
        for t in trips:
            ids=[x[0] for x in t['times']];shape=candidates[t['id']].get('shape_id')
            if (shape,tuple(ids)) in done or shape not in points:continue
            done.add((shape,tuple(ids)))
            cut=road_legs([p[1:] for p in sorted(points[shape])],[(stops[i]['lat'],stops[i]['lon']) for i in ids])
            if not cut:failed+=1;continue
            for a,b,line in zip(ids,ids[1:],cut):legs.setdefault(a+'>'+b,line)
        need={a[0]+'>'+b[0] for t in trips for a,b in zip(t['times'],t['times'][1:])}
        print(f"Road shapes: {len(legs)} of {len(need)} stop-to-stop legs, {failed} patterns not matched")
        if len(legs)<len(need)*.8:print('Too few road shapes; keeping the previous file');return
        out.write_text(json.dumps(dict(source="Department for Transport Bus Open Data Service (OGL v3)",legs=legs),separators=(',',':'),sort_keys=True))
    except Exception as e:print('Road shapes skipped:',type(e).__name__,e)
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
        write_road(z,rows,candidates,sorted(keys),trips,stops,pathlib.Path(out).with_name('road.json'))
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
