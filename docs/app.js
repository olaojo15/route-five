import {trackMotion} from './motion.js?v=43';
import {active,londonParts,shiftDate,hhmm,stopGroups,groupDepartures,livePrediction} from './engine.js';
const $=id=>document.getElementById(id), show=(id,b)=>$(id).toggleAttribute('hidden',!b), text=(id,s)=>$(id).textContent=s;
const btn=(id,b)=>{$(id).classList.toggle('active',b);$(id).setAttribute('aria-pressed',String(b))};
const el=(tag,cls,s)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(s!=null)e.textContent=s;return e};
function read(){try{return JSON.parse(localStorage.getItem('route-five-settings-v1'))||{}}catch{return {}}}
const defaultFeed='https://route-five.olaojo15.workers.dev';
let settings={backend:defaultFeed,...read()},data,vehicles=[],liveState='not connected',destIdx=0,reverse=false,planning=false,full=false,epoch=0,streetMap=null,journeyLayer=null,streetMarkers=new Map(),mapFailed=false;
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
 meta.append(el('strong','',row.headsign),el('small','',indicateDate?dayLabel(row.boardDate):data.stops[row.from].code+' · '+hhmm(row.arrival)+' at destination'));
 times.append(el('strong','',hhmm(prediction?.time??row.departure)),el('small','',prediction?'Live estimate':'Scheduled'));
 block.append(badge,meta,times);return block;
}
// A position alone cannot identify a service. Require a dated trip match first.
// Compare distances to the incoming and outgoing legs in local metres.
// Stop-to-stop lines are approximate, so discard ambiguous and off-route fixes.
function positionOnTrip(row,v){
 const stops=row.trip.times.map(([id])=>data.stops[id]);
 const board=row.trip.times.findIndex(([id])=>id===row.from);
 if(board<0||!Number.isFinite(v.lat)||!Number.isFinite(v.lon))return false;
 const points=stops.map(s=>[(s.lon-v.lon)*70000,(s.lat-v.lat)*111200]);
 let before=Infinity,after=Infinity;
 for(let i=1;i<points.length;i++){
  const [x,y]=points[i-1],dx=points[i][0]-x,dy=points[i][1]-y;
  const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy||1)));
  const distance=Math.hypot(x+t*dx,y+t*dy);
  if(i<=board)before=Math.min(before,distance);
  else after=Math.min(after,distance);
 }
 const gap=Math.hypot(...points[board]);
 if((gap<=25&&after>=gap-2)||(before<500&&before+10<after))return 'before';
 if(gap>90&&after<250&&after+60<before)return 'after';
 return 'uncertain';
}
// Keep evidence only for the journey currently being watched, in memory.
let motion=null;
let watched=null,notice=null,signal=null,viewId='';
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
function renderSignal(panel,next,now){
 if(!signal){
  signal=el('div','');
  signal.setAttribute('role','status');
  signal.style.cssText='margin:12px 0 8px;padding:13px;border-radius:13px;font-size:17px;font-weight:700;line-height:1.35';
  panel.querySelector('.sectionHead').after(signal);
 }
 const v=next?.vehicle,stamp=v&&Date.parse(v.recordedAt);
 const passed=notice&&now-notice.stamp<300000;
 let colour='#57616c',bg='#edf0f3',label='Waiting for live location';
 if(v&&now-stamp<=60000){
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
 const detail=passed&&v&&now-stamp<=60000?notice.time+' bus appears to have passed.':'';
 const message=label+'|'+detail;
 if(signal.message===message)return;
 signal.message=message;
 signal.style.background=bg;signal.style.color=colour;
 const lamp=el('span','');
 lamp.style.cssText='display:inline-block;background:currentColor;width:15px;height:15px;border-radius:50%;margin-right:9px;vertical-align:-1px';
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
 let lastPassed=-1;
 for(const v of latest.values()){
  const row=matchReport(rows,v);
  if(!row)continue;
  const position=positionOnTrip(row,v);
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
 let next=rows[0],futureDay=day;
 if(!next&&!planning&&valid){for(let i=1;i<=14;i++){let d=shiftDate(day,i);if(d.replaceAll('-','')>data.validUntil)break;let options=groupDepartures(data,from,to,d,0);if(options.length){futureDay=d;next={...options[0],boardDate:d};rows=options.map(r=>({...r,boardDate:d}));break}}}
 const live=!!next?.pred;
 const panel=$('streetMap').closest('.mapPanel'),hero=$('countdown').closest('.hero');
 panel.hidden=planning;
 const tracked=planning?null:next?.vehicle;
 motion=trackMotion(motion,tracked?tripKey(next)+'/'+busKey(tracked):'',tracked,+n);
 if(!planning)renderSignal(panel,next,n);
 if(panel.nextElementSibling!==hero)hero.before(panel);
 panel.querySelector('h2').textContent='Where is the bus?';
 hero.querySelector('.eyebrow').textContent=live?'ESTIMATE AT YOUR STOP':'TIMETABLE ONLY';
 $('countdown').style.fontSize=live?'':'32px';
 $('countdown').style.letterSpacing=live?'':'normal';
 text('statusTag',live?'LIVE ESTIMATE':planning?'TIMETABLE':valid?'SCHEDULED':'DATA UNAVAILABLE');
 if(next){
  const eta=next.pred?.time??next.departure;
  const countdown=live&&!planning&&futureDay===day?Math.max(0,Math.ceil((next.pred.expected-Number(n))/60000)):null;
  text('countdown',countdown===null?hhmm(eta):countdown===0?'Estimated now':countdown+' min');
  text('arrivalLabel',(futureDay!==day?dayLabel(futureDay)+' · ':'')+(live?'Estimated at '+hhmm(eta):planning?'Scheduled departure':next.vehicle?'Scheduled time · live arrival unknown':'Scheduled time · arrival unconfirmed'));
  text('departureMeta','Stop code: '+data.stops[next.from].code);
  text('destinationMeta',next.headsign);
 }else{
  text('countdown','No scheduled time');text('arrivalLabel',valid?'No departures in the selected timetable window':'Date is outside the available timetable');text('departureMeta','');text('destinationMeta','');
 }
 const current=full&&valid?groupDepartures(data,from,to,day,0,true).map(r=>({...r,boardDate:day})):rows.slice(1,5);
 text('followingHeading',full?'Full timetable':futureDay!==day?'Following departures · '+dayLabel(futureDay):'Following buses');
 text('allBtn',full?'Show next buses':'Full timetable');
 $('departures').replaceChildren(...(current.length?current.map(r=>rowNode(r,r.pred,false)):[el('p','small','No further departures in this view.')]));
 if(!planning)drawMap(from,to,next||today[0]);
 renderSaved();
}
const busKey=v=>String(v.vehicleId||v.journey||v.journeyCode||'');
let selected='',mode='follow',journeyView='',localZoom=16,controls,follow,overview,info,journeyBounds;
function refreshControls(){
 follow.textContent=mode==='follow'&&streetMarkers.has(selected)?'Following bus':'Follow bus';
 follow.disabled=!streetMarkers.has(selected);
 for(const [button,on] of [[follow,mode==='follow'&&!follow.disabled],[overview,mode==='route']]){
  button.classList.toggle('active',on);
  button.setAttribute('aria-pressed',String(on));
 }
}
function centreBus(){
 const marker=streetMarkers.get(selected);
 if(!marker)return;
 mode='follow';
 streetMap.setView(marker.getLatLng(),localZoom,{animate:false});
 refreshControls();
}
function setupView(bounds){
 controls=el('div','');
 const bar=el('div','seg');
 follow=el('button','','Follow bus');
 overview=el('button','','Show journey');
 info=el('p','small');
 info.style.cssText='font-size:14px;line-height:1.45;margin:8px 0';
 bar.append(follow,overview);
 controls.append(info,bar);
 $('streetMap').before(controls);
 follow.onclick=centreBus;
 overview.onclick=()=>{
  mode='route';
  streetMap.fitBounds(journeyBounds?.isValid()?journeyBounds:bounds,{padding:[35,35],maxZoom:16,animate:false});
  refreshControls();
 };
 streetMap.on('dragstart',()=>{mode='browse';refreshControls()});
 streetMap.on('zoomend',()=>{
  if(mode==='follow'&&streetMarkers.has(selected))localZoom=Math.max(15,streetMap.getZoom());
 });
}
function moveBus(marker,pos,tracking){
 const start=marker.getLatLng(),distance=start.distanceTo(pos);
 if(distance===0){if(tracking)streetMap.panTo(pos,{animate:false});return}
 cancelAnimationFrame(marker.frame);
 const smooth=distance<650&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
 const duration=Math.min(2400,500+distance*6);
 if(tracking)streetMap.panTo(pos,{animate:smooth,duration:duration/1000,easeLinearity:0.5});
 if(!smooth){marker.setLatLng(pos);return}
 const began=performance.now();
 function step(now){
  const t=Math.min(1,Math.max(0,(now-began)/duration));
  const p=1-(1-t)**2;
  marker.setLatLng(t===1?pos:[start.lat+(pos[0]-start.lat)*p,start.lng+(pos[1]-start.lng)*p]);
  if(t<1)marker.frame=requestAnimationFrame(step);
 }
 marker.frame=requestAnimationFrame(step);
}
function drawMap(from,to,next){
 const svg=$('routeMap');svg.replaceChildren();
 const ns='http://www.w3.org/2000/svg',make=(tag,attrs)=>{const o=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))o.setAttribute(k,String(v));return o};
 const all=Object.values(data.stops),latmin=Math.min(...all.map(s=>s.lat)),latmax=Math.max(...all.map(s=>s.lat)),lonmin=Math.min(...all.map(s=>s.lon)),lonmax=Math.max(...all.map(s=>s.lon));
 const xy=s=>[30+(s.lon-lonmin)/(lonmax-lonmin)*290,30+(latmax-s.lat)/(latmax-latmin)*370];
 const trip=next?.trip||data.trips.find(t=>{
  const i=t.times.findIndex(([id])=>data.stops[id].name===from);
  return i>=0&&t.times.slice(i+1).some(([id])=>data.stops[id].name===to);
 });
 const start=trip?.times.findIndex(([id])=>next?id===next.from:data.stops[id].name===from);
 const end=trip?.times.findIndex(([id],i)=>i>start&&(next?id===next.to:data.stops[id].name===to));
 const leg=trip&&start>=0&&end>start?trip.times.slice(start,end+1):[];
 const representative=leg.length?[{times:leg}]:[];
 for(const t of representative){const pts=t.times.map(r=>xy(data.stops[r[0]]).join(',')).join(' ');svg.append(make('polyline',{points:pts,stroke:'#759c8c','stroke-width':3,'stroke-linejoin':'round',fill:'none',opacity:.75}))}
 const add=(id,fill,label)=>{const s=data.stops[id];if(!s)return;const [x,y]=xy(s);svg.append(make('circle',{cx:x,cy:y,r:7,fill,stroke:'#fff','stroke-width':2}));const t=make('text',{x:x>190?x-11:x+11,y:y+4,'text-anchor':x>190?'end':'start',fill:'currentColor','font-size':12,'font-weight':700});t.textContent=label;svg.append(t)};
 if(leg.length)add(leg[0][0],'#d49b45','From');
 if(leg.length)add(leg.at(-1)[0],'#1d745a','To');
 const fresh=next?.vehicle?[next.vehicle]:[];
 for(const p of motion?.points.slice(0,-1)||[]){
  const [cx,cy]=xy(p);svg.append(make('circle',{cx,cy,r:4,fill:'#2554be',stroke:'#fff'}));
 }
 for(const v of fresh){const [x,y]=xy(v);svg.append(make('rect',{x:x-13,y:y-12,width:26,height:25,rx:7,fill:'#215d4d',stroke:'#fff','stroke-width':2}));const t=make('text',{x,y:y+5,'text-anchor':'middle',fill:'#fff','font-size':15,'font-weight':800});t.textContent='5';svg.append(t)}
 drawStreet(from,to,representative,fresh,next);
 text('mapStatus',motion?motion.label:liveState==='No current reports'?'No live match':liveState);
 $('vehicleList').replaceChildren(...(!fresh.length?[el('p','small','Waiting for your bus’s live location')]:[]),...fresh.map(v=>el('div','vehicle',(v.destination||'Route 5')+' · reported '+Math.max(0,Math.floor((Date.now()-Date.parse(v.recordedAt))/1000))+'s ago')));
}

