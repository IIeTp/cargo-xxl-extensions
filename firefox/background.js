'use strict';
// Order data and pending transfers only live in session memory.
const memory=ext.storage.session;
// Only extension pages and the background need local settings and the saved Dewu account.
ext.storage.local?.setAccessLevel?.({accessLevel:'TRUSTED_CONTEXTS'});
const jobKey=id=>'list-'+id,packetKey=id=>'packet-'+id;
const read=async key=>(await memory.get(key))[key];
const lifetime=45*60*1000;
const packetLifetime=5*60*1000;
const expiryAlarm='cargo-expiry';
// Only storage mutations share this queue. Never wait for a shop or a network probe here.
let mutation=Promise.resolve();
function atomic(fn){
 const result=mutation.then(fn);
 mutation=result.catch(()=>{});
 return result
}
async function scheduleExpiry(when){
 if(!ext.alarms||!Number.isFinite(when))return;
 const alarm=await ext.alarms.get(expiryAlarm);
 if(!alarm||alarm.scheduledTime<=Date.now()||alarm.scheduledTime>when)await ext.alarms.create(expiryAlarm,{when})
}
async function sweep(closed){
 const all=await memory.get(null),expired=[];
 let next=Infinity;
 for(const [key,value] of Object.entries(all)){
  const packet=key.startsWith('packet-');
  if(!packet&&!/^(list|open|refresh)-[0-9]+$/.test(key))continue;
  const time=key.startsWith('open-')?value:value.time;
  const until=time+(packet?packetLifetime:lifetime);
  const removed=closed!=null&&(packet?(value.tab===closed||value.source===closed):key.endsWith('-'+closed));
  if(removed||!Number.isFinite(until)||Date.now()>=until)expired.push(key);
  else next=Math.min(next,until)
 }
 if(expired.length)await memory.remove(expired);
 await scheduleExpiry(next);
 return expired.length
}
function storageFailure(error){
 return /quota|QUOTA_BYTES|storage limit|maximum (?:size|capacity)/i.test(error?.message||'')||error?.name==='QuotaExceededError'
  ?CargoProtocol.failure('quota'):CargoProtocol.failure('storage')
}
function storeTemporary(key,value){
 return atomic(async()=>{
  try{
   try{await memory.set({[key]:value})}
   catch(error){
    if(!storageFailure(error).tooLarge)throw error;
    const reclaimed=await sweep();
    if(await read('cargo-timings'))await memory.remove('cargo-timings');
    else if(!reclaimed)throw error;
    await memory.set({[key]:value})
   }
  }catch(error){return storageFailure(error)}
  const time=typeof value==='number'?value:value.time;
  await scheduleExpiry(time+(key.startsWith('packet-')?packetLifetime:lifetime)).catch(()=>{});
  return null
 })
}
ext.alarms?.onAlarm.addListener(alarm=>{
 if(alarm.name===expiryAlarm)return atomic(()=>sweep()).catch(()=>{})
});
async function sessionUsage(){
 const limit=memory.QUOTA_BYTES||10485760;
 const used=memory.getBytesInUse?await memory.getBytesInUse(null):new TextEncoder().encode(JSON.stringify(await memory.get(null))).length;
 return {used,limit}
}
async function jobFor(tab){
 const key=jobKey(tab),job=await read(key);
 if(job&&Date.now()-job.time<lifetime)return job;
 if(job)await memory.remove(key);
 return null
}
// Ask an already authenticated Cargo tab for order numbers, dates and refresh flags only.
async function planFor(origin,spaceOnly=false){
 if(!ext.tabs.query)return {origin,unavailable:'reload'};
 const matches=CargoServer.access(origin).origins;
 const tabs=await ext.tabs.query({url:matches});
 let unavailable='tab';
 for(const t of tabs){
  if(!t.url||new URL(t.url).origin!==origin||new URL(t.url).pathname!=='/')continue;
  if(unavailable==='tab')unavailable='reload';
  try{
   const plan=await ext.tabs.sendMessage(t.id,{type:'cargo-plan',origin,...(spaceOnly?{spaceOnly:true}:{})});
   if((plan?.known||spaceOnly)&&/^[a-f0-9]{24}$/.test(plan?.space))return {...plan,origin}
   if(plan===null)unavailable='account'
  }catch{}
 }
 return {origin,unavailable}
}
const intentKey=id=>'refresh-'+id;
async function lookupParcel(message,sender){
 if(sender.frameId!==0||!sender.tab||cargoShop(new URL(sender.url))!=='taobao'||
    typeof message.orderId!=='string'||!/^[1-9]\d{5,31}$/.test(message.orderId))return;
 const {orderId}=message;
 const [frame]=await ext.scripting.executeScript({target:{tabId:sender.tab.id,frameIds:[0]},
  world:'MAIN',func:taobaoLogistics,args:[orderId]});
 const data=frame?.result;
 if(frame?.frameId!==0||!data)return {error:'bridge'};
 if(data.error)return {error:['missing','client','timeout','login','limited','mismatch','ambiguous','empty','noHistory',
  'denied','api','format','network','sdk','business','clientId','params','service'].includes(data.error)?data.error:'failed'};
 if(data.orderId!==orderId||typeof data.tracking!=='string'||!/^[A-Z0-9]{6,48}$/.test(data.tracking)||
    typeof data.carrier!=='string'||data.carrier.length>96||/[\x00-\x1f\x7f]/.test(data.carrier))return {error:'mismatch'};
 return {orderId,tracking:data.tracking,carrier:data.carrier,signed:data.signed===true}
}
const openings=new Map();
async function opening(key,fn){
 const action=Promise.resolve().then(fn);
 const group=openings.get(key)||new Set();
 openings.set(key,group);group.add(action);
 try{return await action}
 finally{group.delete(action);if(!group.size)openings.delete(key)}
}
async function ready(key){
 if(openings.has(key))await Promise.allSettled([...openings.get(key)])
}
async function checkImport(origin,market,signal){
 const info=await CargoServer.check(origin,signal);
 if(market==='dewu'&&(!Array.isArray(info.imports)||!info.imports.includes('dewu')))
  throw Error('Для импорта Dewu нужен Cargo XXL 1.0.27 или новее. Можно скачать JSON.')
}
// Every source uses one recipient tab, the configured origin and a short-lived packet.
async function deliverJob(tab,job,destination,signal,ctx){
 const origin=await CargoServer.current();
 if(job.origin&&job.origin!==origin)return CargoProtocol.failure('server');
 if(origin!==destination)return {changed:true};
 try{
  const existing=await read(packetKey(job.id));
  if(existing?.source===tab&&existing.origin===origin&&Date.now()-existing.time<packetLifetime){
   const current=await jobFor(tab);
   if(current?.id===job.id){
    if(!ext.tabs.get)return {ok:true};
    const target=await ext.tabs.get(existing.tab).catch(()=>null);
    if(target&&target.url?.startsWith(origin+'/')){
     await ext.tabs.update?.(existing.tab,{active:true});
     return {ok:true}
    }
   }
  }
  signal.throwIfAborted();
  await profile.span(ctx,'networkMs',()=>checkImport(origin,job.market,signal));
  signal.throwIfAborted();
  await CargoServer.prepare(origin)
 }catch(error){return {error:error.message}}
 if(origin!==await CargoServer.current())return {changed:true};
 signal.throwIfAborted();
 if(job.market==='dewu'){
  const failure=await profile.span(ctx,'storageMs',()=>storeTemporary(jobKey(tab),job));
  if(failure)return failure
 }
 signal.throwIfAborted();
 const packet=job.id;
 return opening(packetKey(packet),async()=>{
  const target=await ext.tabs.create({url:origin+'/#pdd-import-'+packet});
  if(signal.aborted)return CargoProtocol.failure('cancelled');
  const failure=await profile.span(ctx,'storageMs',()=>storeTemporary(packetKey(packet),{jobId:job.id,source:tab,time:Date.now(),tab:target.id,origin}));
  return failure||{ok:true}
 })
}
async function handle(message,sender,signal,ctx){
 const timedPlan=(origin,spaceOnly=false)=>profile.span(ctx,'bridgeMs',()=>planFor(origin,spaceOnly));
 const started=ctx.active&&Number.isFinite(message.started)?Math.min(Date.now(),Math.max(Date.now()-lifetime,message.started)):undefined;
 signal.throwIfAborted();
 if(message.type==='taobao-track')return profile.span(ctx,'bridgeMs',()=>lookupParcel(message,sender));
 if(sender.tab?.incognito)return;
 if(message.type==='open-orders'){
  if(sender.url!==ext.runtime.getURL('popup.html'))return;
  const market=message.market||'pdd';
  if(!Object.hasOwn(CargoShops,market))return;
  return opening(market,async()=>{
   const target=await ext.tabs.create({url:CargoShops[market],active:true});
   await storeTemporary(openKey(target.id),Date.now());
   return true
  })
 }
 if(message.type==='dewu-target'||message.type==='dewu-transfer'){
  if(sender.frameId>0||sender.url?.split('#')[0]!==ext.runtime.getURL('dewu.html'))return;
  // Firefox may omit sender.tab for a document belonging to the extension itself.
  const tab=sender.tab?.id??message.tabId;
  if(!Number.isInteger(tab))return;
  if(!sender.tab){
   const source=await ext.tabs.get(tab);
   if(source.url?.split('#')[0]!==ext.runtime.getURL('dewu.html'))return
  }
  const origin=await CargoServer.current();
  if(message.type==='dewu-target'){
   // Report compatibility before selection data leaves the view. Recheck on submit.
   try{
    const [{space}]=await Promise.all([planFor(origin,true),profile.span(ctx,'networkMs',()=>checkImport(origin,'dewu',signal))]);
    return {origin,space}
   }catch(error){return {origin,error:error.message}}
  }
  const {file,space}=message;
  if(origin!==message.origin)return {changed:true};
  if(file?.format!=='cargo-xxl/dewu-review'||file.market!=='dewu'||file.version!==1||file.demo||
     file.timeZone!=='Asia/Shanghai'||!Array.isArray(file.orders)||!file.orders.length||file.orders.length>100000)return;
  if(space&&(!/^[a-f0-9]{24}$/.test(space)||(await timedPlan(origin,true)).space!==space))
   return CargoProtocol.failure('space');
  const current=message.requestId&&await jobFor(tab);
  if(current?.market==='dewu'&&current.requestId===message.requestId&&current.space===space)
   return deliverJob(tab,current,origin,signal,ctx);
  return deliverJob(tab,{id:crypto.randomUUID(),requestId:message.requestId,started,time:Date.now(),market:'dewu',origin,space,file},origin,signal,ctx)
 }
 if(!sender.tab||sender.frameId!==0)return;
 const page=new URL(sender.url),tab=sender.tab.id;
 if(message.type==='sync'&&page.pathname==='/'&&page.origin===await CargoServer.current()){
  const {plan,order}=message;
  if(typeof CargoAccess!=='undefined'&&!await CargoAccess.active(message.market||'pdd'))return {denied:true};
  if(!plan?.known||!/^[a-f0-9]{24}$/.test(plan.space))return;
  if(order!==undefined&&typeof order!=='string')return;
  const requested=order?new Set(order.split(',')):null;
  const market=message.market||'pdd';
  if(!Object.hasOwn(CargoShops,market))return;
  const alias=market==='pdd'?null:message.alias||'main';
  if(alias!==null&&(typeof alias!=='string'||!/^[a-zA-Z0-9_-]{1,24}$/.test(alias)))return;
  const ids=Object.keys(plan.known).filter(id=>(market==='pdd'?/^\d{6}-\d{10,24}$/.test(id):
   id.startsWith(market==='1688'?'a8-':'tb-')&&/^[a-z0-9]{2}-[a-f0-9]{32}$/.test(id))&&(requested?requested.has(id):plan.known[id].refresh));
  if(!ids.length)return {empty:true};
  return opening(market,async()=>{
   const target=await ext.tabs.create({url:CargoShops[market]});
   const failure=await storeTemporary(intentKey(target.id),{origin:page.origin,space:plan.space,ids,market,alias,time:Date.now()});
   if(failure)return failure;
   return {ok:true}
  })
 }
 if((message.type==='receive'||message.type==='saved')&&page.pathname==='/'){
  const id=message.packet;
  if(!/^[a-f0-9-]{36}$/.test(id))return;
  await ready(packetKey(id));
  const packet=await read(packetKey(id));
  if(!packet||packet.tab!==tab||Date.now()-packet.time>=packetLifetime||
     page.origin!==packet.origin||page.origin!==await CargoServer.current())return;
  const job=await jobFor(packet.source);
  if(job?.space&&job.space!==message.space)return {mismatch:true};
  if(job?.id!==packet.jobId)return;
  ctx.market=job.market||'pdd';ctx.owner=packet.source;ctx.started=job.started||job.time;
  if(message.type==='saved'){
   const removed=await atomic(async()=>{
    if((await read(jobKey(packet.source)))?.id!==packet.jobId)return false;
    await memory.remove([jobKey(packet.source),intentKey(packet.source),packetKey(id)]);
    return true
   });
   if(!removed)return;
   ext.tabs.sendMessage(packet.source,{type:'committed'}).catch(()=>{});
   return true
  }
  return job.file||job.rows
 }
 const market=cargoShop(page);
 if(!market)return;
 if(message.type==='settings'){await ext.runtime.openOptionsPage();return true}
 if(message.type==='uiFont'){
  // Keep the font inside the extension, without exposing extension URLs to the shop.
  const response=await fetch(ext.runtime.getURL('AdwaitaSans-UI.woff2'));
  if(response.ok)return response.arrayBuffer();
  return null
 }
 if(message.type==='intent'){
  await ready(market);
  const opened=await read(openKey(tab));
  if(opened){
   await memory.remove(openKey(tab));
   if(Date.now()-opened<lifetime)return true
  }
  const pending=await read(intentKey(tab));
  return !!(pending&&Date.now()-pending.time<lifetime)
 }
 if(message.type==='plan'){
  const origin=await CargoServer.current();
  const intent=await read(intentKey(tab));
  const plan=await timedPlan(origin);
  if(intent&&Date.now()-intent.time<lifetime){
   if((intent.market||'pdd')!==market||origin!==intent.origin||plan?.space!==intent.space)return {blocked:true};
   return intent.alias?{...plan,ids:intent.ids,alias:intent.alias}:{...plan,ids:intent.ids}
  }
  return plan
 }
 if(message.type==='destination')return CargoServer.current();
 const key=jobKey(tab),job=await jobFor(tab);
 if(job&&(job.market||'pdd')!==market)return;
 if(message.type==='get')return job;
 if(message.type==='deliver'&&job?.rows.length)return deliverJob(tab,job,message.origin,signal,ctx);
 if(message.type==='edit'){
  if(!job||job.id!==message.id)return false;
  await memory.remove(key);return true
 }
 if(message.type==='clear'){await memory.remove([key,intentKey(tab)]);return true}
 if(message.type==='put'){
  if(!Array.isArray(message.rows)||!message.rows.length)return null;
  if(message.rows.some(row=>(row?.market||'pdd')!==market))return null;
  const intent=await read(intentKey(tab));
  if(intent&&Date.now()-intent.time<lifetime){
   const requested=new Set(intent.ids);
   if((intent.market||'pdd')!==market||intent.space!==message.space||intent.origin!==message.origin||
      message.rows.some(row=>!requested.has(row?.id)||intent.alias&&row.account!==intent.alias))return null
  }
  const next={id:crypto.randomUUID(),rows:message.rows,time:Date.now()};
  if(market!=='pdd')next.market=market;
  // Keep the summary with the draft only. Export and handoff use job.rows.
  if(market==='taobao'&&message.delivery)next.delivery=message.delivery;
  if(message.space){next.space=message.space;next.origin=message.origin}
  if(started)next.started=started;
  const failure=await profile.span(ctx,'storageMs',()=>storeTemporary(key,next));
  if(failure)return failure;
  return next
 }
}
const work=createWorkQueue(),profile=createCargoProfile(memory,sessionUsage);
ext.runtime.onMessage.addListener((message,sender,reply)=>{
 if(!CargoProtocol.accepts(message)||sender.tab?.incognito){reply();return true}
 if(message.type==='diagnostics'){
  if(sender.frameId>0||sender.url?.split('#')[0]!==ext.runtime.getURL('settings.html')){reply();return true}
  profile.control(message.action).then(reply,()=>reply(null));return true
 }
 if(message.type==='timing'||message.type==='sample'){
  const task=message.type==='timing'?profile.finish(message,sender):profile.sample(message,sender);
  task.then(()=>reply(),()=>reply());return true
 }
 if(message.type==='cancel'){
  if(sender.frameId>0||!['deliver','dewu-transfer','dewu-target','plan','taobao-track'].includes(message.operation)){reply(false);return true}
  const tab=sender.tab?.id??message.tabId;
  if(Number.isInteger(tab)&&sender.url)work.cancel(tab,sender.documentId||sender.url,message.operation);
  reply(true);return true
 }
 const result=profile.run(message,sender,(ctx,started)=>work.submit(message,sender,signal=>{
  started();return handle(message,sender,signal,ctx)
 }));
 result.then(reply,()=>reply(message.type==='taobao-track'?{error:'bridge'}:null));
 return true
});
ext.tabs.onRemoved.addListener(id=>{
 work.cancel(id);profile.forget(id);
 return atomic(()=>sweep(id)).catch(()=>{})
});
ext.runtime.onInstalled?.addListener(async({reason})=>{
 await CargoAccess.upgrade();
 if(reason==='install')await ext.runtime.openOptionsPage()
});
ext.permissions?.onRemoved?.addListener(change=>CargoAccess.onRemoved(change));
