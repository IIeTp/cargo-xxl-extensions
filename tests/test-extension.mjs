// Run with Node and linkedom (or pass the path to its standalone worker.js).
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
const {parseHTML}=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:'linkedom');
const source=file=>fs.readFileSync(new URL('../firefox/'+file+'.js',import.meta.url),'utf8');
const read=vm.runInNewContext(source('extract')+'\nCargoPdd',{URL});
const listCard=(i,status='交易成功')=>`<div data="${i}"><span data-test="店铺名称">商店</span>
<p data-test="订单状态">${status}</p>
<div><div data-test="商品图片"><img src="https://img.pddpic.com/goods/a${i}.jpg?imageMogr2/thumbnail/375x"></div>
<div><p><span data-test="商品名称">Test product ${i}</span></p><p><span>×1，</span>Large; Blue</p></div></div>
<span>￥11.08</span><div>实付</div><div>￥6.08</div></div>`;
const list=listCard(1)+listCard(2)+listCard(3,'交易已取消')+listCard(4,'退款成功');
const html=content=>parseHTML('<html><head></head><body>'+content+'</body></html>');
const data=read.list(html(list).document);
assert.equal(data.length,4);
assert.equal(data[0].item.cny,608);
assert.equal(data[0].item.path,'goods/a1.jpg');
{
 // A nested list's outer status may come before both cards. Each card
 // must still use its own first status, including after a synchronous edit.
 const card=listCard(1).replace('交易成功</p>','交易成功</p><p data-test="订单状态">退款成功</p>');
 const doc=html('<section><p data-test="订单状态">交易已取消</p>'+card+listCard(2,'待发货')+'</section>').document;
 const proto=doc.defaultView.Element.prototype,query=proto.querySelector;
 let visits=0;
 proto.querySelector=function(selector){
  if(selector==='[data-test="订单状态"]')visits++;
  return query.call(this,selector)
 };
 try{
  const first=read.list(doc);
  assert.equal(first.length,2);
  assert.equal(first[0].item.status,'交易成功');
  assert.equal(first[1].item.status,'待发货');
  const lookups=visits;
  assert.ok(lookups>0);
  assert.equal(read.list(doc)[0].item.status,'交易成功');
  assert.equal(visits,lookups,'an unchanged tree needs no additional selector searches');
  const second=doc.querySelector('[data="2"]'),updated=second.cloneNode(true);
  updated.querySelector('[data-test="订单状态"]').textContent='已签收';
  second.replaceWith(updated);
  await Promise.resolve();
  assert.deepEqual(Array.from(read.list(doc),x=>x.item.status),['交易成功','已签收']);
  // linkedom reports document as the mutation target. The browser test
  // checks how many fields the real parent permits us to reuse.
  const firstCard=doc.querySelector('[data="1"]');
  firstCard.before(updated);
  assert.deepEqual(Array.from(read.list(doc),x=>x.item.status),['已签收','交易成功']);
  updated.remove();
  updated.querySelector('[data-test="订单状态"]').replaceWith(second.querySelector('[data-test="订单状态"]'));
  firstCard.after(updated);
  assert.deepEqual(Array.from(read.list(doc),x=>x.item.status),['交易成功','待发货']);
  const reordered=visits;
  const status=doc.querySelectorAll('[data-test="订单状态"]')[1];
  status.firstChild.data='待收货';
  assert.equal(read.list(doc)[0].item.status,'待收货');
  status.remove();
  assert.equal(read.list(doc)[0].item.status,'退款成功');
  assert.ok(visits>reordered);
  doc.querySelector('[data-test="商品名称"]').removeAttribute('data-test');
  assert.equal(read.list(doc).length,1);
  const img=doc.querySelectorAll('img')[1];
  img.setAttribute('src','https://img.pddpic.com/goods/new.jpg');
  assert.equal(read.list(doc)[0].item.path,'goods/new.jpg')
 }finally{proto.querySelector=query}
}
for(const [src,expected] of [
 ['https://img.pddpic.com/ok/one-2.q.png?resize=48#hash','ok/one-2.q.png'],
 ['//img.pddpic.com/ok/photo.jpg','ok/photo.jpg'],
 ['https://img.pddpic.com:443/ok/photo.jpg','ok/photo.jpg'],
 ['https://himg.pddugc.com/ok/photo.jpeg?foo=123','ok/photo.jpeg'],
 ['https://t00img.yangkeduo.com/ok/photo.jpeg','ok/photo.jpeg'],
 ['https://himg.pddugc.com.example.org/ok/photo.jpeg',''],
 ['https://other.pddugc.com/ok/photo.jpeg',''],
 ['https://user@t00img.yangkeduo.com/ok/photo.jpeg',''],
 ['https://img.pddpic.com.example.org/ok/photo.jpg',''],
 ['https://img.pddpic.com@example.org/ok/photo.jpg',''],
 ['https://img.pddpic.com:444/ok/photo.jpg',''],
 ['https://img.pddpic.com/ok//photo.jpg',''],
 ['https://img.pddpic.com/ok/%2Fphoto.jpg',''],
 ['https://img.pddpic.com/ok/a..jpg',''],
 ['https://img.pddpic.com/ok/'+('p'.repeat(510)),'']
]){
 const doc=html(listCard(1)).document;
 doc.querySelector('img').setAttribute('src',src);
 assert.equal(read.list(doc)[0].item.path,expected,src)
}
assert.equal(data[0].item.sku,'Large; Blue');
assert.equal(data.filter(c=>c.ready).length,0);
assert.equal(read.list(html(listCard(1)+listCard(1)).document).filter(c=>!c.reason).length,0);
assert.equal(read.cents('商品￥31.8 实付 ￥5 (免运费)'),500);
assert.equal(read.cents('实付 ￥33.9'),3390);
assert.equal(read.cents('￥12.55'),0);
const manifest=JSON.parse(fs.readFileSync(new URL('../firefox/manifest.json',import.meta.url)));
manifest.content_scripts.push(...JSON.parse(fs.readFileSync(new URL('../firefox/readers.json',import.meta.url))));
assert.equal(manifest.name,'Cargo XXL');
for(const icon of [...Object.values(manifest.icons),...Object.values(manifest.action.default_icon)]){
 const svg=fs.readFileSync(new URL('../firefox/'+icon,import.meta.url),'utf8');
 assert.match(svg,/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
 assert.doesNotMatch(svg,/<script|href=|url\(/)
}
assert.ok(!JSON.stringify(manifest).includes('/order.html'));
assert.equal(read.detail,undefined);
assert.doesNotMatch(source('panel'),/history\.back|location\.(?:href|assign|replace)|\/order\.html/);
const ordersUrl='https://mobile.yangkeduo.com/orders.html';
const pathList='/proxy/api/api/aristotle/order_list_v4';
function structured(i,patch={}){
 return {orderSn:'260311-'+String(i).padStart(15,'0'),trackingNumber:'JT'+String(i).padStart(13,'0'),
  orderTime:Date.parse('2026-03-11T05:45:00Z')/1000,displayAmount:608,combinedOrderStatus:4,
  orderStatusPrompt:'交易成功',payStatus:2,shippingName:'极兔速递',
  orderGoods:[{goodsName:'Test product '+i,goodsNumber:1,spec:'Large; Blue',thumbUrl:'https://img.pddpic.com/goods/a'+i+'.jpg?imageMogr2/thumbnail/325x'}],
  ...patch}
}
function snake(o){
 if(Array.isArray(o))return o.map(snake);
 if(!o||typeof o!=='object')return o;
 return Object.fromEntries(Object.entries(o).map(([k,v])=>[k.replace(/[A-Z]/g,x=>'_'+x.toLowerCase()),snake(v)]))
}
function pageSource(page,orders=[]){
 const {document,window}=page;
 const events=[],encoded=[];
 class XHR extends window.EventTarget{
  open(method,url){this.responseURL=new URL(url,ordersUrl).href}
  send(data,type='json'){
   this.status=200;this.responseType=type;
   if(type==='json')this.response=data;else this.responseText=JSON.stringify(data);
   this.dispatchEvent(new window.Event('load'))
  }
 }
 let payload=[],clones=0;
 const main={rawData:{ordersStore:{orders}},XMLHttpRequest:XHR,fetch:async url=>{
  const data=payload;
  return {ok:true,url:new URL(url,ordersUrl).href,clone(){clones++;return {text:async()=>JSON.stringify({orders:data})}},json:async()=>({orders:data})}
 }};
 const location=new URL(ordersUrl);
 document.addEventListener('cargo-xxl-list',e=>events.push(e.detail));
 const json={parse:JSON.parse,stringify(value){
  if(Array.isArray(value))encoded.push(value.length);
  return JSON.stringify(value)
 }};
 vm.runInNewContext(source('orders-page'),{window:main,document,URL,location,CustomEvent:window.CustomEvent,JSON:json});
 let decoded=0;
 const reader=vm.runInNewContext(source('extract')+'\nCargoPdd',{URL,Event:window.Event,
  JSON:{stringify:JSON.stringify,parse:value=>{decoded++;return JSON.parse(value)}}});
 return {events,encoded,decoded:()=>decoded,read:()=>reader.list(document),watch:()=>reader.watch(document,new Map()),clones:()=>clones,
  xhr(data,type='json',path=pathList){const x=new main.XMLHttpRequest();x.open('POST',path);x.send({orders:data},type)},
  async fetch(data,path=pathList){
   payload=data;
   const response=await main.fetch(path);
   assert.equal((await response.json()).orders,data);
   await wait(1)
  }}
}
// Legacy product images sometimes use different CDN aliases in the DOM
// and order list. Compare the full path, even when the host changes.
for(const [host,dom] of [['t00img.yangkeduo.com','img.pddpic.com'],['himg.pddugc.com','himg.pddugc.com']]){
 const row=structured(1);
 const goods=row.orderGoods[0];
 goods.thumbUrl=goods.thumbUrl.replace('img.pddpic.com',host);
 const model=pageSource(html(listCard(1).replace('img.pddpic.com',dom)),[row]);
 assert.equal(model.read()[0].ready.path,'goods/a1.jpg');
 goods.thumbUrl=goods.thumbUrl.replace('a1.jpg','a2.jpg');
 model.xhr([snake(row)]);assert.equal(model.read()[0].ready,null);
 goods.thumbUrl='https://'+host+'.example.org/goods/a1.jpg';
 model.xhr([snake(row)]);assert.equal(model.read()[0].ready,null)
}
const first=structured(1,{address:'DO_NOT_COPY',mall:{note:'DO_NOT_COPY'}});
const second=structured(2);
const sources=pageSource(html(list),[first]);
assert.deepEqual(sources.read().map(c=>!!c.ready).join(), 'true,false,false,false');
const quick=sources.read()[0].ready;
assert.equal(quick.date,'2026-03-11 13:45:00');assert.equal(quick.tracking,first.trackingNumber);
assert.equal(quick.cny,608);assert.equal(quick.path,'goods/a1.jpg');
assert.equal(sources.events.at(-1).includes('DO_NOT_COPY'),false);
await sources.fetch([second],'/other');
await sources.fetch([second],'https://example.org'+pathList);
assert.equal(sources.clones(),0);
sources.xhr([second],'json','/unrelated');
assert.equal(sources.read()[1].ready,null);
await sources.fetch([snake(second)],pathList+'?page=2');
assert.equal(sources.clones(),1);assert.equal(sources.read()[1].ready.id,second.orderSn);
sources.xhr([snake(structured(2,{trackingNumber:''}))],'text');
assert.equal(sources.read()[1].ready.tracking,'');
sources.xhr([snake(second)]);
assert.equal(sources.read()[1].ready.tracking,second.trackingNumber);
// The first ten orders on the live page have a decimal yuan string AND
// integer hundredths. Additional pages can use a numeric order_amount.
for(const patch of [{orderAmount:'6.08',orderAmountCent:608},{orderAmount:'6.08'},
 {orderAmount:608,orderAmountCent:608},{displayAmount:null,orderAmountCent:608,orderAmount:'6.08'}]){
 const order=structured(1,patch);
 const model=pageSource(html(listCard(1)),[order]);
 assert.equal(model.read()[0].ready?.cny,608);
 model.xhr([snake(order)]);
 assert.equal(model.read()[0].ready?.cny,608)
}
for(const patch of [{orderAmount:'6.08',orderAmountCent:609},{orderAmount:'6.09',orderAmountCent:608},
 {orderAmount:'6.080'},{orderAmount:'6e0'},{orderAmount:'608'}, {orderTime:0},{displayAmount:610},{orderAmount:509},{combinedOrderStatus:5},
 {trackingNumber:'bad'},{orderStatusPrompt:'退款成功'},{payStatus:0},{orderGoods:[...first.orderGoods,...first.orderGoods]}]){
 const model=pageSource(html(list),[structured(1,patch)]);
 assert.equal(model.read()[0].ready,null,JSON.stringify(patch))
}
assert.equal(pageSource(html(list),[first,{...first,orderSn:second.orderSn}]).read()[0].ready,null);
{
 // The review prompt is a card label, not evidence of payment or delivery.
 const card=listCard(1,'待评价');
 for(const prompt of ['待评价','交易成功','']){
  const row=structured(1,{orderStatusPrompt:prompt});
  const model=pageSource(html(card),[row]);
  assert.equal(model.read()[0].ready?.stage,'completed');
  model.xhr([snake({...row,combinedOrderStatus:3,orderStatusPrompt:'待收货'})]);
  assert.equal(model.read()[0].ready?.stage,'transit');
  model.xhr([snake({...row,orderStatusPrompt:'包裹已签收'})]);
  assert.equal(model.read()[0].ready?.stage,'signed')
 }
 for(const patch of [{payStatus:0},{payStatus:4},{combinedOrderStatus:5},{combinedOrderStatus:8},
  {orderStatusPrompt:'退款中'},{orderStatusPrompt:'交易已取消'},{orderAmountCent:609},{displayAmount:609}])
  assert.equal(pageSource(html(card),[structured(1,patch)]).read()[0].ready,null,JSON.stringify(patch));
 assert.equal(pageSource(html(listCard(1,'待评价退款中')),[first]).read()[0].ready,null)
}
{
 const refund=structured(1,{combinedOrderStatus:7,orderStatusPrompt:'退款成功',payStatus:4,trackingNumber:''});
 const card=listCard(1,'退款成功');
 const returned=pageSource(html(card),[refund]).read()[0].ready;
 assert.equal(returned.stage,'refunded');assert.equal(returned.cny,608);
 assert.equal(returned.tracking,'');
 for(const change of [{payStatus:2},{payStatus:0},{orderStatusPrompt:'退款中'},{combinedOrderStatus:4},{orderAmount:299}])
  assert.equal(pageSource(html(card),[{...refund,...change}]).read()[0].ready,null);
 for(const status of ['退款中','部分退款成功','交易已取消','交易成功'])
  assert.equal(pageSource(html(listCard(1,status)),[refund]).read()[0].ready,null);
 const repeated=pageSource(html(card+listCard(1)),[refund,{...first,orderSn:second.orderSn}]);
 assert.equal(repeated.read().map(c=>c.ready.stage).join(','),'refunded,completed')
}
const copies=pageSource(html(listCard(1)+listCard(1)),[first,{...first,orderSn:second.orderSn,trackingNumber:second.trackingNumber}]);
assert.equal(copies.read().map(c=>c.ready.tracking).join(','),[first.trackingNumber,second.trackingNumber].join(','));
// The waiting loop must wake for either half of the list, even if a change
// affects an existing order and the number of cards stays constant.
{
 const page=html(listCard(1,'待收货'));
 const rows=[structured(1,{combinedOrderStatus:3})];
 const model=pageSource(page,rows),watch=model.watch();
 const original=watch.read();
 assert.equal(original.cards[0].ready.stage,'transit');
 for(let i=0;i<7;i++)assert.equal(watch.read(),original);
 assert.equal(model.events.length,1,'idle polls should not copy the whole list');
 model.xhr([snake({...rows[0],trackingNumber:'UPDATED00001'})]);
 assert.equal(watch.read().cards[0].ready.tracking,'UPDATED00001');
 await model.fetch([snake({...rows[0],orderStatusPrompt:'已签收'})]);
 assert.equal(watch.read().cards[0].ready.stage,'signed');
 model.xhr([snake({...rows[0],displayAmount:721})]);
 assert.ok(!watch.read().cards.some(c=>c.ready),'price mismatch must not be selectable');
 model.xhr(rows);
 const status=page.document.querySelector('[data-test="订单状态"]');
 status.textContent='已妥投';
 assert.equal(watch.read().cards[0].ready.stage,'signed');
 status.textContent='交易已取消';
 await wait(1);
 assert.ok(!watch.read().cards.some(c=>c.ready));
 page.document.body.innerHTML=listCard(2);
 assert.ok(!watch.read().cards.some(c=>c.ready));
 rows.push(second);
 assert.equal(watch.read().cards.find(c=>c.ready).ready.id,second.orderSn);
 watch.close()
}
{
 const page=html(listCard(1)),rows=[first];
 const model=pageSource(page,rows),watch=model.watch();
 assert.equal(watch.read().cards.length,1);
 page.document.body.insertAdjacentHTML('beforeend',listCard(2));
 rows.push(second);
 assert.equal(watch.read().cards.length,2);
 assert.deepEqual(JSON.parse(model.events.at(-1)).map(r=>r.id),[second.orderSn]);
 const changed=structured(1,{trackingNumber:'CHANGED00001'});
 model.xhr([changed,structured(3)]);
 page.document.body.insertAdjacentHTML('beforeend',listCard(3));
 const orders=watch.read().cards.map(c=>c.ready);
 assert.equal(orders[0].tracking,changed.trackingNumber);
 assert.equal(orders.length,3);
 assert.equal(JSON.parse(model.events.at(-1)).length,3);
 // Adding a lookalike to the end of the DOM must invalidate a unique match.
 page.document.body.insertAdjacentHTML('beforeend',listCard(2));
 assert.ok(!watch.read().cards.some(c=>c.ready?.id===second.orderSn));
 watch.close();
 assert.equal(model.read()[0].ready.tracking,changed.trackingNumber);
 assert.equal(JSON.parse(model.events.at(-1)).length,3,'manual read uses the complete list')
}
// Every manual read sends all projected fields. Only modified batches need
// to be encoded again, independent of the scrolling reader's offset.
{
 const rows=Array.from({length:260},(_,i)=>structured(i+1));
 const model=pageSource(html(listCard(129)),rows);
 assert.equal(model.read()[0].ready.id,rows[128].orderSn);
 const firstRead=model.events.slice();
 assert.deepEqual(model.encoded,[128,128,4]);
 model.read();
 assert.deepEqual(model.events.slice(3),firstRead);
 assert.deepEqual(model.encoded,[128,128,4]);
 assert.equal(model.decoded(),3,'identical full reads reuse the validated structured index');
 const watch=model.watch();
 watch.read();
 rows.push(structured(261));
 assert.equal(watch.read().dates.size,261);
 assert.deepEqual(JSON.parse(model.events.at(-1)).map(r=>r.id),[rows[260].orderSn]);
 watch.close();
 model.read();
 assert.deepEqual(model.encoded,[128,128,4,1,5]);
 model.xhr([structured(129,{trackingNumber:'CHANGED00001'})]);
 assert.equal(model.read()[0].ready.tracking,'CHANGED00001');
 assert.deepEqual(model.encoded,[128,128,4,1,5,128]);
 assert.equal(model.events.at(-3),firstRead[0]);
 assert.deepEqual(model.events.slice(-3).flatMap(batch=>JSON.parse(batch).map(r=>r.id)),rows.map(row=>row.orderSn));
}
// Full refreshes must recheck both the DOM and every payload, even when
// the page advertises the same revision and size.
{
 const page=html(listCard(1)),model=pageSource(page,[first]);
 assert.ok(model.read()[0].ready);
 const price=page.document.querySelector('[data="1"]').lastElementChild;
 price.textContent='￥7.08';
 assert.equal(model.read()[0].ready,null);
 price.textContent='￥6.08';
 const replace=event=>{
  if(event===replacement)return;
  event.stopImmediatePropagation();
  const [row]=JSON.parse(event.detail);
  replacement=new page.window.CustomEvent('cargo-xxl-list',{detail:JSON.stringify([{...row,cny:708}])});
  page.document.dispatchEvent(replacement)
 };
 let replacement;
 page.document.addEventListener('cargo-xxl-list',replace);
 assert.equal(model.read()[0].ready,null);
 page.document.removeEventListener('cargo-xxl-list',replace);
 assert.ok(model.read()[0].ready);
 const drop=event=>event.stopImmediatePropagation();
 page.document.addEventListener('cargo-xxl-list',drop);
 assert.equal(model.read()[0].ready,null);
 page.document.removeEventListener('cargo-xxl-list',drop);
 assert.ok(model.read()[0].ready)
}
// Simulate a lost batch. Keep the selection unavailable until a complete
// rescan confirms the missing suffix and its total number of rows.
{
 const page=html(listCard(1)),rows=[first],model=pageSource(page,rows);
 const watch=model.watch();
 assert.equal(watch.read().cards[0].ready.id,first.orderSn);
 page.document.body.insertAdjacentHTML('beforeend',listCard(2));
 rows.push(second);
 const drop=event=>event.stopImmediatePropagation();
 page.document.addEventListener('cargo-xxl-list',drop);
 assert.equal(watch.read().cards.filter(r=>r.ready).length,0);
 page.document.removeEventListener('cargo-xxl-list',drop);
 assert.equal(watch.read().cards.filter(r=>r.ready).length,2);
 assert.equal(JSON.parse(model.events.at(-1)).length,2);
 watch.close()
}
console.log('PASS: idle waits, append-only batches, DOM changes, lost chunks, duplicates, tracking and price changes.');
const unshipped=pageSource(html(listCard(1,'待发货')),[structured(1,{combinedOrderStatus:2,orderStatusPrompt:'待发货',trackingNumber:''})]);
assert.equal(unshipped.read()[0].ready.tracking,'');
console.log('PASS: initial data, scrolling via XHR and fetch, tracking, paid price, incomplete and ambiguous rows, no unrelated responses.');

// Emulate runtime.onMessage, including the asynchronous reply channel.
function channel(listener){
 return (message,sender)=>new Promise(resolve=>{
  if(listener(message,sender,resolve)!==true)resolve()
 })
}
const memory={},listen={},created=[];
const session={get:async k=>structuredClone(k?{[k]:memory[k]}:memory),
 set:async v=>{Object.assign(memory,structuredClone(v))},remove:async k=>{for(const n of [k].flat())delete memory[n]}};
let server,online=true,allowed=true,registered=[],probes=0;
const browser={storage:{session,local:{get:async()=>({server})}},runtime:{getURL:name=>'moz-extension://test/'+name,onMessage:{addListener:fn=>listen.send=channel(fn)}},
 permissions:{contains:async()=>allowed},
 scripting:{getRegisteredContentScripts:async()=>registered,registerContentScripts:async items=>{registered=items}},
 tabs:{onRemoved:{addListener:fn=>listen.close=fn},create:async opts=>{created.push(opts.url);return {id:22}}}};
const probe=async(url,options)=>{
 probes++;
 assert.equal(url,(server||'http://127.0.0.1:8777')+'/api/health');
 assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
 if(online==='hold')await new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));
 if(!online)throw Error('offline');
 return Response.json({service:'cargo-xxl',protocol:1})
};
vm.runInNewContext(source('protocol')+'\n'+source('server')+'\n'+source('work')+'\n'+source('profile')+'\n'+source('background'),{browser,URL,crypto,fetch:probe,AbortSignal,AbortController});
let root,navigations=0;
function visit(content,rows,url=ordersUrl){
 const page=html(content),model=url===ordersUrl?pageSource(page,rows):null;
 const {document,window}=page;
 const original=document.createElement.bind(document);
 document.createElement=(...args)=>{
  const e=original(...args);
  if(e.tagName==='DIV'){const attach=e.attachShadow.bind(e);e.attachShadow=o=>root=attach(o)}
  return e
 };
 const sender={frameId:0,tab:{id:5},url};
 const client={runtime:{sendMessage:m=>listen.send(m,sender),onMessage:{addListener(){}}}};
 document.addEventListener('click',()=>navigations++);
 const ctx=vm.createContext({browser:client,document,window,Event:window.Event,location:new URL(url),URL,crypto,TextEncoder,setTimeout:fn=>setTimeout(fn,1)});
 const scripts=manifest.content_scripts.find(script=>script.js.includes('panel.js')&&script.matches.some(pattern=>url.startsWith(pattern.slice(0,-1)))).js;
 for(const file of scripts)vm.runInContext(source(file.slice(0,-3)),ctx,{filename:file});
 return {page,model}
}
async function press(label){
 for(let attempt=0;attempt<120;attempt++){
  const button=Array.from(root?.querySelectorAll('button')||[]).find(el=>el.textContent===label);
  if(button&&!button.disabled){await button.onclick({isTrusted:true});return}
  await wait(10)
 }
 throw Error('Missing button '+label+' · '+root.querySelector('section').textContent)
}
const notList={tab:{id:5},frameId:0,url:'https://mobile.yangkeduo.com/order.html'};
const openOrders={type:'open-orders'};
assert.equal(await listen.send(openOrders,notList),undefined);
assert.equal(await listen.send(openOrders,{url:browser.runtime.getURL('popup.html')}),true);
assert.equal(created.pop(),ordersUrl);
const opened={tab:{id:22},frameId:0,url:ordersUrl};
assert.equal(await listen.send({type:'intent'},opened),true);
assert.equal(await listen.send({type:'intent'},opened),false);
assert.deepEqual(memory,{});
assert.equal(await listen.send({type:'put',rows:[first]},notList),undefined);
visit(list,[]);
await press('Cargo XXL');
assert.ok(!Array.from(root.querySelectorAll('button')).some(el=>el.textContent==='Собрать выбранные'));
assert.deepEqual(memory,{});
const refreshed=visit(list,[first,structured(2,{trackingNumber:''})]);
await press('Cargo XXL');await press('Выбрать все');
assert.equal(root.querySelector('h2').textContent,'Cargo XXL');
assert.equal(root.querySelectorAll('.brand path').length,6);
assert.ok(root.querySelector('[aria-label="Обновить"]'));
const thumb=root.querySelector('.thumbnail img');
assert.match(thumb.src,/^https:\/\/img.pddpic.com\/goods\/a1/);
assert.match(thumb.src,/thumbnail\/200x$/);
assert.equal(root.querySelectorAll('.items .stage').length,2);
assert.equal(root.querySelectorAll('.items .meta time').length,2);
assert.equal(root.querySelectorAll('.items input').length,2);
thumb.onerror();
assert.ok(root.querySelector('.thumbnail svg'));
assert.match(root.querySelector('section').textContent,/С треком 1 · Без трека 1/);
const persistSession=session.set;
session.set=async()=>{throw Error('QUOTA_BYTES')};
await press('Собрать выбранные');
assert.match(root.querySelector('[role="alert"]').textContent,/Не хватило памяти/);
assert.match(root.querySelector('.fallback').textContent,/Скачать JSON/);
session.set=persistSession;
await press('Собрать выбранные');
assert.equal(memory['list-5'].rows[1].tracking,'');
assert.equal(memory['list-5'].rows.length,2);
assert.equal(navigations,0);
refreshed.model.xhr([snake(second)]);
await press('Очистить и начать заново');await press('Выбрать все');await press('Собрать выбранные');
assert.equal(probes,0);
online='hold';
const attempt=press('Передать в Cargo XXL');
await wait(15);
assert.ok(root.querySelector('progress[aria-label="Передача заказов"]'));
await press('Остановить передачу');await attempt;
assert.equal(created.length,0);
assert.ok(memory['list-5']);
assert.match(root.querySelector('section').textContent,/остановлена/i);
online=false;
await press('Передать в Cargo XXL');
assert.equal(created.length,0);assert.match(root.textContent||root.querySelector('section').textContent,/Нет связи/);
assert.ok(root.querySelector('section').textContent.includes('Настройки подключения'));
online=true;
await press('Повторить передачу');
assert.equal(navigations,0);
assert.equal(created.length,1);
const url=new URL(created[0]),packet=url.hash.slice('#pdd-import-'.length),request={type:'receive',packet};
assert.equal(url.origin,'http://127.0.0.1:8777');
async function receive(id,link){return listen.send(request,{frameId:0,tab:{id},url:link})}
assert.equal(await receive(99,url.href),undefined);
assert.equal(await receive(22,'http://127.0.0.1:9999/'),undefined);
const rows=await receive(22,url.href);
assert.equal(rows.length,2);
assert.equal(rows[1].tracking,'JT0000000000002');
const inbox=html('<textarea id="pddInbox" data-ready="yes"></textarea>');
let parsed;
inbox.document.querySelector('textarea').oninput=e=>{parsed=JSON.parse(e.target.value)};
await vm.runInNewContext(source('protocol')+'\n'+source('deliver'),{document:inbox.document,location:url,Event:inbox.window.Event,browser:{runtime:{sendMessage:m=>listen.send(m,{frameId:0,tab:{id:22},url:url.href})}}});
assert.equal(parsed.format,'cargoxxl/pdd-1');assert.deepEqual(parsed.rows,rows);
// A newer application accepts a single string event. If the receiver
// cannot acknowledge it, the old textarea path must still work.
for(const accepts of [true,false]){
 const page=html('<textarea id="pddInbox" data-ready="yes" data-transfer="event"></textarea>');
 const box=page.document.getElementById('pddInbox');
 const messages=[],events=[];
 box.addEventListener('cargo-xxl-import',e=>{
  assert.equal(typeof e.detail,'string');
  assert.equal(box.value,'');
  events.push(JSON.parse(e.detail));
  if(accepts)e.preventDefault()
 });
 box.addEventListener('input',()=>messages.push(JSON.parse(box.value)));
 await vm.runInNewContext(source('protocol')+'\n'+source('deliver'),{document:page.document,location:url,Event:page.window.Event,
  CustomEvent:page.window.CustomEvent,browser:{runtime:{sendMessage:async()=>rows}}});
 assert.deepEqual(events,[parsed]);
 assert.deepEqual(messages,accepts?[]:[parsed]);
 if(accepts)assert.equal(box.value,'')
}
await listen.close(22);await listen.close(5);
assert.deepEqual(memory,{});
console.log('PASS: list-only Firefox workflow, no navigation for incomplete rows, reimport with tracking and tab-scoped delivery.');
visit(list,[first,second]);
await press('Cargo XXL');await press('Выбрать все');await press('Собрать выбранные');
visit(listCard(1),[first]);await press('Cargo XXL');await press('Изменить выбор');
assert.equal(memory['list-5'].rows.length,2);
assert.match(root.querySelector('[role="alert"]').textContent,/Не все выбранные/);
assert.match(root.querySelector('section').textContent,/Скачать JSON/);
await listen.close(5);
{
 const changed=visit(listCard(1),[first]);
 await press('Cargo XXL');await press('Выбрать все');
 const price=changed.page.document.body.querySelector('[data="1"]').lastElementChild;
 price.textContent='￥9.99';
 await press('Собрать выбранные');
 assert.equal(memory['list-5'],undefined,'do not use a previous DOM price when the page reuses a row');
 assert.match(root.querySelector('section').textContent,/Список изменился/);
 changed.model.xhr([structured(1,{displayAmount:999})]);
 await root.querySelector('[aria-label="Обновить"]').onclick({isTrusted:true});
 assert.equal(root.querySelectorAll('.items input').length,1);
 await press('Выбрать все');await press('Собрать выбранные');
 assert.equal(memory['list-5'].rows[0].cny,999);
 await listen.close(5)
}
const invalidated=visit(list,[first,second]);
await press('Cargo XXL');await press('Выбрать все');
invalidated.model.xhr([snake({...second,combinedOrderStatus:5})]);
await press('Собрать выбранные');
assert.match(root.querySelector('section').textContent,/Список изменился/);assert.deepEqual(memory,{});
await press('Собрать выбранные');
assert.equal(memory['list-5'].rows.length,1);
await listen.close(5);

