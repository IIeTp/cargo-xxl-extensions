import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setImmediate as tick} from 'node:timers/promises';
const {parseHTML}=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:'linkedom');
const source=file=>fs.readFileSync(new URL('../firefox/'+file,import.meta.url),'utf8');
const CAPTCHA_URL='https://davstatic.dewu.com/captcha.html';
const CAPTCHA_ORIGIN='https://davstatic.dewu.com';
const submitEvent={preventDefault(){}};
const firstOrder={
 orderNo:'DW-0001',subOrderNo:'SUB-0001',orderStatusDesc:'В пути',createTime:Date.UTC(2026,1,1)/1000,payAmount:1599,
 itemList:[{productName:'<img src=x onerror=alert(1)>',imageUrl:'//images.example/item.png',quantity:2,skuProps:{Размер:'42'}}],
 payStageList:[{name:'Предоплата',payAmount:500}],feeInfo:{freightAmount:99}
};
const detail={extraInfoList:[{name:'Цвет',value:'Синий'}],feeInfo:{payAmount:1599},orderStatusTimelineInfo:[{status:'Отправлен'}]};
const trace={logisticInfo:{waybillNo:'DW-TRACK'},segments:[{name:'Сортировочный центр'}]};
function mount(api,globals={}){
 const {document,window:domWindow}=parseHTML(source('dewu.html'));
 const frame=document.getElementById('dewu-captcha-frame');
 const posted=[];
 const contentWindow={postMessage(message,origin){posted.push({message,origin})}};
 Object.defineProperty(frame,'contentWindow',{value:contentWindow,configurable:true});
 let listener=null;
 const win={
  CargoDewu:api,
  addEventListener(type,fn){if(type==='message')listener=fn},
  removeEventListener(){},
  postMessage(){}
 };
 const storageAccesses=[];
 for(const name of ['localStorage','sessionStorage']){
  Object.defineProperty(win,name,{get(){storageAccesses.push(name);throw Error(name+' must not be used')}});
 }
 // Linkedom has no layout or dialog API. Real dimensions and scrolling are
 // exercised separately in the two browsers, from the release archives.
 const get=id=>document.getElementById('dewu-'+id);
 win.innerHeight=800;
 Object.defineProperty(document,'scrollingElement',{value:document.documentElement});
 document.documentElement.scrollTop=0;
 Object.defineProperty(get('order-list'),'clientWidth',{value:1000});
 const elements=domWindow.HTMLElement.prototype;
 elements.showModal=function(){this.open=true};
 elements.close=function(){this.open=false;this.onclose?.()};
 let now=Date.now();
 const {Date:clock,...overrides}=globals;
 const context=vm.createContext({
  document,window:win,crypto,AbortController,chrome:{runtime:{}},CargoAccess:{active:async()=>true},URL,
  Date:class extends Date{static now(){return clock?clock.now():now}},
  setTimeout:(fn,delay)=>setTimeout(fn,delay).unref(),clearTimeout,
  ResizeObserver:class{observe(){} unobserve(){} disconnect(){}},
  getComputedStyle:()=>({gridTemplateColumns:'500px 500px',rowGap:'12px'}),
  requestAnimationFrame:()=>1,cancelAnimationFrame(){},...overrides
 });
 if(api&&!api.sendCaptcha)api.sendCaptcha=async()=>{};
 for(const file of ['protocol.js','dewu-model.js','dewu-view.js','dewu-window.js','dewu-selection.js','dewu-transfer.js','dewu.js'])
  vm.runInContext(source(file),context,{filename:file});
 get.requestCode=async phone=>{
  if(get('sms-field').hidden){
   now+=60001;
   get('change-number').onclick();
   get('phone').value='+1 '+phone;
   await get('send-code').onclick();
   assert.equal(get('sms-field').hidden,false)
  }
 };
 get.openCard=()=>{
  get('order-list').querySelector('.dw-inspect').onclick();
  return get('orders').querySelector('dialog:not(.dw-review)')
 };
 get.posted=posted;
 get.frame=frame;
 get.assertPrivate=secrets=>{
  assert.deepEqual(storageAccesses,[]);
  for(const secret of secrets){
   assert.equal(document.body.outerHTML.includes(secret),false,'credentials must not remain in the DOM');
   assert.equal(JSON.stringify(posted).includes(secret),false,'credentials must not be sent to the captcha frame');
  }
 };
 get.fireFrameLoad=()=>frame.dispatchEvent(new domWindow.Event('load'));
 get.receive=(data,options={})=>{
  if(!listener)throw Error('message listener not registered');
  listener({
   type:'message',
   source:options.source===undefined?contentWindow:options.source,
   origin:options.origin===undefined?CAPTCHA_ORIGIN:options.origin,
   data
  })
 };
 return get
}
const hostMessages=get=>get.posted.filter(entry=>entry.message.source==='cargo-dewu-captcha-host');
const jsonData=entry=>JSON.parse(entry.message.data);
const settle=async()=>{await tick();await tick()};

