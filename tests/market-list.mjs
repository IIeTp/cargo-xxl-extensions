// Feed the same synthetic list through the page and isolated scripts.
// The readers may enrich only an order currently displayed on this page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {parseHTML}=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:'linkedom');
const source=file=>fs.readFileSync(new URL('../firefox/'+file,import.meta.url),'utf8');
const manifest=JSON.parse(source('manifest.json'));
const id='8100000000000000001',extra='8100000000000000002',time='2026-03-09 16:04:23';
const shop=(oid,status)=>({idStr:oid,status,gmtCreate:time,orderEntries:[{entryId:oid,entryStatus:status,
 productName:'商品',mainSummImageUrl:'//cbu01.alicdn.com/a/photo_!!8.jpg',quantity:{realAmountStr:'1'},
 amount:'720',entryExtension:{trackingNo:'YT12345678',lgType:'SIGN'}}],
 gmtPayment:1234567890,sumPayment:'820',newStepOrders:[{paidFee:'820',payFee:'820'}],
 orderExtension:{stepOrderList:[{payStatus:6}]},buyerInfo:{name:'PRIVATE'}});
for(const taobao of [false,true]){
 const location=new URL(taobao?'https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm':
  'https://air.1688.com/app/ctf-page/trade-order-list/buyer-order-list.html');
 const html=taobao?`<div class="js-order-container" id="shopOrderContainer_${id}">订单号: ${id} 2026-03-09 交易成功
   <div class="order-item"><span class="item-title">商品</span> ×1</div>实付￥8.20</div>`:
  `<order-item data-order-id="${id}"><time>${time}</time><b class="order-status">Заказ выполнен</b>
    <div class="order-item-entry" data-entry-id="${id}"><span class="product-name">商品</span>
    <span class="quantity">1</span></div><b class="total-price">￥8.20</b></order-item>`;
 const {document,window}=parseHTML('<html><body>'+html+'</body></html>');
 const api=taobao?'mtop.taobao.order.queryboughtlistv2':'mtop.1688.trading.dataline.service';
 const endpoint='https://h5api.m.'+(taobao?'taobao':'1688')+'.com/h5/'+api+'/1.0/';
 let missingTrack=false,viewer='https://market.m.taobao.com/app/dinamic/pc-trade-logistics/home.html?orderId='+id+'&entrance=pc';
 const payload=paid=>({api,data:{data:taobao?{
  ['shopInfo_'+id]:{fields:{createTime:time,orderId:id,tradeTitle:paid?'交易成功':'待付款',sellerName:'PRIVATE'}},
  ['operations_'+id]:{events:{viewLogistic:[{fields:{url:viewer}}]}},
  ['orderItemInfo_'+id+'_'+id]:{events:{subAddBagAgain:[{fields:{mtopConfig:{data:{itemId:'1234',skuId:'3456'}}}}]},
   fields:{orderId:id,item:{itemId:'1234',title:'商品',quantity:'1',skuText:'XL',
    priceInfo:{actualTotalFee:'￥8.20'},pic:'//img.alicdn.com/a/photo_!!8.jpg'}}},
  ['orderPayment_'+id]:{fields:{actualFee:{value:'￥8.20'},pcPostFee:{value:'￥0.00'}}}
 }:{result:JSON.stringify({success:true,data:{data:[shop(id,paid?'success':'waitbuyerpay'),shop(extra,'success')]}},
  (key,value)=>key==='trackingNo'&&missingTrack?undefined:value)}}});
 class Xhr extends window.EventTarget{
  open(method,url){this.responseURL=url}
  send(){this.responseType='json';this.response=payload(true);this.status=200;this.dispatchEvent(new window.Event('load'))}
 }
 let requests=0;
 const host={XMLHttpRequest:Xhr,fetch:async(url,paid)=>{
  requests++;
  return {ok:true,url,clone:()=>({text:async()=>JSON.stringify(payload(paid))})}
 }};
 const scripts=manifest.content_scripts.filter(c=>c.matches.some(m=>location.href.startsWith(m.slice(0,-1))));
 const page=scripts.find(s=>s.world==='MAIN');
 assert.equal(page?.run_at,'document_start');
 const context={location,URL,document,CustomEvent:window.CustomEvent,TextEncoder,crypto:webcrypto};
 vm.runInNewContext(page.js.map(source).join('\n'),{...context,window:host});
 const isolated=scripts.find(s=>s.js.includes('market.js'));
 const adapter=vm.runInNewContext(isolated.js.slice(0,2).map(source).join('\n')+'\nCargoMarket',{...context,window});
 const read=()=>adapter.snapshot('main');
 const load=async(url,ok)=>{await host.fetch(url,ok);await new Promise(resolve=>setImmediate(resolve))};
 await load(endpoint.replace('h5api.m.','wrong.'),true);
 const before=(await read()).cards[0].ready;
 assert.equal(before.path,'');
 await load(endpoint,true);
 const result=await read();
 assert.equal(result.cards.length,1);
 const r=result.cards[0].ready;
 assert.equal(r.cny,820);
 assert.ok(r.path.endsWith('/a/photo_%21%218.jpg'));
 assert.equal(r.date,time);
 if(taobao){
  assert.equal(r.sku,'XL');
  assert.equal(r.skuId,'3456');
  assert.equal(r.lineId,id);
  const updated=await adapter.snapshot('main',null,{[before.id]:{refresh:false}});
  assert.equal(updated.cards[0].ready.id,before.id);
  assert.equal(updated.cards[0].ready.path,r.path);
  assert.equal(result.cards[0].canTrack,true);
  assert.equal(result.cards[0].viewer,true);
  assert.ok(!('viewer' in r));
  assert.ok(!JSON.stringify(result).includes('market.m.taobao.com'));
  const valid=viewer;
  for(viewer of [valid.replace(id,extra),valid.replace('market.m.','other.'),valid+'&orderId='+extra,valid.replace('home.html','other.html')]){
   await load(endpoint,true);
   assert.equal((await read()).cards[0].viewer,false)
  }
  viewer=valid;
  assert.ok(!adapter.remember(r,{orderId:extra,tracking:'SF12345678',carrier:'快递'}));
  assert.ok(adapter.remember(r,{orderId:id,tracking:'SF12345678',carrier:'快递'}));
  assert.equal((await read()).cards[0].ready.tracking,'SF12345678');
  assert.equal((await read()).cards[0].canTrack,false);
  assert.equal((await adapter.snapshot('another')).cards[0].ready.tracking,'');
  const file=await adapter.snapshot('main',payload(true));
  assert.equal(file.cards[0].ready.tracking,'');
  assert.equal(file.cards[0].viewer,false);
  assert.equal(file.cards[0].canTrack,false)
 }
 else {
  assert.equal(r.tracking,'YT12345678');
  // The list service may also resolve logistics popups. Match both IDs.
  function logistics(orderId,logisticsBillNo){
   const xhr=new host.XMLHttpRequest();
   xhr.open('POST',endpoint);xhr.responseType='json';xhr.status=200;
   xhr.response={api,data:{data:{result:{logisticsItems:[{orderId,logisticsBillNo,
    logisticsCompanyName:'中通快递',address:'PRIVATE'}]}}}};
   xhr.dispatchEvent(new window.Event('load'))
  }
  logistics(extra,'YT12345678');logistics(id,'YT99999999');
  assert.equal((await read()).cards[0].ready.carrier,'');
  logistics(id,'YT12345678');
  assert.equal((await read()).cards[0].ready.carrier,'中通快递');
  assert.ok(!JSON.stringify(await read()).includes('PRIVATE'))
 }
 assert.ok(!JSON.stringify(result).includes('PRIVATE'));
 await load(endpoint,false);
 assert.equal((await read()).cards.length,0);
 const xhr=new host.XMLHttpRequest();
 xhr.open('POST',endpoint);xhr.send();
 assert.equal((await read()).cards[0].ready.path,r.path);
 missingTrack=true;
 document.querySelector(taobao?'.order-item':'.order-item-entry').insertAdjacentHTML('beforeend',
  '<div class="parcel" data-qty="1">运单号：SF11122233 发货数量：1</div>');
 await load(endpoint,true);
 const combined=(await read()).cards[0].ready;
 assert.equal(combined.tracking,'SF11122233');
 assert.equal(combined.path,r.path);
 document.body.replaceChildren();
 assert.equal((await read()).cards.length,0);
 assert.equal(requests,taobao?8:4)
}
console.log('PASS: buyer list responses, visibility, payment refresh, no extra requests');
