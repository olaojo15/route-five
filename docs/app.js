import {trackMotion} from './motion.js?v=50';
import {active,londonParts,shiftDate,hhmm,stopGroups,groupDepartures,livePrediction,separateNamesakes} from './engine.js?v=56';
import {stopIndex,stopFinder} from './stops.js?v=54';
import {mergeReports,positionOnTrip} from './live.js?v=50';
import {estimateTimes,bearingAt,looseBetween,buildPath,pointAt,slice,project,scheduledDistance,lateness,stopsAway} from './road.js?v=56';
import {createTracker} from './tracker.js?v=56';
const $=id=>document.getElementById(id), show=(id,b)=>$(id).toggleAttribute('hidden',!b), text=(id,s)=>$(id).textContent=s;
const btn=(id,b)=>{$(id).classList.toggle('active',b);$(id).setAttribute('aria-pressed',String(b))};
const el=(tag,cls,s)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(s!=null)e.textContent=s;return e};
function read(){try{return JSON.parse(localStorage.getItem('route-five-settings-v1'))||{}}catch{return {}}}
const defaultFeed='https://route-five.olaojo15.workers.dev';
let settings={backend:defaultFeed,...read()},data,vehicles=[],liveState='not connected',destIdx=0,reverse=false,planning=false,full=false,epoch=0,road=null,tracker=null,paths=new Map();
try{
 reverse=sessionStorage.getItem('r5-refresh-dir')==='return';
 sessionStorage.removeItem('r5-refresh-dir');
}catch{}
const save=()=>{try{localStorage.setItem('route-five-settings-v1',JSON.stringify(settings))}catch{}};
let date=londonParts().date,time=hhmm(londonParts().seconds);
function theme(){if(settings.theme==='light'||settings.theme==='dark')document.documentElement.dataset.theme=settings.theme;else delete document.documentElement.dataset.theme}
theme();
function pair(){const home=settings.home,dest=settings.destinations?.[destIdx];return reverse?[dest,home]:[home,dest]}
function planTime(){let [h,m]=time.split(':').map(Number);return h*3600+m*60}
function dayLabel(d){return new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short'})}
function rowNode(row,prediction,indicateDate=false){
 const block=el('div','departure'),badge=el('span','mini5','5'),meta=el('div'),times=el('div','times');
 meta.append(el('strong','',row.headsign),el('small','',indicateDate?dayLabel(row.boardDate):'Arrives '+(row.roughArrival?'about ':'')+hhmm(row.arrival)));
 times.append(el('strong','',hhmm(prediction?.time??row.departure)),el('small','',prediction?'Live estimate':row.roughDeparture?'Estimated':'Scheduled'));
 block.append(badge,meta,times);return block;
}
// Keep evidence only for the journey currently being watched, in memory.
let motion=null;
let watched=null,notice=null,signal=null,viewId='';
// The bus the person says they are on, kept for this tab only.
let aboard=null,offered=null,matched=new Map();
try{aboard=JSON.parse(sessionStorage.getItem('r5-aboard'))}catch{}
function setAboard(next){
 aboard=next;
 try{next?sessionStorage.setItem('r5-aboard',JSON.stringify(next)):sessionStorage.removeItem('r5-aboard')}catch{}
}
const endIndex=row=>Math.max(boardIndex(row)+1,row.trip.times.findIndex(([id],i)=>i>boardIndex(row)&&id===row.to));
// A bus near the boarding stop, or between it and the destination, can be followed.
function rideOffer(now){
 let best=null;
 for(const [row,v] of matched){
  if(!v)continue;
  const path=pathFor(row.trip),start=path.stopS[boardIndex(row)],end=path.stopS[endIndex(row)];
  const t=readTrack({...row,vehicle:v},now,row.trip.times.length-1);
  if(!t||t.off>120||t.s<start-500||t.s>end-100)continue;
  const gap=Math.abs(t.s-start);if(!best||gap<best.gap)best={row,gap};
 }
 return best?.row||null;
}
const tripKey=r=>JSON.stringify([r.serviceDate,r.id,r.from,r.to,r.departure]);
function observePass(row,v,position,now){
 if(!watched||watched.trip!==tripKey(row)||watched.bus!==busKey(v))return;
 const stamp=Date.parse(v.recordedAt);
 if(stamp<=watched.last)return;
 watched.last=stamp;
 if(position!=='after'||now-stamp>60000||stamp-watched.before>240000){
  watched.firstAfter=null;return;
 }
 if(!watched.firstAfter||stamp-watched.firstAfter>90000){watched.firstAfter=stamp;return}
 if(stamp-watched.firstAfter<10000)return;
 notice={trip:watched.trip,time:hhmm(row.departure),stamp};
 watched=null;
}
function renderSignal(next,now){
 if(!signal){
  signal=el('div','');
  signal.setAttribute('role','status');
  signal.style.cssText='margin:12px 0 0;padding:10px 12px;border-radius:12px;font-size:15px;font-weight:700;line-height:1.35';
  $('trackSignal').append(signal);
 }
 const v=next?.vehicle,stamp=v&&Date.parse(v.recordedAt);
 const passed=notice&&now-notice.stamp<300000;
 let colour='#57616c',bg='#edf0f3',label='Waiting for live location';
 if(aboard&&v&&now-stamp<=60000){
  const stop=data.stops[next.to],near=Math.hypot((v.lon-stop.lon)*70000,(v.lat-stop.lat)*111200)<=500;
  colour=near?'#874500':'#14603c';bg=near?'#fff0c2':'#dcf6e7';label=near?'Your stop is close · get ready':'On the way to '+stop.name;
 }else if(v&&now-stamp<=60000){
  const trip=tripKey(next),bus=busKey(v);
  if(watched?.trip!==trip||watched.bus!==bus||stamp>watched.last)
   watched={trip,bus,last:stamp,before:stamp,firstAfter:null};
  const stop=data.stops[next.from];
  const gap=Math.hypot((v.lon-stop.lon)*70000,(v.lat-stop.lat)*111200);
  if(gap<=500){
   colour='#874500';bg='#fff0c2';label=gap<=40?'Bus very close to your stop':'Bus nearby · within 500 m';
  }else{
   colour='#14603c';bg='#dcf6e7';label=motion?.label==='Stationary'?'Bus stationary on route':'Bus on the way';
  }
 }else if(passed){
  colour='#a21c28';bg='#ffe3e5';label=notice.time+' bus appears to have passed';
 }else if(v)label='Last known position · awaiting GPS';
 else if(liveState==='Live feed unavailable'||liveState==='Not connected')label=liveState;
 else if(next){
  const today=londonParts(now);
  const later=next.serviceDate!==today.date||next.trip.times[0][1]>today.seconds;
  label=(later?'Next scheduled bus · ':'No live fix for ')+hhmm(next.departure)+(next.serviceDate!==today.date?' · '+dayLabel(next.serviceDate):'');
 }else label='No scheduled bus in this view';
 signal.hidden=!v&&!passed&&label.startsWith('Next scheduled');
 const detail=passed&&v&&now-stamp<=60000?notice.time+' bus appears to have passed.':'';
 const message=label+'|'+detail;
 if(signal.message===message)return;
 signal.message=message;
 signal.style.background=bg;signal.style.color=colour;
 const lamp=el('span','');
 lamp.style.cssText='display:inline-block;background:currentColor;width:12px;height:12px;border-radius:50%;margin-right:9px;vertical-align:-1px';
 signal.replaceChildren(lamp,label);
 if(detail){
  const previous=el('div','',detail);
  previous.style.cssText='margin-top:7px;border-radius:7px;padding:6px;color:#a21c28;background:#ffe3e5;font-size:14px';
  signal.append(previous);
 }
}
// BODS and GTFS use different journey identifiers. Resolve the scheduled
// origin against every active Route 5 trip, not just the selected stop pair.
let feedSummary='';
const normaliseTerminus=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
function matchReport(rows,v){
 const origin=Date.parse(v.originAimedDepartureTime);
 if(!Number.isFinite(origin))return;
 const start=londonParts(new Date(origin)),dest=normaliseTerminus(v.destination);
 const trips=data.trips.filter(t=>active(data,t.service,start.date)&&
  Math.abs(t.times[0][1]-start.seconds)<=60);
 const exact=trips.filter(t=>v.journey===t.id||t.journey&&(v.journeyCode===t.journey||v.journey===t.journey));
 const possible=exact.length?exact:trips.filter(t=>dest&&t.times[0][1]===start.seconds&&normaliseTerminus(t.headsign)===dest);
 if(possible.length!==1)return;
 const trip=possible[0];
 if(dest&&normaliseTerminus(trip.headsign)!==dest&&trips.some(t=>normaliseTerminus(t.headsign)===dest))return;
 return rows.find(r=>r.serviceDate===start.date&&r.id===trip.id);
}
function journeyReports(rows,now){
 const result=new Map(),latest=new Map();
 for(const v of vehicles){
  const key=busKey(v),stamp=Date.parse(v.recordedAt);
  if(!key||!Number.isFinite(stamp)||now-stamp>=120000||stamp-now>30000)continue;
  if(!latest.has(key)||stamp>Date.parse(latest.get(key).recordedAt))latest.set(key,v);
 }
 feedSummary=latest.size?'No confirmed bus approaching this stop':'No recent Route 5 GPS reports';
 matched=new Map();
 let lastPassed=-1;
 for(const v of latest.values()){
  const row=matchReport(rows,v);
  if(!row)continue;
  matched.set(row,matched.has(row)?null:v);
  const position=positionOnTrip(data,row,v,(Date.parse(v.originAimedDepartureTime)-now)/1000);
  if(position==='after'&&row.departure>lastPassed){
   lastPassed=row.departure;
   feedSummary=hhmm(row.departure)+' service already beyond your stop';
  }
  observePass(row,v,position,now);
  if(position!=='before')continue;
  const call=v.calls?.find(c=>c.stop===row.from&&c.expected);
  if(call&&!(Date.parse(call.expected)>=+now))continue;
  // Two distinct vehicles claiming one departure is not a reliable match.
  result.set(row,result.has(row)?null:v);
 }
 return result;
}
function update(){
 if(!data||!settings.home||!settings.destinations?.length)return;
 const [from,to]=pair();text('from',from);text('to',to);
 btn('outBtn',!reverse);btn('backBtn',reverse);btn('nowBtn',!planning);btn('planBtn',planning);show('planFields',planning);
 $('destTabs').replaceChildren(...settings.destinations.map((d,i)=>{const b=el('button',i===destIdx?'active':'',d);b.setAttribute('aria-pressed',String(i===destIdx));b.onclick=()=>{destIdx=i;settings.lastDest=i;save();update()};return b}));
 const n=new Date(),now=londonParts(n),day=planning?date:now.date,after=planning?planTime():now.seconds;
 const compact=day.replaceAll('-',''),valid=compact>=data.validFrom&&compact<=data.validUntil;
 let rows=valid?groupDepartures(data,from,to,day,planning?after:0,false):[];
 const view=JSON.stringify([from,to,day,planning]);
 if(view!==viewId){viewId=view;watched=null;notice=null;motion=null}
 if(watched&&n-watched.before>240000)watched=null;
 const reports=planning?new Map():journeyReports(rows,n);
 const today=rows;
 rows=rows.map(r=>{
  const vehicle=reports.get(r);
  return {...r,boardDate:day,vehicle,pred:vehicle?livePrediction(r,[{...vehicle,journey:r.id}],n):null};
 }).filter(r=>notice?.trip!==tripKey(r)&&(r.vehicle||r.departure>=after)).sort((a,b)=>(a.pred?.time??a.departure)-(b.pred?.time??b.departure));
 // Follow a bus we can see, even if an earlier one has no GPS. Say so below.
 let next=(!planning&&rows.find(r=>r.vehicle))||rows[0],futureDay=day;
 let unseen=next?.vehicle&&rows[0]!==next?rows[0]:null;
 const ride=!planning&&aboard?today.find(r=>tripKey(r)===aboard.trip):null;
 if(aboard&&!planning&&(!ride||now.seconds>ride.arrival+2700||aboard.done&&n-aboard.done>120000))setAboard(null);
 else if(ride){next={...ride,boardDate:day,vehicle:matched.get(ride)||null,pred:null};unseen=null;watched=null;notice=null}
 const riding=!planning&&!!aboard;
 offered=planning||riding?null:rideOffer(n);
 show('rideBtn',riding||!!offered);
 text('rideBtn',riding?'Stop following this bus':offered?'On the '+hhmm(offered.departure)+'? Follow it to '+data.stops[offered.to].name:'');
 if(!next&&!planning&&valid){for(let i=1;i<=14;i++){let d=shiftDate(day,i);if(d.replaceAll('-','')>data.validUntil)break;let options=groupDepartures(data,from,to,d,0);if(options.length){futureDay=d;next={...options[0],boardDate:d};rows=options.map(r=>({...r,boardDate:d}));break}}}
 const live=!!next?.pred;
 const hero=$('countdown').closest('.hero');
 show('tracker',!planning);
 hero.hidden=!planning&&!!next;
 const tracked=planning?null:next?.vehicle;
 motion=trackMotion(motion,tracked?tripKey(next)+'/'+busKey(tracked):'',tracked,+n);
 if(!planning)renderSignal(next,n);
 const track=planning?null:readTrack(next,n,riding?endIndex(next):undefined);
 if(riding&&track&&track.metres<40&&!aboard.done)setAboard({...aboard,done:+n});
 hero.querySelector('.eyebrow').textContent=live?'ESTIMATE AT YOUR STOP':'TIMETABLE ONLY';
 $('countdown').style.fontSize=live?'':'32px';
 $('countdown').style.letterSpacing=live?'':'normal';
 text('statusTag',live?'LIVE ESTIMATE':planning?'TIMETABLE':valid?'SCHEDULED':'DATA UNAVAILABLE');
 if(next){
  const eta=next.pred?.time??next.departure;
  const countdown=live&&!planning&&futureDay===day?Math.max(0,Math.ceil((next.pred.expected-Number(n))/60000)):null;
  text('countdown',countdown===null?hhmm(eta):countdown===0?'Estimated now':countdown+' min');
  text('arrivalLabel',(futureDay!==day?dayLabel(futureDay)+' · ':'')+(live?'Estimated at '+hhmm(eta):planning?(next.roughDeparture?'Estimated departure · the timetable gives no exact time here':'Scheduled departure'):track?.late?'Scheduled · GPS suggests around '+hhmm(track.late.arrival):next.vehicle?'Scheduled time · live arrival unknown':'Scheduled time · arrival unconfirmed'));
  text('departureMeta',heading(next)?'Board on the '+heading(next)+' side':'');
  text('destinationMeta',next.headsign);
 }else{
  const ran=valid&&groupDepartures(data,from,to,day,0,true).length;
  text('countdown',valid?'No buses':'No timetable');text('arrivalLabel',!valid?'Date is outside the available timetable':ran?'No later buses for this journey on '+dayLabel(day):routeRuns(day)?'This journey has no buses on '+dayLabel(day):'Route 5 does not run on '+dayLabel(day));text('departureMeta','');text('destinationMeta','');
 }
 const current=full&&valid?groupDepartures(data,from,to,day,0,true).map(r=>({...r,boardDate:day})):rows.filter(r=>!next||tripKey(r)!==tripKey(next)).slice(0,4);
 text('followingHeading',full?'Full timetable':futureDay!==day?'Following departures · '+dayLabel(futureDay):'Following buses');
 text('allBtn',full?'Show next buses':'Full timetable');
 $('departures').replaceChildren(...(current.length?current.map(r=>rowNode(r,r.pred,false)):[el('p','small','No further departures in this view.')]));
 if(!planning)renderTracker(next||today[0],track,n,unseen,futureDay!==day?(groupDepartures(data,from,to,day,0,true).length?'No more buses today':'No buses today'):'');

 renderNotice(from,to,day,valid,futureDay);
 const side=next||today[0]?heading(next||today[0]):'';
 text('pickWhen',riding?'On the '+hhmm(next.departure)+' bus':[planning?dayLabel(date)+' from '+time:'',side?(planning?side:'Board on the '+side+' side'):''].filter(Boolean).join(' · '));
 renderSaved();
}
const busKey=v=>String(v.vehicleId||v.journey||v.journeyCode||'');

function pathFor(trip){
 if(!paths.has(trip.id))paths.set(trip.id,buildPath(data,road,trip));
 return paths.get(trip.id);
}
// Which way the bus is facing at the boarding stop, where the road is known.
function heading(row){
 const path=pathFor(row.trip),s=path.stopS[boardIndex(row)];
 return looseBetween(path,s+1,s+60)?'':['northbound','eastbound','southbound','westbound'][Math.round(bearingAt(path,s+20,40)/90)%4];
}
const routeRuns=d=>data.trips.some(t=>active(data,t.service,d));
// Warn the day before a day with no buses, when it can still change plans.
function renderNotice(from,to,day,valid,futureDay){
 const next=shiftDate(day,1),inside=d=>d.replaceAll('-','')<=data.validUntil,none=d=>!groupDepartures(data,from,to,d,0,true).length;
 const show1=!planning&&valid&&futureDay===day&&inside(next)&&none(next);
 show('serviceNotice',show1);if(!show1)return;
 let back='';for(let i=2;i<=10;i++){const d=shiftDate(day,i);if(!inside(d))break;if(!none(d)){back=d;break}}
 text('serviceNotice','No buses tomorrow, '+dayLabel(next)+'.'+(back?' They run again on '+dayLabel(back)+'.':''));
}
const boardIndex=row=>Math.max(0,row.trip.times.findIndex(([id])=>id===row.from));
// Place the newest real report on this trip's road.
function readTrack(row,now,target=row&&boardIndex(row)){
 const v=row?.vehicle;if(!v)return null;
 const path=pathFor(row.trip),board=target,at=londonParts(new Date(v.recordedAt));
 const seconds=at.seconds+(at.date===row.serviceDate?0:86400);
 const hit=project(path,v.lat,v.lon,{max:path.stopS[board],expected:scheduledDistance(path,row.trip,seconds)});
 if(!hit)return null;
 return {path,board,...hit,...stopsAway(path,hit.s,board),bus:busKey(v),lat:v.lat,lon:v.lon,time:Date.parse(v.recordedAt),
  late:row.pred?null:lateness(path,row.trip,hit.s,hit.off,seconds,board)};
}
const distanceLabel=(m,loose)=>(loose?'About ':'')+(m<1000?Math.round(m/10)*10+' m':(m/1000).toFixed(1)+' km')+' by road';
function renderTracker(row,track,now,unseen,ended){
 drawMap(row,track);
 show('trackSheet',!!row);
 if(!row){show('routeMap',true);show('trackMap',false);return}
 const riding=!!aboard,path=pathFor(row.trip),board=riding?endIndex(row):boardIndex(row),stops=row.trip.times.map(([id])=>data.stops[id]);
 const end=endIndex(row),rough=riding?row.roughArrival:row.roughDeparture;
 const due=(row.boardDate&&row.boardDate!==londonParts(now).date?dayLabel(row.boardDate)+' ':'')+hhmm(riding?row.arrival:row.departure);
 const dueWord=rough?'Estimated ':riding?'Due ':'Timetabled ';
 show('trackNotice',!!unseen);
 if(unseen)text('trackNotice','Showing the '+hhmm(row.departure)+'. The '+hhmm(unseen.departure)+' is due first but has no GPS yet.');
 if(track){
  text('trackAway',board===0||track.metres<40?(riding?'You have arrived':'At your stop'):track.count===1?(riding?'Get off next':'Your stop is next'):track.count+(riding?' stops to go':' stops away'));
  text('trackDue',dueWord+due);
  text('trackLate',row.pred?'Expected '+hhmm(row.pred.time):track.late?track.late.label:'');
  text('trackEta',track.late&&Math.abs(track.late.minutes)>=2?'Likely around '+hhmm(track.late.arrival):'');
  text('trackAge','GPS '+Math.max(0,Math.floor((now-track.time)/1000))+' seconds old');
  text('trackDistance',board===0?'':distanceLabel(track.metres,looseBetween(path,track.s,path.stopS[board])));
 }else{
  text('trackAway',riding?'Waiting for GPS':ended||'No live bus yet');text('trackDue',(ended&&!riding?'Next ':dueWord)+due);text('trackLate','');text('trackEta','');
  text('trackAge',ended?'':liveState==='No current reports'?feedSummary:liveState);text('trackDistance','');
 }
 $('trackAge').classList.toggle('on',!!track&&now-track.time<=60000);
 tracker??=createTracker({onMapFailed:()=>show('routeMap',true)});
 show('trackMap',!tracker.failed);show('routeMap',tracker.failed);
 const mode=document.documentElement.dataset.theme;
 tracker.render({key:tripKey(row)+(riding?'/aboard':''),aboard:riding,path,board,end,names:stops.map(s=>s.name),stops:stops.map(s=>[s.lon,s.lat]),
  times:row.trip.times.map(t=>(t[5]?'~':'')+hhmm(t[1])),dark:mode?mode==='dark':matchMedia('(prefers-color-scheme: dark)').matches,fix:track});
}
// Backup diagram for when the satnav map cannot load.
function drawMap(row,track){
 const svg=$('routeMap');svg.replaceChildren();
 if(!row)return;
 const ns='http://www.w3.org/2000/svg',make=(tag,attrs)=>{const o=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))o.setAttribute(k,String(v));svg.append(o);return o};
 const path=pathFor(row.trip),end=endIndex(row),board=aboard?end:boardIndex(row);
 const here=track?track.s:path.stopS[board],stop=path.stopS[board];
 const before=slice(path,here,stop),after=slice(path,stop,path.stopS[end]),shown=track?[[track.lat,track.lon],...before,pointAt(path,stop)]:after;
 const lats=shown.map(p=>p[0]),lons=shown.map(p=>p[1]),mid=a=>(Math.min(...a)+Math.max(...a))/2,span=a=>Math.max(...a)-Math.min(...a);
 const k=Math.min(250/(span(lons)*70000||1),330/(span(lats)*111200||1),.6),cy=mid(lats),cx=mid(lons);
 const xy=([lat,lon])=>[175+(lon-cx)*70000*k,215-(lat-cy)*111200*k];
 for(const [points,colour] of [[after,'#8db7f5'],[before,'#1763e6']])if(points.length>1)make('polyline',{points:points.map(p=>xy(p).join(',')).join(' '),stroke:colour,'stroke-width':6,'stroke-linejoin':'round','stroke-linecap':'round',fill:'none'});
 const [sx,sy]=xy(pointAt(path,stop));
 make('circle',{cx:sx,cy:sy,r:10,fill:'#f1a62b',stroke:'#7a4a05','stroke-width':3});
 make('text',{x:sx>200?sx-16:sx+16,y:sy+5,'text-anchor':sx>200?'end':'start',fill:'currentColor','font-size':14,'font-weight':700}).textContent=aboard?'Get off':'Your stop';
 if(track){const [x,y]=xy([track.lat,track.lon]);make('rect',{x:x-15,y:y-15,width:30,height:30,rx:9,fill:'#174b3e',stroke:'#fff','stroke-width':2});make('text',{x,y:y+6,'text-anchor':'middle',fill:'#fff','font-size':17,'font-weight':800}).textContent='5'}
}
let finders=null,index=null;
function fillSetup(){
 index??=stopIndex(data,stopGroups(data));
 finders??=Object.fromEntries(['home','dest1','dest2'].map(id=>[id,stopFinder($(id+'Input'),$(id+'List'),$(id+'Hint'),()=>index)]));
 finders.home.value=settings.home||'';finders.dest1.value=settings.destinations?.[0]||'';finders.dest2.value=settings.destinations?.[1]||'';
 text('setupError','');show('setup',true);show('app',false);
}
$('setupForm').onsubmit=e=>{
 e.preventDefault();
 const home=finders.home.value,d1=finders.dest1.value,d2=finders.dest2.value;
 const problem=!home?'Choose your usual boarding stop from the list.':!d1?'Choose your first destination from the list.':finders.dest2.unfinished?'Choose destination two from the list, or clear it.':home===d1||home===d2||d1===d2?'Choose a different stop for each box.':'';
 text('setupError',problem);if(problem)return;
 settings.home=home;settings.destinations=[d1,...(d2?[d2]:[])];destIdx=0;settings.lastDest=0;save();show('setup',false);show('app',true);update();scrollTo(0,0);
};
function picker(open){show('pickBody',open);$('pickToggle').setAttribute('aria-expanded',String(open));text('pickWord',open?'Done':'Change')}
$('pickToggle').onclick=()=>picker($('pickBody').hidden);
function renderSaved(){const saveRows=settings.saved||[];show('savedSection',saveRows.length>0);$('saved').replaceChildren(...saveRows.map((s,i)=>{const r=el('div','savedRow'),body=el('div'),open=el('button','',s.time),del=el('button','','Remove');body.append(open,el('small','small',s.from+' → '+s.to+' · '+dayLabel(s.date)));open.onclick=()=>{const idx=settings.destinations.indexOf(s.from===settings.home?s.to:s.from);if(idx<0){alert('This saved journey no longer matches your favourite stops.');return}destIdx=idx;reverse=s.to===settings.home;planning=true;picker(true);date=s.date;time=s.time;$('dateInput').value=date;$('timeInput').value=time;update()};del.onclick=()=>{settings.saved.splice(i,1);save();renderSaved()};r.append(body,del);return r}))}
$('saveBtn').onclick=()=>{const [from,to]=pair();if(!date||!time)return;const s={from,to,date,time};settings.saved??=[];if(!settings.saved.some(a=>JSON.stringify(a)===JSON.stringify(s)))settings.saved.push(s);save();renderSaved()};
function direction(b){reverse=b;full=false;update()}
$('outBtn').onclick=()=>direction(false);$('backBtn').onclick=()=>direction(true);$('swapBtn').onclick=()=>direction(!reverse);
$('nowBtn').onclick=()=>{planning=false;full=false;update()};$('planBtn').onclick=()=>{planning=true;full=false;update()};
$('dateInput').onchange=e=>{date=e.target.value||londonParts().date;update()};$('timeInput').onchange=e=>{time=e.target.value||'00:00';update()};$('dateInput').value=date;$('timeInput').value=time;
$('rideBtn').onclick=()=>{setAboard(aboard?null:offered?{trip:tripKey(offered)}:null);motion=null;update();$('tracker').scrollIntoView({block:'start',behavior:'smooth'})};
$('allBtn').onclick=()=>{full=!full;update()};$('refreshBtn').onclick=()=>{loadLive();update()};
$('settingsBtn').onclick=()=>{$('themeSelect').value=settings.theme||'system';$('backendInput').value=settings.backend||'';$('settings').showModal()};
$('themeSelect').onchange=e=>{settings.theme=e.target.value;save();theme();update()};$('editJourneys').onclick=()=>{$('settings').close();fillSetup()};
$('backendSave').onclick=()=>{try{const u=new URL($('backendInput').value);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error();settings.backend=u.origin+u.pathname.replace(/\/$/,'');save();$('settings').close();loadLive()}catch{alert('Enter a secure HTTPS backend URL without any key or parameters.')}};
$('backendClear').onclick=()=>{++epoch;settings.backend='';save();$('backendInput').value='';vehicles=[];liveState='Not connected';update()};
async function loadLive(){if(!settings.backend){vehicles=[];liveState='Not connected';update();return}if(document.hidden||!data)return;const request=++epoch;try{
 const r=await fetch(settings.backend+'/vehicles',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const j=await r.json();if(request!==epoch)return;if(!Array.isArray(j.vehicles))throw Error();vehicles=mergeReports(vehicles,j.vehicles.filter(v=>v&&typeof v==='object'),Date.now());liveState='No current reports';}catch{if(request!==epoch)return;vehicles=mergeReports(vehicles,[],Date.now());liveState='Live feed unavailable'}update()}
async function start(){try{const r=await fetch('data.json',{cache:'no-cache'});if(!r.ok)throw Error();data=separateNamesakes(await r.json());try{const q=await fetch('road.json',{cache:'no-cache'});if(q.ok)road=await q.json()}catch{}
estimateTimes(data,road);
text('feedInfo','Timetable version '+data.feedVersion.slice(0,8)+' · valid to '+data.validUntil.replace(/(\d{4})(\d{2})(\d{2})/,'$3/$2/$1'));const groups=stopGroups(data);
 if(!settings.home||!groups[settings.home]||!settings.destinations?.length||settings.destinations.some(d=>!groups[d]))fillSetup();else{destIdx=Math.min(settings.lastDest||0,settings.destinations.length-1);show('app',true);update()}
 await loadLive();setInterval(()=>{if(!document.hidden)update()},15000);setInterval(loadLive,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){loadLive();update()}});
 }catch{show('error',true);text('error','The timetable could not be loaded. Check your connection and refresh.')}}start();
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