// Sending an SMS needs only a valid phone, and a successful send starts a timed cooldown.
{
 const sends=[],logins=[];
 let now=1000,nextTick;
 const get=mount({
  session:async()=>null,
  sendCaptcha:async credentials=>{
   sends.push({...credentials});
   if(sends.length===1)throw Error('SMS failed for '+credentials.phone)
  },
  loginWithCode:async credentials=>{logins.push(credentials)}
 },{Date:{now:()=>now},setTimeout(fn){nextTick=fn}});
 const advance=ms=>{now+=ms;const fn=nextTick;nextTick=null;fn()};
 await tick();
 const send=get('send-code');
 assert.equal(send.textContent,'Получить код');
 get('phone').value='ABC';
 await send.onclick();
 assert.match(get('login-error').textContent,/Введите номер с кодом страны/);
 assert.deepEqual(sends,[]);
 get('phone').value='+1 (202) 555-0142';
 await send.onclick();
 assert.match(get('login-error').textContent,/Не удалось отправить код/);
 assert.doesNotMatch(get('login-error').textContent,/2025550142/);
 assert.equal(send.disabled,false,'failed sends must not start a cooldown');
 await send.onclick();
 const recipient={phone:'2025550142',countryCode:'1'};
 assert.deepEqual(sends,[recipient,recipient]);
 assert.match(get('prompt').textContent,/Код отправлен на номер •••• 014[24]/);
 assert.equal(get('sms-field').hidden,false);
 assert.equal(get('login-error').textContent,'');
 assert.equal(get('fields').disabled,false,'the form must accept the SMS code during the cooldown');
 get('code').value='oops';
 await get('form').onsubmit(submitEvent);
 assert.match(get('login-error').textContent,/Введите код из SMS/);
 assert.deepEqual(logins,[]);
 get('code').value='';


 assert.equal(get.frame.hasAttribute('src'),false,'sending a code must not load captcha');
 assert.equal(send.disabled,true);
 assert.match(send.textContent,/60 с/);
 await send.onclick();
 assert.equal(sends.length,2);
 advance(1000);
 assert.match(send.textContent,/59 с/);
 advance(58999);
 assert.equal(send.disabled,true);
 assert.match(send.textContent,/1 с/);
 advance(1);
 assert.equal(send.disabled,false);
 assert.equal(send.textContent,'Отправить повторно');
 await send.onclick();
 assert.deepEqual(sends,[recipient,recipient,recipient]);
 assert.match(send.textContent,/60 с/);
}

// Captcha can also be required when requesting the SMS code; verify retries the send.
{
 let now=1000,nextTick=null,sends=0,starts=0,verifies=0;
 const get=mount({
  session:async()=>null,
  sendCaptcha:async()=>{
   sends++;
   if(sends===1)throw Object.assign(Error('需要验证'),{captcha:{sessionId:'sms-captcha',type:2},raw:{status:485}})
  },
  captchaStart:async(sessionId,lang)=>{
   starts++;
   assert.equal(sessionId,'sms-captcha');
   return {data:{code:1,msg:'ok',lang,data:{bgImage:'data:image/png;base64,AA==',sw:'0'}}}
  },
  captchaVerify:async()=>{
   verifies++;
   return {data:{code:1,msg:'ok',data:{code:1,isAly:1}}}
  },
  captchaRefresh:async()=>({data:{code:1,msg:'ok',data:{}}}),
  fetchOrders:async()=>({data:{orderList:[]}}),
  logout:async()=>{}
 },{Date:{now:()=>now},setTimeout(fn){nextTick=fn}});
 await tick();
 get('phone').value='+1 2025550144';
 const pending=get('send-code').onclick();
 await settle();
 assert.equal(get('captcha').hidden,false);
 assert.equal(get('send-code').disabled,false);
 assert.equal(get('fields').disabled,true);
 assert.equal(sends,1);
 assert.equal(starts,0);
 get.fireFrameLoad();
 await pending;
 await settle();
 assert.equal(starts,1);
 assert.equal(hostMessages(get).length,1);
 get.receive({source:'cargo-dewu-captcha',method:'vc',arg:'answer'});
 await settle();
 assert.equal(verifies,1);
 assert.equal(sends,2);
 assert.equal(get('captcha').hidden,true);
 assert.match(get('prompt').textContent,/Код отправлен на номер •••• 014[24]/);
 assert.equal(get('sms-field').hidden,false);
 assert.equal(get('login-error').textContent,'');
 assert.equal(get('fields').disabled,false);
 assert.equal(get('send-code').disabled,true);
 assert.match(get('send-code').textContent,/60 с/);
}

