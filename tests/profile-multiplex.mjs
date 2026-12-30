// Fixed local latency, no browser network. Compare the same dispatch path across source releases.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
const latency=125,origin='http://127.0.0.1:8777',rounds=5;
const median=values=>Math.round(values.sort((a,b)=>a-b)[Math.floor(values.length/2)]*100)/100;
function environment(previous){
 const file=name=>previous?execFileSync('git',['show','v0.8.6:firefox/'+name],{encoding:'utf8'}):fs.readFileSync('firefox/'+name,'utf8');
 const manifest=JSON.parse(file('manifest.json')),code=manifest.background.scripts.map(file).join('\n');
 const stored={};
 let listener,next=1000,peak=0,waiting=0;
 const space=()=>Buffer.byteLength(JSON.stringify(stored));
 const session={
  QUOTA_BYTES:10485760,getBytesInUse:async()=>space(),
  get:async k=>structuredClone(k==null?stored:{[k]:stored[k]}),
  set:async v=>{if(space()+Buffer.byteLength(JSON.stringify(v))>session.QUOTA_BYTES)throw Error('quota');Object.assign(stored,structuredClone(v))},
  remove:async keys=>{for(const k of [].concat(keys))delete stored[k]}
 };
 const browser={storage:{local:{get:async()=>({})},session},permissions:{contains:async()=>true},
  runtime:{getURL:name=>'moz-extension://test/'+name,onMessage:{addListener:fn=>listener=fn}},
  tabs:{create:async()=>({id:++next}),onRemoved:{addListener(){}}}};
 const fetch=async()=>{
  peak=Math.max(peak,++waiting);
  await wait(latency);waiting--;
  return Response.json({service:'cargo-xxl',protocol:1})
 };
 vm.runInNewContext(code,{browser,performance,crypto,URL,AbortController,AbortSignal,TextEncoder,fetch});
 const send=(id,type,extra={},url='https://mobile.yangkeduo.com/orders.html')=>new Promise(resolve=>{
  listener({type,...extra},{tab:{id},url,frameId:0},resolve)
 });
 return {version:manifest.version,send,stored,space,peak:()=>peak}
}
async function bench(previous){
 const {version,send,peak,stored,space}=environment(previous);
 const batch=[],independent=[];
 await send(9,'put',{rows:[{id:'independent'}]});
 for(let r=0;r<rounds;r++){
  const tabs=[1,2,3,4];
  for(const tab of tabs)await send(tab,'put',{rows:[{id:String(tab)}]});
  const t=performance.now();
  const transfers=tabs.map(tab=>send(tab,'deliver',{origin}));
  const read=send(9,'get').then(value=>{
   assert.equal(value.rows[0].id,'independent');
   independent.push(performance.now()-t)
  });
  const result=await Promise.all(transfers);
  batch.push(performance.now()-t);
  await read;
  assert.ok(result.every(v=>v.ok))
 }
 assert.equal(peak(),previous?1:4);
 console.log({version,rounds,latencyMs:latency,peak:peak(),batchMs:median(batch),otherReadMs:median(independent)});
 if(previous)return;
 const large=tab=>Array.from({length:4000},(_,i)=>({id:tab+'-'+i,title:'x'.repeat(800)}));
 const drafts=await Promise.all([10,11].map(tab=>send(tab,'put',{rows:large(tab)})));
 assert.ok(drafts.every(v=>v.rows.length===4000));
 const sent=await Promise.all([10,11].map(tab=>send(tab,'deliver',{origin})));
 assert.ok(sent.every(v=>v.ok));
 const size=space();
 for(const job of drafts){
  const packet=stored['packet-'+job.id];
  const rows=await send(packet.tab,'receive',{packet:job.id},origin+'/');
  assert.equal(rows.length,4000);
  assert.equal(rows.at(-1).id,packet.source+'-3999')
 }
 console.log('PASS two 4000-row drafts and isolated packets · simulated storage bytes',size)
}
if(process.argv.includes('--compare'))await bench(true);
await bench(false)
