import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const source=name=>fs.readFileSync(new URL('../firefox/'+name,import.meta.url),'utf8');
const scripts=JSON.parse(source('manifest.json')).background.scripts.map(source).join('\n');
let now=1000000,stored={},alarm=null,failure,listen={},nextTab=50;
const bytes=v=>Buffer.byteLength(JSON.stringify(v));
const session={
 QUOTA_BYTES:1024,
 getBytesInUse:async()=>bytes(stored),
 get:async k=>structuredClone(k==null?stored:{[k]:stored[k]}),
 set:async v=>{
  if(failure)throw Error(failure);
  const next={...stored,...structuredClone(v)};
  if(bytes(next)>session.QUOTA_BYTES)throw Error('QUOTA_BYTES quota exceeded');
  stored=next
 },
 remove:async keys=>{for(const k of [].concat(keys))delete stored[k]}
};
const on=k=>({addListener:f=>listen[k]=f});
const api={
 storage:{session,local:{get:async()=>({})}},
 runtime:{getURL:n=>'moz-extension://test/'+n,onMessage:on('message')},
 alarms:{onAlarm:on('alarm'),get:async()=>alarm,create:async(name,info)=>{alarm={name,scheduledTime:info.when}},clear:async()=>{alarm=null}},
 permissions:{contains:async()=>true},
 tabs:{sendMessage:async()=>{},onRemoved:on('close'),create:async()=>({id:++nextTab})}
};
const healthy=()=>Response.json({service:'cargo-xxl',protocol:1});
let probe=async()=>healthy();
const boot=()=>vm.runInNewContext(scripts,{browser:api,URL,crypto,TextEncoder,Date:{now:()=>now},AbortSignal,AbortController,fetch:(...args)=>probe(...args)});
const send=(id,type,extra={},url='https://mobile.yangkeduo.com/orders.html')=>new Promise(resolve=>{
 assert.equal(listen.message({type,...extra},{tab:{id},url,frameId:0},resolve),true)
});
const draft={rows:[{id:'one',title:'x'.repeat(540)}]};
boot();
const first=await send(1,'put',draft);
assert.ok(first.id);
boot();
assert.equal((await send(1,'get')).id,first.id);
assert.ok((await send(2,'put',draft)).tooLarge);
assert.equal((await send(1,'get')).id,first.id,'live draft survives pressure');
now+=46*60000;
assert.ok((await send(2,'put',draft)).id,'reclaim stale draft from another tab on quota failure');
assert.equal(stored['list-1'],undefined);
failure='Disk offline';
assert.equal((await send(3,'put',{rows:[{id:'3'}]})).code,'storage');
failure=null;
await listen.close(2);
const both=await Promise.all([4,5].map(i=>send(i,'put',{rows:[{id:String(i)}]})));
assert.deepEqual(both.map(j=>j.rows[0].id),['4','5']);
assert.ok((await send(4,'deliver',{origin:'http://127.0.0.1:8777'})).ok);
assert.equal(alarm.scheduledTime,now+300000);
now+=300000;
async function tick(){const due=alarm;alarm=null;await listen.alarm(due)}
await tick();
assert.ok(!Object.keys(stored).some(k=>k.startsWith('packet-')));
assert.ok(stored['list-4']);
now+=40*60000;
await tick();
assert.deepEqual(stored,{});
const origin='http://127.0.0.1:8777';
for(const tab of [9,10])await send(tab,'put',{rows:[{id:String(tab)}]});
const replies=await Promise.all([9,10].map(tab=>send(tab,'deliver',{origin})));
assert.ok(replies.every(r=>r.ok));
boot();
const packets=Object.entries(stored).filter(([k])=>k.startsWith('packet-'));
assert.equal(packets.length,2);
for(const [key,p] of packets){
 const packet=key.slice(7);
 const rows=await send(p.tab,'receive',{packet},origin+'/');
 assert.equal(rows[0].id,String(p.source));
 assert.equal(await send(p.tab,'saved',{packet},origin+'/'),true)
}
assert.deepEqual(stored,{});
console.log('PASS session expiry, restart, quota recovery, non-quota errors, independent drafts and packet alarms');
session.QUOTA_BYTES=100000;
const turn=()=>new Promise(resolve=>setImmediate(resolve));
for(let id=100;id<110;id++)await send(id,'put',{rows:[{id:String(id)}]});
let started=0,stopped=0,peak=0,active=0;
const held=[];
probe=async(_,options)=>{
 started++;peak=Math.max(peak,++active);
 await new Promise(resolve=>{
  held.push(resolve);
  options.signal.addEventListener('abort',()=>{stopped++;resolve()},{once:true})
 });
 --active;
 options.signal.throwIfAborted();
 return healthy()
};
const slow=send(100,'deliver',{origin});
await turn();
assert.equal(started,1);
const also=send(100,'deliver',{origin});
let seen=false;
const other=send(101,'get').then(j=>{seen=j?.rows[0].id==='101'});
await turn();
assert.ok(seen,'unrelated tab must not wait behind network');
const concurrent=Array.from({length:8},(_,i)=>send(101+i,'deliver',{origin}));
await turn();
assert.equal(started,4,'independent transfers use four network slots');
await send(100,'cancel',{operation:'deliver'});
assert.equal((await slow).code,'cancelled');
assert.equal((await also).code,'cancelled');
assert.equal(stopped,1);
await listen.close(101);
await turn();
for(let i=0;i<5;i++){for(const release of held.splice(0))release();await turn()}
await Promise.all([...concurrent,other]);
assert.equal(peak,4);assert.equal(started,9);assert.equal(stopped,2);
assert.ok(!stored['list-101']&&!Object.values(stored).some(p=>[100,101].includes(p.source)));
assert.ok(stored['list-100'],'cancel preserves draft');
probe=async()=>healthy();
const n=nextTab;
boot();
assert.ok((await send(102,'deliver',{origin})).ok);
assert.equal(nextTab,n,'a repeated transfer after restart reuses the pending packet');
let arrival;
api.tabs.create=async({url})=>{
 const id=++nextTab;
 arrival=send(id,'receive',{packet:new URL(url).hash.slice(12)},origin+'/');
 await turn();
 return {id}
};
const double=await Promise.all([send(109,'deliver',{origin}),send(109,'deliver',{origin})]);
assert.ok(double.every(r=>r.ok));assert.equal(nextTab,n+1);
assert.equal((await arrival)[0].id,'109','recipient racing tab creation waits for the packet');
console.log('PASS multiplex: idle tab, four network slots, cancellation, close, deduplication and early receipt');
const controls=action=>send(777,'diagnostics',{action},api.runtime.getURL('settings.html'));
assert.equal(await send(103,'diagnostics',{action:'start'}),undefined);
assert.equal((await controls('read')).enabled,false);
assert.ok((await controls('start')).enabled);
const canary='SENSITIVE-DO-NOT-LOG-440019';
const url='https://mobile.yangkeduo.com/orders.html?private='+canary;
const report=async (id,type,value,page=url)=>{
 const reply=await send(id,type,value,page);
 assert.equal(typeof reply?.timingId,'string');
 await send(id,'timing',{token:reply.timingId,elapsed:reply.workerMs+3},page);
 return reply.value
};
const began=now;
now+=15;
const sample=await report(200,'put',{rows:[{id:canary,tracking:canary}],started:began});
probe=async()=>{now+=65;return healthy()};
api.tabs.create=async()=>({id:++nextTab});
await report(200,'deliver',{origin});
const packet=sample.id;
now+=20;
const inbound=await send(nextTab,'receive',{packet},origin+'/');
assert.equal(inbound.value[0].tracking,canary);
now+=2;
await send(nextTab,'timing',{token:inbound.timingId,elapsed:inbound.workerMs+4,jsonMs:1,bytes:186,dispatchMs:1,received:true},origin+'/');
const summary=await controls('read');
assert.equal(summary.rows.length,3);
const [save,submit,receipt]=summary.rows;
assert.ok(save.bytes>30&&save.used>0&&summary.usage.limit===100000);
assert.equal(submit.networkMs,65);
assert.equal(submit.transportMs,3);
assert.equal(receipt.shop,'pdd');
assert.equal(receipt.owner,save.tab);
assert.equal(receipt.endToEndMs,102);
assert.equal(receipt.jsonMs,1);
assert.ok(!JSON.stringify(summary).includes(canary));
assert.ok(!JSON.stringify(summary).includes(origin));
boot();
assert.equal((await controls('read')).rows.length,3);
// Exercise the actual receiver and both ends of the timing protocol, with no external server.
const {document,Event}=parseHTML('<html><body><textarea id="pddInbox" data-ready="yes"></textarea></body></html>');
const receiverURL=new URL(origin+'/#pdd-import-'+packet);
let finished;
const bridge={runtime:{sendMessage:msg=>{
 const {type,...data}=msg;
 const result=send(nextTab,type,data,receiverURL.href);
 if(type==='timing')finished=result;
 return result
}}};
await vm.runInNewContext(source('protocol.js')+'\n'+source('deliver.js'),{document,browser:bridge,location:receiverURL,Event,TextEncoder});
await finished;
assert.ok(document.querySelector('textarea').value.includes(canary));
const timed=(await controls('read')).rows.at(-1);
assert.ok(timed.bytes>80&&Number.isFinite(timed.dispatchMs)&&Number.isFinite(timed.jsonMs));
assert.ok(!JSON.stringify(timed).includes(canary));
let release;
probe=()=>new Promise(resolve=>{release=()=>resolve(healthy())});
await report(211,'put',{rows:[{id:'delay'}]});
const delayed=report(211,'deliver',{origin});
await turn();
const behind=report(211,'get',{});
await turn();
now+=37;release();
await Promise.all([delayed,behind]);
const queued=(await controls('read')).rows.find(r=>r.operation==='get');
assert.equal(queued.queueMs,37);
for(let i=0;i<70;i++)await send(200,'sample',{operation:'shop-filter',elapsed:i},url);
assert.equal((await controls('read')).rows.length,64);

session.QUOTA_BYTES=bytes(stored)+50;
assert.ok((await report(221,'put',{rows:[{id:'quota',title:'x'.repeat(500)}]})).id);
assert.equal(stored['cargo-timings'],undefined,'order data takes priority over optional measurements');
session.QUOTA_BYTES=100000;
await controls('stop');
assert.equal((await send(200,'get')).id,sample.id);
await controls('clear');
assert.equal((await controls('read')).rows.length,0);
console.log('PASS profile timing, quota, end-to-end receipt, privacy canaries, restart, pause and clear');