// Login, errors, orders, details, tracking, pagination and logout.
{
 const logins=[],orders=[];
 let loggedOut=0,settleOrders;
 const api={
  session:async()=>null,
  loginWithCode:async credentials=>{
   logins.push({...credentials});
   if(credentials.code==='111111')throw Error('Invalid code: '+credentials.code);
   if(credentials.code==='222222')throw Object.assign(Error('Verification required'),{captcha:{sessionId:'session-check',type:2}})
  },
  fetchOrders:async cursor=>{
   orders.push({...cursor});
   if(cursor.lastId==='next')return {data:{orderList:[{subOrderNo:'SUB-0002',status:'Доставлен',payAmount:0}]}};
   if(orders.length===3)return new Promise(resolve=>{settleOrders=resolve});
   return {data:{orderList:[firstOrder],lastId:'next',communityLastId:'community-next'}}
  },
  fetchDetail:async id=>{assert.equal(id,'SUB-0001');return {data:detail,raw:{data:detail,status:200}}},
  fetchTrace:async id=>{assert.equal(id,'SUB-0001');return {data:trace,raw:{data:trace}}},
  logout:async()=>{loggedOut++}
 };
 const get=mount(api);
 await tick();
 const signIn=async code=>{
  await get.requestCode('2025550142');get('code').value=code;
  await get('form').onsubmit(submitEvent);
  assert.equal(get('code').value,'');
 };
 assert.equal(get('number-field').hidden,false);
 assert.equal(get('sms-field').hidden,true);
 assert.equal(get('captcha').hidden,true);
 assert.equal(get('captcha-frame').hasAttribute('src'),false);
 await signIn('111111');
 assert.match(get('login-error').textContent,/Не удалось войти/);
 assert.doesNotMatch(get('login').textContent,/111111/);
 // A missing captcha module must still present the panel and iframe, never
 // an "application only" placeholder message.
 await signIn('222222');
 assert.equal(get('captcha').hidden,false);
 assert.equal(get('captcha-frame').getAttribute('src'),CAPTCHA_URL);
 assert.equal(get('orders').hidden,true);
 assert.equal(get('login-error').textContent,'');
 assert.equal(get('fields').disabled,true);
 assert.match(get('captcha-status').textContent,/Не удалось открыть задание/);
 assert.match(get('captcha-error').textContent,/повторите попытку/);
 assert.doesNotMatch(get('login-error').textContent,/дополнительную проверку|недоступ/);
 await get('captcha-close').onclick();
 assert.equal(get('captcha').hidden,true);
 assert.equal(get('fields').disabled,false);
 await signIn('378195');
 assert.deepEqual(logins.at(-1),{phone:'2025550142',code:'378195',countryCode:'1'});
 assert.equal(get('phone').value,'');
 get.assertPrivate(['2025550142','378195']);
 assert.equal(get('login').hidden,true);
 assert.equal(get('orders').hidden,false);
 assert.equal(get('logout').hidden,false);
 assert.deepEqual(orders,[{lastId:'',communityLastId:''}]);

 const list=get('order-list'),tile=list.firstElementChild;
 assert.match(tile.textContent,/DW-0001/);
 const card=get.openCard();
 assert.match(card.textContent,/DW-0001/);
 assert.match(card.textContent,/В пути/);
 assert.match(card.textContent,/15,99 ¥/);
 assert.match(card.textContent,/Предоплата/);
 assert.match(card.textContent,/2 шт\./);
 assert.match(card.textContent,/Размер42/);
 assert.match(card.textContent,/<img src=x onerror=alert\(1\)>/);
 assert.equal(card.querySelectorAll('img').length,1);
 assert.equal(card.querySelector('img').getAttribute('src'),'https://images.example/item.png');
 assert.equal(tile.querySelector('time').getAttribute('datetime'),'2026-02-01T00:00:00.000Z');
 const buttons=[...card.querySelectorAll('button')];
 buttons.find(button=>button.textContent==='Детали').onclick();await settle();
 buttons.find(button=>button.textContent==='Трек').onclick();await settle();
 assert.match(card.textContent,/Синий/);
 assert.match(card.textContent,/Отправлен/);
 assert.match(card.textContent,/DW-TRACK/);
 assert.match(card.textContent,/Сортировочный центр/);
 const raw=card.querySelector('.dewu-order-block details');
 assert.equal(raw.querySelector('pre').textContent,'');
 raw.open=true;raw.ontoggle();
 assert.deepEqual(JSON.parse(raw.querySelector('pre').textContent),{data:detail,status:200});

 card.close();
 // The next page is loaded when the final row comes into view.
 await new Promise(resolve=>setTimeout(resolve,300));
 assert.deepEqual(orders.at(-1),{lastId:'next',communityLastId:'community-next'});
 assert.equal(orders.length,2);
 assert.equal(list.childElementCount,2);
 assert.match(list.lastElementChild.textContent,/0,00 ¥/);
 const pending=get('refresh').onclick();
 await get('logout').onclick();
 assert.equal(loggedOut,1);
 assert.equal(get('orders').hidden,true);
 assert.equal(get('logout').hidden,true);
 assert.equal(get('login').hidden,false);
 assert.equal(get('phone').value,'');
 settleOrders({data:{orderList:[firstOrder]}});
 await pending;
 assert.equal(list.childElementCount,0,'orders in flight must not reappear after logout');

 const restored=mount({...api,session:async()=>({token:'test-token'}),fetchOrders:async()=>({data:{orderList:[]}})});
 await tick();
 assert.equal(restored('login').hidden,true);
 assert.match(restored('order-status').textContent,/Заказов пока нет/);
 restored.assertPrivate(['test-token']);
 const unavailable=mount(undefined);
 await tick();
 assert.ok(unavailable('fields').hasAttribute('disabled'));
 assert.match(unavailable('login-error').textContent,/недоступен/);
}

