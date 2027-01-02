// Pure geometry for one trip: the road, the bus's place on it, timetable
// comparison and the replay between two real GPS reports. No DOM in here.
const LAT=111200,LON=70000;
const metres=(a,b)=>Math.hypot((a[0]-b[0])*LAT,(a[1]-b[1])*LON);

// road.legs is keyed "fromStop>toStop" with [lat,lon] points. A missing leg
// falls back to a straight line and is marked loose.
export function buildPath(data,road,trip){
 const pts=[],cum=[],stopS=[],loose=[];
 const push=p=>{
  const last=pts.at(-1);
  if(last&&metres(last,p)<0.5)return;
  cum.push(last?cum.at(-1)+metres(last,p):0);pts.push(p);
 };
 const at=id=>[data.stops[id].lat,data.stops[id].lon];
 trip.times.forEach(([id],i)=>{
  if(!i)return;
  const from=trip.times[i-1][0],leg=road?.legs?.[from+'>'+id];
  const line=leg?.length>1?leg:[at(from),at(id)];
  loose.push(line!==leg);
  if(i===1){push(line[0]);stopS.push(0)}
  line.forEach(push);
  stopS.push(cum.at(-1));
 });
 return {pts,cum,stopS,length:cum.at(-1)||0,loose};
}
// Some published trips give a long run of stops one identical time. Only the
// first stop of such a run is a real timing point, so spread the others by road
// distance up to the next one. Estimates round down and are marked in slot 5.
export function estimateTimes(data,road){
 for(const trip of data.trips){
  const t=trip.times,{stopS}=buildPath(data,road,trip);
  for(let i=0;i<t.length;){
   let j=i+1;while(j<t.length&&t[j][1]===t[i][1])j++;
   if(j<t.length&&stopS[j-1]-stopS[i]>1000)for(let k=i+1;k<j;k++){
    const s=t[i][1]+(t[j][2]-t[i][1])*(stopS[k]-stopS[i])/(stopS[j]-stopS[i]);
    t[k][1]=t[k][2]=Math.floor((s+.01)/60)*60;t[k][5]=1;
   }
   i=j;
  }
 }
 return data;
}
// Is any stretch between two points drawn straight for want of a road shape?
export const looseBetween=(path,a,b=a)=>path.loose.some((x,i)=>x&&path.stopS[i]<=b&&path.stopS[i+1]>=a);
export function pointAt(path,s){
 const {pts,cum}=path;s=Math.max(0,Math.min(path.length,s));
 let lo=0,hi=cum.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(cum[mid]<=s)lo=mid;else hi=mid}
 const t=(s-cum[lo])/((cum[hi]-cum[lo])||1);
 return [pts[lo][0]+(pts[hi][0]-pts[lo][0])*t,pts[lo][1]+(pts[hi][1]-pts[lo][1])*t];
}
// Compass bearing of the road, smoothed over a short stretch.
export function bearingAt(path,s,reach=18){
 const a=pointAt(path,s-reach),b=pointAt(path,s+reach);
 return (Math.atan2((b[1]-a[1])*LON,(b[0]-a[0])*LAT)*180/Math.PI+360)%360;
}
export function slice(path,a,b){
 a=Math.max(0,a);b=Math.min(path.length,b);
 if(b<=a)return [];
 return [pointAt(path,a),...path.pts.filter((_,i)=>path.cum[i]>a&&path.cum[i]<b),pointAt(path,b)];
}
// Nearest place on the road between two limits. Where the route passes the same
// spot twice, `expected` (the timetabled distance) settles near ties.
export function project(path,lat,lon,{min=0,max=Infinity,expected=null}={}){
 let best=null;
 for(let i=1;i<path.pts.length;i++){
  if(path.cum[i]<min||path.cum[i-1]>max)continue;
  const a=path.pts[i-1],b=path.pts[i];
  const ax=(a[1]-lon)*LON,ay=(a[0]-lat)*LAT,dx=(b[1]-a[1])*LON,dy=(b[0]-a[0])*LAT;
  const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
  const s=Math.max(min,Math.min(max,path.cum[i-1]+t*(path.cum[i]-path.cum[i-1])));
  const off=Math.hypot(ax+t*dx,ay+t*dy);
  const cost=off+(expected==null?0:Math.min(40,Math.abs(s-expected)/100));
  if(!best||cost<best.cost)best={s,off,cost};
 }
 return best&&{s:best.s,off:best.off};
}
export function scheduledDistance(path,trip,seconds){
 const t=trip.times;
 if(seconds<=t[0][1])return 0;
 for(let i=1;i<t.length;i++)if(seconds<=t[i][2]){
  const a=t[i-1][1],b=t[i][2],f=b>a?Math.max(0,(seconds-a)/(b-a)):1;
  return path.stopS[i-1]+(path.stopS[i]-path.stopS[i-1])*f;
 }
 return path.length;
}
export function scheduledTime(path,trip,s){
 const t=trip.times;
 for(let i=1;i<t.length;i++)if(s<=path.stopS[i]){
  const f=(s-path.stopS[i-1])/((path.stopS[i]-path.stopS[i-1])||1);
  return t[i-1][1]+(t[i][2]-t[i-1][1])*Math.max(0,f);
 }
 return t.at(-1)[2];
}
// Compare one real report with the timetable. Minutes round towards the earlier
// arrival so the estimate never tells someone to leave later than it should.
export function lateness(path,trip,s,off,reportSeconds,boardIndex){
 if(off>120||boardIndex<1||s>path.stopS[boardIndex])return null;
 const start=trip.times[0][1];
 if(s<60&&reportSeconds<start+60)return null;
 const minutes=Math.floor((reportSeconds-scheduledTime(path,trip,s))/60);
 if(minutes<-15||minutes>90)return null;
 const label=minutes>=2?'About '+minutes+' min late':minutes<=-2?'About '+-minutes+' min early':'About on time';
 return {minutes,label,arrival:trip.times[boardIndex][1]+(Math.abs(minutes)<2?Math.min(0,minutes):minutes)*60};
}
// Which stop is next, and how many remain up to and including the boarding stop.
export function stopsAway(path,s,boardIndex){
 let next=path.stopS.findIndex(x=>x>s+15);
 if(next<0||next>boardIndex)next=boardIndex;
 return {next,count:boardIndex-next+1,metres:Math.max(0,path.stopS[boardIndex]-s)};
}
// Replay: travel the road from the place now shown to the newest report. It
// never runs past a real report.
export function aim(state,key,s,time,now){
 const span=time-(state?.time??time);
 if(!state||state.key!==key||span>=120000||s<state.to-150||s-shownAt(state,now)>4000)
  return {key,time,from:s,to:s,start:now,duration:0};
 if(time<=state.time)return state;
 const from=shownAt(state,now),to=Math.max(from,s);
 return {key,time,from,to,start:now,duration:to-from<8?0:Math.max(10000,Math.min(35000,span))};
}
export function shownAt(state,now){
 if(!state.duration)return state.to;
 const u=Math.max(0,Math.min(1,(now-state.start)/state.duration)),e=0.12,v=1/(1-e);
 const f=u<e?v*u*u/(2*e):u>1-e?1-v*(1-u)**2/(2*e):v*(u-e/2);
 return state.from+(state.to-state.from)*f;
}
export const settled=(state,now)=>!state.duration||now-state.start>=state.duration;
