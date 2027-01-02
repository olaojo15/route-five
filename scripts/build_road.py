"""Build docs/road.json: the road between each pair of Route 5 stops.

Run by hand, only when stops or the route change: python3 scripts/build_road.py
It asks the free OSRM demo service for a driving route through the public stops,
a handful of requests in all. The official feed has no shape for this route.
Legs that a car cannot follow like a bus are left out, and the app draws those
straight. Road data (c) OpenStreetMap contributors, ODbL."""
import json,math,sys,time,urllib.request
OSRM='https://router.project-osrm.org/route/v1/driving/'
def gap(a,b):return math.hypot((a[0]-b[0])*111200,(a[1]-b[1])*70000)
def length(g):return sum(gap(a,b) for a,b in zip(g,g[1:]))
def fetch(stops):
    path=';'.join(f"{s['lon']},{s['lat']}" for s in stops)
    req=urllib.request.Request(OSRM+path+'?overview=false&steps=true&geometries=geojson&continue_straight=true',headers={'User-Agent':'route-five road shape build'})
    legs=[]
    for leg in json.load(urllib.request.urlopen(req,timeout=60))['routes'][0]['legs']:
        g=[]
        for step in leg['steps']:
            for lon,lat in step['geometry']['coordinates']:
                if not g or g[-1]!=[lat,lon]:g.append([lat,lon])
        legs.append(g)
    return legs
def without_loops(g):
    """Drop any stretch that leaves the road and comes back to the same place."""
    out=[];i=0
    while i<len(g):
        out.append(g[i]);far=0;jump=None
        for j in range(i+1,len(g)):
            far+=gap(g[j-1],g[j])
            if far>40 and gap(g[i],g[j])<14:jump=j
        i=jump if jump else i+1
    return out
def without_kinks(g):
    done=False
    while not done:
        done=True
        for i in range(1,len(g)-1):
            u=((g[i][1]-g[i-1][1])*70000,(g[i][0]-g[i-1][0])*111200);v=((g[i+1][1]-g[i][1])*70000,(g[i+1][0]-g[i][0])*111200)
            if u[0]*v[0]+u[1]*v[1]<-.35*(math.hypot(*u)*math.hypot(*v) or 1):del g[i];done=False;break
    return g
def simplify(g,tol=2):
    if len(g)<3:return g
    (ay,ax),(by,bx)=g[0],g[-1];dx,dy=(bx-ax)*70000,(by-ay)*111200;n=dx*dx+dy*dy or 1;best=(0,0)
    for i in range(1,len(g)-1):
        px,py=(g[i][1]-ax)*70000,(g[i][0]-ay)*111200;t=max(0,min(1,(px*dx+py*dy)/n))
        best=max(best,(math.hypot(px-t*dx,py-t*dy),i))
    if best[0]<=tol:return [g[0],g[-1]]
    return simplify(g[:best[1]+1],tol)[:-1]+simplify(g[best[1]:],tol)
def clean(g,a,b):
    """Return a believable bus leg from stop a to stop b, or None."""
    a,b=[a['lat'],a['lon']],[b['lat'],b['lon']]
    if len(g)<2 or gap(g[0],a)>25 or gap(g[-1],b)>25:return None
    g=without_kinks(without_loops(g));straight=max(60,gap(a,b))
    if length(g)>2.2*straight:
        # A one-way loop for cars. Leave it where the road first passes the stop.
        near=[i for i,p in enumerate(g) if gap(p,b)<60]
        g=g[:near[0]+1]+[b] if near else g
    if length(g)>2.2*straight:return None
    return [[round(y,5),round(x,5)] for y,x in simplify(g)]
def build(data,results):
    legs,skipped={},{}
    for ids,shape in results:
        for a,b,g in zip(ids,ids[1:],shape):
            key=a+'>'+b
            if key in legs:continue
            line=clean(g,data['stops'][a],data['stops'][b])
            if line:legs[key]=line;skipped.pop(key,None)
            else:skipped[key]=data['stops'][a]['name']+' > '+data['stops'][b]['name']
    return legs,skipped
if __name__=='__main__':
    data=json.load(open('docs/data.json'));patterns=sorted({tuple(x[0] for x in t['times']) for t in data['trips']});results=[]
    for ids in patterns:results.append((ids,fetch([data['stops'][i] for i in ids])));time.sleep(2)
    legs,skipped=build(data,results)
    # Bus-only streets in Maidstone, traced by hand from OpenStreetMap's bus access rules.
    for key,line in json.load(open('scripts/bus_only_legs.json')).items():
        if skipped.pop(key,None):legs[key]=line
    json.dump({'source':'OSRM, (c) OpenStreetMap contributors (ODbL)','legs':legs},open('docs/road.json','w'),separators=(',',':'),sort_keys=True)
    print(len(legs),'legs saved; drawn straight:',', '.join(skipped.values()) or 'none')
