const CACHE='route-five-v5.6';
const files=['./','./index.html','./style.css?v=56','./app.js?v=20270102-56','./tracker.js?v=56','./stops.js?v=54','./road.js?v=56','./live.js?v=50','./motion.js?v=50','./engine.js?v=56','./data.json','./road.json','./vendor/maplibre-gl.js','./vendor/maplibre-gl.css','./icon.png','./manifest.webmanifest'];
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 await cache.addAll(files.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith('route-five-')&&k!==CACHE).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const req=e.request;
 if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return;
 const fresh=req.mode==='navigate'||req.destination==='script'||req.destination==='style'||/\/(data|road)\.json$/.test(new URL(req.url).pathname);
 e.respondWith((async()=>{
  const cache=await caches.open(CACHE);
  let response;
  try{response=await fetch(req,fresh?{cache:'no-cache'}:{})}
  catch{
   const hit=await cache.match(req)||(req.mode==='navigate'&&await cache.match('./index.html'));
   return hit||new Response('Offline',{status:503});
  }
  if(response.ok&&!response.redirected){
   try{await cache.put(req.mode==='navigate'?'./index.html':req,response.clone())}catch{}
  }
  return response;
 })());
});
