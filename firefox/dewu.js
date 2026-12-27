'use strict';
(()=>{
 const $=id=>document.getElementById('dewu-'+id);
 const node=(tag,text='',cls='')=>{
  const element=document.createElement(tag);
  element.textContent=text;if(cls)element.className=cls;
  return element
 };
 const api=window.CargoDewu;
 const login=$('login'),fields=$('fields'),phone=$('phone'),country=$('country'),code=$('code'),sendCode=$('send-code');
 const loginStatus=$('login-status'),loginError=$('login-error');
 const orders=$('orders'),list=$('order-list'),refresh=$('refresh'),more=$('more'),logout=$('logout');
 const orderStatus=$('order-status'),orderError=$('order-error');
 const captchaPanel=$('captcha'),captchaFrame=$('captcha-frame');
 const captchaStatus=$('captcha-status'),captchaError=$('captcha-error');
 const CAPTCHA_URL='https://davstatic.dewu.com/captcha.html';
 const CAPTCHA_ORIGIN='https://davstatic.dewu.com';
 const stopTimer=typeof clearTimeout==='function'?clearTimeout:()=>{};
 let ordersVersion=0,lastId='',communityLastId='';
 let resendAt=0,pendingCredentials=null,captchaSessionId=null,captchaTicket=0,captchaBusy=false,captchaResume=null;
 let captchaFrameLoaded=false,captchaFrameRequested=false;
 const captchaFrameWaiters=new Set();
 function captchaMessage(error,fallback){
  const text=error&&(error.msg||error.message);
  return typeof text==='string'&&text.trim()?text:fallback
 }
 function normalizeRaw(raw){
  let value=raw;
  if(typeof value==='string'){
   const text=value.trim();
   if(!text)return {code:0,msg:'',data:''};
   try{value=JSON.parse(text)}catch{return {code:0,msg:text,data:''}}
  }
  if(!value||typeof value!=='object'||Array.isArray(value))return {code:0,msg:'',data:''};
  const normalized={...value};
  if(normalized.data!==undefined&&normalized.data!==null&&typeof normalized.data==='object'){
   normalized.data=JSON.stringify(normalized.data)
  }else if(normalized.data===undefined||normalized.data===null){
   normalized.data=''
  }else if(typeof normalized.data!=='string'){
   normalized.data=String(normalized.data)
  }
  return normalized
 }
 function rawString(raw){return JSON.stringify(normalizeRaw(raw))}
 function postCaptcha(callback,data){
  const target=captchaFrame&&captchaFrame.contentWindow;
  if(!target||typeof target.postMessage!=='function')return;
  try{target.postMessage({source:'cargo-dewu-captcha-host',callback,data},CAPTCHA_ORIGIN)}catch{}
 }
 function requestCaptchaFrame(){
  const frame=$('captcha-frame');
  if(!frame)return null;
  if(!frame.getAttribute('src')){
   captchaFrameRequested=true;
   frame.setAttribute('src',CAPTCHA_URL)
  }
  return frame
 }
 function markCaptchaFrameLoaded(){
  if(!captchaFrameRequested)return;
  captchaFrameLoaded=true;
  for(const wake of [...captchaFrameWaiters])wake(true);
  captchaFrameWaiters.clear()
 }
 if(captchaFrame&&captchaFrame.addEventListener)captchaFrame.addEventListener('load',markCaptchaFrameLoaded);
 function ensureCaptchaFrame(){
  const frame=requestCaptchaFrame();
  if(!frame)return Promise.resolve(null);
  captchaFrameRequested=true;
  if(captchaFrameLoaded)return Promise.resolve(frame);
  return new Promise(resolve=>{
   let settled=false,timer=0;
   const done=loaded=>{
    if(settled)return;
    settled=true;
    stopTimer(timer);
    captchaFrameWaiters.delete(done);
    if(loaded)captchaFrameLoaded=true;
    resolve(loaded?frame:null)
   };
   captchaFrameWaiters.add(done);
   if(typeof setTimeout==='function')timer=setTimeout(()=>done(false),3000)
  })
 }
 function showCaptcha(){
  captchaPanel.hidden=false;
  requestCaptchaFrame()
 }
 function hideCaptcha(){
  ++captchaTicket;
  captchaSessionId=null;captchaBusy=false;
  captchaPanel.hidden=true;
  captchaStatus.textContent='';captchaError.textContent=''
 }
 function clearCredentials(){
  pendingCredentials=null;
  phone.value=code.value=''
 }
 function closeCaptcha(){
  captchaResume=null;
  hideCaptcha();clearCredentials();
  loginError.textContent='';loginStatus.textContent='';
  if(!login.hidden){fields.disabled=false;phone.focus()}
 }
 async function startCaptcha(captchaInfo){
  const sessionId=captchaInfo&&captchaInfo.sessionId!=null?String(captchaInfo.sessionId):'';
  const ticket=++captchaTicket;
  captchaSessionId=sessionId;captchaBusy=false;
  showCaptcha();
  captchaError.textContent='';captchaStatus.textContent='Загружаем проверку…';
  loginError.textContent='';fields.disabled=true;
  if(!api||typeof api.captchaStart!=='function'||!sessionId){
   captchaStatus.textContent='';
   captchaError.textContent='Не удалось запустить проверку Dewu. Закройте окно и попробуйте войти снова.';
   return
  }
  const frame=await ensureCaptchaFrame();
  if(ticket!==captchaTicket||captchaPanel.hidden)return;
  if(!frame){
   captchaStatus.textContent='';
   captchaError.textContent='Не удалось загрузить окно проверки Dewu. Закройте окно и попробуйте войти снова.';
   return
  }
  let result;
  try{
   result=await api.captchaStart(sessionId,'zh')
  }catch(error){
   if(ticket!==captchaTicket||captchaPanel.hidden)return;
   captchaStatus.textContent='';
   captchaError.textContent=captchaMessage(error,'Не удалось запустить проверку Dewu. Закройте окно и попробуйте войти снова.');
   return
  }
  if(ticket!==captchaTicket||captchaPanel.hidden)return;
  captchaStatus.textContent='Пройдите проверку в окне ниже.';
  postCaptcha('openCaptcha',rawString(result&&result.data))
 }
 async function handleCaptchaMessage(method,arg){
  if(captchaPanel.hidden)return;
  if(method==='c'){closeCaptcha();return}
  if(method==='f'||method==='webpCheck'||method==='webpError')return;
  if(method!=='vc'&&method!=='r')return;
  const ticket=captchaTicket,sessionId=captchaSessionId;
  if(captchaBusy)return;
  const action=method==='vc'?api&&api.captchaVerify:api&&api.captchaRefresh;
  if(!sessionId||typeof action!=='function'){
   captchaStatus.textContent='';
   captchaError.textContent='Не удалось выполнить проверку Dewu. Закройте окно и попробуйте войти снова.';
   return
  }
  captchaBusy=true;
  try{
   if(method==='vc'){
    captchaStatus.textContent='Проверяем ответ…';captchaError.textContent='';
    let result;
    try{
     result=await api.captchaVerify(sessionId,'zh',arg)
    }catch(error){
     if(ticket!==captchaTicket||captchaPanel.hidden)return;
     captchaStatus.textContent='';
     const message=captchaMessage(error,'Проверка не пройдена. Попробуйте ещё раз.');
     captchaError.textContent=message;
     const raw=error&&error.raw!=null?error.raw:{code:error&&error.code!=null?error.code:0,msg:message,data:''};
     postCaptcha('verifySuccess',rawString(raw));
     return
    }
    if(ticket!==captchaTicket||captchaPanel.hidden)return;
    postCaptcha('verifySuccess',rawString(result&&result.data));
    const resume=captchaResume;
    captchaResume=null;
    hideCaptcha();
    if(resume&&resume.kind==='sendCode'&&resume.recipient){
     fields.disabled=false;
     await requestSmsCode(resume.recipient);
     return
    }
    await signIn();
    return
   }
   captchaStatus.textContent='Обновляем проверку…';captchaError.textContent='';
   let result;
   try{
    result=await api.captchaRefresh(sessionId,'zh',arg)
   }catch(error){
    if(ticket!==captchaTicket||captchaPanel.hidden)return;
    captchaStatus.textContent='';
    const message=captchaMessage(error,'Не удалось обновить проверку. Попробуйте ещё раз.');
    captchaError.textContent=message;
    const raw=error&&error.raw!=null?error.raw:{code:error&&error.code!=null?error.code:0,msg:message,data:''};
    postCaptcha('refreshSuccess',rawString(raw));
    return
   }
   if(ticket!==captchaTicket||captchaPanel.hidden)return;
   captchaStatus.textContent='Пройдите проверку в окне ниже.';
   postCaptcha('refreshSuccess',rawString(result&&result.data))
  }finally{if(ticket===captchaTicket)captchaBusy=false}
 }
 function onCaptchaMessage(event){
  if(!captchaFrame||event.source!==captchaFrame.contentWindow)return;
  if(event.origin&&event.origin!==CAPTCHA_ORIGIN)return;
  const message=event.data;
  if(!message||typeof message!=='object'||message.source!=='cargo-dewu-captcha')return;
  if(typeof message.method!=='string')return;
  Promise.resolve(handleCaptchaMessage(message.method,message.arg)).catch(()=>{})
 }
 if(typeof window.addEventListener==='function')window.addEventListener('message',onCaptchaMessage);
 $('captcha-close').onclick=closeCaptcha;
 function invalid(field,message){
  loginError.textContent=message;
  field.focus();
  return null
 }
 function readPhone(){
  const countryCode=country.value.trim().replace(/^\+/,''),number=phone.value.replace(/[\s()-]/g,'');
  if(!/^[1-9]\d{0,3}$/.test(countryCode))return invalid(country,'Введите код страны.');
  if(!/^\d{5,15}$/.test(number))return invalid(phone,'Введите номер телефона без кода страны.');
  return {phone:number,countryCode}
 }
 function updateResendButton(){
  const remaining=resendAt-Date.now();
  sendCode.disabled=remaining>0;
  sendCode.textContent=remaining>0?'Отправить повторно ('+Math.ceil(remaining/1000)+' с)':'Отправить повторно';
  if(remaining>0)setTimeout(updateResendButton,remaining%1000||1000)
 }
 async function requestSmsCode(recipient){
  fields.disabled=true;
  loginError.textContent='';loginStatus.textContent='Отправляем код…';
  try{
   await api.sendCaptcha(recipient)
  }catch(error){
   loginStatus.textContent='';
   if(error&&error.captcha){
    captchaResume={kind:'sendCode',recipient};
    await startCaptcha(error.captcha);
    return
   }
   loginError.textContent='Не удалось отправить код. Попробуйте ещё раз.';
   fields.disabled=false;
   return
  }
  fields.disabled=false;
  resendAt=Date.now()+60000;
  updateResendButton();
  loginStatus.textContent='Код отправлен';
  code.focus()
 }
 sendCode.onclick=async()=>{
  if(fields.disabled||sendCode.disabled)return;
  const recipient=readPhone();
  if(!recipient)return;
  await requestSmsCode(recipient)
 };
 async function signIn(){
  loginStatus.textContent='Входим в Dewu…';loginError.textContent='';
  try{
   await api.loginWithCode(pendingCredentials)
  }catch(error){
   loginStatus.textContent='';
   if(error&&error.captcha){
    phone.value='';
    captchaResume={kind:'signIn'};
    await startCaptcha(error.captcha);
    return
   }
   loginError.textContent='Не удалось войти. Проверьте телефон и код из SMS и попробуйте снова.';
   fields.disabled=false;(phone.value?code:phone).focus();return
  }
  loginStatus.textContent='';
  clearCredentials();
  await showOrders(true)
 }
 $('form').onsubmit=event=>{
  event.preventDefault();
  if(fields.disabled)return;
  const recipient=readPhone();
  if(!recipient)return;
  const smsCode=code.value.trim();
  if(!/^\d+$/.test(smsCode))return invalid(code,'Введите код из SMS.');
  pendingCredentials={...recipient,code:smsCode};
  code.value='';fields.disabled=true;
  return signIn()
 };

 const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'});
 const amountFormat=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
 const present=value=>value!==undefined&&value!==null&&value!=='';
 const first=(...values)=>values.find(present);
 function date(value){
  if(!present(value))return;
  const stamp=/^\d+$/.test(value)?Number(value):NaN;
  const date=new Date(Number.isFinite(stamp)?stamp<1e12?stamp*1000:stamp:value);
  if(Number.isNaN(date.getTime()))return node('span',value,'dewu-muted');
  const time=node('time',dateFormat.format(date),'dewu-muted');time.dateTime=date.toISOString();return time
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
  photo.alt='';photo.width=64;photo.height=64;photo.loading='lazy';photo.referrerPolicy='no-referrer';
  photo.onerror=()=>photo.remove();photo.src=src;return photo
 }
 function product(item){
  const info=item.productInfo??item.spuInfo??item,sku=item.skuInfo??item;
  const row=node('div','','dewu-order-item'),body=node('div');
  const photo=image(first(sku.skuPic,sku.imageUrl,sku.skuImage,info.skuPic,info.imageUrl,info.productImage,info.picUrl,item.skuPic,item.imageUrl));
  if(photo)row.append(photo);
  body.append(node('h4',first(sku.skuTitle,sku.title,info.title,info.productName,info.spuName,info.name,item.title,'Товар Dewu')));
  const qty=first(sku.skuQuantity,sku.quantity,item.skuQuantity,item.quantity,item.count);
  const props=first(sku.skuProp,sku.skuProps,sku.properties,item.skuProp,item.skuProps,item.skuName,sku.name===info.name?undefined:sku.name);
  if(present(qty))body.append(node('p',qty+' шт.','dewu-muted'));
  if(present(props))body.append(renderValue(props));
  const price=first(sku.skuPrice,item.skuPrice);
  if(present(price))body.append(node('p',amount(price),'dewu-muted'));
  row.append(body);return row
 }
 function orderBlock(card,label,value){
  if(!present(value)||Array.isArray(value)&&!value.length)return;
  if(typeof value==='object'&&!Array.isArray(value)&&!Object.keys(value).length)return;
  const block=node('div','','dewu-order-block');
  block.append(node('h4',label),renderValue(value));card.append(block)
 }
 function orderAction(label,load,subOrderNo,blocks){
  const button=node('button',label,'secondary'),panel=node('div','','dewu-order-block');
  button.type='button';button.setAttribute('aria-expanded','false');
  panel.hidden=true;blocks.append(panel);
  let loaded=false;
  button.onclick=async()=>{
   if(button.disabled)return;
   panel.hidden=loaded&&!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));
   if(panel.hidden||loaded)return;
   button.disabled=true;
   const status=node('p','Загружаем…','dewu-muted');status.setAttribute('role','status');panel.replaceChildren(status);
   try{
    const {data,raw}=await load(subOrderNo);
    if(!panel.isConnected)return;
    panel.replaceChildren(node('h4',label),renderValue(data),rawViewer(raw??data));loaded=true
   }catch{
    status.textContent='Не удалось загрузить данные. Попробуйте ещё раз.';status.className='dewu-error'
   }finally{button.disabled=false}
  };
  return button
 }
 function orderCard(order){
  const card=node('article','','dewu-card dewu-order');
  const number=first(order.orderNo,order.subOrderNo),title=node('h3',present(number)?'Заказ № '+number:'Заказ Dewu');
  const meta=node('div','','dewu-order-meta');
  const statusInfo=order.statusInfo&&typeof order.statusInfo==='object'?order.statusInfo:{};
  const statusV2=order.statusInfoV2&&typeof order.statusInfoV2==='object'?order.statusInfoV2:{};
  const state=first(statusInfo.statusDesc,statusInfo.statusTip,statusV2.statusDesc,order.statusDesc,
   order.orderStatusDesc,order.orderStatusName,order.statusName,order.orderStatus,order.status,'Статус не указан');
  meta.append(node('span',state,'dewu-badge'));
  const time=date(first(order.addTime,order.createTime,order.orderCreateTime,order.createdAt));
  if(time)meta.append(time);
  const pay=first(order.payAmount,order.paidAmount,order.totalAmount,order.feeInfo?.payAmount,order.feeInfo?.amountSum);
  if(present(pay)){
   const parts=[order.payAmountName,amount(pay),order.payInfoSuffix].filter(present);
   meta.append(node('strong',parts.join(' '),'dewu-amount'))
  }
  card.append(title,meta);
  if(present(order.amountSubTitle))card.append(node('p',order.amountSubTitle,'dewu-muted'));
  const items=order.itemList??order.orderItemList??order.productList;
  if(items?.length){for(const item of items)card.append(product(item))}
  else card.append(product(order));
  orderBlock(card,'Этапы оплаты',first(
   order.stagePaymentInfo?.stagePaymentList,
   order.feeInfo?.stagePaymentInfo?.stagePaymentList,
   order.payStageList,order.paymentStageList,order.payInfo));
  orderBlock(card,'Сроки выполнения',order.performanceCopywriting);
  orderBlock(card,'Состав суммы',order.feeInfo);
  orderBlock(card,'История заказа',order.orderStatusTimelineInfo);
  orderBlock(card,'Доставка',order.logisticInfo);
  orderBlock(card,'Дополнительные сведения',order.extraInfoList);
  const subOrders=new Set();
  const detailNo=first(order.subOrderNo,order.orderNo);
  if(present(detailNo))subOrders.add(detailNo);
  for(const item of items??[])if(present(item.subOrderNo))subOrders.add(item.subOrderNo);
  for(const subOrderNo of subOrders){
   const actions=node('div','','dewu-order-actions'),blocks=node('div');
   if(subOrderNo!==number)actions.append(node('span','Подзаказ № '+subOrderNo,'dewu-muted'));
   actions.append(orderAction('Детали',id=>api.fetchDetail(id),subOrderNo,blocks),orderAction('Трек',id=>api.fetchTrace(id),subOrderNo,blocks));
   card.append(actions,blocks)
  }
  card.append(rawViewer(order));return card
 }
 async function loadOrders(append=false){
  if(orders.hidden||refresh.disabled)return;
  const version=ordersVersion;
  refresh.disabled=more.disabled=true;
  orderError.textContent='';orderStatus.textContent='Загружаем заказы…';
  try{
   const cursor={lastId:append?lastId:'',communityLastId:append?communityLastId:''};
   const {data}=await api.fetchOrders(cursor);
   if(version!==ordersVersion)return;
   const rows=document.createDocumentFragment();
   for(const order of data?.orderList??[])rows.append(orderCard(order));
   if(append)list.append(rows);else list.replaceChildren(rows);
   lastId=data?.lastId??'';communityLastId=data?.communityLastId??'';
   more.hidden=lastId===''&&communityLastId===''||lastId===cursor.lastId&&communityLastId===cursor.communityLastId;
   orderStatus.textContent=list.childElementCount?'Загружено заказов: '+list.childElementCount:'Заказов пока нет.'
  }catch{
   if(version!==ordersVersion)return;
   orderStatus.textContent='';orderError.textContent='Не удалось загрузить заказы. Попробуйте ещё раз.'
  }finally{if(version===ordersVersion)refresh.disabled=more.disabled=false}
 }
 function showOrders(focus=false){
  login.hidden=true;orders.hidden=logout.hidden=false;
  if(focus)$('orders-title').focus();
  return loadOrders()
 }
 refresh.onclick=()=>loadOrders();more.onclick=()=>loadOrders(true);
 logout.onclick=async()=>{
  if(logout.disabled)return;
  logout.disabled=true;orderError.textContent='';
  try{
   await api.logout();
   hideCaptcha();
   ++ordersVersion;lastId=communityLastId='';
   list.replaceChildren();orderStatus.textContent='';refresh.disabled=more.disabled=false;
   orders.hidden=logout.hidden=more.hidden=true;
   login.hidden=fields.disabled=false;
   country.value='86';
   loginStatus.textContent='Вы вышли из Dewu.';phone.focus()
  }catch{orderError.textContent='Не удалось выйти из Dewu. Попробуйте ещё раз.'}
  finally{logout.disabled=false}
 };
 async function restoreSession(){
  try{
   if(!api){loginError.textContent='Модуль Dewu недоступен. Проверьте установку расширения.';return}
   if(await api.session()){await showOrders();return}
  }catch{loginError.textContent='Не удалось проверить сохранённый вход. Попробуйте войти снова.'}
  finally{loginStatus.textContent=''}
  fields.disabled=false
 }
 restoreSession()
})();
