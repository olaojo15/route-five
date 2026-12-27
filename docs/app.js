import {londonParts,shiftDate,hhmm,stopGroups,groupDepartures,livePrediction} from './engine.js';
const $=id=>document.getElementById(id), show=(id,b)=>$(id).hidden=!b, text=(id,s)=>$(id).textContent=s;
const btn=(id,b)=>{$(id).classList.toggle('active',b);$(id).setAttribute('aria-pressed',String(b))};
const el=(tag,cls,s)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(s!=null)e.textContent=s;return e};
function read(){try{return JSON.parse(localStorage.getItem('route-five-settings-v1'))||{}}catch{return {}}}
const defaultFeed='https://route-five.olaojo15.workers.dev';
let settings={backend:defaultFeed,...read()},data,vehicles=[],liveState='not connected',destIdx=0,reverse=false,planning=false,full=false,epoch=0,streetMap=null,streetLayer=null,journeyLayer=null,streetMarkers=new Map(),mapFailed=false;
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
function update(){
 if(!data||!settings.home||!settings.destinations?.length)return;
 const [from,to]=pair();text('from',from);text('to',to);
 btn('outBtn',!reverse);btn('backBtn',reverse);btn('nowBtn',!planning);btn('planBtn',planning);show('planFields',planning);
 $('destTabs').replaceChildren(...settings.destinations.map((d,i)=>{const b=el('button',i===destIdx?'active':'',d);b.setAttribute('aria-pressed',String(i===destIdx));b.onclick=()=>{destIdx=i;settings.lastDest=i;save();update()};return b}));
 const n=new Date(),now=londonParts(n),day=planning?date:now.date,after=planning?planTime():now.seconds;
 const compact=day.replaceAll('-',''),valid=compact>=data.validFrom&&compact<=data.validUntil;
 let rows=valid?groupDepartures(data,from,to,day,planning?after:Math.max(0,after-1800),false):[];
 rows=rows.map(r=>({...r,boardDate:day,pred:!planning?livePrediction(r,vehicles,n):null})).filter(r=>planning?r.departure>=after:(r.pred?r.pred.expected>=+n:r.departure>=after)).sort((a,b)=>(a.pred?.time??a.departure)-(b.pred?.time??b.departure));
 let next=rows[0],futureDay=day;
 if(!next&&!planning&&valid){for(let i=1;i<=14;i++){let d=shiftDate(day,i);if(d.replaceAll('-','')>data.validUntil)break;let options=groupDepartures(data,from,to,d,0);if(options.length){futureDay=d;next={...options[0],boardDate:d};rows=options.map(r=>({...r,boardDate:d}));break}}}
 const live=!!next?.pred;
 text('statusTag',live?'LIVE ESTIMATE':planning?'TIMETABLE':valid?'SCHEDULED':'DATA UNAVAILABLE');
 if(next){
  const eta=next.pred?.time??next.departure;
  const countdown=!planning&&futureDay===day?Math.max(0,Math.ceil((eta-after)/60)):null;
  text('countdown',countdown===null?hhmm(eta):countdown===0?'Due':countdown+' min');
  text('arrivalLabel',(futureDay!==day?dayLabel(futureDay)+' · ':'')+(live?'Expected at ':'Scheduled at ')+hhmm(eta));
  text('departureMeta','Stop code: '+data.stops[next.from].code);
  text('destinationMeta',next.headsign);
 }else{
  text('countdown','No bus');text('arrivalLabel',valid?'No departures in the selected timetable window':'Date is outside the available timetable');text('departureMeta','');text('destinationMeta','');
 }
 const current=full&&valid?groupDepartures(data,from,to,day,0,true).map(r=>({...r,boardDate:day})):rows.slice(1,5);
 text('followingHeading',full?'Full timetable':futureDay!==day?'Following departures · '+dayLabel(futureDay):'Following buses');
 text('allBtn',full?'Show next buses':'Full timetable');
 $('departures').replaceChildren(...(current.length?current.map(r=>rowNode(r,r.pred,false)):[el('p','small','No further departures in this view.')]));
 drawMap(from,to);renderSaved();
}
function drawMap(from,to){
 const svg=$('routeMap');svg.replaceChildren();
 const ns='http://www.w3.org/2000/svg',make=(tag,attrs)=>{const o=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))o.setAttribute(k,String(v));return o};
 const all=Object.values(data.stops),latmin=Math.min(...all.map(s=>s.lat)),latmax=Math.max(...all.map(s=>s.lat)),lonmin=Math.min(...all.map(s=>s.lon)),lonmax=Math.max(...all.map(s=>s.lon));
 const xy=s=>[30+(s.lon-lonmin)/(lonmax-lonmin)*290,30+(latmax-s.lat)/(latmax-latmin)*370];
 const representative=[0,1].map(d=>data.trips.filter(t=>t.direction===d).sort((a,b)=>b.times.length-a.times.length)[0]).filter(Boolean);
 for(const t of representative){const pts=t.times.map(r=>xy(data.stops[r[0]]).join(',')).join(' ');svg.append(make('polyline',{points:pts,stroke:'#759c8c','stroke-width':3,'stroke-linejoin':'round',fill:'none',opacity:.75}))}
 const groups=stopGroups(data), add=(id,fill,label)=>{const s=data.stops[id];if(!s)return;const [x,y]=xy(s);svg.append(make('circle',{cx:x,cy:y,r:7,fill,stroke:'#fff','stroke-width':2}));const t=make('text',{x:x>190?x-11:x+11,y:y+4,'text-anchor':x>190?'end':'start',fill:'currentColor','font-size':12,'font-weight':700});t.textContent=label;svg.append(t)};
 if(groups[from]?.length)add(groups[from][0],'#d49b45','From');
 if(groups[to]?.length)add(groups[to][0],'#1d745a','To');
 const fresh=vehicles.filter(v=>Number.isFinite(v.lat)&&Number.isFinite(v.lon)&&Date.now()-Date.parse(v.recordedAt)<120000&&Date.now()-Date.parse(v.recordedAt)>-30000&&v.lat>=latmin-.01&&v.lat<=latmax+.01&&v.lon>=lonmin-.01&&v.lon<=lonmax+.01);
 for(const v of fresh){const [x,y]=xy(v);svg.append(make('rect',{x:x-13,y:y-12,width:26,height:25,rx:7,fill:'#215d4d',stroke:'#fff','stroke-width':2}));const t=make('text',{x,y:y+5,'text-anchor':'middle',fill:'#fff','font-size':15,'font-weight':800});t.textContent='5';svg.append(t)}
 drawStreet(from,to,representative,fresh);
 text('mapStatus',fresh.length?fresh.length+' live '+(fresh.length===1?'bus':'buses'):liveState);
 $('vehicleList').replaceChildren(...fresh.map(v=>el('div','vehicle',(v.destination||'Route 5')+' · reported '+Math.max(0,Math.floor((Date.now()-Date.parse(v.recordedAt))/1000))+'s ago')));
}

