'use strict';
// Observe only the list already requested by the buyer page. Keep one
// projection per tab, without retaining requests or raw response objects.
(()=>{
 const tb=location.origin==='https://buyertrade.taobao.com'&&location.pathname.startsWith('/trade/itemlist/');
 if(!tb&&(location.origin!=='https://air.1688.com'||location.pathname!=='/app/ctf-page/trade-order-list/buyer-order-list.html'))return;
 const adapter=tb?CargoTaobao:Cargo1688;
 const endpoint=tb?'https://h5api.m.taobao.com/h5/mtop.taobao.order.queryboughtlistv2/1.0/':
  'https://h5api.m.1688.com/h5/mtop.1688.trading.dataline.service/1.0/';
 const current=new Map();
 let sequence=0;
 function isList(input){
  try{
   const url=new URL(typeof input==='string'?input:input?.url||input?.href,location.href);
   return url.origin+url.pathname===endpoint
  }catch{return false}
 }
 function remember(version,data){
  if(version!==sequence)return;
  current.clear();
  try{
   if(typeof data==='string'){
    if(data.length>4*1024*1024)return;
    data=JSON.parse(data)
   }
   for(const order of adapter.buyerOrders(data)||[]){
    const id=adapter.orderKey(order);
    if(id)current.set(id,order)
   }
  }catch{current.clear()}
 }
 const xhr=window.XMLHttpRequest?.prototype,open=xhr?.open;
 if(open)xhr.open=function(method,url){
  const res=Reflect.apply(open,this,arguments);
  if(isList(url)){
   const version=++sequence;
   this.addEventListener('load',()=>{
    if(version!==sequence||this.status!==200||!isList(this.responseURL))return;
    if(['','text','json'].includes(this.responseType))remember(version,this.response)
   },{once:true})
  }
  return res
 };
 const fetch=window.fetch;
 if(fetch)window.fetch=function(input){
  const result=Reflect.apply(fetch,this,arguments);
  if(isList(input)){
   const version=++sequence;
   result.then(async response=>{
    if(version===sequence&&response.ok&&isList(response.url))remember(version,await response.clone().text())
   }).catch(()=>{})
  }
  return result
 };
 document.addEventListener('cargo-xxl-read-market',event=>{
  if(!current.size||typeof event.detail!=='string'||event.detail.length>65536)return;
  try{
   const ids=JSON.parse(event.detail);
   if(!Array.isArray(ids))return;
   const orders=[...new Set(ids)].map(id=>current.get(id)).filter(Boolean);
   document.dispatchEvent(new CustomEvent('cargo-xxl-market',{detail:JSON.stringify(orders)}))
  }catch{/* Ignore unrelated page events. */}
 })
})();
