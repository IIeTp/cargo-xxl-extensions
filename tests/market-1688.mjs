// Run with linkedom installed or pass its standalone worker.js as argv[2].
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {parseHTML}=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:'linkedom');
const source=fs.readFileSync(new URL('../firefox/market-1688.js',import.meta.url),'utf8');
const adapter=vm.runInNewContext(source+'\nCargo1688',{URL});
const fromJSON=value=>structuredClone(adapter.fromJSON(value));
const page=body=>parseHTML('<html><body>'+body+'</body></html>').document;
const scan=html=>structuredClone(adapter.scan(page(html)));
const orderId='9577312345678901234',first='9577312345678901235',second='9577312345678901236';
const baseInfo={idOfStr:orderId,id:Number(orderId),createTime:'20260902214537000+0800',status:'waitbuyerreceive'};
const item={subItemIDString:first,subItemID:Number(first),skuID:1002,productID:'1246789',
 name:'衬衫',price:12.50,quantity:3,itemAmount:'31.08',skuInfos:[{name:'颜色',value:'白'},{name:'尺码',value:'L'}],
 productImgUrl:['http://cbu01.alicdn.com/img/ibank/photo.jpg?size=64']};
const extra={...item,subItemIDString:second,skuID:1003,quantity:1,itemAmount:9.99,productImgUrl:[]};
const order={baseInfo,productItems:[item,extra]};
const pack=(number,...entries)=>({logisticsBillNo:number,logisticsCompanyName:'中通',status:'SIGN',
 logisticsOrderGoods:entries.map(([tradeOrderItemId,quantity])=>({tradeOrderId:orderId,tradeOrderItemId,quantity}))});
const parcels=[pack('ZT12345678',[first,1],[second,1]),pack('ZT87654321',[first,2])];
const split=fromJSON([{result:order,success:true},{result:parcels,success:true}]);
assert.deepEqual(split.issues,[]);
assert.deepEqual(split.rows[0],{orderId,lineId:first,date:'2026-09-02 21:45:37',original:'衬衫',sku:'颜色: 白, 尺码: L',
 qty:3,cny:3108,paid:true,goodsId:'1246789',skuId:'1002',path:'https://cbu01.alicdn.com/img/ibank/photo.jpg',
 stage:'signed',carrier:'',tracking:'',parcels:[
  {tracking:'ZT12345678',carrier:'中通',qty:1},{tracking:'ZT87654321',carrier:'中通',qty:2}]});
assert.equal(split.rows[1].tracking,'ZT12345678');
assert.equal(split.rows[1].path,'');
assert.equal(split.rows[1].cny,999);
const native=logisticsItems=>fromJSON({result:[{...order,nativeLogistics:{logisticsItems}}]});
const simple={logisticsBillNo:'YTO1234567',logisticsCompanyName:'圆通'};
assert.deepEqual(native([{...simple,subItemIds:first+','+second}]).rows.map(r=>r.tracking),['YTO1234567','YTO1234567']);
assert.deepEqual(native([{...simple,subItemIds:first}]).rows.map(r=>r.tracking),['YTO1234567','']);
for(const boxes of [[simple],[{...simple,subItemIds:first},{...simple,logisticsBillNo:'ST000000',subItemIds:first}],
 [pack('ZT12345678',[first,1])],[pack('ZT12345678',[first,1]),pack('ZT87654321',[first,1])]]){
 const result=native(boxes);
 assert.equal(result.rows.length,2);
 assert.ok(result.issues.length);
 assert.ok(result.rows.every(r=>!r.parcels&&!r.tracking))
}
const one=(base={},patch={})=>fromJSON({baseInfo:{...baseInfo,...base},productItems:[{...item,...patch}]});
for(const result of [fromJSON({result:parcels}),fromJSON({...order,tradeTerms:[{payStatus:'1'}]}),
 one({status:'waitbuyerpay'}),one({status:'cancel'}),
 one({idOfStr:''}),one({createTime:'20260231140000000+0800'}),one({}, {payStatus:1}),
 one({}, {refundStatus:'WAIT_BUYER_SEND'}),one({}, {itemAmount:null}),one({}, {itemAmount:'1.234'}),
 one({}, {quantity:'1.5'}),one({}, {refundStatus:'REFUND_SUCCESS',refund:'2.00'})]){
 assert.equal(result.rows.length,0);
 assert.ok(result.issues.length)
}
assert.equal(one({status:'success'}).rows[0].stage,'completed');
assert.equal(one({status:'waitsellersend'}).rows[0].stage,'waiting');
assert.equal(one({status:'cancel'}, {payStatus:4,refundStatus:'REFUND_SUCCESS'}).rows[0].stage,'refunded');
const partial=fromJSON({baseInfo,productItems:[{...item,logisticsStatus:5}],nativeLogistics:{logisticsItems:[simple]}});
assert.equal(partial.rows[0].tracking,'');
assert.ok(partial.issues.length);
assert.equal(one({createTime:'20260902214537000-0700'}).rows[0].date,'2026-09-03 12:45:37');
for(const url of ['//img.alicdn.com.evil.example/a.jpg','//user@img.alicdn.com/a.jpg','javascript:alert(1)']){
 assert.equal(one({}, {productImgUrl:[url]}).rows[0].path,'')
}

