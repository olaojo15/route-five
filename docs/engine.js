export const UK='Europe/London';
const pad=n=>String(n).padStart(2,'0');
export function londonParts(input=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:UK,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(input).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,seconds:+p.hour*3600 + +p.minute*60 + +p.second};
}
export function shiftDate(date,days){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
export function active(data,service,date){
 const compact=date.replaceAll('-','');const exception=data.exceptions[service]?.[compact];if(exception)return exception==='1';
 const c=data.calendar[service];if(!c||compact<c.start_date||compact>c.end_date)return false;
 return c[['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][new Date(date+'T12:00:00Z').getUTCDay()]]==='1';
}
export function hhmm(sec){sec=(sec%86400+86400)%86400;return pad(Math.floor(sec/3600))+':'+pad(Math.floor(sec%3600/60))}
export function departures(data,from,to,date,after=0,all=false){
 const result=[];
 for(const rel of [-1,0]){
  const sd=shiftDate(date,rel);
  for(const trip of data.trips){
   if(!active(data,trip.service,sd))continue;
   for(let i=0;i<trip.times.length;i++){
    const a=trip.times[i];if(a[0]!==from||a[3]===1)continue;
    const b=trip.times.slice(i+1).find(t=>t[0]===to&&t[4]!==1);if(!b)continue;
    const departure=a[1]+rel*86400,arrival=b[2]+rel*86400;
    if(departure<0||departure>=86400||(!all&&departure<after))continue;
    result.push({id:trip.id,journey:trip.journey,serviceDate:sd,trip,direction:trip.direction,headsign:trip.headsign,from,to,departure,arrival,roughDeparture:!!a[5],roughArrival:!!b[5]});
   }
  }
 }
 // overlapping GTFS calendars can offer equivalent journeys; show distinct actual journeys.
 return result.sort((a,b)=>a.departure-b.departure).filter((r,i,arr)=>i===0||r.departure!==arr[i-1].departure||r.arrival!==arr[i-1].arrival||r.headsign!==arr[i-1].headsign);
}
// Different villages share stop names (two Fire Stations, two Churches). Name
// the town where stops with one name sit more than a kilometre apart.
const TOWNS=[['Hawkhurst',51.0466,0.5090],['Cranbrook',51.0965,0.5360],['Staplehurst',51.1605,0.5525],['Linton',51.2245,0.5105],['Loose',51.2405,0.5185],['Maidstone',51.2640,0.5250]];
export function separateNamesakes(data){
 const far=(a,b)=>Math.hypot((a.lat-b.lat)*111200,(a.lon-b.lon)*70000)>1000;
 for(const [name,ids] of Object.entries(stopGroups(data))){
  const stops=ids.map(id=>data.stops[id]);
  if(!stops.some(a=>stops.some(b=>far(a,b))))continue;
  for(const s of stops){
   const d=t=>Math.hypot((s.lat-t[1])*111200,(s.lon-t[2])*70000);
   s.name=name+' ('+TOWNS.reduce((a,b)=>d(a)<=d(b)?a:b)[0]+')';
  }
 }
 return data;
}
export function stopGroups(data){
 const out={};
 for(const [id,s] of Object.entries(data.stops)){
  (out[s.name]??=[]).push(id);
 }
 return out;
}
export function groupDepartures(data,fromName,toName,date,after=0,all=false){
 const groups=stopGroups(data),out=[];
 for(const from of groups[fromName]||[])for(const to of groups[toName]||[])out.push(...departures(data,from,to,date,after,all));
 return out.sort((a,b)=>a.departure-b.departure).filter((r,i,arr)=>i===0||r.id!==arr[i-1].id||r.departure!==arr[i-1].departure);
}
export function livePrediction(row,vehicles,now=new Date()){
 // Only accept a matching service date & departure/vehicle journey, and a provider-supplied expected time at the actual boarding stop.
 for(const v of vehicles){
  const timestamp=Date.parse(v.recordedAt);if(!Number.isFinite(timestamp)||now-timestamp>120000||timestamp-now>30000)continue;
  const origin=Date.parse(v.originAimedDepartureTime);const first=row.trip.times[0]?.[1];
  const exactId=v.journey===row.id;
  const matchesCode=v.journeyCode===row.journey||v.journey===row.journey;
  if(!exactId&&!matchesCode)continue;
  if(!Number.isFinite(origin)||londonParts(new Date(origin)).date!==row.serviceDate||Math.abs(londonParts(new Date(origin)).seconds-first)>60)continue;
  const call=v.calls?.find(c=>c.stop===row.from&&c.expected);
  if(!call)continue;
  const expected=Date.parse(call.expected);if(!Number.isFinite(expected)||expected<now-60000||!Number.isFinite(expected))continue;
  return {time:londonParts(new Date(expected)).seconds,timestamp,expected};
 }
 return null;
}
