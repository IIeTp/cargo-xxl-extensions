import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {parseHTML}=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:'linkedom');
const source=fs.readFileSync(new URL('../firefox/market-taobao.js',import.meta.url),'utf8');
const adapter=vm.runInNewContext(source+'\nCargoTaobao',{URL});
const read=value=>structuredClone(adapter.fromJSON(value));
const scan=html=>structuredClone(adapter.scan(parseHTML('<html><body>'+html+'</body></html>').document));
{
 const id='9100000000000000001';
 const line=qty=>'<div class="order-item" data-qty="'+qty+'" data-payment="4.00"><span class="item-title">商品</span></div>';
 const multi=items=>scan('<div class="js-order-container" id="shopOrderContainer_'+id+'">订单号: '+id+
  ' 2026-03-09 交易成功'+items+'</div>');
 const split=multi(line(1)+line(1)),pair=multi(line(2));
 assert.equal(split.rows.length,2);
 assert.equal(pair.rows.length,1);
 assert.equal(split.trackable.size,0);
 assert.equal(pair.trackable.size,0)
}
function skipped(result){
 assert.deepEqual(result.rows,[]);
 assert.ok(result.issues.length&&result.issues.every(msg=>typeof msg==='string'&&/[а-я]/.test(msg)))
}

const tid='12345678998765432109',created='2026-03-09 16:04:23';
const shirt={oid:'34567899876543210001',num_iid:'998877',sku_id:'103',
 title:'衬衣',sku_properties_name:'蓝色 M',pic_path:'//img.alicdn.com/a/photo.jpg?size=120',
 num:2,price:'23.99',payment:'33.05',invoice_no:'SF120001',logistics_company:'顺丰'};
const bag={oid:'34567899876543210002',title:'背包',num:1,payment:'20.00'};
const trade={tid,created,status:'WAIT_BUYER_CONFIRM_GOODS',payment:'53.05',orders:{order:[shirt,bag]}};
const top=(order,events=[])=>read({trades_bought_get_response:{trades:{trade:[order]}},
 logistics_trace_get_response:{result:{transit_step_result:events}}});
const trace={tid,out_sid:'SF120001',company_name:'顺丰',status:'已签收'};
const result=top(trade);
assert.deepEqual(result.issues,[]);
assert.equal(result.rows.length,2);
assert.deepEqual(result.rows[0],{orderId:tid,lineId:shirt.oid,date:created,original:'衬衣',sku:'蓝色 M',
 qty:2,cny:3305,paid:true,path:'https://img.alicdn.com/a/photo.jpg',goodsId:'998877',skuId:'103',
 tracking:'SF120001',carrier:'顺丰',stage:'transit'});
assert.equal(result.rows[1].tracking,'');
assert.equal(result.rows[1].path,'');
const linked=top({...trade,sid:'SF120001'},[trace]);
assert.equal(linked.rows[0].stage,'signed');
assert.equal(linked.rows[1].tracking,'');
assert.ok(linked.issues.some(msg=>msg.includes('трек')));
const single={...trade,payment:'20.00',orders:[bag]};
assert.equal(top(single,[trace]).rows[0].tracking,'SF120001');
assert.equal(top(single,[{...trace,tid:'100'}]).rows[0].tracking,'');
assert.equal(top(single,[trace,{...trace,out_sid:'SF120002'}]).rows[0].tracking,'');
assert.equal(read({trades:[{...single,status:'TRADE_FINISHED'}]}).rows[0].stage,'completed');
assert.equal(top({...single,status:'WAIT_SELLER_SEND_GOODS'}).rows[0].stage,'waiting');
assert.equal(top({...single,status:'TRADE_CLOSED',orders:[{...bag,refund_status:'SUCCESS'}]}).rows[0].stage,'refunded');
for(const bad of [{status:'TRADE_CLOSED'},{status:'WAIT_BUYER_PAY'},{status:'PAY_PENDING'},{status:'???'},
 {orders:[{...bag,refund_status:'WAIT_SELLER_AGREE'}]},{created:'2026-02-29 12:00:00'},
 {created:'2026-01-01 28:10'},{tid:Number(tid)},{orders:[{...bag,oid:Number(bag.oid)}]},
 {orders:[{...bag,num:0}]},{payment:'19.99'},{payment:'20.001'},{payment:'-20'}])skipped(top({...single,...bad}));
