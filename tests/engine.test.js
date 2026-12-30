import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {active,groupDepartures,departures,londonParts,hhmm,livePrediction} from '../docs/engine.js';
const d=JSON.parse(fs.readFileSync(new URL('../docs/data.json',import.meta.url)));
const first=new Date(d.validFrom.replace(/(\d{4})(\d{2})(\d{2})/,'$1-$2-$3')+'T12:00:00Z');
const monday=new Date(first);monday.setUTCDate(monday.getUTCDate()+((8-monday.getUTCDay())%7)+7);
const day=Array.from({length:14},(_,i)=>new Date(+monday+i*86400000).toISOString().slice(0,10)).find(x=>groupDepartures(d,'Chequers Bus Station','The Eight Bells',x,0).length>5);
test('actual BODS timetable covers the public route in both directions',()=>{
 for(const [from,to] of [['Chequers Bus Station','The Eight Bells'],['The Eight Bells','Chequers Bus Station'],['War Memorial','Chequers Bus Station'],['Chequers Bus Station','War Memorial']]){
  const r=groupDepartures(d,from,to,day,0);assert.ok(r.length>0,from+' → '+to);const f=r[0];assert.ok(f.arrival>f.departure);console.log(from+' → '+to, r.length,hhmm(f.departure),hhmm(f.arrival),f.from);
 }
});
test('school-day filters respect Sunday and exceptions',()=>{assert.equal(groupDepartures(d,'Chequers Bus Station','The Eight Bells',new Date(+monday-86400000).toISOString().slice(0,10)).length,0);assert.equal(active({exceptions:{x:{'20270101':'2'}},calendar:{x:{friday:'1',start_date:'20260101',end_date:'20280101'}}},'x','2027-01-01'),false)});
test('plan ahead filters by clock, returns only forward stop pairs',()=>{const r=groupDepartures(d,'War Memorial','Chequers Bus Station',day,15*3600);assert.ok(r.length);assert.ok(r.every(x=>x.departure>=15*3600));assert.equal(d.stops[r[0].from].name,'War Memorial')});
test('UK timezone and time formatting',()=>{assert.equal(londonParts(new Date('2027-07-01T12:00:00Z')).seconds,13*3600);assert.equal(hhmm(25*3600+60),'01:01')});
test('unmatched or stale live reports cannot invent predictions',()=>{const r=groupDepartures(d,'Chequers Bus Station','The Eight Bells',day)[0];assert.equal(livePrediction(r,[{journey:r.id,recordedAt:'2026-12-27T10:00:00Z',calls:[{stop:r.from,expected:'2027-01-11T09:00:00Z'}]}],new Date('2027-01-11T08:00:00Z')),null)});

import {trackMotion} from '../docs/motion.js';
const fix=(s,metres=0)=>({lat:51.1+metres/111200,lon:0.55,recordedAt:new Date(s*1000).toISOString()});
test('duplicate GPS polls are neither movement nor a stop',()=>{
 const a=trackMotion(null,'trip',fix(0),0);
 const b=trackMotion(a,'trip',fix(0),45000);
 assert.equal(b.points.length,1);
 assert.equal(b.label,'Checking movement');
 assert.equal(trackMotion(b,'trip',fix(0),61000).label,'GPS delayed');
 assert.equal(trackMotion(b,'trip',fix(0),120000),null);
});
test('motion distinguishes displacement, jitter and uncertain evidence',()=>{
 const a=trackMotion(null,'x',fix(0),0);
 for(const [m,label] of [[150,'Moving'],[7,'Stationary'],[18,'Checking movement']]){
  assert.equal(trackMotion(a,'x',fix(30,m),30000).label,label);
 }
 assert.equal(trackMotion(a,'x',fix(10,1),10000).label,'Checking movement');
});
test('history is bounded and isolated by journey and bus',()=>{
 let a=null;
 for(let n=0;n<20;n++)a=trackMotion(a,'trip/bus',fix(n*10,n*50),n*10000);
 assert.equal(a.points.length,10);
 assert.equal(trackMotion(a,'trip/bus',fix(180),190000).points.at(-1).time,190000);
 for(const key of ['other/bus','trip/other'])assert.equal(trackMotion(a,key,fix(200),200000).points.length,1);
 assert.equal(trackMotion(a,'trip/bus',fix(320),320000).points.length,1);
 assert.equal(trackMotion(a,'trip/bus',null,200000),null);
});
