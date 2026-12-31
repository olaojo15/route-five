"""One-off, approved by the owner: road shapes between public Route 5 stops."""
import csv,io,json,zipfile,urllib.request,time
URL="https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/south_east/"
d=json.load(open('docs/data.json'));rep={}
try:
    urllib.request.urlretrieve(URL,'/tmp/b.zip');z=zipfile.ZipFile('/tmp/b.zip');rep['files']=z.namelist()
    rd=lambda n:csv.DictReader(io.TextIOWrapper(z.open(n),encoding='utf-8-sig'))
    ids={t['id'] for t in d['trips']};m={r['trip_id']:r.get('shape_id','') for r in rd('trips.txt') if r['trip_id'] in ids}
    rep['trips_matched']=len(m);rep['trips_with_shape']=sum(1 for v in m.values() if v)
except Exception as e: rep['gtfs_error']=repr(e)
pats=sorted({tuple(x[0] for x in t['times']) for t in d['trips']});rep['patterns']=len(pats);out=[]
for p in pats:
    co=';'.join(f"{d['stops'][s]['lon']},{d['stops'][s]['lat']}" for s in p)
    u=f"https://router.project-osrm.org/route/v1/driving/{co}?overview=false&steps=true&geometries=geojson&continue_straight=true"
    try:
        r=json.load(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'route-five one-off road shape build'}),timeout=60))
        legs=[]
        for l in r['routes'][0]['legs']:
            g=[]
            for s in l['steps']:
                for c in s['geometry']['coordinates']:
                    if not g or g[-1]!=c:g.append(c)
            legs.append({'m':l['distance'],'g':g,'roads':[s.get('ref') or s.get('name') for s in l['steps']]})
        out.append({'stops':p,'legs':legs})
    except Exception as e: rep.setdefault('osrm_error',[]).append(repr(e))
    time.sleep(2)
json.dump(out,open('probe/osrm.json','w'));json.dump(rep,open('probe/report.json','w'))
