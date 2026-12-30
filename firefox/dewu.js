'use strict';
(()=>{
 const $=id=>document.getElementById('dewu-'+id);
 const node=(tag,text='',cls='')=>{
  const element=document.createElement(tag);
  element.textContent=text;if(cls)element.className=cls;
  return element
 };
 const api=window.CargoDewu;
 const login=$('login'),fields=$('fields'),phone=$('phone'),code=$('code'),sendCode=$('send-code');
 const loginStatus=$('login-status'),loginError=$('login-error');
 const orders=$('orders'),list=$('order-list'),refresh=$('refresh'),retryPage=$('reload-page'),logout=$('logout');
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
 const checkLabels={
  loading:'Загружаем задание…',
  ready:'Выполните задание для входа.',
  checking:'Проверяем ответ…',
  refreshing:'Обновляем задание…',
  unavailable:'Не удалось открыть задание.'
 };
 function showCheckState(phase){
  captchaPanel.dataset.phase=phase;
  captchaStatus.textContent=checkLabels[phase]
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
  phone.value=code.value='';showPhoneStep(false)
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
  captchaError.textContent='';showCheckState('loading');
  $('captcha-title').focus();
  loginError.textContent='';fields.disabled=true;
  if(!api||typeof api.captchaStart!=='function'||!sessionId){
   showCheckState('unavailable');
   captchaError.textContent='Вернитесь ко входу и повторите попытку.';
   return
  }
  const frame=await ensureCaptchaFrame();
  if(ticket!==captchaTicket||captchaPanel.hidden)return;
  if(!frame){
   showCheckState('unavailable');
   captchaError.textContent='Проверьте подключение к интернету и попробуйте войти снова.';
   return
  }
  let result;
  try{
   result=await api.captchaStart(sessionId,'zh')
  }catch(error){
   if(ticket!==captchaTicket||captchaPanel.hidden)return;
   showCheckState('unavailable');
   captchaError.textContent=captchaMessage(error,'Вернитесь ко входу и повторите попытку.');
   return
  }
  if(ticket!==captchaTicket||captchaPanel.hidden)return;
  showCheckState('ready');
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
   showCheckState('unavailable');
   captchaError.textContent='Вернитесь ко входу и повторите попытку.';
   return
  }
  captchaBusy=true;
  try{
   if(method==='vc'){
    showCheckState('checking');captchaError.textContent='';
    let result;
    try{
     result=await api.captchaVerify(sessionId,'zh',arg)
    }catch(error){
     if(ticket!==captchaTicket||captchaPanel.hidden)return;
     showCheckState('ready');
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
   showCheckState('refreshing');captchaError.textContent='';
   let result;
   try{
    result=await api.captchaRefresh(sessionId,'zh',arg)
   }catch(error){
    if(ticket!==captchaTicket||captchaPanel.hidden)return;
    showCheckState('ready');
    const message=captchaMessage(error,'Не удалось обновить проверку. Попробуйте ещё раз.');
    captchaError.textContent=message;
    const raw=error&&error.raw!=null?error.raw:{code:error&&error.code!=null?error.code:0,msg:message,data:''};
    postCaptcha('refreshSuccess',rawString(raw));
    return
   }
   if(ticket!==captchaTicket||captchaPanel.hidden)return;
   showCheckState('ready');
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
 // The form accepts a complete international number. The existing API expects two strings.
 const shortCodes=new Set('20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98'.split(' '));
 function readPhone(){
  let digits=phone.value.trim().replace(/[\s().-]/g,'');
  if(/^1[3-9]\d{9}$/.test(digits))digits='86'+digits;
  digits=digits.replace(/^(?:\+|00)/,'');
  const message='Введите номер с кодом страны, например +375 29 123 45 67.';
  if(!/^[1-9]\d{6,14}$/.test(digits))return invalid(phone,message);
  const size=/^[17]/.test(digits)?1:shortCodes.has(digits.slice(0,2))?2:3;
  const countryCode=digits.slice(0,size),number=digits.slice(size);
  const length=({375:9,7:10,86:11,1:10})[countryCode];
  if(number.length<5||length&&number.length!==length)return invalid(phone,message);
  return {phone:number,countryCode}
 }
 const initialPrompt=$('prompt').textContent;
 let smsStep=false,resendTimer=0;
 function showPhoneStep(sms){
  smsStep=sms;
  $('number-field').hidden=sms;phone.required=!sms;phone.readOnly=sms;
  $('sms-field').hidden=$('change-number').hidden=$('enter').hidden=!sms;
  code.required=sms;code.value='';
  $('login-title').textContent=sms?'Подтвердите вход':'Вход в Dewu';
  $('prompt').textContent=sms?'Код отправлен на номер •••• '+phone.value.replace(/\D/g,'').slice(-4)+'.':initialPrompt;
  sendCode.className=sms?'secondary':'primary';
  updateResendButton()
 }
 $('change-number').onclick=()=>{
  if(fields.disabled)return;
  showPhoneStep(false);loginStatus.textContent=loginError.textContent='';phone.focus()
 };
 function updateResendButton(){
  stopTimer(resendTimer);
  const remaining=resendAt-Date.now();
  sendCode.disabled=remaining>0;
  sendCode.textContent=(smsStep?'Отправить повторно':'Получить код')+(remaining>0?' ('+Math.ceil(remaining/1000)+' с)':'');
  if(remaining>0)resendTimer=setTimeout(updateResendButton,remaining%1000||1000)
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
  showPhoneStep(true);
  loginStatus.textContent='';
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
   if(!phone.value)showPhoneStep(false);
   fields.disabled=false;(phone.value?code:phone).focus();return
  }
  loginStatus.textContent='';
  clearCredentials();
  await showOrders(true)
 }
 $('form').onsubmit=event=>{
  event.preventDefault();
  if(fields.disabled)return;
  if(!smsStep){sendCode.click();return}
  const recipient=readPhone();
  if(!recipient)return;
  const smsCode=code.value.trim();
  if(!/^\d+$/.test(smsCode))return invalid(code,'Введите код из SMS.');
  pendingCredentials={...recipient,code:smsCode};
  code.value='';fields.disabled=true;
  return signIn()
 };

 const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Shanghai'});
 const amountFormat=new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
 const present=value=>value!==undefined&&value!==null&&value!=='';
 const first=(...values)=>values.find(present);
 function orderTime(value){
  if(!present(value))return;
  const stamp=/^\d+$/.test(value)?Number(value):NaN;
  const date=new Date(Number.isFinite(stamp)?stamp<1e12?stamp*1000:stamp:value);
  if(!Number.isNaN(date.getTime()))return date
 }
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
 // Order view. Only the original order and suborder identifiers are used for lookups.
 const entries=new Map(),selection=createDewuSelection(positiveInteger),selected=selection.chosen;
 const pickAll=$('select-all'),bar=$('selection'),search=$('search'),toggle=$('toggle');
 const filters=[...$('filters').querySelectorAll('button')];
 const shortDate=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Shanghai'});
 const titles=new Map([['交易成功','Завершён'],['交易关闭','Закрыт'],['待付款','Ждёт оплаты'],
  ['待发货','Ждёт отправки'],['待收货','В пути'],['已发货','Отправлен'],['已签收','Вручён'],['已取消','Отменён']]);
 const colors=new Map([['黑色','Чёрный'],['白色','Белый'],['苍郁绿','Тёмно-зелёный'],['月夜黑','Чёрный'],
  ['米白色','Молочный'],['白灰粉','Бело-серо-розовый'],['灰色','Серый'],['粉色','Розовый'],['蓝色','Синий'],
  ['红色','Красный'],['绿色','Зелёный'],['紫色','Фиолетовый'],['有原装鞋盒','с коробкой'],
  ['D宽（标准楦）','полнота D'],['常规版','стандарт'],['白','Белый'],['兰花紫','Сиреневый'],['水泥灰','Серый'],['帆白','Молочный']]);
 let activeFilter='all',onlyPicked=false,visible=[],openEntry=null,serial=0;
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
 function showResult(job,data,raw){
  const body=node('div'),isTrace=job.kind==='trace',r=job.result;
  if(isTrace){
   summaryLine(body,'Трек',r.number,true);summaryLine(body,'Перевозчик',r.carrier);
   if(r.received)summaryLine(body,'В Китае','Вручено');
   for(const stage of Array.isArray(data.segments)?data.segments:[]){
    const title=first(stage.stageTitle,stage.mainTitle,stage.name);
    if(!Array.isArray(stage.items)){if(title)body.append(node('p',title));continue}
    const history=node('details','','dw-history');
    history.append(node('summary',title||'История доставки'));
    for(const event of stage.items){
     const text=[event.arriveDate,event.arriveTime,event.title,event.desc].filter(present).join(' · ');
     if(text)history.append(node('p',text))
    }
    body.append(history)
   }
  }else{
   const fees=data.feeInfo||{},base=data.basicOrderInfo||{};
   summaryLine(body,'Подзаказ',base.subOrderNo);
   if(present(fees.amountSum))summaryLine(body,fees.amountTitle==='实付款'?'Оплачено':'Сумма',amount(fees.amountSum));
   for(const part of Array.isArray(fees.amountList)?fees.amountList:[]){
    if(present(part.actualAmount))summaryLine(body,part.amountTitle||'Расходы',amount(part.actualAmount))
   }
   for(const item of Array.isArray(data.extraInfoList)?data.extraInfoList:[]){
    const label=({'创建时间':'Создан','完成时间':'Завершён','快递单号':'Трек'})[item.title];
    if(typeof label==='string')summaryLine(body,label,item.desc,label==='Трек');
    else if(item.name&&present(item.value))summaryLine(body,item.name,item.value)
   }
   if(data.orderStatusTimelineInfo)orderBlock(body,'История заказа',data.orderStatusTimelineInfo);
   if(!body.childElementCount&&fees.payAmount!=null)summaryLine(body,'Сумма',amount(fees.payAmount))
  }
  if(!body.childElementCount)body.append(node('p',isTrace?'Перевозчик ещё не передал данные.':'Дополнительных сведений пока нет.','dewu-muted'));
  job.panel.replaceChildren(body,rawViewer(raw??data))
 }
 // A request belongs to an order, independently of whether it is on screen.
 const isCurrent=e=>entries.get(e.key)===e;
 const queue=new Set();
 let busy=false;
 function nextJob(){
  if(busy||orders.hidden||logout.disabled)return;
  while(queue.size){
   const job=queue.values().next().value,e=job.entry;
   queue.delete(job);
   if(job.state!=='queued')continue;
   if(!isCurrent(e)||(!job.manual&&!selected.has(e))){
    finishJob(job,'idle');continue
   }
   busy=true;
   runJob(job).finally(()=>{
    busy=false;
    nextJob()
   });
   return
  }
 }
 function finishJob(job,state){
  job.state=state;job.manual=false;
 }
 async function runJob(job){
  const e=job.entry;
  job.state='loading';paintJob(job);paint(e);updateBar();
  try{
   const response=await (job.kind==='detail'?api.fetchDetail(job.id):api.fetchTrace(job.id));
   if(!isCurrent(e)||orders.hidden)return;
   const data=response?.data,ref=data?.basicOrderInfo?.subOrderNo;
   if(!data||typeof data!=='object'||Array.isArray(data)||present(ref)&&String(ref)!==job.id)throw Error('order');
   job.result=readResult(data,job.kind);
   job.response=response;finishJob(job,'done')
  }catch{
   job.result=null;
   finishJob(job,'error')
  }finally{
   if(job.state==='loading')finishJob(job,'idle');
   if(isCurrent(e)){
    const before=e.trackText;
    paintJob(job);paint(e);
    const query=search.value.trim().toLowerCase();
    if(query&&!e.words.includes(query)&&before.includes(query)!==e.trackText.includes(query))applyFilters();
    else updateBar()
   }
  }
  if(queue.size)await new Promise(resolve=>setTimeout(resolve,350))
 }
 function requestJob(job,manual=false){
  if(job.state==='done')return;
  if(manual)job.manual=true;
  if(job.state==='loading'||job.state==='queued')return;
  job.state='queued';
  paintJob(job);queue.add(job)
 }
 function paintJob(job){
  if(!job.action)return;
  job.action.disabled=job.state==='loading';
  if(job.panel.hidden)return;
  if(job.state==='done')showResult(job,job.response.data,job.response.raw);
  else if(job.state==='error')job.panel.replaceChildren(node('p','Не удалось получить данные. Нажмите ещё раз.','dewu-error'));
  else job.panel.replaceChildren(node('p','Загружаем…','dewu-muted'))
 }
 function actionFor(e,id,kind,label,panels){
  const action=button(label,'secondary'),panel=node('div','','dewu-order-block');
  const job=e.jobs.find(j=>j.id===id&&j.kind===kind);
  job.action=action;job.panel=panel;
  panel.hidden=true;panels.append(panel);paintJob(job);
  panel.id='dw-info-'+(++serial);
  action.setAttribute('aria-controls',panel.id);action.setAttribute('aria-expanded','false');
  action.onclick=()=>{
   panel.hidden=job.state!=='error'&&!panel.hidden;
   action.setAttribute('aria-expanded',String(!panel.hidden));
   if(panel.hidden)return;
   requestJob(job,true);paintJob(job);nextJob()
  };
  return action
 }
 function paint(e){
  const tracks=new Map(),claimed=new Map();
  let conflict=false;
  for(const job of e.jobs){
   const r=job.result;
   if(!r?.number)continue;
   if(claimed.has(job.id)&&claimed.get(job.id)!==r.number)conflict=true;
   claimed.set(job.id,r.number);
   if(!tracks.has(r.number)||job.kind==='trace')tracks.set(r.number,r)
  }
  const picked=selected.has(e),errors=e.jobs.some(j=>j.state==='error');
  const loading=e.jobs.some(j=>j.state==='loading'),waiting=e.jobs.some(j=>j.state==='queued');
  e.done=e.jobs.length>0&&e.jobs.every(j=>j.state==='done');
  e.tracks=[...tracks.values()];e.conflict=conflict;
  e.failed=errors;e.hasTrack=tracks.size>0&&!conflict;
  e.trackText=[...tracks.keys()].join(' ').toLowerCase();
  selection.refresh(e);
  if(e.reviewTrack)paintReview(e);
  if(e.card)paintCard(e,picked,loading,waiting);
  if(!e.delivery)return;
  e.delivery.replaceChildren();
  if(conflict)e.delivery.append(node('p','Номера в деталях и доставке отличаются. Сверьте оба ответа.','dewu-error'));
  else for(const r of tracks.values()){
   const line=node('div','','dw-shipment');
   line.append(icon('truck'),node('b',r.number),copyButton(r.number,'Скопировать трек'));
   const state=[r.carrier,r.received?'Вручено в Китае':''].filter(present).join(' · ');
   if(state)line.append(node('small',state));
   e.delivery.append(line)
  }
  if(errors)e.delivery.append(node('p','Часть данных не загрузилась. Повторите запрос в нужном разделе.','dewu-muted'));
  else if(loading||waiting)e.delivery.append(node('p',loading?'Уточняем данные…':'Заказ в очереди','dewu-muted'));
  else if(e.done&&!e.hasTrack)e.delivery.append(node('p','В ответе Dewu пока нет трека.','dewu-muted'));
  if(e.selectAction){
   e.selectAction.textContent=picked?'Снять выделение':'Выбрать заказ';
   e.selectAction.className=picked?'secondary':'primary'
  }
 }
 function paintCard(e,picked,loading,waiting){
  const {conflict,failed:errors}=e;
  if(e.pick)e.pick.checked=picked;
  e.card.classList.toggle('picked',picked);
  const fallback=e.number?'№ '+e.number:'Заказ Dewu';
  let text=fallback,tone='';
  if(conflict){text='Проверьте трек';tone='warn'}
  else if(e.hasTrack){text=e.tracks.length>1?'Треков · '+e.tracks.length:e.tracks[0].number;tone='track'}
  else if(errors){text='Данные неполные';tone='warn'}
  else if(picked&&(loading||waiting))text=loading?'Уточняем доставку…':'В очереди';
  else if(e.done)text='Трек пока не указан';
  e.foot.className='dw-foot '+tone;
  const caption=node('span',text);
  if(e.number&&text===fallback){caption.className='dw-order-tail';caption.textContent=e.number;caption.title=fallback}
  e.foot.replaceChildren(icon(e.hasTrack?'truck':'box'),caption,icon('right'))
 }
 function pick(e,on){
  if(!e.eligible||selected.has(e)===on)return;
  if(on){
   selected.add(e);
   for(const job of e.jobs)requestJob(job)
  }else{
   selected.delete(e);
   for(const job of e.jobs)if(job.state==='queued'&&!job.manual){
    queue.delete(job);
    finishJob(job,'idle')
   }
  }
  paint(e)
 }
 function pickMany(items,on){
  for(const e of items)pick(e,on);
  if(onlyPicked){
   if(!selected.size)onlyPicked=false;
   applyFilters()
  }else{
   syncSelectAll();
   updateBar()
  }
  nextJob()
 }
 function setText(element,value){
  if(element.textContent!==value)element.textContent=value
 }
 function updateBar(){
  const n=selected.size;
  bar.hidden=!n;list.classList.toggle('selecting',!!n);
  prepare.disabled=!entries.size||loadingFirst;
  if(n)$('hint').hidden=true;
  updateReview();
  if(!n)return;
  const {total,failed,tracked,settled}=selection.stats;
  setText($('total'),'Выбрано '+n+' · '+amount(total));
  setText($('progress'),(settled<n?'Проверено '+settled+' из '+n+' · ':'')+'С треком '+tracked+' из '+n+
   (failed?' · Ошибок '+failed:''));
  $('retry').hidden=failed===0;
  setText(toggle,onlyPicked?'Ко всем':'Только выбранные');toggle.setAttribute('aria-pressed',String(onlyPicked))
 }
 function syncSelectAll(){
  // With the full list visible, every selected entry is already in this view.
  let marked=selected.size;
  if(selected.size&&visible.length&&(search.value.trim()||activeFilter!=='all'||onlyPicked)){
   marked=0;
   for(const e of visible)if(selected.has(e))marked++
  }
  pickAll.checked=visible.length>0&&marked===visible.length;
  pickAll.indeterminate=marked>0&&marked<visible.length;
  pickAll.disabled=!visible.length
 }
 pickAll.title='Отметить оплаченные заказы среди загруженных по текущему фильтру';
 function applyFilters(){
  const query=search.value.trim().toLowerCase(),counts={all:0,paid:0,closed:0,other:0};
  visible=[];
  const shown=[];
  for(const e of entries.values()){
   const found=(!onlyPicked||selected.has(e))&&(!query||e.words.includes(query)||e.trackText.includes(query));
   if(found){counts.all++;counts[e.desc.group]++}
   const match=found&&(activeFilter==='all'||activeFilter===e.desc.group);
   if(match){shown.push(e);if(e.eligible)visible.push(e)}
  }
  for(const tab of filters){
   const value=tab.dataset.filter;
   tab.querySelector('span').textContent=String(counts[value]);
   tab.setAttribute('aria-pressed',String(activeFilter===value));
   tab.hidden=value==='other'&&!counts.other&&activeFilter!=='other'
  }
  syncSelectAll();
  const exhausted=!hasNext||onlyPicked;
  orderStatus.classList.toggle('dw-empty',!shown.length);
  orderStatus.textContent=shown.length?'Показано '+shown.length+' из '+entries.size:
   entries.size?'Нет подходящих заказов. Измените поиск или фильтр.':'Заказов пока нет.';
  orderStatus.hidden=!exhausted||pageError;
  updateBar();
  gallery.set(shown);
  if(!shown.length)planNextPage()
 }
 search.oninput=()=>{$('hint').hidden=true;applyFilters()};
 for(const tab of filters)tab.onclick=()=>{$('hint').hidden=true;activeFilter=tab.dataset.filter;onlyPicked=false;applyFilters()};
 for(const control of orders.querySelectorAll('[data-view]'))control.onclick=()=>{
  gallery.setLayout(control.dataset.view);
  for(const b of orders.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b===control))
 };
 pickAll.onchange=()=>pickMany(visible,pickAll.checked);
 $('clear').onclick=()=>pickMany([...selected],false);
 $('retry').onclick=()=>{
  for(const e of selected)if(e.failed){
   for(const job of e.jobs)if(job.state==='error')requestJob(job);
   paint(e)
  }
  updateBar();nextJob()
 };
 toggle.onclick=()=>{
  onlyPicked=!onlyPicked;
  if(onlyPicked){activeFilter='all';search.value=''}
  applyFilters()
 };
 const review=$('review'),prepare=$('import');
 const transfer=createDewuTransfer(selection.snapshot);
 function reviewText(e){
  if(e.conflict)return 'Треки расходятся · номер не выгружается';
  const tracks=e.tracks.map(r=>[r.carrier,r.number].filter(Boolean).join(' '));
  if(e.jobs.some(j=>['loading','queued'].includes(j.state)))tracks.push('Проверяем…');
  else if(e.failed)tracks.push('Получены не все данные');
  else if(!tracks.length)tracks.push('Трек пока не указан');
  return tracks.join(' · ')
 }
 const reviewWindow=createDewuWindow($('review-rows'),renderReview,e=>{e.reviewTrack=null},{dialog:review});
 function renderReview(e){
  const row=node('div','','dw-review-row'),fields=node('div'),cover=node('div','','dw-review-photo');
  row.setAttribute('role','listitem');
  const photo=image(e.items[0].src);if(photo)cover.append(photo);
  e.reviewTrack=node('span');paintReview(e);
  const title=e.items.map(p=>[p.short,p.spec].filter(Boolean).join(' · ')).join(', ');
  fields.append(node('b',title),node('span','№ '+e.number),e.reviewTrack);
  row.append(cover,fields,node('strong',amount(e.desc.value)));
  return row
 }
 function paintReview(e){
  e.reviewTrack.textContent=reviewText(e);
  e.reviewTrack.className=e.failed||e.conflict?'warn':e.hasTrack?'track':''
 }
 function updateReview(){
  if(!review.open)return;
  const {settled:ready,tracked,issues}=selection.stats;
  setText($('review-status'),(ready<selected.size?'Проверено '+ready+' из '+selected.size+' · ':'')+
   'С треком '+tracked+(issues?' · Требуют проверки '+issues:''));
  transfer.ready(selected.size>0&&ready===selected.size)
 }
 function openReview(){
  if(orders.hidden||prepare.disabled||review.open||openEntry)return;
  if(!selected.size){
   const hint=$('hint');
   hint.textContent=visible.length?'Отметь оплаченные заказы. После проверки треков их можно передать в Cargo XXL.':
    'В этом списке нет оплаченных заказов для импорта. Измените фильтр или поиск.';
   hint.hidden=false;(pickAll.disabled?search:pickAll).focus();return
  }
  const rows=[...selected],{total}=selection.stats;
  $('review-total').textContent='Заказов '+selected.size+' · '+amount(total);
  review.showModal();review.scrollTop=0;transfer.start();reviewWindow.set(rows);updateReview();
  document.documentElement.classList.add('dw-modal');
  window.history.pushState({dwReview:true},'')
 }
 function leaveReview(){
  if(window.history.state?.dwReview)window.history.back();
  else review.close()
 }
 prepare.onclick=$('preview').onclick=openReview;
 $('review-close').onclick=$('review-back').onclick=leaveReview;
 review.oncancel=ev=>{ev.preventDefault();leaveReview()};
 review.onclick=ev=>{if(ev.target===review)leaveReview()};
 review.onclose=()=>{
  document.documentElement.classList.remove('dw-modal');
  reviewWindow.clear();gallery.invalidate();planNextPage()
 };
 function openOrder(e){
  if(openEntry||review.open)return;
  openEntry=e;
  const dialog=makeDialog(e,e.order,e.items,e.ids,date(e.created));
  orders.append(dialog);paint(e);e.loadPhoto();dialog.showModal();
  e.dialog.scrollTop=0;document.documentElement.classList.add('dw-modal');
  if(window.history)window.history.pushState({dwOrder:true},'')
 }
 function back(e){
  if(window.history?.state?.dwOrder){window.history.back();return}
  if(e.zoomed)e.zoom(false);else e.dialog.close()
 }
 window.addEventListener('popstate',event=>{
  if(review.open){review.close();return}
  if(!openEntry)return;
  if(openEntry.zoomed&&event.state?.dwOrder){openEntry.zoom(false);return}
  openEntry.dialog.close()
 });
 function makeDialog(e,order,items,ids,created){
  const modal=e.dialog=node('dialog','','dw-dialog');
  const top=node('div','','dw-dialog-top'),title=node('h3',e.number?'Заказ № '+e.number:'Заказ Dewu');
  const close=button('','dw-close','Закрыть');close.append(icon('close'));
  title.id='dw-title-'+(++serial);modal.setAttribute('aria-labelledby',title.id);
  top.append(title);if(e.number)top.append(copyButton(e.number,'Скопировать номер заказа'));top.append(close);
  modal.append(top);
  const body=node('div','','dw-dialog-body');
  modal.append(body);
  const photos=[];
  for(const item of items){
   const line=node('div','','dw-detail-product');
   const picture=button('','dw-picture','Увеличить фото');picture.append(icon('zoom'));
   const fields=node('div');
   fields.append(node('h4',item.title));
   if(present(item.props)){
    const props=node('div','','dewu-muted');props.append(renderValue(item.props));fields.append(props)
   }
   const samePrice=items.length===1&&Number(item.qty)===1&&Number(item.price)===Number(e.desc.value);
   const qty=[present(item.qty)?item.qty+' шт.':'',!samePrice&&present(item.price)?amount(item.price)+' за шт.':''].filter(Boolean);
   if(qty.length)fields.append(node('p',qty.join(' · ')));
   if(item.article)fields.append(node('p','Артикул '+item.article,'dewu-muted'));
   if(item.src){line.append(picture);photos.push({picture,item})}
   line.append(fields);body.append(line)
  }
  e.loadPhoto=()=>{
   for(const {picture,item} of photos.splice(0)){
    const img=image(item.src);
    if(!img){picture.remove();continue}
    img.onerror=()=>picture.remove();picture.prepend(img);
    picture.onclick=()=>{
     if(e.zoomed){back(e);return}
     e.zoom(true,picture);if(window.history)window.history.pushState({dwOrder:true,dwZoom:true},'')
    }
   }
  };
  e.zoom=(on,picture)=>{
   if(e.zoomed){e.zoomed.classList.remove('dw-zoom');e.zoomed.setAttribute('aria-label','Увеличить фото')}
   e.zoomed=on?picture:null;modal.classList.toggle('zooming',on);
   if(on){
    e.scroll=modal.scrollTop;modal.scrollTop=0;
    picture.classList.add('dw-zoom');picture.setAttribute('aria-label','Закрыть фото')
   }else if(e.scroll){modal.scrollTop=e.scroll;e.scroll=0}
  };
  close.onclick=()=>back(e);modal.oncancel=ev=>{ev.preventDefault();back(e)};
  modal.onclick=ev=>{if(ev.target===modal)back(e)};
  modal.onclose=()=>{
   if(openEntry===e)openEntry=null;
   e.zoom(false);document.documentElement.classList.remove('dw-modal');
   modal.remove();
   for(const job of e.jobs)job.action=job.panel=null;
   e.dialog=e.delivery=e.selectAction=e.zoom=e.loadPhoto=null;
   gallery.invalidate();planNextPage()
  };
  const meta=node('div','','dw-detail-summary');
  if(present(e.desc.value)){
   const caption=e.desc.group==='paid'?'Оплачено':e.desc.group==='closed'?'Сумма заказа':'К оплате';
   summaryLine(meta,caption,amount(e.desc.value));
   meta.classList.add('has-price')
  }
  if(created)summaryLine(meta,'Дата в Китае',created.textContent);
  summaryLine(meta,'Статус Dewu',e.desc.label);
  body.append(meta);
  e.delivery=node('div','','dw-delivery');body.append(e.delivery);
  for(const id of ids){
   const actions=node('div','','dewu-order-actions'),panels=node('div');
   if(id!==e.number)body.append(node('p','Подзаказ № '+id,'dewu-muted'));
   actions.append(actionFor(e,id,'detail','Детали',panels),actionFor(e,id,'trace','Трек',panels));
   body.append(actions,panels)
  }
  const original=node('div','','dw-original');
  original.append(node('span',[e.desc.raw,order.payAmountName,order.payInfoSuffix,order.amountSubTitle].filter(present).join(' · ')));
  const info=node('details','','dw-extra');
  orderBlock(info,'Этапы оплаты',first(order.stagePaymentInfo?.stagePaymentList,
   order.feeInfo?.stagePaymentInfo?.stagePaymentList,order.payStageList,order.paymentStageList,order.payInfo));
  orderBlock(info,'Сроки выполнения',order.performanceCopywriting);
  orderBlock(info,'Состав суммы',order.feeInfo);
  orderBlock(info,'История заказа',order.orderStatusTimelineInfo);
  orderBlock(info,'Доставка',order.logisticInfo);
  orderBlock(info,'Дополнительные сведения',order.extraInfoList);
  if(info.childElementCount){
   info.prepend(node('summary','Дополнительные данные заказа'));body.append(info)
  }
  body.append(original,rawViewer(order));
  if(e.eligible){
   const bottom=node('div','','dw-dialog-bottom');
   e.selectAction=button('Выбрать заказ','primary');
   e.selectAction.onclick=()=>pickMany([e],!selected.has(e));
   bottom.append(e.selectAction);modal.append(bottom)
  }
  return modal
 }
 function makeEntry(order,key){
  const rawItems=order.itemList??order.orderItemList??order.productList;
  const source=Array.isArray(rawItems)&&rawItems.length?rawItems.filter(Boolean):[order];
  if(!source.length)source.push(order);
  const ids=orderNumbers(order,source),items=source.map(product);
  const number=identifier(first(order.orderNo,order.subOrderNo))||'';
  const desc=describe(order),created=first(order.addTime,order.createTime,order.orderCreateTime,order.createdAt);
  const e={key,order,number,desc,ids,items,created,trackText:'',tracks:[],eligible:desc.group==='paid'&&!!number&&ids.length>0};
  e.timestamp=orderTime(created)?.toISOString();
  e.jobs=ids.flatMap(id=>['detail','trace'].map(kind=>({entry:e,kind,id,state:'idle',manual:false})));
  e.words=[number,...ids,...items.flatMap(item=>[item.title,item.short,item.spec,item.article,JSON.stringify(item.props)])].join(' ').toLowerCase();
  return e
 }
 function releaseCard(e){
  e.card=e.pick=e.foot=null
 }
 function orderCard(e){
  const {number,desc,items}=e,main=items[0],card=e.card=node('article','','dewu-order');
  card.setAttribute('aria-label',main.short);
  const media=node('div','','dw-media'),cover=image(main.src);
  if(cover)media.append(cover);
  const content=node('div','','dw-content'),prices=node('div','','dw-prices');
  if(present(desc.value)){
   const p=node('strong',amount(desc.value));
   p.title=desc.group==='paid'?'Оплачено':desc.group==='closed'?'Сумма закрытого заказа':'Сумма заказа';
   prices.append(p);
   if(desc.group==='paid'&&items.length===1&&Number(main.qty)===1&&Number(main.price)>Number(desc.value)){
    const old=node('s',amount(main.price));old.title='Цена товара до скидки';prices.append(old)
   }
  }else prices.append(node('span','Сумма скрыта','dewu-muted'));
  if(e.timestamp){
   const created=date(e.timestamp),when=created.cloneNode(true);
   when.textContent=shortDate.format(new Date(e.timestamp)).replace(/\s+г\.$/,'');
   when.title=created.textContent+' · Китай';prices.append(when)
  }
  const name=node('h3',main.short);name.title=main.title;
  const spec=main.spec.split(' · ').filter(part=>part!=='стандарт').join(' · ');
  const summary=[spec,present(main.qty)&&(!spec||Number(main.qty)!==1)?main.qty+' шт.':'',items.length>1?'ещё '+(items.length-1):''].filter(Boolean);
  e.foot=node('div','','dw-foot');
  content.append(node('span',desc.label,'dw-status '+desc.group),prices,name,node('p',summary.join(' · '),'dw-spec'),e.foot);
  const open=button('','dw-open','Открыть заказ '+number+' · '+main.short);
  open.onclick=event=>{
   if(e.pick&&selected.size&&event.detail>0)pickMany([e],!selected.has(e));
   else openOrder(e)
  };
  card.append(media,content,open);
  if(e.eligible){
   const label=node('label','','dw-pick'),pickInput=e.pick=node('input');pickInput.type='checkbox';
   pickInput.setAttribute('aria-label','Выбрать заказ '+number);
   pickInput.onchange=()=>pickMany([e],pickInput.checked);
   label.append(pickInput);card.append(label)
  }
  const inspect=button('','dw-inspect','Информация о заказе '+number);
  inspect.append(icon('right'));inspect.onclick=()=>openOrder(e);
  card.append(inspect);
  paint(e);return card
 }
 const gallery=createDewuWindow(list,orderCard,releaseCard,{onEnd:planNextPage});
 const cursors=new Set(),pending=$('pending');
 let hasNext=false,loadingFirst=false,loadingPage=false,pageError=false,retryAppend=false,nextTimer=0,emptyPages=0;
 function clearOrders(){
  clearTimeout(nextTimer);nextTimer=0;
  if(openEntry?.dialog?.open)openEntry.dialog.close();
  if(review.open)review.close();
  $('hint').hidden=true;
  for(const job of queue)finishJob(job,'idle');
  queue.clear();
  gallery.clear();cursors.clear();
  lastId=communityLastId='';hasNext=pageError=false;emptyPages=0;
  entries.clear();selection.clear();onlyPicked=false;visible=[];
  retryPage.hidden=pending.hidden=orderStatus.hidden=true;
  updateBar()
 }
 function canAppend(){
  return hasNext&&!loadingPage&&!pageError&&!onlyPicked&&!orders.hidden&&!logout.disabled&&
   !document.hidden&&!openEntry&&!review.open
 }
 function planNextPage(){
  if(!canAppend()||nextTimer)return;
  // Recheck the range after fast scrolling, filtering or switching to the list.
  nextTimer=setTimeout(()=>{
   nextTimer=0;
   if(canAppend()&&list.getBoundingClientRect().bottom<=window.innerHeight*1.8)loadOrders(true)
  },250)
 }
 document.addEventListener('visibilitychange',planNextPage);
 async function loadOrders(append=false){
  if(orders.hidden||loadingPage||append&&!hasNext)return;
  const version=ordersVersion;
  loadingPage=true;loadingFirst=!append;pageError=false;
  refresh.disabled=true;prepare.disabled=loadingFirst||!entries.size;
  retryPage.hidden=true;orderError.textContent='';
  orderStatus.hidden=true;pending.hidden=loadingFirst&&entries.size>0;
  list.setAttribute('aria-busy','true');
  try{
   const cursor={lastId:append?lastId:'',communityLastId:append?communityLastId:''};
   const {data}=await api.fetchOrders(cursor);
   if(version!==ordersVersion)return;
   if(!Array.isArray(data?.orderList))throw Error('Missing order list');
   const page=new Map();
   for(const order of data.orderList){
    if(!order||typeof order!=='object')continue;
    const key=String(first(order.subOrderNo,order.orderNo,'local-'+(++serial)));
    if(page.has(key)||append&&entries.has(key))continue;
    page.set(key,makeEntry(order,key))
   }
   const keep=append?null:new Set([...selected].map(e=>e.key));
   if(!append)clearOrders();
   for(const [key,e] of page){
    entries.set(key,e);
    if(keep?.has(key))pick(e,true)
   }
   lastId=String(data.lastId??'');communityLastId=String(data.communityLastId??'');
   const token=JSON.stringify([lastId,communityLastId]);
   hasNext=data.hasMore!==false&&data.hasMore!==0&&Boolean(lastId||communityLastId)&&!cursors.has(token);
   cursors.add(token);
   emptyPages=page.size?0:emptyPages+1;
   if(hasNext&&emptyPages>=3){
    pageError=retryAppend=true;
    orderError.textContent='Dewu несколько раз вернул те же заказы. Загрузка приостановлена.';
    retryPage.hidden=false;emptyPages=0
   }
   applyFilters();nextJob()
  }catch{
   if(version!==ordersVersion)return;
   pageError=true;retryAppend=append;retryPage.hidden=false;
   orderError.textContent=append?'Не удалось загрузить следующие заказы. Уже загруженные остались в списке.':
    'Не удалось загрузить заказы. Попробуйте ещё раз.'
  }finally{
   if(version===ordersVersion){
    loadingFirst=loadingPage=refresh.disabled=false;
    pending.hidden=true;prepare.disabled=!entries.size;
    list.setAttribute('aria-busy','false');
    planNextPage()
   }
  }
 }
 function showOrders(focus=false){
  login.hidden=true;orders.hidden=logout.hidden=false;
  if(focus)$('orders-title').focus();
  return loadOrders()
 }
 refresh.onclick=()=>loadOrders();
 retryPage.onclick=()=>loadOrders(retryAppend);
 logout.onclick=async()=>{
  if(logout.disabled)return;
  logout.disabled=true;orderError.textContent='';
  try{
   await api.logout();
   hideCaptcha();
   ++ordersVersion;loadingFirst=loadingPage=false;
   clearOrders();search.value='';activeFilter='all';orderStatus.textContent='';refresh.disabled=false;list.setAttribute('aria-busy','false');
   orders.hidden=logout.hidden=true;
   login.hidden=fields.disabled=false;
   clearCredentials();
   loginStatus.textContent='Вы вышли из Dewu.';phone.focus()
  }catch{orderError.textContent='Не удалось выйти из Dewu. Попробуйте ещё раз.'}
  finally{logout.disabled=false;nextJob();planNextPage()}
 };
 async function restoreSession(){
  try{
   if(!api){loginError.textContent='Модуль Dewu недоступен. Проверьте установку расширения.';return}
   if(await api.session()){await showOrders();return}
  }catch{loginError.textContent='Не удалось проверить сохранённый вход. Попробуйте войти снова.'}
  finally{loginStatus.textContent=''}
  fields.disabled=false
 }
 async function start(){
  if(!await CargoAccess.active('dewu').catch(()=>false)){
   loginStatus.textContent='Для входа разреши обработку данных Dewu в настройках.';
   $('consent').hidden=false;return
  }
  await restoreSession()
 }
 const permissions=(globalThis.browser||globalThis.chrome)?.permissions;
 permissions?.onRemoved?.addListener(async()=>{
  if(!await CargoAccess.active('dewu').catch(()=>false)){
   clearCredentials();clearOrders();await api.logout().catch(()=>{});location.reload()
  }
 });
 start()
})();