skipped(top({...trade,orders:[shirt,{...bag,oid:shirt.oid}]}));
skipped(top({...trade,orders:[shirt,{...bag,payment:undefined}]}));
skipped(read({trades_sold_get_response:{trades:[trade]}}));
for(const input of [null,{},[],{trades:[null]},{trades:[{...single,orders:[null]}]}])skipped(read(input));
for(const pic_path of ['https://img.alicdn.com.invalid/p.png','https://bad@img.alicdn.com/p.png',
 'https://img.alicdn.com:555/p.png','data:image/png;base64,abc']){
 assert.equal(top({...single,orders:[{...bag,pic_path}]}).rows[0].path,'')
}

function box(item,invoice_no,amount,type=0){
 return {sub_order_id:item.oid,invoice_no,logistics_company:'顺丰',send_goods_detail:[{type,amount}]}
}
const split=boxes=>top({...trade,combine_logistics_details:{combine_logistics_detail:boxes}});
const first=box(shirt,'SF120001',1),second=box(shirt,'SF120002',1),shared=box(bag,'SF120001',1);
const parts=split([first,second,shared]);
assert.deepEqual(parts.issues,[]);
assert.deepEqual(parts.rows[0].parcels,[{tracking:'SF120001',carrier:'顺丰',qty:1},{tracking:'SF120002',carrier:'顺丰',qty:1}]);
assert.equal(parts.rows[0].cny,3305);
assert.equal(parts.rows[1].tracking,'SF120001');
for(const boxes of [[first],[first,first],[first,box(shirt,'SF120002',null)],
 [first,box(shirt,'SF120002',1,1)],[first,{...second,sub_order_id:'bad'}]]){
 const incomplete=split(boxes);
 assert.ok(incomplete.issues.length>0);
 assert.equal(incomplete.rows[0].tracking,'');
 assert.equal(incomplete.rows[0].parcels,undefined)
}

const hk1={title:'衬衣',sku:'M',qty:2,price:'33.05',url:'https://detail.tmall.com/item.htm?id=998877&skuId=103'};
const hk2={title:'背包',qty:1,price:'20.00'};
const hk=items=>read({format:'taobao-order-export',version:1,orders:[{id:tid,time:created,paid:'53.05',status:'交易成功',items}]});
const imported=hk([hk1,hk2]).rows;
assert.equal(imported[0].cny,3305);
assert.equal(imported[0].goodsId,'998877');
assert.equal(imported[0].skuId,'103');
assert.equal(imported[0].lineId,hk([hk2,hk1]).rows[1].lineId);
assert.notEqual(imported[0].lineId,imported[1].lineId);
skipped(hk([hk1,{...hk2,price:'12.01'}]));

// Synthetic DOM based on the visible buyer list. No network or browser globals.
const one='<div class="trade-bought-list-order-info" data-sub-order-id="'+shirt.oid+'">'+
 '<a href="//item.taobao.com/item.htm?id=998877&skuId=103"><img src="//img.alicdn.com/a/photo.jpg">衬衣</a>'+
 '<span class="skuText">蓝色 M</span> ×2 <del>实付￥50</del> 实付￥33.05 物流单号 SF120001 物流公司 顺丰</div>';
const two='<div class="trade-bought-list-order-info">'+
 '<a href="https://detail.tmall.com/item.htm?id=123">背包</a> 数量：1 <span class="actualTotalFee">￥20</span></div>';
const card=(inside,paid='53.05')=>'<div class="trade-bought-list-order-container">'+
 '<a href="//trade.taobao.com/detail.htm?bizOrderId='+tid+'">订单详情</a> '+created+' 待收货 '+
 '<span hidden>实付￥9876</span>'+inside+'<footer>实付款 <b>￥</b>'+paid+'</footer></div>';
