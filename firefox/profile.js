// @ts-check
'use strict';
// Persist only the bounded projection. Raw messages, exceptions, URLs and real tab ids stay out of it.
function createCargoProfile(storage,usage){
 const key='cargo-timings',capacity=64,aliases=new Map(),pending=new Map();
 const clock=()=>globalThis.performance?.now()??Date.now();
 const ms=n=>Number.isFinite(n)?Math.round(Math.min(Math.max(0,n),3600000)*100)/100:0;
 const shops=new Set(['pdd','taobao','1688','dewu']);
 const reasons={
  intent:'activation',get:'restore',plan:'reconcile',put:'selection',edit:'revision',clear:'discard',
  deliver:'handoff',receive:'receipt',saved:'confirmation',destination:'preview',sync:'refresh',
  'taobao-track':'delivery','dewu-transfer':'handoff','dewu-target':'preview','open-orders':'activation',
  'dewu-list':'page','dewu-detail':'selection','dewu-trace':'delivery','shop-read':'selection','shop-filter':'filter'
 };
 let enabled=false,seq=0,rows=[],generation=0,writing=Promise.resolve();
 const ready=(async()=>{
  if(!storage.get)return;
  const data=(await storage.get(key))[key];
  if(data?.schema===1){
   enabled=data.enabled===true;
   rows=data.rows.slice(-capacity);
   seq=data.seq||0
  }
 })().catch(()=>{});
 function alias(tab){
  if(!Number.isInteger(tab))return 0;
  if(!aliases.has(tab))aliases.set(tab,++seq);
  return aliases.get(tab)
 }
 function forget(tab){aliases.delete(tab)}
 function save(){
  // Profiling is expendable. Avoid competing with orders near the quota.
  writing=writing.then(async()=>{
   if(!enabled&&!rows.length){await storage.remove(key);return}
   const {used,limit}=await usage();
   if(used>limit*0.85){await storage.remove(key);return}
   await storage.set({[key]:{schema:1,enabled,seq,rows}})
  }).catch(()=>{});
  return writing
 }
 async function control(action){
  await ready;
  if(action==='start'||action==='stop')enabled=action==='start';
  else if(action==='clear'){rows=[];aliases.clear();seq=0}
  else if(action!=='read')return;
  if(action!=='read'){generation++;pending.clear();await save()}
  return {enabled,capacity,usage:await usage(),rows}
 }
 function append(row){
  rows.push(row);
  if(rows.length>capacity)rows.shift()
 }
 function source(sender,market){
  if(shops.has(market))return market;
  if(sender.url?.split('#')[0]===ext.runtime.getURL('dewu.html'))return 'dewu';
  try{return cargoShop(new URL(sender.url))||'cargo'}catch{return 'cargo'}
 }
 async function sample(m,sender){
  await ready;
  if(!enabled||!['dewu-list','dewu-detail','dewu-trace','shop-read','shop-filter'].includes(m.operation))return;
  const shop=source(sender,null);
  if(!shops.has(shop)||m.operation.startsWith('dewu-')!==(shop==='dewu'))return;
  const totalMs=ms(m.elapsed),networkMs=Math.min(totalMs,ms(m.networkMs));
  append({operation:m.operation,reason:reasons[m.operation],shop,tab:alias(sender.tab?.id),totalMs,networkMs,
   localMs:ms(totalMs-networkMs),source:shop==='dewu'?'dewu-orders.js':'panel.js'});
  await save()
 }
 async function span(ctx,name,task){
  if(!ctx.active)return task();
  const start=clock();
  try{return await task()}finally{ctx[name]=ms((ctx[name]||0)+clock()-start)}
 }
 async function run(m,sender,submit){
  const before=clock();
  await ready;
  /** @type {{active:boolean,queueMs:number,networkMs:number,bridgeMs:number,storageMs:number,market?:string,owner?:number,started?:number}} */
  const ctx={active:enabled&&Object.hasOwn(reasons,m.type),queueMs:0,networkMs:0,bridgeMs:0,storageMs:0};
  const rev=generation;
  const value=await submit(ctx,()=>{ctx.queueMs=ms(clock()-before)});
  if(!ctx.active||rev!==generation||!enabled)return value;
  const totalMs=ms(clock()-before),{queueMs,networkMs,bridgeMs,storageMs}=ctx;
  const operation=m.type,shop=source(sender,ctx.market||m.market);
  const tab=alias(sender.tab?.id??m.tabId);
  /** @type {Record<string,number|string>} */
  const row={operation,reason:reasons[operation],shop,tab,source:'background.js',totalMs,
   queueMs,networkMs,bridgeMs,storageMs,localMs:ms(totalMs-queueMs-networkMs-bridgeMs-storageMs),
   status:value?.code==='cancelled'?'cancelled':value?.error||value?.changed||value?.mismatch?'failed':'ok'};
  if(ctx.owner!==undefined)row.owner=alias(ctx.owner);
  const data=m.type==='put'?m.rows:m.type==='dewu-transfer'?m.file:null;
  if(data){
   const t=clock();
   try{row.bytes=new TextEncoder().encode(JSON.stringify(data)).length}catch{/* Measurement cannot block delivery. */}
   row.sizeProbeMs=ms(clock()-t);
   const info=await usage().catch(()=>null);
   if(info)row.used=info.used
  }
  if(rev!==generation)return value;
  const timingId=crypto.randomUUID(),workerMs=ms(clock()-before);
  row.probeMs=ms(workerMs-totalMs);
  append(row);
  if(pending.size>=capacity)pending.delete(pending.keys().next().value);
  pending.set(timingId,{row,workerMs,owner:sender.tab?.id,started:ctx.started});
  return {timingId,workerMs,value}
 }
 async function finish(m,sender){
  const item=pending.get(m.token);
  if(!enabled||!item||sender.tab?.id!==item.owner)return;
  pending.delete(m.token);
  const {row,workerMs,started}=item;
  row.transportMs=ms(m.elapsed-workerMs);
  if(row.operation==='receive'&&m.received){
   row.jsonMs=ms(m.jsonMs);row.dispatchMs=ms(m.dispatchMs);
   row.bytes=Math.min(104857600,Math.max(0,Math.round(m.bytes||0)));
   if(started)row.endToEndMs=ms(Date.now()-started)
  }
  await save()
 }
 return {control,run,finish,sample,span,forget}
}