function dates(from,to){
 const start=root.querySelector('input[aria-label="Дата с"]'),end=root.querySelector('input[aria-label="Дата по"]');
 assert.ok(start&&end,'Expected both date inputs');
 start.value=from;end.value=to;end.oninput()
}
const at=iso=>Date.parse(iso)/1000;
visit([1,2,3,4,5].map(i=>listCard(i)).join(''),[
 structured(1,{orderTime:at('2026-03-12T16:00:00Z')}),
 structured(2,{orderTime:at('2026-03-12T15:59:59Z')}),
 structured(3,{orderTime:at('2026-03-10T16:00:00Z')}),
 structured(4,{orderTime:at('2026-03-10T15:59:59Z')}),
 structured(5,{orderTime:0})
]);
await press('Cargo XXL');
for(const bad of ['29.02.2026','31.04.2026','13.032026','12.00.2026','1203']){
 dates(bad,'');assert.match(root.querySelector('[role="alert"]').textContent,/ДД.ММ.ГГГГ/);
 assert.equal(root.querySelectorAll('.items label').length,0)
}
dates('11.03.2026','12032026');
assert.equal(root.querySelectorAll('.items label').length,2);
dates('2026-03-13','2026-03-12');
assert.match(root.querySelector('section').textContent,/начала/);
for(const [start,end,num] of [['2026-03-11','2026-03-12',2],['2026-03-12','2026-03-12',1],
  ['','2026-03-10',1],['2026-03-13','',1],['2026-04-01','2026-04-30',0]]){
 dates(start,end);assert.equal(root.querySelectorAll('.items label').length,num)
}
dates('2026-03-11','2026-03-12');
await press('Выбрать все');await press('Собрать выбранные');
assert.deepEqual(memory['list-5'].rows.map(r=>r.id),[second.orderSn,structured(3).orderSn]);
await listen.close(5);
console.log('PASS: inclusive China dates, local midnight, inverted, empty, single-day and open ranges.');
{
 const waiting=Array.from({length:29},(_,i)=>structured(i+1,{orderStatusPrompt:'待评价'}));
 const {model}=visit(waiting.map((_,i)=>listCard(i+1,'待评价')).join(''),waiting.slice(0,10));
 model.xhr(snake(waiting.slice(10)));
 await press('Cargo XXL');dates('11.03.2026','11.03.2026');
 await press('Выбрать все');await press('Собрать выбранные');
 const draft=memory['list-5'].rows;
 assert.deepEqual(draft.map(r=>r.id),waiting.map(o=>o.orderSn));
 assert.ok(draft.every((r,i)=>r.paid&&r.cny===608&&r.stage==='completed'&&r.tracking===waiting[i].trackingNumber));
 await listen.close(5);
 console.log('PASS: 29 orders awaiting review, initial and subsequent pages, date filter and verified draft.')
}
{
 // A confirmed card with an unsupported list status must remain explainable
 // after applying dates. No diagnostic-only records may enter the transfer.
 const blocked=Array.from({length:30},(_,i)=>structured(i+2,{combinedOrderStatus:8}));
 const otherDay=structured(32,{orderTime:at('2026-03-08T12:00:00Z')});
 visit([first,...blocked,otherDay].map((_,i)=>listCard(i+1)).join(''),[first,...blocked,otherDay]);
 await press('Cargo XXL');dates('11.03.2026','11.03.2026');
 await press('Выбрать все');await press('Причины пропуска · 30');
 const report=root.querySelector('.items');
 assert.equal(report.querySelectorAll('.unavailable').length,30);
 for(const row of blocked)assert.ok(report.textContent.includes(row.orderSn));
 assert.match(report.textContent,/статус.*8/i);
 assert.doesNotMatch(report.textContent,/нет оплаты|не оплачен/i);
 assert.ok(!report.textContent.includes(otherDay.orderSn));
 await press('К выбору заказов');await press('Собрать выбранные');
 assert.deepEqual(memory['list-5'].rows.map(row=>row.id),[first.orderSn]);
 await listen.close(5)
}
{
 visit(listCard(1)+listCard(2),[structured(1,{orderTime:0}),structured(2,{displayAmount:700}),
  structured(3,{orderGoods:[...first.orderGoods,...second.orderGoods]}),structured(4)]);
 await press('Cargo XXL');dates('11.03.2026','11.03.2026');
 await press('Причины пропуска · 4');
 const report=root.querySelector('.items');
 assert.equal(report.querySelectorAll('.unavailable').length,4);
 for(let i=1;i<=4;i++)assert.ok(report.textContent.includes(structured(i).orderSn));
 assert.match(report.textContent,/без даты/i);
 assert.match(report.textContent,/6,08.*7,00/);
 assert.match(report.textContent,/несколько товаров/i);
 assert.match(report.textContent,/карточк/i);
 assert.ok(!Array.from(root.querySelectorAll('button')).some(el=>el.textContent==='Собрать выбранные'));
 await listen.close(5)
}
{
 const old=i=>structured(i,{orderTime:at('2026-03-08T12:00:00Z')});
 const {page,model}=visit(listCard(1),[old(1)]);
 const next=[structured(2),old(3),old(4),old(5)];
 page.window.scrollY=0;page.window.scrollBy=()=>{};
 page.window.scrollTo=(_,height)=>{
  if(height===0||!next.length)return;
  const row=next.shift();model.xhr([row]);
  page.document.body.insertAdjacentHTML('beforeend',listCard(Number(row.orderSn.split('-')[1])))
 };
 await press('Cargo XXL');dates('2026-03-11','');await press('Найти заказы');
 assert.equal(next.length,1);
 await press('Выбрать все');await press('Собрать выбранные');
 assert.deepEqual(memory['list-5'].rows.map(r=>r.id),[second.orderSn]);
 await listen.close(5)
}
console.log('PASS: an older pinned order does not terminate search before the first matching order.');
for(const recycled of [false,true]){
 const length=recycled?570:170;
 const sample=Array.from({length},(_,i)=>structured(i+1,{trackingNumber:i%10===5?'':structured(i+1).trackingNumber,
  orderTime:at(i<20?'2026-03-14T03:00:00Z':i<length-20?'2026-03-11T03:00:00Z':'2026-03-09T03:00:00Z')}));
 let loaded=10;
 const chunk=at=>sample.slice(at,at+10).map((_,i)=>listCard(at+i+1)).join('');
 const {page,model}=visit(chunk(0),sample.slice(0,10));
 page.window.scrollY=0;page.window.scrollBy=()=>{};
 page.window.scrollTo=(_,height)=>{
  if(height===0||loaded>=length)return;
  model.xhr(snake(sample.slice(loaded,loaded+10)));
  if(recycled)page.document.body.replaceChildren();
  page.document.body.insertAdjacentHTML('beforeend',chunk(loaded));loaded+=10
 };
 await press('Cargo XXL');dates('2026-03-11','2026-03-12');await press('Найти заказы');await press('Выбрать все');
 assert.equal(loaded,length-10);
 await press('Собрать выбранные');await press('Передать в Cargo XXL');
 const job=memory['list-5'],expected=sample.slice(20,-20);
 assert.equal(job.rows.length,expected.length);
 assert.deepEqual(job.rows.map(r=>r.tracking),expected.map(r=>r.trackingNumber));
 assert.deepEqual(job.rows.map(r=>r.id),expected.map(r=>r.orderSn));
 const destination=new URL(created.at(-1));
 const got=await listen.send({type:'receive',packet:destination.hash.slice('#pdd-import-'.length)},
   {frameId:0,tab:{id:22},url:destination.href});
 assert.deepEqual(got,job.rows);
 assert.equal(navigations,0);
 await listen.close(22);await listen.close(5);
}
assert.ok(created.every(link=>link.startsWith('http://127.0.0.1:8777/#pdd-import-')));
console.log('PASS: date search and transfer of 130 and 530 orders in regular and virtual lists, stop at older page.');
visit(list,[first,second]);
await press('Cargo XXL');await press('Выбрать все');await press('Собрать выбранные');
const count=created.length;
server='https://cargo.example:8443';
await press('Передать в Cargo XXL');
assert.equal(created.length,count);
assert.match(root.querySelector('section').textContent,/Адрес сервера изменился/);
assert.match(root.querySelector('section').textContent,/https:\/\/cargo.example:8443/);
allowed=false;
await press('Передать в Cargo XXL');assert.equal(created.length,count);
allowed=true;
await press('Повторить передачу');
assert.equal(created.length,count+1);
assert.equal(registered[0].matches[0],'https://cargo.example/');
const remote=new URL(created.at(-1)),packetId=remote.hash.slice('#pdd-import-'.length);
const ask=link=>listen.send({type:'receive',packet:packetId},{frameId:0,tab:{id:22},url:link});
assert.equal(remote.origin,server);
assert.equal(await ask('https://cargo.example/'),undefined);
assert.equal((await ask(remote.href)).length,2);
server='http://127.0.0.1:8780';
assert.equal(await ask(remote.href),undefined);
assert.equal(await ask(server+'/'),undefined);
await listen.close(22);await listen.close(5);
assert.deepEqual(memory,{});
console.log('PASS: offline retry, server changes require confirmation, only the configured destination and port receive the selection.');

