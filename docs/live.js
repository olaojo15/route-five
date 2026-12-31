// Matching rules for live reports that do not need the page.
// Keep each bus's newest report until it expires, so one failed or empty
// response does not remove a bus that was seen seconds ago.
export function mergeReports(previous,incoming,now){
 const out=new Map();
 for(const v of [...previous,...incoming]){
  const key=String(v.vehicleId||v.journey||v.journeyCode||''),t=Date.parse(v.recordedAt);
  if(!key||!Number.isFinite(t)||now-t>=120000||t-now>30000)continue;
  const old=out.get(key);
  if(!old||t>=Date.parse(old.recordedAt))out.set(key,v);
 }
 return [...out.values()];
}
// Compare distances to the incoming and outgoing legs in local metres.
// Stop-to-stop lines are approximate, so discard ambiguous and off-route fixes.
export function positionOnTrip(data,row,v,secondsToDeparture=0){
 const stops=row.trip.times.map(([id])=>data.stops[id]);
 const board=row.trip.times.findIndex(([id])=>id===row.from);
 if(board<0||!Number.isFinite(v.lat)||!Number.isFinite(v.lon))return false;
 const points=stops.map(s=>[(s.lon-v.lon)*70000,(s.lat-v.lat)*111200]);
 const gap=Math.hypot(...points[board]);
 // At the first stop there is no incoming leg to compare. A bus parked nearby
 // is still waiting, with more room allowed before it is due to leave.
 if(board===0&&gap<=(secondsToDeparture>0?250:90))return 'before';
 let before=Infinity,after=Infinity;
 for(let i=1;i<points.length;i++){
  const [x,y]=points[i-1],dx=points[i][0]-x,dy=points[i][1]-y;
  const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy||1)));
  const distance=Math.hypot(x+t*dx,y+t*dy);
  if(i<=board)before=Math.min(before,distance);
  else after=Math.min(after,distance);
 }
 if((gap<=25&&after>=gap-2)||(before<500&&before+10<after))return 'before';
 if(gap>90&&after<250&&after+60<before)return 'after';
 return 'uncertain';
}
