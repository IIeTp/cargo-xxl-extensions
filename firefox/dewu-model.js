// @ts-check
'use strict';
const DewuModel=(()=>{
 const present=value=>value!==undefined&&value!==null&&value!=='';
 const first=(...values)=>values.find(present);
 function orderTime(value){
  if(!present(value))return;
  const stamp=/^\d+$/.test(value)?Number(value):NaN;
  const date=new Date(Number.isFinite(stamp)?stamp<1e12?stamp*1000:stamp:value);
  if(!Number.isNaN(date.getTime()))return date
 }
 const titles=new Map([['交易成功','Завершён'],['交易关闭','Закрыт'],['待付款','Ждёт оплаты'],
  ['待发货','Ждёт отправки'],['待收货','В пути'],['已发货','Отправлен'],['已签收','Вручён'],['已取消','Отменён']]);
 const colors=new Map([['黑色','Чёрный'],['白色','Белый'],['苍郁绿','Тёмно-зелёный'],['月夜黑','Чёрный'],
  ['米白色','Молочный'],['白灰粉','Бело-серо-розовый'],['灰色','Серый'],['粉色','Розовый'],['蓝色','Синий'],
  ['红色','Красный'],['绿色','Зелёный'],['紫色','Фиолетовый'],['有原装鞋盒','с коробкой'],
  ['D宽（标准楦）','полнота D'],['常规版','стандарт'],['白','Белый'],['兰花紫','Сиреневый'],['水泥灰','Серый'],['帆白','Молочный']]);
 function describe(order){
  const status=order.statusInfo||{},v2=order.statusInfoV2||{};
  const raw=String(first(status.statusDesc,v2.statusDesc,order.statusDesc,order.orderStatusDesc,order.orderStatusName,
   order.statusName,status.statusTip,order.orderStatus,order.status,'Статус неизвестен'));
  const code=Number(status.statusValue??v2.statusValue);
  const closed=code===7000||['交易关闭','已取消','Закрыт','Отменён'].includes(raw);
  const value=order.payAmountInvisible?undefined:first(order.payAmount,order.paidAmount,order.totalAmount,order.feeInfo?.payAmount,order.feeInfo?.amountSum);
  const paid=!closed&&positiveInteger(value)&&order.payAmountName!=='应付款'&&
   (['实付','实付款','已支付'].includes(order.payAmountName)||order.paid===true||Number(order.paidAmount)>0);
  const group=closed?'closed':paid?'paid':'other';
  const label=titles.get(raw)||(code===7000?'Закрыт':code===4000?'Завершён':raw);
  return {raw,group,value,label}
 }
 function positiveInteger(value){
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>0?n:null
 }
 function identifier(value){
  if(typeof value==='number'&&!Number.isSafeInteger(value))return null;
  return typeof value==='string'||typeof value==='number'?String(value).trim()||null:null
 }
 function product(item){
  const info=item.productInfo??item.spuInfo??item,s=item.skuInfo??item;
  const src=first(s.skuPic,s.imageUrl,s.skuImage,info.skuPic,info.imageUrl,info.productImage,info.picUrl,item.skuPic,item.imageUrl);
  const title=String(first(s.skuTitle,s.title,info.title,info.productName,info.spuName,info.name,item.title,'Товар Dewu'));
  const qty=first(s.skuQuantity,s.quantity,item.skuQuantity,item.quantity,item.count);
  const props=first(s.skuProp,s.skuProps,s.properties,item.skuProp,item.skuProps,item.skuName,s.name===info.name?undefined:s.name);
  const price=first(s.skuPrice,item.skuPrice);
  // A short label is for browsing only. The dialog and search always retain the original text.
  const latin=title.match(/[A-Za-z][A-Za-z0-9 .&'’/+()-]*/)?.[0].trim();
  const kind=[['羽绒服','Пуховик'],['裤','Брюки'],['短袖','Футболка'],['双肩包','Рюкзак'],['运动鞋','Кроссовки']]
   .find(([word])=>title.includes(word))?.[1];
  const short=/\p{Script=Han}/u.test(title)&&latin&&latin.length>=3&&!/[А-Яа-я]/.test(title)?
   (kind&&latin.split(/\s+/).length===1?kind+' ':'')+latin:title;
  const spec=typeof props==='string'?props.trim().split(/\s+/)
   .map(w=>w.split('/').map(x=>colors.get(x)||x).join('/')).join(' · ')
   .replace(/(\d) · (мл|л|мг|г|кг|мм|см|м|шт\.?|ml|kg|cm|mm)(?=$| · )/gi,'$1\u00a0$2'):'';
  return {src,title,short,props,qty,price,spec,article:identifier(s.articleNumber),
   goodsId:identifier(first(s.spuId,info.spuId)),skuId:identifier(s.skuId),subOrderId:identifier(item.subOrderNo)}
 }
 function orderNumbers(order,items){
  const ids=new Set(),add=value=>{const id=identifier(value);if(id)ids.add(id)};
  for(const item of items)add(item.subOrderNo);
  if(present(order.subOrderNo))add(order.subOrderNo);
  if(!ids.size)add(order.orderNo);
  return [...ids]
 }
 function readResult(data,kind){
  const extra=Array.isArray(data.extraInfoList)?data.extraInfoList:[];
  const shipping=data.shippingInfo||data.logisticInfo||{};
  const track=first(shipping.expressNo,shipping.waybillNo,shipping.trackingNo,data.waybillNo,data.trackingNo,
   extra.find(x=>x?.title==='快递单号')?.desc);
  const number=typeof track==='string'||typeof track==='number'?String(track).trim():'';
  return {number,carrier:identifier(first(shipping.channelName,shipping.expressName,shipping.carrierName)),
   received:kind==='trace'&&typeof data.hasReceived==='boolean'?data.hasReceived:null}
 }
 return {present,first,orderTime,describe,positiveInteger,identifier,product,orderNumbers,readResult}
})();