// Simulate the app and authenticated order list, including a manual recheck
// and switching workspaces while a packet is awaiting confirmation.
const ownerSpace='a'.repeat(24),otherSpace='b'.repeat(24);
browser.tabs.query=async()=>[{id:44,url:'http://127.0.0.1:8888/#orders'}];
const planReason=async()=> (await listen.send({type:'plan'},opened)).unavailable;
assert.equal(await planReason(),'tab');
browser.tabs.query=async()=>[{id:44,url:server+'/#orders'}];
browser.tabs.sendMessage=async()=>{throw Error('No listener')};
assert.equal(await planReason(),'reload');
browser.tabs.sendMessage=async()=>null;
assert.equal(await planReason(),'account');
visit(list,[first,second]);
await press('Cargo XXL');
assert.ok(root.querySelector('.hint').textContent.includes(server));
assert.ok(!root.querySelector('.items input').checked);
const plan={space:ownerSpace,known:{
 [first.orderSn]:{day:'2026-03-11',refresh:false},
 [second.orderSn]:{day:'2026-03-11',refresh:true}
}};
browser.tabs.query=async()=>[{id:44,url:server+'/#orders'}];
browser.tabs.sendMessage=async(t,m)=>{assert.equal(t,44);assert.equal(m.type,'cargo-plan');assert.equal(m.origin,server);return plan};
const arriving=structured(2,{combinedOrderStatus:3,orderStatusPrompt:'待收货'});
arriving.orderGoods[0].goodsId=987;arriving.orderGoods[0].skuId='456';
const syncCards=listCard(1)+listCard(2,'待收货')+listCard(3);
{
 const refund=structured(1,{combinedOrderStatus:7,orderStatusPrompt:'退款成功',payStatus:4,trackingNumber:''});
 const startRefund=async()=>{
  visit(listCard(1,'退款成功'),[refund]);
  await press('Cargo XXL');
  return root.querySelector('.items input').checked
 };
 assert.equal(await startRefund(),true);
 assert.match(root.querySelector('.items').textContent,/Деньги возвращены/);
 assert.match(root.querySelector('.summary').textContent,/Возвраты 1/);
 assert.doesNotMatch(root.querySelector('.summary .value').textContent,/6[,.]08/);
 plan.known[first.orderSn].refunded=true;
 assert.equal(!!await startRefund(),false);
 delete plan.known[first.orderSn].refunded
}
visit(syncCards,[first,arriving,structured(3)]);
await press('Cargo XXL');
const checks=()=>[...root.querySelectorAll('.items input')].map(e=>!!e.checked);
assert.deepEqual(checks(),[false,true,true]);
assert.match(root.querySelector('.items').textContent,/В пути по Китаю/);
assert.match(root.querySelector('.items').textContent,/Сделка завершена/);
await press('Снять');assert.deepEqual(checks(),[false,false,false]);
await press('Новые и в пути');assert.deepEqual(checks(),[false,true,true]);
const refreshList=()=>root.querySelector('[aria-label="Обновить"]').onclick({isTrusted:true});
await press('Выбрать все');assert.deepEqual(checks(),[true,true,true]);
await refreshList();assert.deepEqual(checks(),[true,true,true]);
const toggled=root.querySelectorAll('.items input')[1];
toggled.checked=false;toggled.onchange();
await refreshList();assert.deepEqual(checks(),[true,false,true]);
plan.space=otherSpace;await refreshList();assert.deepEqual(checks(),[false,true,true]);
plan.space=ownerSpace;await refreshList();
await press('Собрать выбранные');
const draft=memory['list-5'];
assert.equal(await listen.send({type:'edit',id:'stale'},{frameId:0,tab:{id:5},url:ordersUrl}),false);
plan.space=otherSpace;await press('Изменить выбор');
assert.equal(memory['list-5'].id,draft.id);
plan.space=ownerSpace;await press('Изменить выбор');
assert.equal(memory['list-5'],undefined);assert.deepEqual(checks(),[false,true,true]);
await press('Собрать выбранные');
assert.equal(memory['list-5'].rows[0].stage,'transit');
assert.equal(memory['list-5'].rows[0].goodsId,'987');
assert.equal(memory['list-5'].rows[0].skuId,'456');
await press('Передать в Cargo XXL');
const destination=created.at(-1),delivery={type:'receive',packet:new URL(destination).hash.slice('#pdd-import-'.length)};
const recipient={url:destination,tab:{id:22},frameId:0};
assert.ok((await listen.send({...delivery,space:otherSpace},recipient)).mismatch);
assert.equal((await listen.send({...delivery,space:ownerSpace},recipient)).length,2);
const sendToTab=browser.tabs.sendMessage;
let committed=false;
browser.tabs.sendMessage=async(t,m)=>{committed=t===5&&m.type==='committed'};
assert.equal(await listen.send({...delivery,type:'saved',space:ownerSpace},recipient),true);
assert.equal(committed,true);assert.equal(memory['list-5'],undefined);
browser.tabs.sendMessage=sendToTab;
await listen.close(22);await listen.close(5);
const appSender={frameId:0,tab:{id:44},url:server+'/#orders'};
browser.tabs.create=async opts=>{assert.equal(opts.url,ordersUrl);return {id:5}};
assert.equal(await listen.send({type:'sync',plan},{...appSender,url:'https://example.com/'}),undefined);
assert.ok((await listen.send({type:'sync',plan},appSender)).ok);
const synced=visit(syncCards,[first,arriving,structured(3)]);
synced.page.window.scrollTo=()=>{};
await wait(30);
assert.deepEqual(checks(),[true]);await press('Собрать выбранные');
await press('Изменить выбор');
assert.deepEqual(checks(),[true]);
assert.ok(memory['refresh-5']);
await press('Собрать выбранные');
assert.deepEqual(memory['list-5'].rows.map(r=>r.id),[second.orderSn]);
await listen.close(5);
assert.ok((await listen.send({type:'sync',plan,order:first.orderSn},appSender)).ok);
const explicit=visit(syncCards,[first,arriving,structured(3)]);
explicit.page.window.scrollTo=()=>{};
await wait(30);await press('Собрать выбранные');
assert.deepEqual(memory['list-5'].rows.map(r=>r.id),[first.orderSn]);
await listen.close(5);
// Explicit multi-select includes a completed order and excludes a different active one.
const third=structured(3).orderSn;
plan.known[third]={day:'2026-03-11',refresh:true};
const batch=[first.orderSn,third];
assert.ok((await listen.send({type:'sync',plan,order:'unknown,,'},appSender)).empty);
assert.equal(await listen.send({type:'sync',plan,order:batch},appSender),undefined);
assert.ok((await listen.send({type:'sync',plan,order:[...batch,third,'unknown'].join(',')},appSender)).ok);
assert.deepEqual(memory['refresh-5'].ids,batch);
const subset=visit(syncCards,[first,arriving,structured(3)]);
subset.page.window.scrollTo=()=>{};
await wait(30);
assert.deepEqual(checks(),[true,true]);
const shopSender={frameId:0,tab:{id:5},url:ordersUrl};
const put={type:'put',space:ownerSpace,origin:server,rows:[{id:second.orderSn}]};
assert.equal(await listen.send(put,shopSender),null);
assert.equal(await listen.send({...put,space:otherSpace,rows:[{id:third}]},shopSender),null);
await press('Собрать выбранные');
assert.deepEqual(memory['list-5'].rows.map(r=>r.id),batch);
await listen.close(5);
assert.ok((await listen.send({type:'sync',plan,order:batch.join(',')},appSender)).ok);
const partial=visit(syncCards,[first,arriving]);
partial.page.window.scrollTo=()=>{};partial.page.window.scrollBy=()=>{};
await press('Причины пропуска · 1');
assert.ok(root.querySelector('.items').textContent.includes(third));
assert.match(root.querySelector('.items').textContent,/Номер не загружен/);
assert.ok(!root.querySelector('.items').textContent.includes(second.orderSn));
await listen.close(5);
delete plan.known[third];
const many=Array.from({length:125},(_,i)=>'260311-'+(10000000000+i));
const known=Object.fromEntries(many.map(id=>[id,{day:'2026-03-11',refresh:false}]));
assert.ok((await listen.send({type:'sync',plan:{space:ownerSpace,known},order:many.join(',')},appSender)).ok);
assert.deepEqual(memory['refresh-5'].ids,many);
await listen.close(5);
assert.equal(pageSource(html(listCard(1,'已签收')),[first]).read()[0].ready.stage,'signed');
assert.equal(pageSource(html(listCard(1,'已妥投')),[first]).read()[0].ready.stage,'signed');
assert.equal(pageSource(html(listCard(1,'待收货')),[structured(1,{combinedOrderStatus:3,orderStatusPrompt:'包裹已签收'})]).read()[0].ready.stage,'signed');
const delivered=structured(2,{combinedOrderStatus:3,orderStatusPrompt:'已妥投'});
assert.ok((await listen.send({type:'sync',plan},appSender)).ok);
const receipt=visit(listCard(2,'已妥投'),[delivered]);
receipt.page.window.scrollTo=()=>{};
await wait(30);
assert.match(root.querySelector('.items').textContent,/Вручено в Китае/);
await press('Собрать выбранные');
assert.equal(memory['list-5'].rows[0].stage,'signed');
await listen.close(5);
assert.equal(unshipped.read()[0].ready.stage,'waiting');
assert.equal(quick.stage,'completed');
console.log('PASS: auto-selection, exact app requests, source statuses, order identifiers and workspace handoff.');
{
 const app=html('<textarea id="pddInbox" data-space="'+ownerSpace+'" data-order=""></textarea>');
 const inbox=app.document.querySelector('#pddInbox');
 let onRequest,received;
 const bridge={runtime:{onMessage:{addListener:fn=>onRequest=fn},sendMessage:async msg=>{received=msg;return {ok:true}}}};
 const load=async(path,opts)=>{
  assert.equal(path,'/api/pdd');assert.equal(opts.headers['X-Cargo-Space'],ownerSpace);
  return Response.json(plan.known)
 };
 await vm.runInNewContext(source('protocol')+'\n'+source('deliver'),{document:app.document,Event:app.window.Event,location:new URL(server+'/#orders'),browser:bridge,fetch:load,AbortSignal});
 const prepared=await channel(onRequest)({type:'cargo-plan',origin:server});
 assert.equal(prepared.space,ownerSpace);
 assert.equal(prepared.known[second.orderSn].refresh,true);
 assert.equal(onRequest({type:'cargo-plan',origin:'https://example.com'}),undefined);
 inbox.dataset.order=second.orderSn;
 app.document.dispatchEvent(new app.window.Event('cargo-xxl-refresh'));
 await wait(10);
 assert.equal(received.order,second.orderSn);
 assert.equal(received.type,'sync');assert.equal(inbox.dataset.reply,'ok');
 inbox.dataset.order=batch.join(',');
 app.document.dispatchEvent(new app.window.Event('cargo-xxl-refresh'));
 await wait(10);
 assert.equal(received.order,batch.join(','));
 console.log('PASS: authenticated app-side individual and batch requests and receiver.');
}