// The session can end at startup or later while looking up an order.
{
 const expired=()=>{throw Object.assign(Error('expired'),{sessionExpired:true})};
 const get=mount({session:async()=>({}),fetchOrders:async()=>expired()});
 await tick();
 assert.equal(get('login').hidden,false);
 assert.equal(get('fields').disabled,false);
 assert.match(get('login-status').textContent,/Войдите снова/);
 const active=mount({session:async()=>({}),fetchOrders:async()=>({data:{orderList:[{orderNo:'TEST',paid:true,payAmount:100,skuTitle:'Test'}]}}),fetchDetail:async()=>expired()});
 await tick();
 active('select-all').checked=true;active('select-all').onchange();
 await tick();
 assert.equal(active('login').hidden,false);
 assert.equal(active('orders').hidden,true);
 assert.equal(active('order-list').childElementCount,0);
 assert.equal(active('order-list').getAttribute('aria-busy'),'false');
}

// Full login -> captcha -> refresh/verify failure -> verify success -> orders flow.
{
  const calls=[];
  let loginAttempts=0,verifyAttempts=0;
  const startChallenge={bgImage:'data:image/png;base64,DECRYPTED_START',sw:'1'};
  const refreshChallenge={bgImage:'data:image/png;base64,DECRYPTED_REFRESH',sw:'1'};
  const verifyChallenge={code:1,isAly:1};
  const api={
  session:async()=>null,
  loginWithCode:async credentials=>{
   calls.push(['loginWithCode',{...credentials}]);
   loginAttempts++;
   if(loginAttempts===1)throw Object.assign(Error('需要验证'),{captcha:{sessionId:'session-42',type:2},raw:{status:485,msg:'需要验证'}});
   return {user:{userId:'u1'},token:'test-token',raw:{status:200,data:{loginInfo:{loginToken:'test-token'}}}}
  },
  captchaStart:async(sessionId,lang)=>{
   calls.push(['start',sessionId,lang]);
   return {
    data:{code:1,msg:'ok',lang,data:startChallenge},
    raw:{code:1,msg:'ok',data:{bgImage:'ENCODED_RAW_START',sw:'1'}}
   }
  },
  captchaVerify:async(sessionId,lang,arg)=>{
   calls.push(['verify',sessionId,lang,arg]);
   verifyAttempts++;
   if(arg==='bad-answer')throw Object.assign(Error('bad captcha state'),{code:1003,msg:'bad captcha state',raw:{code:1003,msg:'bad captcha state',data:''}});
   return {
    data:{code:1,msg:'verified',lang,data:verifyChallenge},
    raw:{code:1,msg:'verified',data:''}
   }
  },
  captchaRefresh:async(sessionId,lang,arg)=>{
   calls.push(['refresh',sessionId,lang,arg]);
   if(arg==='fail-refresh')throw Object.assign(Error('refresh failed'),{code:1004,msg:'refresh failed',raw:{code:1004,msg:'refresh failed',data:''}});
   return {
    data:{code:1,msg:' refreshed ',lang,data:refreshChallenge},
    raw:{code:1,msg:' refreshed ',data:{bgImage:'ENCODED_RAW_REFRESH',sw:'1'}}}
  },
  fetchOrders:async()=>{calls.push(['orders']);return {data:{orderList:[firstOrder],lastId:'',communityLastId:''}}},
  logout:async()=>{}
 };
 const get=mount(api);
 await tick();
 await get.requestCode('2025550143');get('code').value='083729';
 const pending=get('form').onsubmit(submitEvent);
 await settle();
 assert.equal(get('phone').value,'');
 assert.equal(get('code').value,'');
 assert.equal(get('captcha').hidden,false);
 assert.equal(get('captcha-frame').getAttribute('src'),CAPTCHA_URL);
 assert.equal(get('captcha-status').textContent,'Загружаем задание…');
 assert.equal(get('orders').hidden,true);
 assert.equal(get('login').hidden,false);
 assert.equal(get('fields').disabled,true);
 assert.equal(get('login-error').textContent,'');
 assert.equal(get('captcha-error').textContent,'');
 assert.deepEqual(calls[0],['loginWithCode',{phone:'2025550143',code:'083729',countryCode:'1'}]);
 assert.equal(calls.length,1,'captchaStart must wait for the iframe load event');
 assert.equal(hostMessages(get).length,0,'openCaptcha must wait for the iframe load event');
 get.fireFrameLoad();
 await pending;
 await settle();
 assert.equal(get('captcha').hidden,false);
 assert.deepEqual(calls[1],['start','session-42','zh']);
 assert.equal(hostMessages(get).length,1);
 const opened=hostMessages(get)[0];
 assert.equal(opened.origin,CAPTCHA_ORIGIN);
 assert.deepEqual(opened.message.callback,'openCaptcha');
 assert.equal(typeof opened.message.data,'string');
 const openedRaw=JSON.parse(opened.message.data);
 assert.equal(openedRaw.code,1);
 assert.equal(openedRaw.lang,'zh');
 assert.equal(typeof openedRaw.data,'string','captcha data must be a JSON string for the captcha page');
 assert.deepEqual(JSON.parse(openedRaw.data),startChallenge);
 assert.doesNotMatch(opened.message.data,/ENCODED_RAW_START/,'openCaptcha must use decrypted result.data, not raw');
 get.assertPrivate(['2025550143','083729']);

 // Wrong sender/origin and telemetry methods never reach the API.
 get.receive({source:'cargo-dewu-captcha',method:'vc',arg:'hijack'},{source:{}});
 get.receive({source:'cargo-dewu-captcha',method:'vc',arg:'hijack'},{origin:'https://evil.example'});
 get.receive({source:'other',method:'vc',arg:'hijack'});
 for(const method of ['f','webpCheck','webpError'])get.receive({source:'cargo-dewu-captcha',method,arg:'1'});
 await settle();
 assert.equal(calls.filter(call=>call[0]==='verify').length,0);

 // Refresh success carries the decrypted result.data challenge, not raw.
 get.receive({source:'cargo-dewu-captcha',method:'r',arg:'refresh-answer'});
 await settle();
 assert.deepEqual(calls.at(-1),['refresh','session-42','zh','refresh-answer']);
 let message=hostMessages(get).at(-1).message;
 assert.equal(message.callback,'refreshSuccess');
 let parsed=JSON.parse(message.data);
 assert.equal(parsed.code,1);
 assert.equal(parsed.lang,'zh');
 assert.equal(typeof parsed.data,'string');
 assert.deepEqual(JSON.parse(parsed.data),refreshChallenge);
 assert.doesNotMatch(message.data,/ENCODED_RAW_REFRESH/,'refreshSuccess must use decrypted result.data, not raw');

 // Refresh failure keeps the panel open and reports the error inside it.
 get.receive({source:'cargo-dewu-captcha',method:'r',arg:'fail-refresh'});
 await settle();
 assert.equal(get('captcha').hidden,false);
 assert.equal(get('captcha-error').textContent,'refresh failed');
 message=hostMessages(get).at(-1).message;
 assert.equal(message.callback,'refreshSuccess');
 parsed=JSON.parse(message.data);
 assert.equal(parsed.code,1004);
 assert.equal(parsed.msg,'refresh failed');
 assert.equal(parsed.data,'');

 // Verify failure shows error in the panel, lets the page retry, keeps credentials pending.
 get.receive({source:'cargo-dewu-captcha',method:'vc',arg:'bad-answer'});
 await settle();
 assert.deepEqual(calls.at(-1),['verify','session-42','zh','bad-answer']);
 assert.equal(get('captcha').hidden,false);
 assert.equal(get('captcha-error').textContent,'bad captcha state');
 assert.equal(loginAttempts,1);
 message=hostMessages(get).at(-1).message;
 assert.equal(message.callback,'verifySuccess');
 assert.deepEqual(JSON.parse(message.data),{code:1003,msg:'bad captcha state',data:''});

 // Retry succeeds: normalized verifySuccess, panel hides, login retries and orders load.
 get.receive({source:'cargo-dewu-captcha',method:'vc',arg:'good-answer'});
 await settle();
 assert.deepEqual(calls.at(-1),['orders']);
 const verifyCalls=calls.filter(call=>call[0]==='verify');
 assert.deepEqual(verifyCalls.at(-1),['verify','session-42','zh','good-answer']);
 message=hostMessages(get).at(-1).message;
 assert.equal(message.callback,'verifySuccess');
 parsed=JSON.parse(message.data);
 assert.equal(parsed.code,1);
 assert.equal(parsed.lang,'zh');
 assert.equal(typeof parsed.data,'string');
 assert.deepEqual(JSON.parse(parsed.data),verifyChallenge);
 assert.equal(get('captcha').hidden,true);
 assert.equal(get('login').hidden,true);
 assert.equal(get('orders').hidden,false);
 assert.equal(get('logout').hidden,false);
 assert.equal(loginAttempts,2);
 assert.deepEqual(calls.at(-2),calls[0],'retry must reuse the pending credentials');
 assert.match(get('order-list').textContent,/DW-0001/);
 get.assertPrivate(['2025550143','083729','test-token']);
}

