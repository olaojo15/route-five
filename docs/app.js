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
 const panel=$('streetMap').closest('.mapPanel'),hero=$('countdown').closest('.hero');
 panel.hidden=planning;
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
  text('arrivalLabel',(futureDay!==day?dayLabel(futureDay)+' · ':'')+(live?'Estimated at '+hhmm(eta):planning?'Scheduled departure':'Scheduled time · arrival unconfirmed'));
  text('departureMeta','Stop code: '+data.stops[next.from].code);
  text('destinationMeta',next.headsign);
 }else{
  text('countdown','No bus');text('arrivalLabel',valid?'No departures in the selected timetable window':'Date is outside the available timetable');text('departureMeta','');text('destinationMeta','');
 }
 const current=full&&valid?groupDepartures(data,from,to,day,0,true).map(r=>({...r,boardDate:day})):rows.slice(1,5);
 text('followingHeading',full?'Full timetable':futureDay!==day?'Following departures · '+dayLabel(futureDay):'Following buses');
 text('allBtn',full?'Show next buses':'Full timetable');
 $('departures').replaceChildren(...(current.length?current.map(r=>rowNode(r,r.pred,false)):[el('p','small','No further departures in this view.')]));
 if(!planning)drawMap(from,to,live?next:null);renderSaved();
}
const busKey=v=>String(v.vehicleId||v.journey||v.journeyCode||'');
let selected='',mode='follow',journeyView='',localZoom=16,controls,follow,overview,picker,info;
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
 overview=el('button','','Whole route');
 picker=el('select','');
 picker.setAttribute('aria-label','Choose a Route 5 bus');
 info=el('p','small');
 info.style.cssText='font-size:14px;line-height:1.45;margin:8px 0';
 bar.append(follow,overview);
 controls.append(info,picker,bar);
 $('streetMap').before(controls);
 follow.onclick=centreBus;
 overview.onclick=()=>{
  mode='route';
  streetMap.fitBounds(bounds,{padding:[24,24],animate:false});
  refreshControls();
 };
 picker.onchange=()=>{selected=picker.value;centreBus();update()};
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
 const representative=[0,1].map(d=>data.trips.filter(t=>t.direction===d).sort((a,b)=>b.times.length-a.times.length)[0]).filter(Boolean);
 for(const t of representative){const pts=t.times.map(r=>xy(data.stops[r[0]]).join(',')).join(' ');svg.append(make('polyline',{points:pts,stroke:'#759c8c','stroke-width':3,'stroke-linejoin':'round',fill:'none',opacity:.75}))}
 const groups=stopGroups(data), add=(id,fill,label)=>{const s=data.stops[id];if(!s)return;const [x,y]=xy(s);svg.append(make('circle',{cx:x,cy:y,r:7,fill,stroke:'#fff','stroke-width':2}));const t=make('text',{x:x>190?x-11:x+11,y:y+4,'text-anchor':x>190?'end':'start',fill:'currentColor','font-size':12,'font-weight':700});t.textContent=label;svg.append(t)};
 if(groups[from]?.length)add(groups[from][0],'#d49b45','From');
 if(groups[to]?.length)add(groups[to][0],'#1d745a','To');
 const fresh=vehicles.filter(v=>Number.isFinite(v.lat)&&Number.isFinite(v.lon)&&Date.now()-Date.parse(v.recordedAt)<120000&&Date.now()-Date.parse(v.recordedAt)>-30000&&v.lat>=latmin-.01&&v.lat<=latmax+.01&&v.lon>=lonmin-.01&&v.lon<=lonmax+.01);
 for(const v of fresh){const [x,y]=xy(v);svg.append(make('rect',{x:x-13,y:y-12,width:26,height:25,rx:7,fill:'#215d4d',stroke:'#fff','stroke-width':2}));const t=make('text',{x,y:y+5,'text-anchor':'middle',fill:'#fff','font-size':15,'font-weight':800});t.textContent='5';svg.append(t)}
 drawStreet(from,to,representative,fresh,next);
 text('mapStatus',fresh.length?fresh.length+' live '+(fresh.length===1?'bus':'buses'):liveState);
 $('vehicleList').replaceChildren(...fresh.map(v=>el('div','vehicle',(v.destination||'Route 5')+' · reported '+Math.max(0,Math.floor((Date.now()-Date.parse(v.recordedAt))/1000))+'s ago')));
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
   $('streetMap').closest('.mapPanel').querySelector('svg#routeMap + p').textContent='Checks every 30 seconds. Movement between GPS reports and the dashed route are approximate.';
   const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'});
   let tileErrors=0;
   tiles.on('tileload',()=>{tileErrors=0});
   tiles.on('tileerror',()=>{if(!streetMap||++tileErrors<5)return;controls.hidden=true;show("vehicleList",true);mapFailed=true;show('streetMap',false);show('routeMap',true);for(const m of streetMarkers.values())cancelAnimationFrame(m.frame);streetMap.remove();streetMap=null;streetMarkers.clear()});tiles.addTo(streetMap);
   streetLayer=L.layerGroup().addTo(streetMap);journeyLayer=L.layerGroup().addTo(streetMap);
   for(const t of representative)L.polyline(t.times.map(r=>[data.stops[r[0]].lat,data.stops[r[0]].lon]),{color:'#357c67',weight:3,dashArray:'6 5',opacity:.65}).addTo(streetLayer);
  }
  if(!streetMap)return;
  streetMap.invalidateSize({animate:false});
  journeyLayer.clearLayers();const groups=stopGroups(data);
  for(const [name,label,colour] of [[from,'From','#ce943b'],[to,'To','#186f55']]){
   const g=groups[name]||[];for(const id of g){const s=data.stops[id];const hint=el('span','',label+': '+s.name+' ('+s.code+')');L.circleMarker([s.lat,s.lon],{radius:7,color:'#fff',weight:2,fill:true,fillColor:colour,fillOpacity:1}).bindTooltip(hint).addTo(journeyLayer)}
  }
  const origin=data.stops[next?.from||groups[from][0]];
  const home=[origin.lat,origin.lon];
  const buses=new Map(fresh.filter(busKey).map(v=>[busKey(v),v]));
  if(journeyView!==JSON.stringify([from,to])){
   journeyView=JSON.stringify([from,to]);selected='';mode='follow';
   streetMap.setView(home,localZoom,{animate:false});
  }
  if(selected&&!buses.has(selected)&&!buses.size&&liveState==='No current reports')selected='';
  if(!selected&&buses.size){
   const matched=next&&fresh.find(v=>busKey(v)&&livePrediction(next,[v]));
   const distance=v=>streetMap.distance(home,[v.lat,v.lon]);
   selected=busKey(matched||[...buses.values()].sort((a,b)=>distance(a)-distance(b))[0]);
  }
  const missing=selected&&!buses.has(selected);
  const options=[...buses].map(([key,v])=>new Option('Bus '+key+' · '+(v.destination||'Route 5').replaceAll('_',' '),key));
  if(missing)options.unshift(new Option('Bus '+selected+' · waiting for GPS',selected));
  if(options.length!==picker.options.length||options.some((o,i)=>o.text!==picker.options[i].text||o.value!==picker.options[i].value))picker.replaceChildren(...options);
  picker.hidden=options.length<2;
  picker.value=selected;
  for(const [k,m] of streetMarkers)if(!buses.has(k)){
   cancelAnimationFrame(m.frame);m.remove();streetMarkers.delete(k);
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
   const nearest=Object.values(data.stops).reduce((a,b)=>dist(a)<=dist(b)?a:b);
   const metres=Math.min(...groups[from].map(id=>dist(data.stops[id])));
   const gap=metres<100?'Within 100 m':metres<1000?'About '+Math.round(metres/10)*10+' m':'About '+(metres/1000).toFixed(1)+' km';
   const matched=next&&livePrediction(next,[current]);
   const title=el('strong','',(dist(nearest)<450?'Last seen near ':'Closest stop · ')+nearest.name);
   title.style.cssText='display:block;font-size:19px;color:var(--ink)';
   const detail=el('span','',gap+' from '+from+' in a straight line');
   detail.style.display='block';
   const state=el('strong','',matched?'Matches your next bus':'Check direction · your bus is unconfirmed');
   state.style.cssText='display:block;color:var(--ink);margin-bottom:6px';
   info.replaceChildren(title,detail,state,'Bus '+selected+' · '+(current.destination||'Route 5').replaceAll('_',' ')+' · reported '+Math.max(0,Math.floor((Date.now()-Date.parse(current.recordedAt))/1000))+'s ago');
  }else info.textContent=missing?'Bus '+selected+' has no fresh position.'+(buses.size?' Choose another bus above.':''):'No live position · the timetable cannot confirm arrival';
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
