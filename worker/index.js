// Public bus positions only. BODS_API_KEY is a Worker secret, never returned to a client.
import {XMLParser} from 'fast-xml-parser';
const parser=new XMLParser({ignoreAttributes:true,removeNSPrefix:true,parseTagValue:false,trimValues:true,processEntities:false});
const arr=x=>x==null?[]:Array.isArray(x)?x:[x],str=x=>typeof x==='string'?x:'';
function extractCalls(j){
 const calls=[...arr(j.MonitoredCall),...arr(j.OnwardCalls?.OnwardCall)];
 return calls.map(c=>({stop:str(c.StopPointRef),expected:str(c.ExpectedDepartureTime)||str(c.ExpectedArrivalTime)})).filter(c=>c.stop&&c.expected&&Number.isFinite(Date.parse(c.expected)));
}
export function parseVehicles(xml,now=Date.now(),pilot=false){
 const doc=parser.parse(xml),deliveries=arr(doc.Siri?.ServiceDelivery?.VehicleMonitoringDelivery),out=[];
 if(!deliveries.length)throw Error('Unrecognised SIRI vehicle monitoring response');
 if(deliveries.some(d=>String(d.Status).toLowerCase()==='false'))throw Error('Upstream status unavailable');
 for(const d of deliveries)for(const a of arr(d.VehicleActivity)){
  const j=a.MonitoredVehicleJourney||{},loc=j.VehicleLocation||{},lat=Number(loc.Latitude),lon=Number(loc.Longitude);
  const line=str(j.PublishedLineName)||str(j.LineRef).split(':').pop(),operator=str(j.OperatorRef);
  if((pilot?(!line||line==='5'||!str(j.VehicleRef)):line!=='5')||(operator&&operator!=='AKSS')||!Number.isFinite(lat)||!Number.isFinite(lon)||(pilot?(lat<50.95||lat>51.5||lon<0.1||lon>1.45):(lat<51.02||lat>51.35||lon<.43||lon>.68)))continue;
  const recordedAt=str(a.RecordedAtTime),t=Date.parse(recordedAt);if(!Number.isFinite(t)||now-t>120000||t-now>30000)continue;
  if(pilot){out.push({line,lat,lon,recordedAt,vehicleId:str(j.VehicleRef),destination:str(j.DestinationName)});continue}
  const journey=str(j.FramedVehicleJourneyRef?.DatedVehicleJourneyRef)||str(j.VehicleJourneyRef);
  out.push({lat,lon,recordedAt,journey,vehicleId:str(j.VehicleRef)||journey,journeyCode:str(j.VehicleJourneyRef),destination:str(j.DestinationName),originAimedDepartureTime:str(j.OriginAimedDepartureTime),calls:extractCalls(j)});
 }
 return out;
}
function response(body,status,origin){return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})}
export default {async fetch(request,env,ctx){
 const url=new URL(request.url),origin=request.headers.get('Origin'),allowed=env.ALLOWED_ORIGIN||'https://olaojo15.github.io';
 if(origin&&origin!==allowed)return new Response('Forbidden',{status:403});
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':allowed,'Access-Control-Allow-Methods':'GET, OPTIONS','Vary':'Origin'}});
 const pilot=url.pathname==='/pilot'&&Date.now()<Date.parse('2026-12-29T00:00:00Z');
 if(request.method!=='GET'||(!pilot&&url.pathname!=='/vehicles')||url.search)return response({error:'Not found'},404,allowed);
 if(!env.BODS_API_KEY)return response({error:'Live connection not configured'},503,allowed);
 const cache=typeof caches!=='undefined'?caches.default:null,cacheKey=new Request(url.origin+(pilot?'/pilot-cache-v1':'/vehicles-cache-v1'));
 let stage="cache";
 try{
  const hit=cache&&await cache.match(cacheKey);if(hit)return response(await hit.json(),200,allowed);
  const upstream=new URL('https://data.bus-data.dft.gov.uk/api/v1/datafeed/');upstream.searchParams.set('api_key',env.BODS_API_KEY.trim());upstream.searchParams.set('operatorRef','AKSS');
  stage='request';const r=await fetch(upstream,{headers:{Accept:'*/*'},signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!r.ok)return response({error:'BODS HTTP '+r.status},502,allowed);stage='download';const xml=await r.text();if(xml.length>12000000)throw Error('Upstream response too large');
  stage='parse';const body={source:'BODS SIRI-VM',receivedAt:new Date().toISOString(),vehicles:parseVehicles(xml,Date.now(),pilot)};
  if(cache&&ctx)ctx.waitUntil(cache.put(cacheKey,new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=25'}})));
  return response(body,200,allowed);
 }catch{return response({error:'Live data temporarily unavailable',stage},502,allowed)}
}};
