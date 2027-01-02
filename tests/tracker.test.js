import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {groupDepartures,stopGroups,separateNamesakes} from '../docs/engine.js';
import {mergeReports,positionOnTrip} from '../docs/live.js';
import {buildPath,pointAt,bearingAt,project,lateness,stopsAway,aim,shownAt,scheduledDistance,slice,estimateTimes} from '../docs/road.js';
const load=()=>JSON.parse(fs.readFileSync(new URL('../docs/data.json',import.meta.url)));
const road=JSON.parse(fs.readFileSync(new URL('../docs/road.json',import.meta.url)));
const metres=(a,b)=>Math.hypot((a.lat-b.lat)*111200,(a.lon-b.lon)*70000);
const d=separateNamesakes(load());
const trip=d.trips.find(t=>t.headsign.includes('Chequers')&&t.times.length>40);
const path=buildPath(d,null,trip);

test('stops sharing a name in different towns are listed separately',()=>{
 for(const [name,ids] of Object.entries(stopGroups(d)))for(const a of ids)for(const b of ids)
  assert.ok(metres(d.stops[a],d.stops[b])<1000,name+' still mixes distant stops');
 const names=Object.keys(stopGroups(d));
 for(const n of ['Fire Station (Cranbrook)','Fire Station (Maidstone)','Church (Staplehurst)','Church (Linton)'])assert.ok(names.includes(n),n);
 assert.ok(!names.includes('Fire Station'));
});
test('a bus parked near its first stop counts as waiting, then as gone',()=>{
 const from=trip.times[0][0],s=d.stops[from],row={trip,from};
 const next=d.stops[trip.times[1][0]];
 for(const m of [0,30,50,80])for(const sign of [1,-1])
  assert.equal(positionOnTrip(d,row,{lat:s.lat+sign*m/111200,lon:s.lon},-30),'before',m+' m');
 assert.equal(positionOnTrip(d,row,{lat:s.lat+150/111200,lon:s.lon},300),'before');
 assert.equal(positionOnTrip(d,row,{lat:(s.lat+next.lat)/2,lon:(s.lon+next.lon)/2},-120),'after');
});
test('a failed or empty update keeps a recent bus but never an expired one',()=>{
 const v=(id,t,lat=51.1)=>({vehicleId:id,recordedAt:new Date(t).toISOString(),lat,lon:.5});
 const seen=[v('a',1000000)];
 assert.equal(mergeReports(seen,[],1040000).length,1);
 assert.equal(mergeReports(seen,[],1120000).length,0);
 assert.equal(mergeReports(seen,[v('a',1030000,51.2)],1040000)[0].lat,51.2);
 assert.equal(mergeReports([v('a',1030000,51.2)],[v('a',1000000)],1040000)[0].lat,51.2);
});
test('path distances rise through every stop',()=>{
 assert.equal(path.stopS.length,trip.times.length);
 assert.ok(path.stopS.every((x,i)=>!i||x>path.stopS[i-1]));
 assert.ok(path.loose.every(Boolean));
 const s=d.stops[trip.times[20][0]],hit=project(path,s.lat,s.lon);
 assert.ok(Math.abs(hit.s-path.stopS[20])<2&&hit.off<2);
 assert.ok(slice(path,100,900).length>=2);assert.deepEqual(slice(path,900,100),[]);
});
test('road legs bend the path and keep their bearing',()=>{
 const data={stops:{a:{lat:51,lon:.5},b:{lat:51.01,lon:.5}}},t={times:[['a',0,0],['b',300,300]]};
 const p=buildPath(data,{legs:{'a>b':[[51,.5],[51,.51],[51.01,.51],[51.01,.5]]}},t);
 assert.deepEqual(p.loose,[false]);assert.ok(p.length>2400);
 assert.ok(Math.abs(bearingAt(p,300)-90)<1);assert.ok(Math.abs(pointAt(p,p.length)[1]-.5)<1e-9);
});
test('lateness compares a report with the timetable and rounds to be safe',()=>{
 const i=20,b=30,on=trip.times[i][1];
 assert.equal(lateness(path,trip,path.stopS[i],5,on,b).label,'About on time');
 const late=lateness(path,trip,path.stopS[i],5,on+299,b);
 assert.equal(late.minutes,4);assert.equal(late.arrival,trip.times[b][1]+240);
 assert.equal(lateness(path,trip,path.stopS[i],5,on-240,b).label,'About 4 min early');
 assert.ok(lateness(path,trip,path.stopS[i],5,on-30,b).arrival<=trip.times[b][1]);
 assert.equal(lateness(path,trip,path.stopS[i],400,on,b),null);
 assert.equal(lateness(path,trip,0,5,trip.times[0][1]-300,b),null);
 assert.ok(Math.abs(scheduledDistance(path,trip,on)-path.stopS[i])<path.stopS[i+1]-path.stopS[i-1]);
});
test('stop count includes the boarding stop',()=>{
 assert.equal(stopsAway(path,path.stopS[26],30).count,4);
 assert.equal(stopsAway(path,path.stopS[30]-50,30).count,1);
});
test('replay moves forward between real reports and never beyond the newest',()=>{
 let r=aim(null,'k',1000,0,0);assert.equal(shownAt(r,5000),1000);
 r=aim(r,'k',1400,30000,40000);
 let last=1000;for(let t=40000;t<=90000;t+=500){const s=shownAt(r,t);assert.ok(s>=last-1e-9&&s<=1400);last=s}
 assert.equal(last,1400);
 assert.equal(aim(r,'k',1400,30000,95000),r,'a repeated report changes nothing');
 assert.equal(shownAt(aim(r,'k',1380,60000,95000),200000),1400,'GPS jitter does not reverse the bus');
 assert.equal(shownAt(aim(r,'other',50,60000,95000),95000),50,'another journey starts afresh');
 assert.equal(shownAt(aim(r,'k',2000,200000,200000),200000),2000,'a long gap is not replayed');
});
test('published road shapes cover the route and stay close to their stops',()=>{
 const real=buildPath(d,road,trip);
 assert.ok(real.loose.filter(Boolean).length<=6,'too many legs without a road shape');
 for(const key of ['2400A000840A>2400A000690A','2400A000690A>2400A050620A','2400A050620A>2400A000860A'])assert.ok(road.legs[key]?.length>2,'no town centre road shape '+key);
 assert.ok(real.length/path.length<1.25);
 for(const [key,line] of Object.entries(road.legs)){
  const [a,b]=key.split('>').map(id=>d.stops[id]);
  if(!a||!b)continue;
  assert.ok(metres({lat:line[0][0],lon:line[0][1]},a)<=85&&metres({lat:line.at(-1)[0],lon:line.at(-1)[1]},b)<=85,key);
 }
});
test('namesakes still give departures from the right town',()=>{
 for(const day of ['2027-01-04'])for(const [n,lat] of [['Fire Station (Cranbrook)',51.095],['Fire Station (Maidstone)',51.255]]){
  const r=groupDepartures(d,n,'Chequers Bus Station',day,0);
  assert.ok(r.length>5&&r.every(x=>Math.abs(d.stops[x.from].lat-lat)<.01));
 }
});

