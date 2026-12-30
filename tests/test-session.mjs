import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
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
const boot=()=>vm.runInNewContext(scripts,{browser:api,URL,crypto,Date:{now:()=>now},AbortSignal,fetch:async()=>Response.json({service:'cargo-xxl',protocol:1})});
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