// Closing the captcha clears pending credentials; start failure shows a panel error and allows retry.
{
 let loginAttempts=0,verifyCalls=0,finishVerify;
 const verified={data:{code:1,msg:'ok',lang:'zh',data:{code:1,isAly:1}},raw:{code:1,msg:'ok',data:''}};
 const api={
  session:async()=>null,
  loginWithCode:async()=>{loginAttempts++;throw Object.assign(Error('需要验证'),{captcha:{sessionId:'session-close',type:2}})},
  captchaStart:async()=>({
   data:{code:1,msg:'ok',lang:'zh',data:{bgImage:'data:image/png;base64,AAAA',sw:'1'}},
   raw:{code:1,msg:'ok',data:{bgImage:'ENCODED_RAW',sw:'1'}}
  }),
  captchaVerify:async()=>{
   verifyCalls++;
   return new Promise(resolve=>{finishVerify=resolve})
  },
  captchaRefresh:async()=>({
   data:{code:1,msg:'ok',lang:'zh',data:{bgImage:'data:image/png;base64,AAAA',sw:'1'}},
   raw:{code:1,msg:'ok',data:{}}
  })
 };
 const get=mount(api);
 await tick();
 await get.requestCode('2025550144');get('code').value='314672';
 const pending=get('form').onsubmit(submitEvent);
 await settle();
 assert.equal(get('captcha').hidden,false);
 assert.equal(get('captcha-frame').getAttribute('src'),CAPTCHA_URL);
 assert.equal(hostMessages(get).length,0);
 get.fireFrameLoad();
 await pending;
 await settle();
 assert.equal(hostMessages(get).length,1);
 get.receive({source:'cargo-dewu-captcha',method:'vc',arg:'answer'});
 get.receive({source:'cargo-dewu-captcha',method:'c',arg:''});
 finishVerify(verified);
 await settle();
 assert.equal(get('captcha').hidden,true);
 assert.equal(get('fields').disabled,false);
 assert.equal(get('login-error').textContent,'');
 // Stray callbacks after closing must not authenticate with abandoned credentials.
 get.receive({source:'cargo-dewu-captcha',method:'vc',arg:'late'});
 await settle();
 assert.equal(verifyCalls,1);
 assert.equal(hostMessages(get).length,1,'an in-flight verification must not complete after cancellation');
 assert.equal(loginAttempts,1);
 assert.equal(get('orders').hidden,true);
 get.assertPrivate(['2025550144','314672']);
 // Re-showing the panel reuses the already-loaded iframe without another load event.
 await get.requestCode('2025550144');get('code').value='491563';
 await get('form').onsubmit(submitEvent);
 await settle();
 assert.equal(loginAttempts,2);
 assert.equal(get('captcha').hidden,false);
 assert.equal(hostMessages(get).length,2);
 await get('captcha-close').onclick();

 const failing=mount({
  session:async()=>null,
  loginWithCode:async()=>{throw Object.assign(Error('需要验证'),{captcha:{sessionId:'session-fail',type:2}})},
  captchaStart:async()=>{throw Object.assign(Error('start failed'),{code:1003,msg:'start failed',raw:{code:1003,msg:'start failed',data:''}})}
 });
 await tick();
 await failing.requestCode('2025550145');failing('code').value='294108';
 const failingPending=failing('form').onsubmit(submitEvent);
 await settle();
 assert.equal(failing('captcha').hidden,false);
 assert.equal(failing('captcha-frame').getAttribute('src'),CAPTCHA_URL);
 assert.equal(failing('captcha-error').textContent,'');
 failing.fireFrameLoad();
 await failingPending;
 await settle();
 assert.equal(failing('captcha').hidden,false);
 assert.equal(failing('captcha-status').textContent,'Не удалось открыть задание.');
 assert.equal(failing('captcha-error').textContent,'start failed');
 assert.equal(failing('login-error').textContent,'');
 failing.assertPrivate(['2025550145','294108']);
 assert.equal(failing('fields').disabled,true);
 await failing('captcha-close').onclick();
 assert.equal(failing('captcha').hidden,true);
 assert.equal(failing('fields').disabled,false);
}