import {stopIndex,searchStops} from '../docs/stops.js';
const index=stopIndex(d,stopGroups(d)),top=q=>searchStops(index,q)[0]?.name;
test('landmarks and villages lead to the right stop',()=>{
 for(const [q,name] of [['cranbrook grammar','Cranbrook School'],['Cornwallis','Linton Corner'],['invicta grammar',"Invicta Girls' Grammar School"],['staplehurst station','Station Approach'],['windmill','Cranbrook School'],['maidstone east','King Street'],['sheals',"Sheal's Crescent"],['linton corner','Linton Corner']])assert.equal(top(q),name,q);
 assert.equal(index.find(s=>s.name==='Cranbrook Road').town,'Staplehurst');
 assert.deepEqual(searchStops(index,'zzz'),[]);
 assert.equal(searchStops(index,'').length,index.length);
});
test('every landmark names a stop on the route',()=>{
 const found=index.reduce((n,s)=>n+s.marks.filter(m=>m.first).length,0);
 assert.equal(found,12);
});
test('runs of identical times are spread out, rounded down and marked',()=>{
 const stops=Object.fromEntries([0,1,2,3].map(i=>['s'+i,{lat:51+i*.01,lon:.5}]));
 const make=(...m)=>({stops,trips:[{times:m.map((x,i)=>['s'+i,x*60,x*60,0,0])}]});
 const out=estimateTimes(make(10,10,10,19),null).trips[0].times;
 assert.deepEqual(out.map(t=>t[1]/60),[10,13,16,19]);
 assert.deepEqual(out.map(t=>!!t[5]),[false,true,true,false]);
 const fine=estimateTimes(make(10,12,14,16),null).trips[0].times;
 assert.ok(fine.every(t=>!t[5]));
 for(const t of estimateTimes(load(),road).trips)assert.ok(t.times.every((x,i)=>!i||x[1]>=t.times[i-1][1]),t.id);
});
