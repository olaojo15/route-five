// Finding a stop by what people call the place, not only by its bus-stop name.
// Each landmark was checked against stop positions on 31 December 2026. Notes
// say how far away it is in a straight line where that is more than a few minutes.
const LANDMARKS=[
 ['Cranbrook School',['Cranbrook Grammar School']],
 ['Cranbrook School',['Union Mill','Cranbrook windmill']],
 ['Linton Corner',['Cornwallis Academy','Cornwallis School']],
 ["Invicta Girls' Grammar School",['Invicta Grammar School']],
 ['Oakwood Park',['Oakwood Park Grammar School']],
 ['Saxon Mews',['St Simon Stock Catholic School']],
 ['The Walnut Tree',['Loose Primary School']],
 ['Station Approach',['Staplehurst railway station','Staplehurst train station']],
 ['Maidstone West Railway Station',['Maidstone West train station']],
 ['King Street',['Fremlin Walk shopping centre'],'about 300 m away'],
 ['King Street',['Maidstone East railway station','Maidstone East train station'],'about 500 m away'],
 ['Cleavers',['Sissinghurst Castle Garden'],'about 2 km away'],
];
const TOWNS=[['Hawkhurst',51.0466,0.5090],['Gills Green',51.0610,0.5064],['Hartley',51.0870,0.5135],['Cranbrook',51.0965,0.5360],['Sissinghurst',51.1095,0.5590],['Staplehurst',51.1605,0.5525],['Linton',51.2245,0.5105],['Loose',51.2405,0.5185],['Maidstone',51.2640,0.5250]];
export function nearestTown(stop){
 const d=t=>Math.hypot((stop.lat-t[1])*111200,(stop.lon-t[2])*70000);
 return TOWNS.reduce((a,b)=>d(a)<=d(b)?a:b)[0];
}
const plain=s=>String(s).toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
// groups is {stop name: [stop ids]}.
export function stopIndex(data,groups){
 return Object.keys(groups).sort((a,b)=>a.localeCompare(b)).map(name=>({name,town:nearestTown(data.stops[groups[name][0]]),
  marks:LANDMARKS.filter(l=>l[0]===name).flatMap(l=>l[1].map((label,i)=>({label,main:l[1][0],note:l[2]||'',first:i===0})))}));
}
export function searchStops(index,query){
 const words=plain(query).split(' ').filter(Boolean);
 if(!words.length)return index.map(s=>({name:s.name,town:s.town,mark:''}));
 const has=text=>{const parts=plain(text).split(' ');return words.every(w=>parts.some(p=>p.startsWith(w)))};
 const found=[];
 for(const s of index){
  const mark=s.marks.find(m=>has(m.label));
  const rank=plain(s.name).startsWith(plain(query))?0:has(s.name)?1:mark?2:has(s.town)?3:has(s.name+' '+s.town)?4:-1;
  if(rank<0)continue;
  // A landmark match is worth explaining unless the stop name says it already.
  found.push({name:s.name,town:s.town,rank,mark:mark&&rank>=2?'for '+mark.main+(mark.note?', '+mark.note:''):''});
 }
 return found.sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name));
}
// A search box with a list of stops. Only a listed stop counts as a choice.
export function stopFinder(input,list,hint,getIndex){
 let value='',results=[],at=-1;
 const el=(tag,s)=>{const e=document.createElement(tag);e.textContent=s;return e};
 const close=()=>{list.hidden=true;at=-1;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant')};
 const describe=()=>{const s=getIndex().find(x=>x.name===value);hint.textContent=s?'Near '+s.town:'';hint.classList.remove('bad')};
 const choose=name=>{value=name;input.value=name;describe();close()};
 const mark=()=>{[...list.children].forEach((o,i)=>o.setAttribute('aria-selected',String(i===at)));const o=list.children[at];if(o){input.setAttribute('aria-activedescendant',o.id);o.scrollIntoView({block:'nearest'})}};
 const open=query=>{
  results=searchStops(getIndex(),query);at=-1;
  list.replaceChildren(...(results.length?results.map((r,i)=>{
   const o=el('li','');o.id=list.id+i;o.setAttribute('role','option');o.append(el('strong',r.name),el('small',r.mark||'near '+r.town));
   o.onpointerdown=e=>e.preventDefault();o.onclick=()=>choose(r.name);return o;
  }):[Object.assign(el('li','No stop found. Try the village or a nearby road.'),{className:'none'})]));
  list.hidden=false;list.scrollTop=0;input.setAttribute('aria-expanded','true');
 };
 input.onfocus=()=>{input.select();open('')};
 input.oninput=()=>{value='';hint.textContent='';open(input.value)};
 input.onkeydown=e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(list.hidden)open(input.value);if(results.length){at=(at+(e.key==='ArrowDown'?1:at<0?0:-1)+results.length)%results.length;mark()}}
  else if(e.key==='Enter'&&!list.hidden&&results.length&&(at>=0||input.value)){e.preventDefault();choose(results[Math.max(0,at)].name)}
  else if(e.key==='Escape')close();
 };
 input.onblur=()=>{
  close();
  const typed=input.value.trim();
  if(!typed){value='';hint.textContent='';return}
  if(!value){const exact=getIndex().find(s=>plain(s.name)===plain(typed));if(exact)return choose(exact.name);hint.textContent='Choose a stop from the list.';hint.classList.add('bad')}
 };
 return {get value(){return value},set value(v){value=getIndex().some(s=>s.name===v)?v:'';input.value=value;describe();close()},get unfinished(){return !value&&!!input.value.trim()}};
}
