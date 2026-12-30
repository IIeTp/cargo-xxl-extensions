'use strict';
// Page-side reader for the two order list representations used by pdd-status.
// MIT attribution and pinned reference in LICENSE-pdd-status.txt. No extension
// APIs in this world. Only collect the fields needed to identify order cards.
(()=>{
 if(location.origin!=='https://mobile.yangkeduo.com'||location.pathname!=='/orders.html')return;
 const offsets=new Map(),rows=[],encoded=[],batchSize=128;
 // Appends preserve offsets. Replacing a row invalidates the scroll
 // cursor, but only its own batch needs to be serialized again.
 let revision=0;
 // The initial page uses camelCase, the list responses use snake_case.
 // Convert the small, fixed set of field names once, never once per order.
 const aliases=new Map();
 function field(obj,key){
  if(obj?.[key]!=null)return obj[key];
  if(!aliases.has(key))aliases.set(key,key.replace(/_([a-z0-9])/g,(_,c)=>c.toUpperCase()));
  return obj?.[aliases.get(key)]
 }
 const str=(value,max=512)=>typeof value==='string'&&value.length<=max?value.trim():'';
 const num=value=>Number.isSafeInteger(value)?value:null;
 const idField=v=>(typeof v==='string'||Number.isSafeInteger(v))&&/^\d{1,32}$/.test(String(v))?String(v):'';
 // The first page may send orderAmount in yuan as text ("6.08" or "6"),
 // whereas numeric amounts are already hundredths. Check every supplied total.
 function orderPrice(o){
  const display=field(o,'display_amount'),cent=field(o,'order_amount_cent'),raw=field(o,'order_amount');
  const cny=display??cent??raw;
  if(!Number.isSafeInteger(cny)||cent!=null&&cent!==cny)return null;
  if(typeof raw!=='string')return raw==null||raw===cny?cny:null;
  const parts=raw.match(/^(\d{1,7})(?:\.(\d{1,2}))?$/);
  if(!parts)return null;
  const amount=Number(parts[1])*100+Number((parts[2]||'').padEnd(2,'0'));
  return amount===cny?cny:null
 }
 function project(order,id){
  const goods=field(order,'order_goods');
  if(!Array.isArray(goods)||goods.length!==1||!goods[0])
   return {id,time:num(field(order,'order_time')),multiple:Array.isArray(goods)&&goods.length>1};
  const item=goods[0];
  let photo;
  try{photo=new URL(str(field(item,'thumb_url'),2048),location.origin)}catch{photo=new URL(location.origin)}
  // The card and the structured list can name different mirrors of the same file.
  const allowed=['img.pddpic.com','himg.pddugc.com','t00img.yangkeduo.com'].includes(photo.hostname);
  const path=allowed&&!photo.port&&!photo.username&&!photo.password&&/^https?:$/.test(photo.protocol)?photo.pathname.slice(1):'';
  const total=orderPrice(order);
  return {
   id,goodsId:idField(field(item,'goods_id')),skuId:idField(field(item,'sku_id')),path:str(path),original:str(field(item,'goods_name')),sku:str(item.spec),
   qty:num(field(item,'goods_number')),cny:total??num(field(order,'display_amount')),
   different:total===null,
   time:num(field(order,'order_time')),status:num(field(order,'combined_order_status')),
   prompt:str(field(order,'order_status_prompt'),96),pay:num(field(order,'pay_status')),
   tracking:str(field(order,'tracking_number'),64),
   carrier:str(field(order,'shipping_company_name')||field(order,'shipping_company')||field(order,'shipping_name'),96)
  }
 }
 function remember(orders,initial=false){
  if(stopped)return;
  if(!Array.isArray(orders))return;
  for(const order of orders){
   try{
    const id=str(field(order,'order_sn'),31);
    // Initial data only fills gaps. A later list response always wins.
    if(!/^\d{6}-\d{10,24}$/.test(id)||initial&&offsets.has(id))continue;
    const row=project(order,id);
    const index=offsets.get(id)??rows.length;
    if(index<rows.length)revision++;
    else offsets.set(id,index);
    rows[index]=row;
    encoded[Math.floor(index/batchSize)]=null
   }catch{/* Ignore one malformed entry without affecting the site's own list. */}
  }
 }
 function initial(){
  try{remember(window.rawData?.ordersStore?.orders,true)}catch{}
 }
 document.addEventListener('cargo-xxl-read-list',event=>{
  if(stopped)return;
  initial();
  // A scroll reader may request the suffix after a previously confirmed
  // revision and length. Regular reads always start at the beginning.
  const cursor=typeof event.detail==='string'&&event.detail.match(/^(\d+):(\d+)$/);
  let skip=cursor&&Number(cursor[1])===revision?Number(cursor[2]):0;
  if(skip>rows.length)skip=0;
  const state=revision+':'+rows.length+':'+skip;
  document.dispatchEvent(new CustomEvent('cargo-xxl-list-state',{detail:state}));
  // Only strings cross the page/extension boundary. Never send order links,
  // addresses, account information or the complete original response.
  // Keep each synchronous message small without discarding earlier pages.
  // A suffix can start midway through a batch. Keep those one-off
  // serializations out of the cache used by full reads.
  for(let i=skip;i<rows.length;i+=batchSize){
   const detail=i%batchSize?JSON.stringify(rows.slice(i,i+batchSize)):
    (encoded[i/batchSize]??=JSON.stringify(rows.slice(i,i+batchSize)));
   document.dispatchEvent(new CustomEvent('cargo-xxl-list',{detail}))
  }
 });
 let stopped=false;
 document.addEventListener('cargo-xxl-stop',()=>{stopped=true;rows.length=encoded.length=0;offsets.clear()},{once:true});
 function isList(input){
  if(stopped)return false;
  try{
   const url=new URL(typeof input==='string'||input instanceof URL?input:input?.url,location.href);
   return url.origin===location.origin&&/^\/(?:proxy\/api\/)?(?:api\/)?aristotle\/order_list_v4\/?$/.test(url.pathname)
  }catch{return false}
 }
 function accept(text){
  if(typeof text==='string'&&text.length<=4194304){
   try{remember(JSON.parse(text)?.orders)}catch{}
  }
 }
 // The site initiates all requests. Read only the order-list payload; leave
 // the page's original request, return value and response stream untouched.
 if(typeof window.fetch==='function'){
  const fetchPage=window.fetch;
  window.fetch=function(...args){
   const promise=Reflect.apply(fetchPage,this,args);
   if(isList(args[0]))promise.then(response=>{
    if(response.ok&&isList(response.url))return response.clone().text().then(accept)
   }).catch(()=>{});
   return promise
  }
 }
 if(typeof window.XMLHttpRequest==='function'){
  const xhr=window.XMLHttpRequest.prototype,open=xhr.open;
  function onLoad(){
   try{
    if(this.status!==200||!isList(this.responseURL))return;
    if(this.responseType==='json')remember(this.response?.orders);
    else if(!this.responseType||this.responseType==='text')accept(this.responseText)
   }catch{}
  }
  xhr.open=function(...args){
   const result=Reflect.apply(open,this,args);
   if(isList(args[1]))this.addEventListener('load',onLoad,{once:true});
   return result
  }
 }
})();