const page=scan(card(one+two)+'<div style="display:none">'+card(one+two)+'</div>');
assert.deepEqual(page.issues,[]);
assert.equal(page.rows.length,2);
assert.deepEqual(page.rows[0],result.rows[0]);
assert.equal(page.rows[1].tracking,'');
assert.equal(page.rows[1].cny,2000);
assert.equal(scan(card(two+one)).rows[0].lineId,page.rows[1].lineId);
skipped(scan(card(one+two,'53.04')));
skipped(scan(card(one+two).replace('待收货','待付款')));
skipped(scan(card(one+two).replace('实付款','实付 42 实付款')));
skipped(scan('<p>我的订单</p>'));
const simple=scan('<div class="js-order-container">订单编号：'+tid+' 2026年3月9日 待发货'+
 '<div class="order-item"><span class="item-title">背包</span> ×2 单价￥12.00</div> 实付￥19.50</div>');
assert.equal(simple.rows[0].date,'2026-03-09 00:00:00');
assert.equal(simple.rows[0].cny,1950);
assert.equal(simple.rows[0].stage,'waiting');
const boxed=one.replace('物流单号 SF120001 物流公司 顺丰',
 '<section class="parcel">物流单号 SF120001 物流公司 顺丰 数量 1</section>'+
 '<section class="parcel">物流单号 SF120002 物流公司 顺丰 数量 1</section>');
assert.deepEqual(scan(card(boxed+two)).rows[0].parcels,parts.rows[0].parcels);
assert.equal(scan(card(boxed.replace('数量 1','')+two)).rows[0].tracking,'');
const unit=one.replace('实付￥33.05','单价￥16.50');
assert.equal(scan(card(unit+two,'53')).rows[0].cny,3300);
skipped(scan(card(unit+two,'52.99')));
// A product thumbnail on the desktop list is the background of an item
// link. The neighboring image-search button and seller badge are unrelated.
const thumbnail='//img.alicdn.com/imgextra/i2/900/O1CNdemo_!!900.jpg_200x200.jpg';
const expected='https://img.alicdn.com/imgextra/i2/900/O1CNdemo_%21%21900.jpg';
const desktop=(pic,price='16.00')=>`<div class="itemInfo--demo trade-bought-list-order-info">
 <div class="itemInfoColItem--demo">
  <div class="imageContainer--demo">
   <a class="image--demo" href="//item.taobao.com/item.htm?id=991" style='background-image: url("${pic}");'></a>
   <a class="iconSearch--demo" href="//s.taobao.com/search" style="background-image:url(//gw.alicdn.com/search.png)"></a>
  </div>
  <a href="//item.taobao.com/item.htm?id=991"><span class="titleText--demo">帽子</span></a>
 </div>
 <div class="itemInfoColPrice--demo">
  <div class="trade-price-container"><span>￥</span>${price}</div>
  <div class="trade-price-container">￥25.00</div>
  <div class="quantity--demo">x 1</div>
 </div></div>`;
const singlePic=scan(card(desktop(thumbnail),'16.00')).rows[0];
assert.equal(singlePic.path,expected);
assert.equal(singlePic.goodsId,'991');
assert.equal(scan(card(desktop('//bad.example/photo.jpg'),'16.00')).rows[0].path,'');
assert.equal(scan(card(desktop(thumbnail).replace('itemInfoColItem--demo">','itemInfoColItem--demo"><img src="//gw.alicdn.com/icon.png">'),'16.00')).rows[0].path,expected);
assert.equal(top({...single,orders:[{...bag,pic_path:thumbnail}]}).rows[0].path,expected);
assert.equal(top({...single,orders:[{...bag,pic_path:expected}]}).rows[0].path,expected);
const pair=desktop(thumbnail)+desktop('//img.alicdn.com/p/second.png','12.50');
assert.deepEqual(scan(card(pair,'28.50')).rows.map(r=>[r.cny,r.path]),[[1600,expected],[1250,'https://img.alicdn.com/p/second.png']]);
skipped(scan(card(pair,'28.49')));
console.log('Taobao buyer list, JSON, line payments and split shipments OK');

