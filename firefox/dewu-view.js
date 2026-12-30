'use strict';
function createDewuView(node){
 const {present,orderTime}=DewuModel;
 const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Shanghai'});
 const amountFormat=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
 function date(value){
  if(!present(value))return;
  const date=orderTime(value);
  if(!date)return node('span',value,'dewu-muted');
  const time=node('time',dateFormat.format(date),'dewu-muted');time.setAttribute('datetime',date.toISOString());return time
 }
 function amount(value){
  const number=Number(value);
  return Number.isFinite(number)?amountFormat.format(number/100)+' ¥':String(value)
 }
 const fieldNames={
  orderNo:'Номер заказа',subOrderNo:'Номер подзаказа',orderStatus:'Статус',orderStatusDesc:'Статус',
  statusInfo:'Статус',statusInfoV2:'Статус',statusDesc:'Статус',statusTip:'Статус',
  feeInfo:'Состав суммы',extraInfoList:'Дополнительные сведения',orderStatusTimelineInfo:'История заказа',
  logisticInfo:'Доставка',segments:'Этапы доставки',waybillNo:'Трек-номер',trackingNo:'Трек-номер',
  payAmount:'К оплате',payAmountName:'Тип суммы',payInfoSuffix:'Подпись оплаты',
  amountSubTitle:'Пояснение к сумме',paidAmount:'Оплачено',totalAmount:'Сумма',
  amountSum:'Итоговая сумма',amount:'Сумма',actualAmount:'Фактическая сумма',
  actualFee:'Фактическая стоимость',originalFee:'Исходная стоимость',discountPrice:'Скидка',
  quantity:'Количество',skuQuantity:'Количество',skuPrice:'Цена товара',
  addTime:'Дата создания',createTime:'Дата создания',orderCreateTime:'Дата создания',
  payTime:'Дата оплаты',paymentTime:'Дата платежа',deadline:'Срок',
  name:'Название',status:'Статус',skuInfo:'Товар',skuTitle:'Название товара',
  skuPic:'Фото товара',skuProp:'Характеристики',skuProps:'Характеристики',
  stagePaymentInfo:'Этапы оплаты',stagePaymentList:'Этапы оплаты',stageTitle:'Этап',
  stageAmountShow:'Сумма',payStageList:'Этапы оплаты',paymentStageList:'Этапы оплаты',
  performanceCopywriting:'Сроки выполнения',performanceTitle:'Заголовок',performanceContent:'Описание',
  additionAndMainOrderInfoList:'Связанные заказы',benefitTagInfoList:'Бонусы',orderLabelList:'Метки',
  orderNoteList:'Заметки',commonNoteList:'Общие заметки',buttonList:'Кнопки',
  topRightList:'Верхний блок',bottomLeftList:'Нижний блок',remarks:'Примечания',subTitle:'Подзаголовок'
 };
 const amountFields=new Set([
  'payAmount','paidAmount','totalAmount','freightAmount','discountAmount','refundAmount',
  'skuPrice','amountSum','amount','actualAmount','actualFee','originalFee','discountPrice',
  'price','goodsPrice','invoiceAmount'
 ]);
 const dateFields=new Set(['addTime','createTime','orderCreateTime','payTime','paymentTime','updateTime','finishTime']);
 function renderValue(value,key){
  if(Array.isArray(value)){
   if(!value.length)return '—';
   const items=node('ol');
   for(const entry of value){const item=node('li');item.append(renderValue(entry));items.append(item)}
   return items
  }
  if(value!==null&&typeof value==='object'){
   const fields=node('dl','','dewu-order-fields');
   for(const [name,entry] of Object.entries(value)){
    const label=Object.hasOwn(fieldNames,name)?fieldNames[name]:name;
    const description=node('dd');description.append(renderValue(entry,name));
    fields.append(node('dt',label),description)
   }
   return fields.childElementCount?fields:'—'
  }
  if(!present(value))return '—';
  if(amountFields.has(key))return amount(value);
  if(dateFields.has(key))return date(value);
  return String(value)
 }
 function rawViewer(value){
  const details=node('details'),raw=node('pre');
  details.append(node('summary','Исходный JSON'),raw);
  details.ontoggle=()=>{
   if(!details.open)return;
   raw.textContent=JSON.stringify(value,null,2);details.ontoggle=null
  };
  return details
 }
 function image(url){
  if(typeof url!=='string')return;
  // Only accept network images, not arbitrary URL schemes or extension paths.
  const src=url.startsWith('//')?'https:'+url:url;
  if(!/^https:\/\//i.test(src))return;
  const photo=node('img');
  photo.alt='';photo.decoding='async';photo.loading='lazy';photo.referrerPolicy='no-referrer';
  photo.onerror=()=>photo.remove();photo.src=src;return photo
 }
 const artwork={
  box:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5V13',
  truck:'M2 5h12v12H9m-4 0H2V5m12 4h4l4 4v4h-2m-4 0h-2M9 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0m11 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  right:'m9 6 6 6-6 6', close:'M6 6l12 12M6 18 18 6',
  copy:'M9 9h11v12H9zM15 5V3H4v12h2', check:'m4 12 5 5L20 6',
  zoom:'M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6'
 };
 function icon(type){
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',artwork[type]);svg.append(path);return svg
 }
 function button(text,cls,description){
  const b=node('button',text,cls);b.type='button';
  if(description){b.title=description;b.setAttribute('aria-label',description)}
  return b
 }
 function copyButton(value,description){
  const b=button('','dw-copy',description);b.append(icon('copy'));
  b.onclick=async()=>{
   try{
    await navigator.clipboard.writeText(String(value));
    b.replaceChildren(icon('check'));b.setAttribute('aria-label','Скопировано');
    setTimeout(()=>{b.replaceChildren(icon('copy'));b.setAttribute('aria-label',description)},1400)
   }catch{
    const range=document.createRange();range.selectNodeContents(b.previousElementSibling);
    const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
    b.title='Номер выделен. Скопируйте его вручную.'
   }
  };
  return b
 }
 function orderBlock(card,label,value){
  if(!present(value)||Array.isArray(value)&&!value.length)return;
  if(typeof value==='object'&&!Array.isArray(value)&&!Object.keys(value).length)return;
  const block=node('div','','dewu-order-block');
  block.append(node('h4',label),renderValue(value));card.append(block)
 }
 function summaryLine(parent,caption,value,copy=false){
  if(!present(value))return;
  const line=node('div','','dw-line');line.append(node('span',caption),node('b',value));
  if(copy)line.append(copyButton(value,'Скопировать '+caption.toLowerCase()));
  parent.append(line)
 }
 return {date,amount,renderValue,rawViewer,image,icon,button,copyButton,orderBlock,summaryLine}
}