// The current buyer list nests several independent, open web components.
const doc=page('<app-root></app-root>');
const mount=(node,html)=>{
 const shadow=node.attachShadow({mode:'open'});shadow.innerHTML=html;return shadow
};
const app=mount(doc.querySelector('app-root'),'<main><order-list></order-list></main>');
const list=mount(app.querySelector('order-list'),'<order-item data-tracker-args="orderId='+orderId+'"></order-item>');
const card=mount(list.querySelector('order-item'),`
 <a class="order-detail-action" href="/detail?orderId=${orderId}">详情</a>
 <span class="order-time">下单时间 2026-09-02 21:45:37</span>
 <div class="order-item-entry" data-entry-id="${first}">
  <order-item-entry-product></order-item-entry-product>
  <order-item-entry-unit-price>¥ 12.50</order-item-entry-unit-price>
  <order-item-entry-quantity>3 件</order-item-entry-quantity>
 </div>
 <order-item-status></order-item-status><order-item-total-price></order-item-total-price>
 <div class="order-logistics-container">物流公司：中通 运单号：ZT12345678</div>`);
mount(card.querySelector('order-item-entry-product'),`
 <a class="product-name" href="https://detail.1688.com/offer/1246789.html?skuId=1002">衬衫</a>
 <div class="product-sku-info">颜色 白</div><img src="//cbu01.alicdn.com/img/ibank/photo.jpg">`);
mount(card.querySelector('order-item-status'),'<div class="order-status">等待买家收货</div>');
mount(card.querySelector('order-item-total-price'),'<del>37.50</del><b hidden>77</b><span class="total-price">￥31.08</span>');
const visible=structuredClone(adapter.scan(doc));
assert.deepEqual(visible.issues,[]);
assert.deepEqual(visible.rows,[{orderId,lineId:first,date:'2026-09-02 21:45:37',original:'衬衫',sku:'颜色 白',qty:3,
 cny:3108,paid:true,goodsId:'1246789',skuId:'1002',path:'https://cbu01.alicdn.com/img/ibank/photo.jpg',
 stage:'transit',tracking:'ZT12345678',carrier:'中通'}]);
const itemHTML=(name,paid='')=>`<div class="order-item-entry">
 <span class="product-name">${name}</span><b class="quantity">2</b><span class="unit-price">￥5.50</span>
 <span class="item-paid">${paid}</span></div>`;
const wrap=content=>`<div class="order-item" data-order-id="${orderId}">
 <time>2026-09-02 21:45</time><b class="order-status">待收货</b>${content}</div>`;
const two=itemHTML('衬衫')+itemHTML('帽子');
assert.equal(scan(wrap(two+'<span class="total-price">￥20</span>')).rows.length,0);
assert.deepEqual(scan(wrap(two+'<span class="total-price">￥22</span>')).rows.map(r=>r.cny),[1100,1100]);
const paidLines=itemHTML('衬衫','￥9')+itemHTML('帽子','￥10');
const parcel=(n,q)=>`<div class="parcel">运单号：YT${n} 发货数量：${q}</div>`;
const oneItem=itemHTML('衬衫','￥9');
const grouped=scan(wrap(oneItem+parcel('123456',1)+parcel('654321',1)));
assert.deepEqual(grouped.rows[0].parcels.map(b=>[b.tracking,b.qty]),[['YT123456',1],['YT654321',1]]);
const result=scan(wrap(paidLines+'<div class="parcel">运单号：YT12345678</div>'));
assert.deepEqual(result.rows.map(r=>r.cny),[900,1000]);
assert.ok(result.rows.every(r=>!r.tracking));
assert.ok(result.issues.length);
assert.equal(result.rows[0].lineId,scan(wrap(paidLines)).rows[0].lineId);
assert.equal(scan(wrap(paidLines+'<div class="show-more-entries">共 5 种货品</div>')).rows.length,0);
assert.equal(scan(wrap(paidLines).replace('待收货','待付款')).rows.length,0);
assert.equal(scan('<div style="display:none">'+wrap(paidLines)+'</div>').rows.length,0);
assert.equal(scan(wrap(itemHTML('重复','￥1')+itemHTML('重复','￥1'))).rows.length,0);
console.log('1688 buyer order adapter checks passed');

