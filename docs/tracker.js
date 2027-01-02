// The satnav view and the sliding stop list. Positions come from real reports;
// movement is a replay of the road between the last two of them.
import {looseBetween,pointAt,bearingAt,slice,aim,shownAt,settled} from './road.js?v=56';
const STYLE={light:'https://tiles.openfreemap.org/styles/liberty',dark:'https://tiles.openfreemap.org/styles/fiord'};
const ROW=44,$=id=>document.getElementById(id);
const el=(tag,cls,s)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(s!=null)e.textContent=s;return e};
const still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const tag=(s,i)=>i===s.end&&(s.aboard||s.end!==s.board)?'Get off · ':i===s.board?'Your stop · ':'';
const line=(points,part)=>({type:'Feature',properties:{part},geometry:{type:'LineString',coordinates:points.map(([a,b])=>[b,a])}});

// A small bus drawn in the map's own 3D scene, so it never lags the road.
function busLayer(pose){
 const tri=[];
 const quad=(a,b,c,d,col)=>{for(const p of [a,b,c,a,c,d])tri.push(...p,...col)};
 const box=(x0,x1,y0,y1,z0,z1,c)=>{
  const s=(k)=>c.map(v=>v*k),p=(x,y,z)=>[x,y,z];
  quad(p(x0,y0,z1),p(x1,y0,z1),p(x1,y1,z1),p(x0,y1,z1),s(1.15));
  quad(p(x0,y0,z0),p(x1,y0,z0),p(x1,y0,z1),p(x0,y0,z1),s(.8));
  quad(p(x0,y1,z0),p(x1,y1,z0),p(x1,y1,z1),p(x0,y1,z1),s(.8));
  quad(p(x0,y0,z0),p(x0,y1,z0),p(x0,y1,z1),p(x0,y0,z1),s(.95));
  quad(p(x1,y0,z0),p(x1,y1,z0),p(x1,y1,z1),p(x1,y0,z1),s(.95));
 };
 const green=[.11,.5,.4],glass=[.07,.14,.17],dark=[.05,.07,.08];
 for(const x of [-1.15,.75])for(const y of [-3.9,2.6])box(x,x+.4,y,y+1.1,0,.9,dark);
 box(-1.3,1.3,-5.4,5.4,.4,3.1,green);
 box(-1.33,1.33,-4.9,5.43,1.55,2.65,glass);
 box(-1.05,1.05,-5.43,-5.3,1.55,2.75,glass);
 for(const x of [-1.2,.85])box(x,x+.35,-5.44,-5.3,.8,1.2,[.9,.2,.16]);
 box(-.95,.95,-4.4,4.4,3.1,3.2,[.2,.66,.54]);
 let program,buffer,at,u;
 return {id:'r5-bus',type:'custom',renderingMode:'3d',
  onAdd(map,gl){
   const sh=(t,src)=>{const s=gl.createShader(t);gl.shaderSource(s,src);gl.compileShader(s);return s};
   program=gl.createProgram();
   gl.attachShader(program,sh(gl.VERTEX_SHADER,'uniform mat4 m;attribute vec3 p;attribute vec3 c;varying vec3 v;void main(){v=c;gl_Position=m*vec4(p,1.0);}'));
   gl.attachShader(program,sh(gl.FRAGMENT_SHADER,'precision mediump float;varying vec3 v;void main(){gl_FragColor=vec4(v,1.0);}'));
   gl.linkProgram(program);
   buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(tri),gl.STATIC_DRAW);
   at=[gl.getAttribLocation(program,'p'),gl.getAttribLocation(program,'c')];u=gl.getUniformLocation(program,'m');
  },
  render(gl,args){
   const b=pose();if(!b)return;
   const o=maplibregl.MercatorCoordinate.fromLngLat([b.lon,b.lat],0),k=o.meterInMercatorCoordinateUnits()*b.scale;
   const a=b.bearing*Math.PI/180,c=Math.cos(a)*k,s=Math.sin(a)*k;
   const model=[c,s,0,0, s,-c,0,0, 0,0,k,0, o.x,o.y,o.z,1],main=args.defaultProjectionData.mainMatrix,out=new Float32Array(16);
   for(let i=0;i<4;i++)for(let j=0;j<4;j++){let t=0;for(let n=0;n<4;n++)t+=main[n*4+j]*model[i*4+n];out[i*4+j]=t}
   gl.useProgram(program);gl.uniformMatrix4fv(u,false,out);
   gl.bindVertexArray?.(null);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
   at.forEach((l,i)=>{gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,3,gl.FLOAT,false,24,i*12)});
   gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.STENCIL_TEST);
   gl.drawArrays(gl.TRIANGLES,0,tri.length/6);
  }};
}