{
 const started=[],aborted=[];
 const hold=(id,signal)=>new Promise((resolve,reject)=>{
  started.push(id);
  signal.addEventListener('abort',()=>{aborted.push(id);reject(signal.reason)},{once:true})
 });
 const get=mount({session:async()=>({}),fetchDetail:hold,fetchTrace:hold,
  fetchOrders:async()=>({data:{orderList:[1,2,3,4].map(i=>({orderNo:'TEST-'+i,paid:true,payAmount:100,skuTitle:'Test'}))}})});
 await tick();
 get('select-all').checked=true;get('select-all').onchange();
 assert.deepEqual(started,['TEST-1','TEST-2']);
 assert.equal(get('pause').hidden,false);
 get('pause').onclick();await tick();
 assert.equal(get('pause').textContent,'Продолжить');
 assert.ok(get('select-all').checked);
 get('preview').onclick();
 assert.match(get('hint').textContent,/приостановлена/);
 assert.equal(started.length,2,'a paused review does not restart work');
 assert.deepEqual(aborted,started);
 get('pause').onclick();
 assert.equal(started.length,4);
 get('clear').onclick();
 await tick();
 assert.deepEqual(aborted,started);
 assert.equal(started.length,4,'cleared orders must not start queued requests');
 console.log('PASS Dewu two independent orders in flight and cancellation before the next pair')
}

{
 let count=0;
 const get=mount({session:async()=>({}),fetchOrders:(cursor,signal)=>{
  if(++count===2)return {data:{orderList:[]}};
  return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
 }});
 await tick();
 assert.equal(get('stop-page').hidden,false);
 get('stop-page').onclick();await tick();
 assert.ok(!get('reload-page').hidden);
 assert.equal(get('order-list').getAttribute('aria-busy'),'false');
 await get('reload-page').onclick();
 assert.equal(count,2);assert.equal(get('reload-page').hidden,true);
 console.log('PASS Dewu stop and retry loading orders')
}