function drawStreet(from,to,representative,fresh,next){
 show('vehicleList',true);
 if(!window.L||mapFailed)return;
 try{
  if(!streetMap){
   show('streetMap',true);show('routeMap',false);
   streetMap=L.map('streetMap',{scrollWheelZoom:false,minZoom:9,maxZoom:19});
   const bounds=L.latLngBounds(Object.values(data.stops).map(s=>[s.lat,s.lon]));
   streetMap.setMaxBounds(bounds.pad(.45));
   setupView(bounds);
   $('streetMap').closest('.mapPanel').querySelector('svg#routeMap + p').textContent='Blue dots show previous GPS reports. The dashed route and movement between reports are approximate. Checks every 30 seconds.';
   const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
   let tileErrors=0;
   tiles.on('tileload',()=>{tileErrors=0});
   tiles.on('tileerror',()=>{if(!streetMap||++tileErrors<5)return;controls.hidden=true;show("vehicleList",true);mapFailed=true;show('streetMap',false);show('routeMap',true);for(const m of streetMarkers.values())cancelAnimationFrame(m.frame);streetMap.remove();streetMap=null;streetMarkers.clear()});tiles.addTo(streetMap);
   journeyLayer=L.layerGroup().addTo(streetMap);
  }
  if(!streetMap)return;
  streetMap.invalidateSize({animate:false});
  journeyLayer.clearLayers();
  const leg=representative[0]?.times||[];
  const point=id=>[data.stops[id].lat,data.stops[id].lon];
  const path=leg.map(([id])=>point(id));
  const home=path[0]||point(stopGroups(data)[from][0]);
  if(path.length){
   L.polyline(path,{color:'#357c67',weight:4,dashArray:'6 5',opacity:.8}).addTo(journeyLayer);
   for(const [id,label,colour] of [[leg[0][0],'Board here','#ce943b'],[leg.at(-1)[0],'Get off','#186f55']]){
    const s=data.stops[id],hint=el('span','',label+' · '+s.name+' ('+s.code+')');
    L.circleMarker(point(id),{radius:8,color:'#fff',weight:2,fill:true,fillColor:colour,fillOpacity:1})
     .bindTooltip(hint,{permanent:label==='Board here',direction:'bottom',offset:[0,10]}).addTo(journeyLayer);
   }
  }
  // Draw earlier reports only. The bus icon marks the newest fix.
  const history=motion?.points.slice(0,-1)||[];
  history.forEach((p,i)=>{
   const strength=(i+1)/history.length;
   L.circleMarker([p.lat,p.lon],{radius:3+2*strength,weight:1.5,color:'#fff',
    fill:true,fillColor:'#2554be',fillOpacity:0.3+0.7*strength,interactive:false})
    .addTo(journeyLayer);
  });
  const buses=new Map(fresh.map(v=>[busKey(v),v]));
  journeyBounds=L.latLngBounds([...path,...history.map(p=>[p.lat,p.lon]),...fresh.map(v=>[v.lat,v.lon])]);
  const view=JSON.stringify([from,to,leg[0]?.[0],leg.at(-1)?.[0],motion?.key]);
  const key=fresh.length?busKey(fresh[0]):'';
  if(journeyView!==view||selected!==key){
   journeyView=view;selected=key;mode='follow';
   for(const m of streetMarkers.values()){cancelAnimationFrame(m.frame);m.remove()}
   streetMarkers.clear();
   streetMap.setView(key?[fresh[0].lat,fresh[0].lon]:home,localZoom,{animate:false});
  }
  for(const [k,v] of buses){
   let m=streetMarkers.get(k);
   const position=[v.lat,v.lon],tracking=mode==='follow'&&selected===k;
   if(!m){
    m=L.marker(position,{title:'Bus '+k,icon:L.divIcon({html:'<span>5</span>',className:'route-bus-icon',iconSize:[32,32],iconAnchor:[16,16]})}).addTo(streetMap);
    m.getElement().style.transition='none';
    streetMarkers.set(k,m);
    m.on('click',()=>{selected=k;centreBus();update()});
    if(tracking)centreBus();
   }else if(m.report!==v.recordedAt)moveBus(m,position,tracking);
   m.report=v.recordedAt;
   m.setZIndexOffset(k===selected?500:0);
   m.getElement().firstChild.style.boxShadow=k===selected?'0 0 0 7px #16795d40,0 2px 7px #0005':'';
   if(!m.getTooltip())m.bindTooltip(el('span','',v.destination||'Route 5'));
  }
  refreshControls();
  const current=buses.get(selected);
  if(current){
   const point=[current.lat,current.lon];
   const dist=s=>streetMap.distance(point,[s.lat,s.lon]);
   const nearest=next.trip.times.map(([id])=>data.stops[id]).reduce((a,b)=>dist(a)<=dist(b)?a:b);
   const metres=dist(data.stops[next.from]);
   const gap=metres<100?'Within 100 m':metres<1000?'About '+Math.round(metres/10)*10+' m':'About '+(metres/1000).toFixed(1)+' km';

   const title=el('strong','',(dist(nearest)<450?'Last seen near ':'Closest stop · ')+nearest.name);
   title.style.cssText='display:block;font-size:19px;color:var(--ink)';
   const detail=el('span','',gap+' from '+from+' in a straight line');
   detail.style.display='block';
   const state=el('strong','',from+' → '+to+' · scheduled '+hhmm(next.departure));
   state.style.cssText='display:block;color:var(--ink);margin-bottom:6px';
   info.replaceChildren(title,detail,state,'Bus '+selected+' · '+(current.destination||'Route 5').replaceAll('_',' ')+' · reported '+Math.max(0,Math.floor((Date.now()-Date.parse(current.recordedAt))/1000))+'s ago');
  }else info.textContent=liveState==='No current reports'?feedSummary+' · checking every 30 seconds':'Board at '+from+' → '+to;
  show('vehicleList',false);
 }catch(error){console.warn('Street map unavailable',error);if(controls)controls.hidden=true;mapFailed=true;show('streetMap',false);show('routeMap',true)}
}

