// @ts-check
'use strict';
// Use independent limits for server probes, page plans and the shop's own client.
function createWorkQueue(){
 const limits={server:4,plans:4,parcels:3};
 const running={server:0,plans:0,parcels:0};
 const jobs=new Set(),lanes=new Map();
 const group={deliver:'server','dewu-transfer':'server','dewu-target':'server',plan:'plans','taobao-track':'parcels'};
 const separate=new Set(['destination','plan','dewu-target','uiFont','taobao-track']);
 function pump(){
  for(const job of jobs){
   if(job.started||job.previous&&jobs.has(job.previous))continue;
   const {pool,controller}=job;
   if(controller.signal.aborted){
    jobs.delete(job);
    if(lanes.get(job.lane)===job)lanes.delete(job.lane);
    continue
   }
   if(pool&&running[pool]>=limits[pool])continue;
   job.started=true;job.previous=null;
   if(pool)running[pool]++;
   const finish=()=>{
    if(pool)running[pool]--;
    jobs.delete(job);
    if(lanes.get(job.lane)===job)lanes.delete(job.lane);
    pump()
   };
   Promise.resolve().then(()=>{
    controller.signal.throwIfAborted();
    return job.run(controller.signal)
   }).then(value=>{finish();job.resolve(value)},error=>{finish();job.reject(error)})
  }
 }
 function submit(message,sender,run){
  const {type}=message,tab=sender.tab?.id??message.tabId;
  const owner=sender.documentId||sender.url;
  const lane=JSON.stringify([tab,sender.frameId,owner,separate.has(type)?type:'write']);
  const previous=lanes.get(lane);
  const key=type==='taobao-track'?message.orderId:
   type==='deliver'?message.origin:type==='dewu-transfer'?message.requestId:
   type==='plan'||type==='dewu-target'?type:null;
  if(key&&previous?.type===type&&previous.key===key&&!previous.controller.signal.aborted)return previous.promise;
  const job={controller:new AbortController(),lane,tab,owner,type,key,previous,pool:group[type],run,started:false};
  const promise=new Promise((resolve,reject)=>Object.assign(job,{resolve,reject}));
  Object.assign(job,{promise});jobs.add(job);lanes.set(lane,job);
  pump();
  return promise
 }
 function cancel(tab,owner=undefined,type=undefined){
  for(const job of jobs){
   if(job.tab!==tab||owner!==undefined&&job.owner!==owner||type&&type!==job.type)continue;
   job.controller.abort();
   // An SDK callback may arrive after cancellation. Keep its slot until it actually returns.
   job.resolve(CargoProtocol.failure('cancelled'));
   // Keep the ordering link for queued writes until the preceding mutation completes.
  }
  pump()
 }
 return {submit,cancel}
}
