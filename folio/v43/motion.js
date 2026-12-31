// Short-lived evidence for one selected journey. Never store or extrapolate fixes.
export function trackMotion(previous,key,vehicle,now){
 const time=Date.parse(vehicle?.recordedAt);
 if(!vehicle||!key||!Number.isFinite(time)||!Number.isFinite(vehicle.lat)||
    !Number.isFinite(vehicle.lon)||now-time>=120000||time-now>30000)return null;
 let points=previous?.key===key?previous.points.filter(p=>now-p.time<300000):[];
 const last=points.at(-1);
 if(!last||time>last.time){
  if(last&&time-last.time>=120000)points=[];
  points.push({time,lat:vehicle.lat,lon:vehicle.lon});
 }
 points=points.slice(-10);
 const latest=points.at(-1);
 const distance=p=>Math.hypot((latest.lat-p.lat)*111200,(latest.lon-p.lon)*70000);
 let label='Checking movement';
 const prior=points.at(-2);
 if(now-latest.time>60000)label='GPS delayed';
 else if(prior){
  // Allow for GPS jitter and compare distinct reports only.
  const recent=points.filter(p=>latest.time-p.time<=90000);
  if(distance(prior)>=25)label='Moving';
  else if(latest.time-recent[0].time>=30_000&&recent.every(p=>distance(p)<=12))label='Stationary';
 }
 return {key,points,label};
}