function fillSetup(){
 const opts=Object.keys(stopGroups(data)).sort((a,b)=>a.localeCompare(b));for(const id of ['homeSelect','dest1Select','dest2Select']){
  const select=$(id);select.replaceChildren(new Option(id==='dest2Select'?'None — optional':'Select a stop',''),...opts.map(s=>new Option(s,s)));
 }
 $('homeSelect').value=settings.home||'';$('dest1Select').value=settings.destinations?.[0]||'';$('dest2Select').value=settings.destinations?.[1]||'';
 show('setup',true);show('app',false);
}
$('setupForm').onsubmit=e=>{e.preventDefault();const home=$('homeSelect').value,d1=$('dest1Select').value,d2=$('dest2Select').value;if(home===d1||home===d2||d1===d2){alert('Please select distinct stops.');return}settings.home=home;settings.destinations=[d1,...(d2?[d2]:[])];destIdx=0;settings.lastDest=0;save();show('setup',false);show('app',true);update()};
function renderSaved(){const saveRows=settings.saved||[];show('savedSection',saveRows.length>0);$('saved').replaceChildren(...saveRows.map((s,i)=>{const r=el('div','savedRow'),body=el('div'),open=el('button','',s.time),del=el('button','','Remove');body.append(open,el('small','small',s.from+' → '+s.to+' · '+dayLabel(s.date)));open.onclick=()=>{const idx=settings.destinations.indexOf(s.from===settings.home?s.to:s.from);if(idx<0){alert('This saved journey no longer matches your favourite stops.');return}destIdx=idx;reverse=s.to===settings.home;planning=true;date=s.date;time=s.time;$('dateInput').value=date;$('timeInput').value=time;update()};del.onclick=()=>{settings.saved.splice(i,1);save();renderSaved()};r.append(body,del);return r}))}
$('saveBtn').onclick=()=>{const [from,to]=pair();if(!date||!time)return;const s={from,to,date,time};settings.saved??=[];if(!settings.saved.some(a=>JSON.stringify(a)===JSON.stringify(s)))settings.saved.push(s);save();renderSaved()};
function direction(b){reverse=b;full=false;update()}
$('outBtn').onclick=()=>direction(false);$('backBtn').onclick=()=>direction(true);$('swapBtn').onclick=()=>direction(!reverse);
$('nowBtn').onclick=()=>{planning=false;full=false;update()};$('planBtn').onclick=()=>{planning=true;full=false;update()};
$('dateInput').onchange=e=>{date=e.target.value||londonParts().date;update()};$('timeInput').onchange=e=>{time=e.target.value||'00:00';update()};$('dateInput').value=date;$('timeInput').value=time;
$('allBtn').onclick=()=>{full=!full;update()};$('refreshBtn').onclick=()=>{loadLive();update()};
$('settingsBtn').onclick=()=>{$('themeSelect').value=settings.theme||'system';$('backendInput').value=settings.backend||'';$('settings').showModal()};
$('themeSelect').onchange=e=>{settings.theme=e.target.value;save();theme()};$('editJourneys').onclick=()=>{$('settings').close();fillSetup()};
$('backendSave').onclick=()=>{try{const u=new URL($('backendInput').value);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error();settings.backend=u.origin+u.pathname.replace(/\/$/,'');save();$('settings').close();loadLive()}catch{alert('Enter a secure HTTPS backend URL without any key or parameters.')}};
$('backendClear').onclick=()=>{++epoch;settings.backend='';save();$('backendInput').value='';vehicles=[];liveState='Not connected';update()};
async function loadLive(){if(!settings.backend){vehicles=[];liveState='Not connected';update();return}if(document.hidden||!data)return;const request=++epoch;try{
 const r=await fetch(settings.backend+'/vehicles',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error();const j=await r.json();if(request!==epoch)return;if(!Array.isArray(j.vehicles))throw Error();vehicles=j.vehicles.filter(v=>v&&typeof v==='object');liveState='No current reports';}catch{if(request!==epoch)return;vehicles=[];liveState='Live feed unavailable'}update()}
async function start(){try{const r=await fetch('data.json',{cache:'no-cache'});if(!r.ok)throw Error();data=await r.json();text('feedInfo','Timetable version '+data.feedVersion.slice(0,8)+' · valid to '+data.validUntil.replace(/(\d{4})(\d{2})(\d{2})/,'$3/$2/$1'));const groups=stopGroups(data);
 if(!settings.home||!groups[settings.home]||!settings.destinations?.length||settings.destinations.some(d=>!groups[d]))fillSetup();else{destIdx=Math.min(settings.lastDest||0,settings.destinations.length-1);show('app',true);update()}
 await loadLive();setInterval(()=>{if(!document.hidden)update()},15000);setInterval(loadLive,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){loadLive();update()}});
 }catch{show('error',true);text('error','The timetable could not be loaded. Check your connection and refresh.')}}start();
if('serviceWorker'in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