// Real BuyerOrderModel shape from the Dewu app.
{
 const realOrder={
  orderNo:'DW-REAL-1',
  statusInfo:{statusDesc:'待收货',statusTip:'Доставка'},
  addTime:Date.UTC(2026,2,15,10,30),
  payAmount:25980,payAmountName:'实付款',payInfoSuffix:'元',amountSubTitle:'含运费',
  skuInfo:{
   skuPic:'https://cdn.example/real.png',
   skuTitle:'Кроссовки Dewu',
   skuProp:'Размер: 42; Цвет: белый',
   skuQuantity:3,
   skuPrice:12990
  },
  stagePaymentInfo:{stagePaymentList:[
   {stageTitle:'Первый платёж',stageAmountShow:'¥100.00',paymentTime:'2026-03-15 11:00',discountPrice:500},
   {stageTitle:'Второй платёж',stageAmountShow:'¥159.80',paymentTime:'2026-03-16 12:00',discountPrice:0}
  ]},
  performanceCopywriting:{performanceTitle:'Срок отправки',performanceContent:'Отправка до 17 марта',deadline:'2026-03-17'},
  additionAndMainOrderInfoList:[{subOrderNo:'SUB-RELATED'}],
  remarks:'Комментарий',subTitle:'Подзаголовок'
 };
 const detailRequests=[];
 const get=mount({
  session:async()=>({token:'test-token'}),
  fetchOrders:async()=>({data:{orderList:[realOrder]}}),
  fetchDetail:async id=>{detailRequests.push(id);return {data:realOrder,raw:{data:realOrder}}},
  fetchTrace:async()=>({data:{}}),
  logout:async()=>{}
 });
 await tick();
 const tile=get('order-list').firstElementChild;
 assert.match(tile.textContent,/В пути/);
 const card=get.openCard();
 assert.ok(card);
 assert.match(card.textContent,/待收货/);
 assert.match(card.textContent,/259,80 ¥/);
 assert.match(card.textContent,/实付款/);
 assert.match(card.textContent,/元/);
 assert.match(card.textContent,/含运费/);
 const time=tile.querySelector('time');
 assert.equal(time.getAttribute('datetime'),new Date(Date.UTC(2026,2,15,10,30)).toISOString());
 assert.match(card.textContent,/Кроссовки Dewu/);
 assert.match(card.textContent,/Размер: 42; Цвет: белый/);
 assert.match(card.textContent,/3 шт\./);
 assert.match(card.textContent,/129,90 ¥/);
 const photo=card.querySelector('img');
 assert.equal(photo.getAttribute('src'),'https://cdn.example/real.png');
 assert.match(card.textContent,/Первый платёж/);
 assert.match(card.textContent,/¥100\.00/);
 assert.doesNotMatch(card.textContent,/1,00 ¥/,'stageAmountShow is ready text and must not be divided');
 assert.match(card.textContent,/Второй платёж/);
 assert.match(card.textContent,/¥159\.80/);
 assert.match(card.textContent,/5,00 ¥/);
 assert.match(card.textContent,/Сроки выполнения/);
 assert.match(card.textContent,/Отправка до 17 марта/);
 assert.match(card.textContent,/2026-03-17/);
 const raw=card.querySelector('.dw-dialog-body > details:not(.dw-extra)');
 raw.open=true;raw.ontoggle();
 const rawOrder=JSON.parse(raw.querySelector('pre').textContent);
 assert.deepEqual(rawOrder.additionAndMainOrderInfoList,[{subOrderNo:'SUB-RELATED'}]);
 assert.equal(rawOrder.remarks,'Комментарий');
 const buttons=[...card.querySelectorAll('button')];
 buttons.find(button=>button.textContent==='Детали').onclick();await settle();
 assert.deepEqual(detailRequests,['DW-REAL-1']);

 const missingList=mount({
  session:async()=>({token:'test-token'}),
  fetchOrders:async()=>({data:{}}),
  logout:async()=>{}
 });
 await tick();
 assert.equal(missingList('orders').hidden,false);
 assert.match(missingList('order-error').textContent,/Не удалось загрузить заказы/);
 assert.equal(missingList('reload-page').hidden,false);
}