function drawStreet(from,to,representative,fresh){
 if(!window.L||mapFailed)return;
 try{
  if(!streetMap){
   show('streetMap',true);show('routeMap',false);
   streetMap=L.map('streetMap',{scrollWheelZoom:false});
   const bounds=L.latLngBounds(Object.values(data.stops).map(s=>[s.lat,s.lon]));
   streetMap.fitBounds(bounds,{padding:[20,20]});
   const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
   tiles.on('tileerror',()=>{mapFailed=true;show('streetMap',false);show('routeMap',true);streetMap.remove();streetMap=null;streetMarkers.clear()});tiles.addTo(streetMap);
   streetLayer=L.layerGroup().addTo(streetMap);journeyLayer=L.layerGroup().addTo(streetMap);
   for(const t of representative)L.polyline(t.times.map(r=>[data.stops[r[0]].lat,data.stops[r[0]].lon]),{color:'#357c67',weight:3,dashArray:'6 5',opacity:.65}).addTo(streetLayer);
  }
  if(!streetMap)return;
  journeyLayer.clearLayers();const groups=stopGroups(data);
  for(const [name,label,colour] of [[from,'From','#ce943b'],[to,'To','#186f55']]){
   const g=groups[name]||[];for(const id of g){const s=data.stops[id];const hint=el('span','',label+': '+s.name+' ('+s.code+')');L.circleMarker([s.lat,s.lon],{radius:7,color:'#fff',weight:2,fill:true,fillColor:colour,fillOpacity:1}).bindTooltip(hint).addTo(journeyLayer)}
  }
  const keys=new Set();for(const v of fresh){
   const k=v.vehicleId||v.journey||v.journeyCode;if(!k)continue;keys.add(k);
   let m=streetMarkers.get(k);const position=[v.lat,v.lon];
   if(!m){m=L.marker(position,{icon:L.divIcon({html:'<span>5</span>',className:'route-bus-icon',iconSize:[32,32],iconAnchor:[16,16]})}).addTo(streetMap);streetMarkers.set(k,m)}else m.setLatLng(position);
   m.bindTooltip(el('span','',v.destination||'Route 5'));
  }
  for(const [k,m] of streetMarkers)if(!keys.has(k)){m.remove();streetMarkers.delete(k)}
 }catch{mapFailed=true;show('streetMap',false);show('routeMap',true)}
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