for(const [market,url,fixture] of [
 ['taobao','https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm',
  '<div class="js-order-container">订单编号：12345678998765432109 2026年3月9日 待发货<div class="order-item"><span class="item-title">背包</span> ×2 单价￥12.00</div> 实付￥19.50</div>'],
 ['1688','https://air.1688.com/app/ctf-page/trade-order-list/buyer-order-list.html',
  '<div class="order-item" data-order-id="9577312345678901234"><time>2026-09-02 21:45</time><b class="order-status">待收货</b><div class="order-item-entry"><span class="product-name">衬衫</span><b class="quantity">2</b><span class="item-paid">￥9</span></div></div>']
]){
 visit(fixture,[],url);
 await press('Cargo XXL');
 const panelText=()=>root.querySelector('section').textContent;
 assert.doesNotMatch(panelText(),/Аккаунт|Применить/);
 assert.equal(root.querySelector('label.line input'),null);
 await press('Выбрать все');await press('Собрать выбранные');
 const [row]=memory['list-5'].rows;
 assert.equal(row.market,market);assert.equal(row.account,'main');
 assert.doesNotMatch(panelText(),/ · main/);
 await listen.close(5);
 browser.tabs.create=async opts=>{assert.equal(opts.url,url);return {id:5}};
 // Orders imported with a custom label still refresh under their original ID.
 const hash=createHash('sha256').update([market,'demo',row.orderId,row.lineId].join('/')).digest('hex').slice(0,32);
 for(const [alias,id] of [[undefined,row.id],['demo',row.id.slice(0,3)+hash]]){
  plan.known[id]={day:row.date.slice(0,10),refresh:false};
  assert.ok((await listen.send({type:'sync',order:id,market,alias,plan},appSender)).ok);
  visit(fixture,[],url);await press('Собрать выбранные');
  assert.equal(memory['list-5'].rows[0].id,id);
  assert.doesNotMatch(panelText(),/ · (main|demo)/);
  await press('Очистить и начать заново');
  assert.doesNotMatch(panelText(),/Аккаунт|Применить/);
  await press('Выбрать все');await press('Собрать выбранные');
  assert.equal(memory['list-5'].rows[0].id,row.id);
  await listen.close(5)
 }
}
console.log('PASS: both marketplace panels, automatic imports and targeted refresh with legacy labels.');
await import('./market-taobao.mjs');
await import('./market-1688.mjs');
await import('./market-bridge.mjs');
await import('./market-list.mjs');
await import('./taobao-logistics.mjs');
await import('./market-pages.mjs');