// A translated list still represents a paid order. Use the complete payment,
// not the displayed product price when the buyer paid domestic shipping.
const ru=wrap(itemHTML('Блок')+'<span class="total-price">￥14.50</span>')
 .replace('待收货','Заказ выполнен').replace('Блок</span>', 'Блок</span><span class="entry-status">Получено</span>');
assert.deepEqual(scan(ru).rows.map(r=>[r.stage,r.cny]),[['completed',1450]]);
for(const label of ['Не оплачено','Ожидает оплаты','Возврат в обработке','Заказ выполнен не полностью']){
 assert.equal(scan(ru.replace('Заказ выполнен',label)).rows.length,0)
}
const webLine={entryId:first,entryStatus:'success',entryStatusLabel:'Получено',sourceId:'1246789',skuId:'1002',
 productName:'Блок',specInfo:{specItems:[{specName:'Цвет',specValue:'Белый'}]},quantity:{realAmountStr:'2'},
 mainSummImageUrl:'http://cbu01.alicdn.com/img/ibank/O1CNdemo_!!900-0-cib.jpg',
 amount:'1100',entryExtension:{trackingNo:'YT12345678',lgType:'SIGN',refundComplaintDoing:false}};
const webOrder={idStr:orderId,gmtCreate:'2026-09-02 21:45:37',status:'success',statusLabel:'Заказ выполнен',
 gmtPayment:1788385600000,sumPayment:'1450',carriage:'400',sumProductPayment:'1100',
 orderEntries:[webLine],newStepOrders:[{paidFee:'1450',payFee:'1450',stepStatus:'success'}],
 buyerInfo:{name:'not-in-output'},orderExtension:{stepOrderList:[{payStatus:6}]}};
const webResponse=orders=>({api:'mtop.1688.trading.dataline.service',data:{data:{
 result:JSON.stringify({success:true,data:{data:orders,pageSize:10,total:orders.length}})}}});
const actual=fromJSON(webResponse([webOrder]));
assert.deepEqual(actual.issues,[]);
assert.deepEqual(actual.rows,[{orderId,lineId:first,date:'2026-09-02 21:45:37',original:'Блок',sku:'Цвет: Белый',
 qty:2,cny:1450,paid:true,goodsId:'1246789',skuId:'1002',path:'https://cbu01.alicdn.com/img/ibank/O1CNdemo_%21%21900-0-cib.jpg',
 stage:'completed',tracking:'YT12345678',carrier:''}]);
for(const patch of [{status:'waitbuyerpay'},{status:'cancel'},{gmtPayment:null},{sumPayment:'1449'},
 {newStepOrders:[{paidFee:'1000',payFee:'1450'}]},{orderExtension:{stepOrderList:[{payStatus:1}]}},
 {orderEntries:[{...webLine,entryExtension:{refundComplaintDoing:true}}]},
 {orderEntries:[{...webLine,entryStatus:'cancel'}]},
 {orderEntries:[webLine,{...webLine,entryId:second}]}]){
 const bad=fromJSON(webResponse([{...webOrder,...patch}]));
 assert.equal(bad.rows.length,0);
 assert.ok(bad.issues.length)
}
const unmatched=scan(ru.replace('Заказ выполнен','Новый статус'));
assert.ok(unmatched.issues[0].includes('Новый статус'));

const webShip=(ext)=>fromJSON(webResponse([{...webOrder,orderEntries:[{...webLine,
 entryExtension:{...webLine.entryExtension,...ext}}]}])).rows[0];
assert.equal(webShip({logisticsCompanyName:'中通快递'}).carrier,'中通快递');
assert.equal(webShip({logisticsCompanyName:'name',logisticsBillNo:'DIFFERENT'}).carrier,'');
assert.equal(webShip({trackingNo:'123456789012345'}).carrier,'');
const tooltip=(number,name)=>'<div role="tooltip"><span>Логистическая компания</span><b>'+name+
 '</b><span>Номер транспортной накладной материкового Китая</span><span>'+number+'</span></div>';
const withPanel=info=>scan(wrap(oneItem+'<div class="parcel">运单号：YT12121212</div>')+info).rows[0].carrier;
assert.equal(withPanel(tooltip('YT12121212','顺丰速运')),'顺丰速运');
assert.equal(withPanel(tooltip('YT12121213','顺丰速运')),'');
assert.equal(withPanel(tooltip('YT12121212','A')+tooltip('YT12121212','B')),'');
assert.equal(withPanel(tooltip('YT12121212','A').replace('role="tooltip"','hidden role="tooltip"')),'');
const chinese='<div class="logistics-info">物流公司：圆通速递 运单号：YT12121212</div>';
assert.equal(withPanel(chinese),'圆通速递');
assert.equal(withPanel(chinese.replace('圆通速递','货主 12345678900')),'');
