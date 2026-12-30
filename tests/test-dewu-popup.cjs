// Real packaged Chromium extension for Dewu: popup -> SMS login -> lazy iframe
// captcha bridge -> verify -> repeated login -> real BuyerOrderModel orders.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const addon=require('./grant.cjs').fixture(path.resolve(__dirname,'../build/extensions/CargoXXL-Chromium'),['davstatic.dewu.com','app.dewu.com']);
const captchaUrl='https://davstatic.dewu.com/captcha.html';
const phone='2025550142',code='072148';
const fixture=`<!doctype html><html><head><meta charset="utf-8"><title>captcha fixture</title></head><body>
<script>
window.__calls=[];
window.__openRaw=null;window.__verifyRaw=null;window.__refreshRaw=null;
window.openCaptcha=function(raw){
 window.__openRaw=raw;window.__calls.push('open');
 setTimeout(function(){window.pixJS.vc(JSON.stringify({sessionID:'session-42',type:0,x:1,width:100,pts:'0,0',xys:'0,0'}));},30);
};
window.verifySuccess=function(raw){window.__verifyRaw=raw;window.__calls.push('verify');};
window.refreshSuccess=function(raw){window.__refreshRaw=raw;window.__calls.push('refresh');};
</script></body></html>`;
// Inverse of the cphappy decoder used by dewu-core.js for the challenge bgImage.
function encodeBgImage(plainText){
 const input=new Uint8Array(Buffer.from(plainText,'utf8'));
 const len=input.length,r=(len%77)+1,shift=(r%6)+1;
 const threshold=Math.min(Math.floor(len/(r+1))+r,len),out=input.slice();
 for(let i=threshold-1;i>=0;i--){
  const t=i+r<len?out[i+r]:0;
  const direction=(t&1)===0?'rol':'ror';
  const b=input[i];
  out[i]=direction==='rol'?(((b>>>shift)|(b<<(8-shift)))&0xff):(((b<<shift)|(b>>>(8-shift)))&0xff);
 }
 return Buffer.from(out).toString('base64url')
}
const plainBg='data:image/png;base64,AAAA';
const encodedBg=encodeBgImage(plainBg);
const json=body=>({
 status:200,contentType:'application/json',
 headers:{'Access-Control-Allow-Origin':'*'},
 body:JSON.stringify(body)
});
(async()=>{
 const ctx=await chromium.launchPersistentContext('',{
  channel:'chromium',headless:true,
  args:['--disable-extensions-except='+addon,'--load-extension='+addon,'--host-resolver-rules=MAP * ~NOTFOUND']
 });
 try{
  ctx.setDefaultTimeout(10000);
  let captchaRouteHits=0,loginCalls=0;
  const appRequests=[];
  await ctx.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.protocol==='chrome-extension:')return route.continue();
   if(url.href===captchaUrl){
    captchaRouteHits++;
    return route.fulfill({contentType:'text/html',headers:{'Access-Control-Allow-Origin':'*'},body:fixture})
   }
   if(url.hostname==='images.example'){
    return route.fulfill({
     contentType:'image/svg+xml',
     body:'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="100%" height="100%"/></svg>'
    })
   }
   if(url.hostname==='app.dewu.com'){
    if(req.method()==='OPTIONS'){
     return route.fulfill({
      status:204,
      headers:{
       'Access-Control-Allow-Origin':'*',
       'Access-Control-Allow-Methods':'POST, OPTIONS',
       'Access-Control-Allow-Headers':'*'
      }
     })
    }
    appRequests.push({method:req.method(),path:url.pathname,headers:req.headers(),body:req.postData()});
    if(url.pathname.endsWith('/sendCaptcha')){
     return route.fulfill(json({status:200,data:{}}))
    }
    if(url.pathname.endsWith('/unionLogin')){
     loginCalls++;
     if(loginCalls===1){
      return route.fulfill(json({
       status:485,code:485,msg:'需要验证',
       data:JSON.stringify({type:2,sessionId:'session-42'})
      }))
     }
     return route.fulfill(json({
      status:200,
      data:{loginInfo:{loginToken:'token-1'},userInfo:{userId:'u1',nickname:'Dewu'}}
     }))
    }
    if(url.pathname.endsWith('/captcha/app_call')){
     return route.fulfill(json({code:1,msg:'ok',data:JSON.stringify({bgImage:encodedBg,sw:'1'})}))
    }
    if(url.pathname.endsWith('/captcha/app_verify')){
     return route.fulfill(json({code:1,msg:'verified',data:JSON.stringify({code:1,isAly:1})}))
    }
    if(url.pathname.endsWith('/order/buyerOrderList/agg')){
     return route.fulfill(json({
      status:200,
      data:{
       orderList:[{
        orderNo:'DW-0001',
        statusInfo:{statusDesc:'В пути',statusTip:'Доставка 3 дня'},
        addTime:Date.UTC(2026,1,1),
        payAmount:1599,payAmountName:'实付',payInfoSuffix:'免运费',amountSubTitle:'含运费',
        skuInfo:{
         skuPic:'https://images.example/shoe.png',
         skuTitle:'Кроссовки Nike',
         skuProp:'Размер: 42',
         skuQuantity:1,
         skuPrice:1299
        },
        stagePaymentInfo:{stagePaymentList:[
         {stageTitle:'Предоплата',stageAmountShow:'¥500',paymentTime:'2026-02-01 10:00'}
        ]},
        performanceCopywriting:{
         performanceTitle:'Отправлен',performanceContent:'В пути',deadline:'2026-02-03'
        }
       }],
       lastId:'',communityLastId:''
      }
     }))
    }
    return route.fulfill({status:404,headers:{'Access-Control-Allow-Origin':'*'},body:'{}'})
   }
   return route.abort()
  });
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
  await require('./grant.cjs')(ctx,worker,['dewu']);
  const popup=await ctx.newPage();
  await popup.goto(new URL('popup.html',worker.url()).href);
  const next=ctx.waitForEvent('page');
  await popup.locator('#ordersDewu').click();
  const page=await next;
  await page.waitForURL(/dewu\.html$/);
  const errors=[],pageErrors=[];
  page.on('pageerror',error=>{pageErrors.push(String(error));errors.push('pageerror: '+error)});
  page.on('console',message=>{if(message.type()==='error')errors.push('console: '+message.text())});
  assert.equal(captchaRouteHits,0,'captcha.html must not load before captcha');
  await page.locator('#dewu-fields').waitFor({state:'visible'});
  await page.waitForFunction(()=>!document.querySelector('#dewu-fields').disabled);
  assert.equal(await page.locator('#dewu-form input[type=password]').count(),0);
  await page.locator('#dewu-phone').fill('+1 '+phone);
  const send=page.locator('#dewu-send-code');
  await send.click();
  await page.locator('#dewu-code').waitFor();
  assert.match(await page.locator('#dewu-prompt').textContent(),/Код отправлен.*0142/);
  assert.equal(await send.isDisabled(),true);
  assert.match(await send.textContent(),/Отправить повторно/);
  assert.equal(captchaRouteHits,0);
  await page.locator('#dewu-code').fill(code);
  await page.locator('#dewu-form button[type=submit]').click();
  await page.locator('#dewu-captcha').waitFor({state:'visible'});
  await page.waitForFunction(src=>document.querySelector('#dewu-captcha-frame').getAttribute('src')===src,captchaUrl);
  const capFrame=page.frame({url:captchaUrl})||
   await page.waitForEvent('framenavigated',{predicate:frame=>frame.url()===captchaUrl});
  assert.equal(captchaRouteHits,1,'captcha iframe must load only once when requested');
  assert.ok(capFrame,'captcha iframe frame not found');
  await capFrame.waitForFunction(()=>window.__openRaw&&window.pixJS,{timeout:10000});
  assert.deepEqual(
   await capFrame.evaluate(()=>Object.keys(window.pixJS||{}).sort()),
   ['c','f','r','vc','webpCheck','webpError'],
   'all_frames MAIN-world bridge must install pixJS in the captcha iframe'
  );
  const open=JSON.parse(await capFrame.evaluate(()=>window.__openRaw));
  assert.equal(open.code,1);
  assert.equal(open.lang,'zh');
  assert.equal(typeof open.data,'string','captcha data must be a JSON string');
  assert.equal(JSON.parse(open.data).sw,'1');
  assert.equal(JSON.parse(open.data).bgImage,plainBg,'captcha page must receive decrypted bgImage');
  await page.locator('#dewu-orders').waitFor({state:'visible'});
  const card=page.locator('#dewu-order-list .dewu-order').first();
  await card.waitFor({state:'visible'});
  assert.match(await card.textContent(),/Кроссовки Nike/);
  assert.equal(await card.locator('input[type=checkbox]').count(),1);
  await card.locator('.dw-open').click();
  const dialog=page.locator('dialog.dw-dialog[open]');
  await dialog.waitFor();
  const text=await dialog.textContent();
  assert.match(text,/DW-0001/);
  assert.match(text,/В пути/);
  assert.match(text,/15,99 ¥/);
  assert.match(text,/实付/);
  assert.match(text,/Кроссовки Nike/);
  assert.match(text,/Размер: 42/);
  assert.match(text,/1 шт\./);
  assert.match(text,/12,99 ¥/);
  assert.match(text,/Предоплата/);
  assert.match(text,/¥500/);
  assert.match(text,/Отправлен/);
  assert.equal(await card.locator('time').first().getAttribute('datetime'),new Date(Date.UTC(2026,1,1)).toISOString());
  assert.equal(await card.locator('img').getAttribute('src'),'https://images.example/shoe.png');
  const verify=JSON.parse(await capFrame.evaluate(()=>window.__verifyRaw));
  assert.equal(verify.code,1);
  assert.equal(verify.lang,'zh');
  assert.equal(typeof verify.data,'string');
  assert.deepEqual(JSON.parse(verify.data),{code:1,isAly:1});
  assert.equal(await page.locator('#dewu-captcha').isHidden(),true);
  assert.equal(await page.locator('#dewu-phone').inputValue(),'');
  assert.equal(await page.locator('#dewu-code').inputValue(),'');
  const leak=await page.evaluate(async({phone,code})=>{
   const containsCredential=text=>[phone,code].some(value=>text.includes(value));
   const stored=await chrome.storage.local.get(null);
   return {
    dom:containsCredential(document.body.outerHTML),
    local:containsCredential(JSON.stringify(localStorage)),
    session:containsCredential(JSON.stringify(sessionStorage)),
    storage:containsCredential(JSON.stringify(stored)),
    sessionData:(await chrome.storage.session.get('dewuSession')).dewuSession,
    disk:stored.dewuLogin,legacy:stored.dewuSession
   }
  },{phone,code});
  assert.equal(leak.dom,false);
  assert.equal(leak.local,false);
  assert.equal(leak.session,false);
  assert.equal(leak.storage,false,'phone and SMS code must not be stored');
  assert.equal(leak.sessionData,undefined);
  assert.equal(leak.legacy,undefined);
  assert.deepEqual(leak.disk,{token:'token-1',user:{userId:'u1'}});
  assert.deepEqual(appRequests.map(({method,path})=>[method,path.split('/').at(-1)]),[
   ['POST','sendCaptcha'],
   ['POST','unionLogin'],
   ['POST','app_call'],
   ['POST','app_verify'],
   ['POST','unionLogin'],
   ['POST','agg']
  ]);
  assert.equal(JSON.parse(appRequests[1].body).type,'code');
  assert.equal(JSON.parse(appRequests[4].body).type,'code');
  const startReq=appRequests[2];
  const startBody=JSON.parse(startReq.body);
  assert.deepEqual(Object.keys(startBody),['data']);
  assert.doesNotMatch(startBody.data,/session-42/);
  assert.equal(startReq.headers.bcv,'1.3.6.261202');
  assert.deepEqual(pageErrors,[]);
  assert.deepEqual(errors,[],'extension page must not log errors');
  console.log('PASS: packaged Chromium Dewu popup -> SMS login -> lazy captcha iframe bridge -> verify -> orders');
  console.log('captchaRouteHits='+captchaRouteHits+' loginCalls='+loginCalls+
   ' cards='+await page.locator('#dewu-order-list .dewu-order').count()+' errors='+errors.length);
 }finally{await ctx.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