// MAIN-world bridge: pixJS methods forward to parent, host callbacks queue until defined.
{
 const bridgeSource=source('dewu-captcha-main.js');
 assert.doesNotMatch(bridgeSource,/\bfetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|password/i);
 const createBridge=()=>{
  const posted=[],listeners={},win={};
  win.parent={postMessage(message,origin){posted.push({message,origin})}};
  win.addEventListener=(type,fn)=>{(listeners[type]??=[]).push(fn)};
  vm.runInNewContext(bridgeSource,{window:win,setTimeout,clearTimeout});
  const fire=(type,data)=>{for(const fn of listeners[type]||[])fn({data})};
  return {win,posted,fire}
 };
 const bridge=createBridge();
 assert.equal(typeof bridge.win.pixJS,'object');
 for(const method of ['c','f','r','vc','webpCheck','webpError']){
  assert.equal(typeof bridge.win.pixJS[method],'function',method);
  bridge.win.pixJS[method]('arg-'+method);
  assert.deepEqual({...bridge.posted.at(-1).message},{source:'cargo-dewu-captcha',method,arg:'arg-'+method});
  assert.equal(bridge.posted.at(-1).origin,'*');
 }
 // Pre-existing page callbacks are preserved, and queued messages flush on load.
 const existing=()=>{};
 bridge.win.openCaptcha=existing;
 bridge.fire('message',{source:'cargo-dewu-captcha-host',callback:'openCaptcha',data:'{"code":1}'});
 assert.equal(bridge.win.openCaptcha,existing);
 // Delivered immediately when already defined.
 bridge.fire('message',{source:'cargo-dewu-captcha-host',callback:'verifySuccess',data:'verify-raw'});
 // Unknown callbacks wait for the page to define them, then flush once.
 let refreshCalls=0,refreshData;
 bridge.fire('message',{source:'cargo-dewu-captcha-host',callback:'refreshSuccess',data:'refresh-raw'});
 bridge.fire('message',{source:'not-host',callback:'refreshSuccess',data:'ignored'});
 let verifyData;
 bridge.win.verifySuccess=data=>{verifyData=data};
 bridge.win.refreshSuccess=data=>{refreshCalls++;refreshData=data};
 bridge.fire('load');
 assert.equal(bridge.win.openCaptcha,existing,'bridge must not overwrite page callbacks');
 assert.equal(verifyData,'verify-raw');
 assert.equal(refreshCalls,1);
 assert.equal(refreshData,'refresh-raw');
 // A callback defined after the host message gets the queued payload during the async poll.
 const late=createBridge();
 const lateData=[];
 late.fire('message',{source:'cargo-dewu-captcha-host',callback:'openCaptcha',data:'late-raw'});
 late.win.openCaptcha=data=>lateData.push(data);
 await new Promise(resolve=>setTimeout(resolve,80));
 assert.deepEqual(lateData,['late-raw']);
}

// Manifest, HTML, and build packaging invariants.
{
  const manifest=JSON.parse(source('manifest.json'));
manifest.content_scripts.push(...JSON.parse(fs.readFileSync(new URL('../firefox/readers.json',import.meta.url))));
  for(const host of ['https://app.dewu.com/*','https://davstatic.dewu.com/*']){
   assert.ok(!manifest.host_permissions.includes(host),host);
   assert.ok(manifest.optional_host_permissions.includes('https://*/*'));
  }
  assert.ok(manifest.browser_specific_settings.gecko.data_collection_permissions.required.includes('authenticationInfo'));
  assert.equal(manifest.browser_specific_settings.gecko.data_collection_permissions.required.includes('websiteContent'),true);
  assert.equal(manifest.browser_specific_settings.gecko.data_collection_permissions.required.includes('financialAndPaymentInfo'),true);
 const captchaScript=manifest.content_scripts.find(script=>script.js.includes('dewu-captcha-main.js'));
 assert.ok(captchaScript);
 assert.deepEqual(captchaScript.matches,['https://davstatic.dewu.com/captcha.html*']);
 assert.equal(captchaScript.world,'MAIN');
 assert.equal(captchaScript.all_frames,true);
 assert.equal(captchaScript.run_at,'document_start');
 for(const script of ['orders-page.js','extract.js','panel.js','deliver.js','market-1688.js','market-taobao.js','market.js']){
  assert.ok(manifest.content_scripts.some(entry=>entry.js.includes(script)),script);
 }
 assert.equal(manifest.content_scripts.length,8);
 assert.deepEqual(manifest.browser_specific_settings.gecko.data_collection_permissions.optional,['personallyIdentifyingInfo']);
 const page=parseHTML(source('dewu.html')).document;
 const scripts=[...page.querySelectorAll('script')].map(script=>script.getAttribute('src'));
 assert.ok(scripts.indexOf('dewu-core.js')>=0);
 assert.ok(scripts.indexOf('dewu-core.js')<scripts.indexOf('dewu.js'));
 const form=page.getElementById('dewu-form');
 assert.equal(form.querySelector('input[type="password"], #dewu-password'),null);
 assert.doesNotMatch(form.textContent,/пароль|password/i);
 assert.equal(form.querySelector('#dewu-phone').type,'tel');
 assert.equal(form.querySelector('#dewu-code').getAttribute('autocomplete'),'one-time-code');
 assert.equal(form.querySelector('#dewu-code').getAttribute('inputmode'),'numeric');
 assert.equal(form.querySelector('#dewu-send-code').type,'button');
 const panel=page.getElementById('dewu-captcha');
 assert.ok(panel.hasAttribute('hidden'));
 assert.equal(page.getElementById('dewu-captcha-frame').hasAttribute('src'),false);
 assert.doesNotMatch(source('dewu.html'),/davstatic\.dewu\.com/);
 assert.ok(page.getElementById('dewu-captcha-close'));
 assert.ok(page.getElementById('dewu-captcha-status'));
 assert.ok(page.getElementById('dewu-captcha-error'));
 const build=fs.readFileSync(new URL('../extension/build.py',import.meta.url),'utf8');
 const files=build.match(/FILES = """([\s\S]*?)"""\.split\(\)/)[1].trim().split(/\s+/);
 for(const file of ['dewu.html','dewu.css','dewu.jpg','dewu.js','dewu-core.js','dewu-captcha-main.js','dewu-window.js','dewu-selection.js','dewu-transfer.js']){
  assert.ok(files.includes(file),file);
 }
}
console.log('PASS: mocked Dewu login, captcha flow and bridge, order details, tracking, pagination, logout, manifest and packaging.');