export function createTracker({onMapFailed}){
 let map=null,ready=false,failed=false,theme='',state=null,replay=null,shift=null,mode='follow',frame=0,view='',pin=null,listKey='',painted=0;
 const list=$('stopList'),win=$('stopWindow'),pinned=$('pinnedStop'),getOff=el('div');
 getOff.id='getOff';pinned.after(getOff);
 // Where the bus is drawn now, or null without a real report.
 function pose(){
  if(!state?.fix||!replay)return null;
  const now=Date.now(),s=shownAt(replay,now),[lat,lon]=pointAt(state.path,s);
  // Without a road shape, carry the gap between road line and GPS smoothly.
  const f=replay.to>replay.from?(s-replay.from)/(replay.to-replay.from):1;
  const dy=shift.a[0]+(shift.b[0]-shift.a[0])*f,dx=shift.a[1]+(shift.b[1]-shift.a[1])*f;
  return {s,lat:lat+dy,lon:lon+dx,bearing:bearingAt(state.path,s+4),scale:map?Math.max(2.4,Math.min(12,2.9*2**(16.8-map.getZoom()))):2};
 }
 function fail(why){
  if(failed)return;
  console.warn('Satnav map unavailable',why);failed=true;ready=false;
  try{map?.remove()}catch{}
  map=null;pin=null;$('trackMap').hidden=true;$('mapButtons').hidden=true;onMapFailed();
 }
 function start(){
  if(map||failed)return;
  try{
   theme=state.dark?'dark':'light';
   map=new maplibregl.Map({container:'trackMap',style:STYLE[theme],center:[.525,51.16],zoom:11,maxZoom:18.5,minZoom:8,maxPitch:70,cooperativeGestures:true,attributionControl:{compact:true},fadeDuration:0});
   const limit=setTimeout(()=>{if(!ready)fail('timed out')},15000);
   map.on('style.load',()=>{clearTimeout(limit);ready=true;layers();view='';paint(true);tick()});
   map.on('error',e=>{if(!ready&&!map.style?._loaded)fail(e.error?.message)});
   for(const name of ['dragstart','zoomstart','rotatestart','pitchstart'])map.on(name,e=>{if(e.originalEvent){mode='free';buttons()}});
   $('recentre').onclick=()=>{mode='follow';view='';buttons();camera();tick()};
   $('overview').onclick=()=>{mode='route';view='';buttons();camera()};
   new ResizeObserver(()=>{if(!map)return;map.resize();view='';camera()}).observe($('trackMap'));
  }catch(e){fail(e)}
 }
 function layers(){
  const empty={type:'FeatureCollection',features:[]},dark=theme==='dark',all=map.getStyle().layers;
  // Above every road, below the place names that follow them.
  const roads=all.findLastIndex(l=>l.type==='line'&&l['source-layer']==='transportation'),label=all.slice(roads+1).find(l=>l.type==='symbol')?.id;
  setTimeout(()=>$('trackMap').querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'),6000);
  map.addSource('r5-road',{type:'geojson',data:empty});map.addSource('r5-stops',{type:'geojson',data:empty});
  const width=k=>['interpolate',['exponential',1.6],['zoom'],10,3*k,15,7*k,18,26*k];
  map.addLayer({id:'r5-case',type:'line',source:'r5-road',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':dark?'#081a2c':'#fff','line-width':width(1.35)}},label);
  map.addLayer({id:'r5-line',type:'line',source:'r5-road',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['match',['get','part'],'gone',dark?'#6d8087':'#94a39e','ride',dark?'#2b5688':'#8db7f5',dark?'#4c9bff':'#1763e6'],'line-width':width(1)}},label);
  map.addLayer({id:'r5-stop',type:'circle',source:'r5-stops',paint:{'circle-radius':['case',['get','mine'],10,6],'circle-color':['case',['get','mine'],'#f1a62b','#fff'],'circle-stroke-width':3,'circle-stroke-color':['case',['get','mine'],'#7a4a05','#1763e6'],'circle-pitch-alignment':'viewport'}});
  map.addLayer({id:'r5-name',type:'symbol',source:'r5-stops',filter:['any',['get','mine'],['>=',['zoom'],12.5]],layout:{'text-field':['get','name'],'text-font':['Noto Sans Bold'],'text-size':['case',['get','mine'],16,14],'text-anchor':'bottom','text-offset':[0,-.9],'symbol-sort-key':['case',['get','mine'],0,1]},paint:{'text-color':dark?'#fff':'#10332b','text-halo-color':dark?'#10262a':'#fff','text-halo-width':2.5}});
  map.addLayer(busLayer(pose));
 }
 function paint(force){
  if(!ready||!state)return;
  const now=Date.now();if(!force&&now-painted<200)return;painted=now;
  const {path,board,end,names}=state,p=pose(),here=p?p.s:0,stop=path.stopS[board],last=path.stopS[end];
  const parts=[[slice(path,p?here-700:stop,here),'gone'],[p?slice(path,here,stop):[], 'ahead'],[slice(path,stop,last),'ride']];
  if(!p)parts[0]=[slice(path,0,stop),'gone'];
  map.getSource('r5-road')?.setData({type:'FeatureCollection',features:parts.filter(([x])=>x.length>1).map(([x,k])=>line(x,k))});
  if(force)map.getSource('r5-stops')?.setData({type:'FeatureCollection',features:names.slice(0,end+1).map((name,i)=>({type:'Feature',properties:{name:tag(state,i)+name,mine:i===board||i===end},geometry:{type:'Point',coordinates:state.stops[i]}}))});
 }
 function camera(){
  if(!ready||!state)return;
  const p=pose(),box=$('trackMap').clientHeight;
  if(p&&mode==='follow'){
   const lead=still()?Math.round(bearingAt(state.path,p.s+20,45)):bearingAt(state.path,p.s+20,45);
   map.jumpTo({center:[p.lon,p.lat],zoom:16.8,pitch:62,bearing:lead,padding:{top:Math.round(box*.32),bottom:0,left:0,right:0}});
  }else if(mode!=='free'){
   const key=state.key+mode+(p?Math.round(p.s/300):'');if(view===key)return;view=key;
   const {path,board,end}=state,from=p?p.s:path.stopS[board],pts=slice(path,from,path.stopS[end]);
   const b=new maplibregl.LngLatBounds();for(const [a,o] of pts.length?pts:[pointAt(path,from)])b.extend([o,a]);if(p)b.extend([p.lon,p.lat]);
   map.setPadding({top:0,bottom:0,left:0,right:0});
   map.fitBounds(b,{padding:{top:115,bottom:45,left:60,right:60},maxZoom:16,pitch:0,bearing:0,animate:false});
  }
  if(p){
   if(!pin){pin=new maplibregl.Marker({element:el('div','busPin','5'),anchor:'bottom',offset:[0,-52]}).setLngLat([p.lon,p.lat]).addTo(map)}
   pin.setOffset([0,mode==='follow'?-52:-12]);pin.setLngLat([p.lon,p.lat]);
  }else if(pin){pin.remove();pin=null}
 }
 function buttons(){
  const live=!!state?.fix;
  $('recentre').hidden=!live||mode==='follow';
  $('overview').hidden=mode==='route'||(!live&&mode!=='free');
 }
 function stops(){
  const {board,end,names,times,key}=state;
  if(listKey!==key){
   listKey=key;
   list.replaceChildren(el('div','ln gone'),el('div','ln'),...names.slice(0,end+1).map((name,i)=>{
    const li=el('li',i===board?'mine':i===end?'off':'');li.style.top=i*ROW+'px';
    li.append(el('span','',tag(state,i)+name),el('time','',times[i]));return li}),el('div','listBus','5'));
   pinned.replaceChildren(el('span','',tag(state,board)+names[board]),el('time','',times[board]));
   getOff.replaceChildren(el('span','','Get off · '+names[end]),el('time','',times[end]));
  }
  win.style.height=Math.min(176,(end+1)*ROW)+'px';
  slide();
 }
 function slide(){
  const p=pose(),{path,board,end}=state,bus=list.querySelector('.listBus'),[a,b]=list.querySelectorAll('.ln'),h=win.clientHeight;
  bus.hidden=!p;
  let y=0;
  if(p&&board>0){
   let i=path.stopS.findIndex(x=>x>p.s);if(i<0||i>board)i=board;
   const lo=path.stopS[Math.max(0,i-1)],hi=path.stopS[i];
   y=(Math.max(0,i-1)+(hi>lo?Math.min(1,(p.s-lo)/(hi-lo)):1))*ROW;
  }
  bus.style.top=y+'px';a.style.height=y+'px';b.style.top=y+'px';b.style.height=end*ROW-y+'px';
  list.querySelectorAll('li').forEach((li,i)=>li.classList.toggle('gone',!!p&&i*ROW<y-1&&i<board));
  const total=(end+1)*ROW,want=p?y-ROW:(board+1)*ROW-h,top=Math.max(0,Math.min(total-h,want));
  list.style.transform='translateY('+(ROW/2-top)+'px)';
  pinned.hidden=board*ROW-top+ROW/2<=h-4;
  getOff.hidden=end===board||end*ROW-top+ROW/2<=h-4;
 }
 function tick(){
  cancelAnimationFrame(frame);
  const step=()=>{
   if(!state)return;
   const done=!replay||settled(replay,Date.now());
   camera();paint(done);slide();
   if(!done)frame=requestAnimationFrame(step);
  };
  frame=requestAnimationFrame(step);
 }
 return {
  render(next){
   const changed=state?.key!==next.key,had=!!state?.fix;
   state=next;
   if(changed||had!==!!next.fix){mode='follow';view=''}
   if(next.fix){
    const f=next.fix,now=Date.now(),before=replay,old=before&&!changed?pose():null;
    replay=aim(changed?null:replay,next.key+f.bus,f.s,f.time,now);
    if(replay!==before){
     const [lat,lon]=pointAt(next.path,replay.to),loose=looseBetween(next.path,replay.to)||f.off>60,b=loose?[f.lat-lat,f.lon-lon]:[0,0];
     let a=b;if(old&&replay.duration){const [y,x]=pointAt(next.path,replay.from);a=[old.lat-y,old.lon-x]}
     shift={a,b};
     if(still())replay.duration=0;
    }
   }else replay=null;
   buttons();stops();
   if(!map)start();
   else if(ready&&theme!==(next.dark?'dark':'light')){theme=next.dark?'dark':'light';ready=false;map.setStyle(STYLE[theme],{diff:false})}
   tick();
  },
  get failed(){return failed}
 };
}
