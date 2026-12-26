'use strict';
// Adapters see the visible buyer list or an explicitly chosen file, never session data.
const CargoMarket=(()=>{
 const tb=location.hostname==='buyertrade.taobao.com';
 const source=tb?'taobao':'1688',name=tb?'Taobao':'1688',adapter=tb?CargoTaobao:Cargo1688;
 const code=tb?'tb':'a8';
 const validId=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,36}$/.test(s);
 const validAccount=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(s);
 const track=s=>typeof s==='string'&&/^[a-z0-9]{6,48}$/i.test(s);
 const field=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s);
 function photo(path){
  return typeof path==='string'&&path.length<=512&&/^https:\/\/(?:[a-z0-9-]+\.)+alicdn\.com\/[a-zA-Z0-9_.~%+/@,=-]+$/.test(path)&&!path.includes('..')?path:''
 }
 function parse(text){
  return JSON.parse(text,(_,v,ctx)=>typeof v==='number'&&Number.isInteger(v)&&!Number.isSafeInteger(v)&&ctx?.source?ctx.source:v)
 }
 async function identify(account,orderId,lineId){
  // Length-delimited by slash, which cannot occur in any component. The server verifies this.
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode([source,account,orderId,lineId].join('/')));
  return code+'-'+Array.from(new Uint8Array(hash,0,16),v=>v.toString(16).padStart(2,'0')).join('')
 }
 function normalize(row,account){
  const {orderId,lineId,date,original,sku='',qty,cny,paid,stage,parcels}=row;
  if(!paid||!validId(orderId)||!validId(lineId)||!field(original,512)||!original.trim()||!field(sku,512)||
     typeof date!=='string'||!/^20\d\d-\d\d-\d\d \d\d:\d\d:\d\d$/.test(date)||
     !Number.isInteger(qty)||qty<1||qty>9999||!Number.isInteger(cny)||cny<1||cny>999999999)return null;
  const item={market:source,account,orderId,lineId,date,original,sku,qty,cny,paid:true,
   path:photo(row.path),carrier:field(row.carrier,96)?row.carrier:'',tracking:track(row.tracking)?row.tracking.toUpperCase():''};
  for(const key of ['goodsId','skuId'])if(typeof row[key]==='string'&&/^[1-9]\d{0,31}$/.test(row[key]))item[key]=row[key];
  if(['waiting','transit','signed','completed','refunded'].includes(stage))item.stage=stage;
  if(parcels?.length){
   if(!Array.isArray(parcels)||parcels.length>100||!parcels.every(p=>track(p?.tracking)&&Number.isInteger(p.qty)&&p.qty>0&&field(p.carrier??'',96))||
      parcels.reduce((sum,p)=>sum+p.qty,0)!==qty)return null;
   const parts=parcels.map(p=>({tracking:p.tracking.toUpperCase(),carrier:p.carrier||'',qty:p.qty}))
     .sort((a,b)=>a.tracking<b.tracking?-1:a.tracking>b.tracking?1:0);
   if(new Set(parts.map(p=>p.tracking)).size!==parts.length)return null;
   item.tracking=parts[0].tracking;item.carrier=parts[0].carrier;
   if(parts.length>1)item.parcels=parts
  }
  return item
 }
 // Only ask for IDs from visible cards. Page messages are untrusted and
 // must still pass the same checks as a file, including payment and URLs.
 function lookup(ids){
  const wanted=new Set(ids.filter(validId)),orders=new Map();
  if(!wanted.size||typeof CustomEvent!=='function')return orders;
  function receive(event){
   if(typeof event.detail!=='string'||event.detail.length>4*1024*1024)return;
   try{
    const data=JSON.parse(event.detail);
    if(!Array.isArray(data))return;
    for(const order of data){
     const key=adapter.orderKey(order);
     if(wanted.has(key))orders.set(key,order)
    }
   }catch{/* A page may dispatch unrelated events with the same name. */}
  }
  function pageInfo(event){
   if(typeof event.detail!=='string'||event.detail.length>256)return;
   try{
    const data=JSON.parse(event.detail),info={};
    for(const key of ['index','pages','total','size']){
     if(Number.isSafeInteger(data[key])&&data[key]>0)info[key]=data[key]
    }
    orders.info=info
   }catch{}
  }
  document.addEventListener('cargo-xxl-market',receive);
  document.addEventListener('cargo-xxl-page-info',pageInfo);
  try{document.dispatchEvent(new CustomEvent('cargo-xxl-read-market',{detail:JSON.stringify([...wanted])}))}
  finally{
   document.removeEventListener('cargo-xxl-market',receive);
   document.removeEventListener('cargo-xxl-page-info',pageInfo)
  }
  return orders
 }
 // Only retain successful matches in the source tab. The ID includes the
 // marketplace, account label, parent order and line. Never enrich a file.
 const deliveries=new Map(),carriers=new Map();
 function remember(row,parcel){
  if(!tb||parcel?.orderId!==row.orderId||!track(parcel.tracking)||!field(parcel.carrier,96))return false;
  deliveries.set(row.id,{tracking:parcel.tracking,carrier:parcel.carrier,signed:parcel.signed===true});
  return true
 }
 function withDelivery(card){
  const parcel=card.canTrack&&deliveries.get(card.id);
  if(!parcel)return card;
  const row={...card.ready,tracking:parcel.tracking,carrier:parcel.carrier||card.ready.carrier};
  if(parcel.signed&&row.stage==='transit')row.stage='signed';
  return {...card,item:row,ready:row,canTrack:false}
 }
 async function snapshot(account,file,known){
  if(!validAccount(account))throw Error('Проверь метку аккаунта.');
  let page={};
  const result=file?adapter.fromJSON(file):adapter.scan(document,ids=>{
   const orders=lookup(ids);
   const visible=[...new Set(ids.filter(validId))];
   page={...orders.info,ids:visible,matched:orders.size};
   return orders
  });
  const items=new Map(),conflicts=new Set(),issues=[...result.issues];
  for(const raw of result.rows){
   const item=normalize(raw,account);
   if(!item){issues.push('Проверь реквизиты, цену и распределение по посылкам · '+(raw.orderId||'без номера'));continue}
   // Keep the key of a previously imported card if it had no native line ID.
   if(known&&validId(raw.previousLineId)&&known[await identify(account,item.orderId,raw.previousLineId)]&&
      !known[await identify(account,item.orderId,item.lineId)])item.lineId=raw.previousLineId;
   const key=item.orderId+'/'+item.lineId;
   if(items.has(key)&&JSON.stringify(item)!==JSON.stringify(items.get(key)))conflicts.add(key);
   items.set(key,item)
  }
  for(const key of conflicts){items.delete(key);issues.push('Две разные записи для одной позиции · '+key)}
  const cards=[];
  for(const row of items.values()){
   row.id=await identify(account,row.orderId,row.lineId);
   if(!tb&&!file){
    // Keep an exact match when the visible logistics popup closes.
    for(const box of row.parcels||[row]){
     if(!box.tracking)continue;
     const key=row.id+'/'+box.tracking;
     if(box.carrier)carriers.set(key,box.carrier);
     else box.carrier=carriers.get(key)||''
    }
    if(row.parcels)row.carrier=row.parcels[0].carrier
   }
   const confirm=!!result.review?.has(row.orderId);
   const eligible=tb&&!file&&(result.trackable?.has(row.orderId)||confirm)&&!row.tracking&&!row.parcels&&
    ['completed','transit','signed'].includes(row.stage);
   const viewer=!!eligible&&result.viewers?.has(row.orderId)===true;
   cards.push(withDelivery({item:row,ready:row,id:row.id,day:row.date.slice(0,10),canTrack:!!eligible,confirm,viewer}))
  }
  return {cards,page,issues}
 }
 function clear(){deliveries.clear();carriers.clear()}
 return {name,source,parse,snapshot,validAccount,identify,remember,withDelivery,clear}
})();