const webShop={orderId:tid,createTime:created,tradeTitle:'交易成功'};
const webItem={itemId:'998877',pic:thumbnail,quantity:'2',skuText:'蓝色 M',title:'衬衣',priceInfo:{actualTotalFee:'￥33.05'}};
function buyerPage(shop=webShop,items=[webItem],total='￥36.05',post='￥3.00',refund=''){
 const data={['shopInfo_'+tid]:{fields:shop},
  ['orderPayment_'+tid]:{fields:{actualFee:{value:total},pcPostFee:{value:post}}}};
 items.forEach((item,i)=>{data['orderItemInfo_'+tid+'_'+[shirt.oid,bag.oid][i]]={fields:{orderId:tid,item}}});
 if(refund)data['orderStatus_'+tid]={fields:{subTitle:'支付渠道¥'+refund}};
 return read({api:'mtop.taobao.order.queryboughtlistv2',data:{data}})
}
const webRow=buyerPage().rows[0];
// Older orders may show a unit price. Accept only if the total proves it.
assert.equal(buyerPage(webShop,[webItem],'￥69.10','￥3.00').rows[0].cny,6910);
assert.equal(buyerPage(webShop,[webItem],'￥66.10','￥0.00').rows[0].cny,6610);
skipped(buyerPage(webShop,[webItem],'￥69.11','￥3.00'));
skipped(buyerPage({...webShop,tradeTitle:'交易关闭'},[webItem],'￥69.10','￥3.00'));
assert.equal(webRow?.path,expected);
assert.equal(webRow.cny,3605);
assert.equal(webRow.lineId,shirt.oid);
assert.equal(webRow.sku,'蓝色 M');
const webBag={...webItem,quantity:'1',title:'背包',priceInfo:{actualTotalFee:'￥20.00'}};
assert.deepEqual(buyerPage(webShop,[webItem,webBag],'￥53.05','￥0.00').rows.map(r=>r.cny),[3305,2000]);
skipped(buyerPage(webShop,[webItem,webBag],'￥52.05','￥0.00'));
skipped(buyerPage({...webShop,tradeTitle:'待付款'}));
const closedOrder={...webShop,tradeTitle:'交易关闭'};
const refundItem={...webItem,refundStatus:'退款成功'};
assert.equal(buyerPage(closedOrder,[refundItem],'￥33.05','￥0','33.05').rows[0].stage,'refunded');
skipped(buyerPage(closedOrder,[refundItem],'￥33.05','￥0','2.00'));
skipped(buyerPage(closedOrder,[webItem],'￥33.05','￥0'));

// A repeat purchase action is only a fallback for the same, single product.
function repeat(link,second=false,skuId){
 const web={['shopInfo_'+tid]:{fields:webShop},['orderPayment_'+tid]:{fields:{actualFee:{value:second?'￥66.10':'￥33.05'}}},
  ['operations_'+tid]:{events:{buyAgainTao:[{fields:{url:link}}]}}};
 for(const oid of second?[shirt.oid,bag.oid]:[shirt.oid])web['orderItemInfo_'+tid+'_'+oid]={fields:{orderId:tid,item:{...webItem,skuId}}};
 return read({api:'mtop.taobao.order.queryboughtlistv2',data:{data:web}}).rows[0].skuId
}
const repeatLink='https://item.taobao.com/item.htm?id=998877&skuId=9876543210123456789';
assert.equal(repeat(repeatLink),'9876543210123456789');
assert.equal(repeat(repeatLink,true),undefined);
assert.equal(repeat(repeatLink,false,'222'),'222');
for(const link of [repeatLink+'&skuId=22',repeatLink.replace('998877','1234'),repeatLink.replace('item.taobao.com','other.example')])
 assert.equal(repeat(link),undefined);
assert.equal(scan(card(desktop('//img.alicdn.com/a/photo_200x200.jpg'),'16.00')).rows[0].path,'https://img.alicdn.com/a/photo_200x200.jpg');
assert.equal(scan(card(desktop('//img.alicdn.com/a/full.png_200x200.jpg?time=100'),'16.00')).rows[0].path,'https://img.alicdn.com/a/full.png');
