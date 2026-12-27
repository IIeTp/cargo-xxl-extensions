'use strict';
// A single projection of selected orders for both JSON and the Cargo preview.
// Keep counters independent of DOM lifetime and update only the affected order.
function createDewuSelection(positiveInteger){
 const chosen=new Set();
 const stats={total:0,tracked:0,settled:0,failed:0,issues:0};
 const prior=new Map();
 function refresh(entry){
  const before=prior.get(entry);
  const next=chosen.has(entry)?{
   total:Number(entry.desc.value),
   tracked:Number(entry.hasTrack),
   settled:Number(entry.jobs.every(job=>job.state==='done'||job.state==='error')),
   failed:Number(entry.failed),
   issues:Number(entry.failed||entry.conflict)
  }:null;
  if(!before&&!next)return;
  for(const key of Object.keys(stats))stats[key]+=(next?.[key]||0)-(before?.[key]||0);
  if(next)prior.set(entry,next);
  else prior.delete(entry)
 }
 function clear(){
  chosen.clear();prior.clear();
  for(const key of Object.keys(stats))stats[key]=0
 }
 const chinaParts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',dateStyle:'short',timeStyle:'medium',hourCycle:'h23'});
 function photoLink(url){
  if(typeof url!=='string')return null;
  try{
   const u=new URL(url.startsWith('//')?'https:'+url:url);
   if(!u.port&&u.protocol==='https:'&&/\.(poizon|dewu)\.com$/i.test(u.hostname)&&!u.username&&!u.password)
    return u.origin+u.pathname
  }catch{}
  return null
 }
 function exportOrder(e){
  const jobs=new Map(e.ids.map(id=>[id,{}]));
  for(const job of e.jobs)jobs.get(job.id)[job.kind]=job;
  const shipments=e.ids.map(id=>{
   const {detail,trace}=jobs.get(id);
   const a=detail?.result?.number,b=trace?.result?.number;
   const conflict=Boolean(a&&b&&a!==b);
   return {subOrderId:id,tracking:conflict?null:b||a||null,
    carrier:conflict?null:trace?.result?.carrier||detail?.result?.carrier||null,
    receivedInChina:conflict?null:trace?.result?.received??null,
    trackingConflict:conflict,detail:detail?.state,trace:trace?.state}
  });
  return {orderId:e.number,createdChina:e.timestamp?chinaParts.format(new Date(e.timestamp)):null,
   status:e.desc.raw,paidCny100:Number(e.desc.value),
   items:e.items.map(p=>({subOrderId:p.subOrderId||(e.ids.length===1?e.ids[0]:null),goodsId:p.goodsId,skuId:p.skuId,
    original:p.title,sku:typeof p.props==='string'?p.props:null,articleNumber:p.article||null,qty:positiveInteger(p.qty),
    listedUnitCny100:positiveInteger(p.price),photo:photoLink(p.src)})),shipments}
 }

 const snapshot=()=>({format:'cargo-xxl/dewu-review',version:1,market:'dewu',timeZone:'Asia/Shanghai',
   orders:Array.from(chosen,exportOrder)});
 return {chosen,stats,refresh,clear,snapshot}
}
