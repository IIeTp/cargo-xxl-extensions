// Compare the two built packages against identical orders. Only the test fixture
// has an open shadow root, offline messages, and an in-memory order source.
const {firefox,chromium}=require('playwright');
const {page,fixture}=require('./profile-extension.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const builds=path.resolve(__dirname,'../build/extensions');
const roots=['Firefox','Chromium'].map(n=>path.join(builds,'CargoXXL-'+n));
const manifests=roots.map(r=>JSON.parse(fs.readFileSync(path.join(r,'manifest.json'))));
for(const file of fs.readdirSync(roots[0]).filter(f=>f!=='manifest.json')){
 const [a,b]=roots.map(r=>fs.readFileSync(path.join(r,file)));
 assert.ok(a.equals(b),'Shared asset changed in only one browser: '+file)
}
for(const key of ['version','permissions','host_permissions','optional_host_permissions','content_scripts','options_ui']){
 assert.deepEqual(manifests[0][key],manifests[1][key],key)
}
const widths=[[320,640],[390,844],[480,840],[768,800],[1024,840],[1440,900]];
const photoResponse=(width,height)=>({
 contentType:'image/svg+xml',headers:{'Cache-Control':'no-store'},
 body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'"><rect width="100%" height="100%"/></svg>'
});
async function checkOrderRow(section,width){
 const row=section.locator('.items label').first();
 const layout=()=>row.evaluate(label=>{
  const rect=el=>{
   const r=el.getBoundingClientRect();
   return [r.x,r.y,r.width,r.height].map(Math.round)
  };
  const panel=label.closest('section');
  return {
   slot:rect(label.querySelector('.thumbnail')),
   details:[...label.querySelectorAll('.line,.variant,.track,.meta')].map(rect),
   box:rect(label.querySelector('input')),
   row:rect(label),summary:rect(panel.querySelector('.summary')),
   button:rect(panel.querySelector('button.primary')),
   overflow:label.scrollWidth-label.clientWidth
  }
 });
 const before=await layout();
 const [x,y,w,h]=before.slot,[left,top,bw,bh]=before.box;
 const size=width<=380?80:width<=515?92:104;
 assert.deepEqual([w,h],[size,size+(width<=445?8:16)],'reserved photo area at '+width);
 assert.ok(left>=x&&top>=y&&left+bw<=x+w&&top+bh<=y+h,'checkbox within slot');
 const img=row.locator('.thumbnail img');
 const checkFit=()=>img.evaluate(async pic=>{
  await pic.decode();
  const frame=pic.parentElement.getBoundingClientRect(),r=pic.getBoundingClientRect();
  const scale=Math.min(frame.width/pic.naturalWidth,frame.height/pic.naturalHeight);
  return {
   fit:getComputedStyle(pic).objectFit,
   actual:[r.width,r.height].map(Math.round),
   expected:[pic.naturalWidth*scale,pic.naturalHeight*scale].map(Math.round),
   centered:Math.abs(r.left+r.right-frame.left-frame.right)<1&&Math.abs(r.top+r.bottom-frame.top-frame.bottom)<1
  }
 });
 const fit=await checkFit();
 assert.equal(fit.fit,'contain');
 assert.deepEqual(fit.actual,fit.expected,'original photo ratio at '+width);
 assert.ok(fit.centered,'center photo at '+width);
 // Hold the response until we have measured the row with its image still pending.
 if(width===390||width===1440){
  const url='https://images.example.test/delayed-'+width+'.svg';
  const page=section.page(),gate=Promise.withResolvers();
  await page.route(url,async route=>{await gate.promise;await route.fulfill(photoResponse(180,320))},{times:1});
  const started=page.waitForRequest(url);
  const src=await img.getAttribute('src');
  await img.evaluate(pic=>pic.removeAttribute('src'));
  assert.deepEqual(await layout(),before,'empty slot must reserve its space');
  await img.evaluate((pic,url)=>{pic.src=url},url);
  await started;
  assert.deepEqual(await layout(),before,'loading must not shift content');
  gate.resolve();
  const tall=await checkFit();
  assert.deepEqual(tall.actual,tall.expected,'late portrait at '+width);
  assert.deepEqual(await layout(),before,'late photo must not shift content');
  // Firefox may still have the previous request when src changes in this task.
  await img.evaluate((pic,src)=>new Promise((resolve,reject)=>{
   pic.addEventListener('load',()=>resolve(),{once:true});
   pic.addEventListener('error',()=>reject(Error('Failed to restore fixture photo')),{once:true});
   pic.src=src
  }),src)
 }
 assert.equal(before.overflow,0,'items fit at '+width);
 const selected=await row.locator('input').isChecked();
 await row.locator('.thumbnail').click();
 assert.equal(await row.locator('input').isChecked(),!selected,'click photo');
 assert.deepEqual(await layout(),before,'selection must not resize the row, summary or action');
 await row.locator('.info strong').click();
 assert.equal(await row.locator('input').isChecked(),selected,'click title');
}
// Run the packaged adapters on isolated buyer-page fixtures in secure contexts.
// No marketplace traffic, extensions, login or API keys are needed.
async function checkShopPanels(browser,folder){
 const packets=[];
 const manifest=JSON.parse(fs.readFileSync(path.join(folder,'manifest.json')));
 for(const [market,url,html] of [
  ['taobao','https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm',
   '<div class="js-order-container" id="shopOrderContainer_12345678998765432109">订单编号：12345678998765432109 2026年3月9日 待收货<div class="order-item"><a href="//item.taobao.com/item.htm?id=9123" style="background-image:url(//img.alicdn.com/i/demo_!!900.png_200x200.jpg)"></a><span class="item-title">背包</span> ×1 单价￥19.50</div> 实付￥19.50</div>'],
  ['1688','https://air.1688.com/app/ctf-page/trade-order-list/buyer-order-list.html',
   '<div class="order-item" data-order-id="9577312345678901234"><time>2026-09-02 21:45</time><b class="order-status">待收货</b><div class="order-item-entry"><span class="product-name">衬衫</span><b class="quantity">2</b><span class="item-paid">￥9</span></div></div>']
 ]){
  const p=await browser.newPage({locale:'ru-RU',serviceWorkers:'block'}),errors=[];
  p.setDefaultTimeout(5000);
  p.on('pageerror',err=>errors.push(err.message));
  await p.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><body>'+html}):r.abort());
  await p.route('https://img.alicdn.com/**',r=>r.fulfill(photoResponse(240,120)));
  await p.route('https://cbu01.alicdn.com/**',r=>r.fulfill(photoResponse(150,200)));
  manifest.content_scripts.push(...JSON.parse(fs.readFileSync(path.join(folder,'readers.json'))));
  const main=manifest.content_scripts.find(c=>c.world==='MAIN'&&c.matches.some(m=>url.startsWith(m.slice(0,-1))));
  await p.addInitScript({content:main.js.map(s=>fs.readFileSync(path.join(folder,s),'utf8')).join('\n')});
  await p.goto(url);
  if(market==='1688'){
   // Real browser XHR, fulfilled entirely by the offline route. The DOM
   // has neither the line ID nor the tracking number.
   const api='mtop.1688.trading.dataline.service',id='9577312345678901234';
   const endpoint='https://h5api.m.1688.com/h5/'+api+'/1.0/';
   const order={idStr:id,gmtCreate:'2026-09-02 21:45:31',status:'waitbuyerreceive',
    gmtPayment:1234567890,sumPayment:'900',newStepOrders:[{paidFee:'900',payFee:'900'}],
    orderExtension:{stepOrderList:[{payStatus:2}]},orderEntries:[{entryId:id,entryStatus:'waitbuyerreceive',
     productName:'衬衫',quantity:{realAmountStr:'2'},mainSummImageUrl:'https://cbu01.alicdn.com/img/demo.jpg',
     entryExtension:{trackingNo:'YT12345678'}}]};
   const result=JSON.stringify({success:true,data:{data:[order]}});
   await p.route(endpoint,r=>r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{api,data:{data:{result}}}}));
   await p.evaluate(url=>new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST',url);
    xhr.onload=()=>resolve();
    xhr.onerror=()=>reject(Error('Offline XHR failed'));
    xhr.send()
   }),endpoint)
  }
  if(market==='taobao'){
   await p.addScriptTag({content:fs.readFileSync(path.join(folder,'taobao-logistics.js'),'utf8')});
   await p.evaluate(()=>{
    window.lookups=0;
    window.lib={mtop:{request:async({api,v,data:{orderId}})=>{
     window.lookups++;
     return {api,v,ret:['SUCCESS::ok'],data:{global:{utData:{orderId,mailNo:'SF12008999'}},
      hierarchy:{structure:{packageContainer:['package']}},data:{package:{fields:{desc:'背包',title:'已签收'}},
       popupBodyCompony:{fields:{name:'快递',mailNo:'SF12008999',phoneNum:'PRIVATE'}}}}}
    }}}
   })
  }
  const scripts=manifest.content_scripts.find(c=>c.matches.some(m=>url.startsWith(m.slice(0,-1)))&&c.js.includes('market.js')).js;
  await p.evaluate(()=>{
   window.testBridge={runtime:{
    onMessage:{addListener(){}},
    sendMessage:async m=>{
     if(m.type==='plan')return {known:{},space:'a'.repeat(24),origin:'http://127.0.0.1:8777'};
     if(m.type==='put')return {...m,id:'draft'};
     if(m.type==='edit')return m.id==='draft';
     if(m.type==='taobao-track')return taobaoLogistics(m.orderId);
     if(m.type==='destination')return 'http://127.0.0.1:8777';
     return null
    }
   }}
  });
  const body=scripts.map(s=>fs.readFileSync(path.join(folder,s),'utf8')).join('\n').replace("attachShadow({mode:'closed'})","attachShadow({mode:'open'})");
  await p.addScriptTag({content:'(function(browser){'+body+'\n})(testBridge)'});
  const section=p.locator('section'),button=name=>section.getByRole('button',{name,exact:true});
  await button('Cargo XXL').click();
  await section.locator('.items label').waitFor();
  assert.equal(await section.getByText(/^Аккаунт (1688|Taobao)/).count(),0);
  assert.equal(await button('Применить').count(),0);
  for(const [width,height] of widths){
   await p.setViewportSize({width,height});
   const extra=await section.evaluate(s=>s.scrollWidth-s.clientWidth);
   assert.ok(extra<=1,market+' '+width+' horizontal overflow '+extra);
   if(height>=800)await checkOrderRow(section,width)
  }
  if(market==='taobao'){
   assert.equal(await p.evaluate(()=>window.lookups),0);
   await button('Снять').click();
   assert.equal(await button('Получить треки').count(),0);
   assert.ok(await button('Собрать выбранные').isDisabled());
   await button('Выбрать все').click();
   assert.equal(await p.evaluate(()=>window.lookups),0)
  }
  await button('Собрать выбранные').click();
  await button('Передать в Cargo XXL').waitFor();
  if(market==='taobao'){
   assert.equal(await p.evaluate(()=>window.lookups),1);
   await section.getByText('С треком 1 · Без трека 0',{exact:true}).waitFor();
   assert.ok((await section.locator('details').textContent()).includes('SF12008999'))
  }
  const [file]=await Promise.all([p.waitForEvent('download'),button('Скачать JSON').click()]);
  const packet=JSON.parse(fs.readFileSync(await file.path()));
  assert.equal(packet.format,'cargoxxl/market-1');
  assert.equal(packet.rows.length,1);
  assert.equal(packet.rows[0].market,market);
  assert.equal(packet.rows[0].cny,market==='1688'?900:1950);
  if(market==='taobao'){
   assert.equal(packet.rows[0].path,'https://img.alicdn.com/i/demo_%21%21900.png');
   assert.equal(packet.rows[0].tracking,'SF12008999');
   assert.equal(packet.rows[0].carrier,'快递');
   assert.equal(packet.rows[0].stage,'signed');
   assert.ok(!JSON.stringify(packet).includes('PRIVATE'))
  }
  else assert.equal(packet.rows[0].tracking,'YT12345678');
  await button('Очистить и начать заново').click();
  if(market==='taobao'){
   await p.evaluate(()=>{
    const root=document.querySelector('.js-order-container');
    const original=root.outerHTML;
    const wrapper=document.createElement('main');root.replaceWith(wrapper);
    wrapper.innerHTML=original;
    const bar=document.createElement('div');bar.className='trade-bought-list-header-operate';
    bar.innerHTML='<div class="pageOp--demo"><div class="trade-button headerPage--demo">上一页</div><div class="trade-button headerPage--demo">下一页</div></div>';
    wrapper.after(bar);
    const [prev,next]=bar.querySelectorAll('.trade-button');
    prev.onclick=()=>{
     wrapper.innerHTML=original;next.classList.remove('trade-button-disabled');prev.classList.add('trade-button-disabled')
    };
    next.onclick=()=>{
     const second=original.replaceAll('12345678998765432109','12345678998765432108').replace('3月9日','3月8日');
     wrapper.innerHTML=second+original.replaceAll('12345678998765432109','12345678998765432107').replace('×1','×2').replace('3月9日','3月7日');
     prev.classList.remove('trade-button-disabled');
     next.classList.add('trade-button-disabled')
    };
    next.click();
    window.lookups=0;
    const request=window.lib.mtop.request;
    window.lib.mtop.request=async opts=>{
     const result=await request(opts);
     if(opts.data.orderId.endsWith('08'))return {api:opts.api,v:opts.v,ret:['NoSuchOrder::PRIVATE']};
     return result
    }
   });
   const from=section.locator('#cargo-from'),to=section.locator('#cargo-to');
   await from.fill('09.03.2026');
   await to.fill('08.03.2026');
   assert.ok(await button('Найти заказы').isDisabled());
   await from.fill('08.03.2026');
   await to.fill('09.03.2026');
   await button('Найти заказы').click();
   await section.getByText('Найдено · 2',{exact:true}).waitFor();
   assert.equal(await section.locator('.items label').count(),2);
   assert.equal(await p.evaluate(()=>window.lookups),0);
   await button('Выбрать все').click();
   await button('Собрать выбранные').click();
   await button('Передать в Cargo XXL').waitFor();
   await section.getByText('С треком 1 · Без трека 1',{exact:true}).waitFor();
   assert.match(await section.locator('details').textContent(),/12345678998765432108.*NoSuchOrder/);
   assert.equal(await p.evaluate(()=>window.lookups),2);
   const [filtered]=await Promise.all([p.waitForEvent('download'),button('Скачать JSON').click()]);
   const rows=JSON.parse(fs.readFileSync(await filtered.path())).rows;
   assert.deepEqual(rows.map(r=>r.tracking).sort(),['','SF12008999']);
   assert.deepEqual(rows.map(r=>r.date.slice(0,10)).sort(),['2026-03-08','2026-03-09']);
   await button('Очистить и начать заново').click();
   await p.evaluate(()=>{window.lookups=0});
   await button('Найти заказы').click();
   await section.getByText('Найдено · 3',{exact:true}).waitFor();
   await button('Выбрать все').click();
   await button('Собрать выбранные').click();
   await button('Привязать трек').waitFor();
   assert.ok(!await button('Привязать трек').isEnabled());
   await button('Пропустить').click();
   await button('Передать в Cargo XXL').waitFor();
   assert.match(await section.locator('details').textContent(),/Привязка пропущена/);
   assert.equal(await p.evaluate(()=>window.lookups),3);
   await button('Изменить выбор').click();
   await section.locator('.items label').first().waitFor();
   assert.equal(await section.locator('.items input:checked').count(),3);
   await section.getByText('SF12008999',{exact:true}).waitFor();
   await p.evaluate(()=>{window.lib.mtop.request=async()=>new Promise(()=>{})});
   await button('Собрать выбранные').click();
   await button('Остановить').click();
   await section.locator('.items label').first().waitFor();
   assert.equal(await section.locator('.items input:checked').count(),3);
   assert.equal(await button('Передать в Cargo XXL').count(),0)
  }else{
   const from=section.locator('#cargo-from'),to=section.locator('#cargo-to');
   await from.fill('03.09.2026');
   await button('Найти заказы').click();
   await section.getByText(/За этот период заказов пока нет/).waitFor();
   await from.fill('02.09.2026');
   await to.fill('02.09.2026');
   await button('Найти заказы').click();
   await section.getByText('Найдено · 1',{exact:true}).waitFor();
   await button('Считать перевозчиков').click();
   await p.evaluate(()=>document.body.insertAdjacentHTML('beforeend',
    '<div role="tooltip">Логистическая компания: 圆通速递 Номер накладной: YT12345678</div>'));
   await section.getByText('圆通速递',{exact:true}).waitFor();
   await p.evaluate(()=>document.querySelector('[role=tooltip]').remove());
   await button('Выбрать все').click();
   await button('Собрать выбранные').click();
   await button('Скачать JSON').waitFor()
  }
  assert.deepEqual(errors,[]);
  packets.push(packet);
  await p.close()
 }
 return packets
}
async function checkShopTiles(browser,folder){
 const p=await browser.newPage({viewport:{width:396,height:480},locale:'ru-RU'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{
  // An unacknowledged request used to close the popup without opening a tab.
  window.outcome=[];
  window.close=()=>window.outcome.push('close');
  const stub={
   storage:{local:{get:async()=>({})}},
   permissions:{contains:async x=>x.origins[0].includes('yangkeduo')},
   scripting:{getRegisteredContentScripts:async({ids})=>ids.map(id=>({id}))},
   runtime:{getURL:n=>'moz-extension://example/'+n,sendMessage:async()=>null},
   tabs:{
    query:async()=>[{id:20,url:'https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm'}],
    create:async({url})=>{window.outcome.push(url);return {id:21,url}}
   }
  };
  window.browser=stub
 });
 await p.goto(require('node:url').pathToFileURL(path.join(folder,'popup.html')).href);
 await p.locator('[data-market="taobao"][data-open="true"]').waitFor({timeout:4000});
 const sizes=await p.evaluate(async()=>{
  await document.fonts.ready;
  const tiles=[...document.querySelectorAll('.shops > button')];
  await Promise.all(tiles.map(t=>t.querySelector('img').decode()));
  return tiles.map(t=>[t.offsetTop,t.offsetHeight,t.scrollWidth<=t.clientWidth])
 });
 assert.equal(sizes.length,4);
 assert.ok(sizes.every(([top,height,fits])=>top===sizes[0][0]&&height===94&&fits));
 await p.locator('#orders img').click();
 await p.waitForFunction(()=>window.outcome.includes('close')||!document.querySelector('#error').hidden);
 assert.deepEqual(await p.evaluate(()=>window.outcome),['https://mobile.yangkeduo.com/orders.html','close'],
  'Clicking a shop icon must navigate even if the worker returns null');
 assert.deepEqual(errors,[]);
 await p.close()
}
async function compare(engine,folder){
 const b=await engine.launch(engine===chromium?{channel:'chromium'}:{});
 const errors=[],geometry={},states={};
 try{
  await checkShopTiles(b,folder);
  const p=await b.newPage({locale:'ru-RU',timezoneId:'Europe/Minsk'});
  p.setDefaultTimeout(4500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.abort());
  await p.route('https://img.pddpic.com/**',r=>r.fulfill(photoResponse(200,200)));
  const {scripts,...data}=page(folder,180,false,{photos:true});
  await p.evaluate(fixture,data);
  await p.evaluate(()=>{
   const statuses=document.querySelectorAll('article [data-test="订单状态"]');
   for(let i=0;i<29;i++){
    statuses[i].textContent='待评价';
    Object.assign(source.rawData.ordersStore.orders[i],{combinedOrderStatus:4,payStatus:2,orderStatusPrompt:'待评价'})
   }
   const stubSend=stub.runtime.sendMessage;
   const known=Object.fromEntries(source.rawData.ordersStore.orders.slice(2).map(o=>[o.orderSn,{refresh:false}]));
   let job=null;
   stub.runtime.sendMessage=async m=>{
    if(m.type==='plan')return {known,space:'1234567890abcdef12345678',origin:'http://127.0.0.1:8777'};
    if(m.type==='destination')return 'http://127.0.0.1:8777';
    if(m.type==='get')return job;
    if(m.type==='put')return job={...m,id:'draft'};
    if(m.type==='edit'||m.type==='clear'){job=null;return true}
    return stubSend(m)
   }
  });
  await p.addScriptTag({content:scripts});
  await p.evaluate(async()=>{await runPanel({type:'open'});await document.fonts.ready});
  const section=p.locator('section'),labels=section.locator('.items label');
  const button=name=>section.getByRole('button',{name,exact:true});
  async function snapshot(key){
   const metrics=await section.evaluate(s=>{
    const ref=s.getBoundingClientRect();
    const result={overflow:s.scrollWidth-s.clientWidth};
    for(const sel of ['section','header','.bounds','.day-field','.bar','.items','.items label','.summary','button.primary','.ok','.secondary-actions']){
     const e=sel==='section'?s:s.querySelector(sel);
     if(!e)continue;
     const r=e.getBoundingClientRect();
     result[sel]=[r.x-ref.x,r.y-ref.y,r.width,r.height].map(Math.round)
    }
    return result
   });
   assert.equal(metrics.overflow,0,'Horizontal scroll at '+key);
   geometry[key]=metrics
  }
  async function summary(key,text){
   const value=await section.locator('.summary strong').textContent();
   assert.equal(value,text);
   states[key]=[value,await section.locator('.summary b').textContent(),await labels.count()]
  }
  await summary('auto','Выбрано 2 из 180');
  for(const [width,height] of widths){
   await p.setViewportSize({width,height});
   await snapshot('orders-'+width)
   await checkOrderRow(section,width)
  }
  const from=section.getByLabel('Дата с',{exact:true}),to=section.getByLabel('Дата по',{exact:true});
  await from.fill('31.11.2026');
  assert.ok(await button('Найти заказы').isDisabled());
  assert.equal(await from.getAttribute('aria-invalid'),'true');
  await from.fill('05112026');await from.press('Tab');
  assert.equal(await from.inputValue(),'05.11.2026');
  await to.fill('01.11.2026');
  assert.match(await section.getByRole('alert').textContent(),/начала/);
  await button('Сбросить').click();
  assert.equal(await from.inputValue(),'');
  await from.fill('05.11.2026');
  await summary('day','Выбрано 1 из 90');
  // Drive the visible calendar with real mouse and keyboard events.
  await button('Календарь · Дата по').click();
  await button('Предыдущий месяц').click();
  await button('Следующий месяц').click();
  await button('05.11.2026').click();
  await button('Календарь · Дата по').click();
  await p.keyboard.press('Escape');
  assert.ok(await section.locator('.calendar').isHidden());
  await from.press('Alt+ArrowDown');
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('Enter');
  assert.equal(await from.inputValue(),'04.11.2026');
  await from.fill('05.11.2026');
  assert.equal(await to.inputValue(),'05.11.2026');
  await button('Выбрать все').click();
  await button('Показать ещё').click();
  assert.equal(await labels.count(),90);
  assert.ok(await labels.last().locator('input').isChecked());
  await button('Сбросить').click();
  await summary('outside selection kept','Выбрано 91 из 180');
  await button('Новые и в пути').click();
  await labels.nth(1).locator('input').press('Space');
  await button('Обновить').click();
  await summary('manual','Выбрано 1 из 180');
  await button('Свернуть').click();
  await button('Cargo XXL').click();
  await summary('reopen','Выбрано 1 из 180');
  await labels.nth(2).click();
  await button('Собрать выбранные').click();
  await button('Изменить выбор').click();
  await summary('edit','Выбрано 2 из 180');
  await button('Собрать выбранные').click();
  for(const [width,height] of widths){
   await p.setViewportSize({width,height});
   await snapshot('review-'+width)
  }
  const [file]=await Promise.all([p.waitForEvent('download'),button('Скачать JSON').click()]);
  const rows=JSON.parse(fs.readFileSync(await file.path())).rows;
  assert.deepEqual(rows.map(r=>r.id),['261105-10000000000','261105-10000000002']);
  assert.deepEqual(rows.map(r=>r.cny),[1200,1202]);
  assert.ok(rows.every(r=>r.paid&&r.stage==='completed'));
  // Change only rendered statuses. The list still says that all are paid.
  await p.evaluate(()=>{
   const statuses=document.querySelectorAll('article [data-test="订单状态"]');
   for(let i=0;i<60;i++)statuses[i].textContent='TEST'
  });
  await button('Очистить и начать заново').click();
  await from.fill('05.11.2026');
  await button('Причины пропуска · 30').click();
  assert.equal(await labels.count(),30);
  assert.equal(await section.locator('.unavailable').count(),30);
  assert.match(await labels.first().textContent(),/261105-10000000000.*TEST/);
  for(const [width,height] of widths){
   await p.setViewportSize({width,height});
   await snapshot('report-'+width)
  }
  await button('К выбору заказов').click();
  await summary('after report','Выбрано 0 из 60');
  await button('Свернуть').focus();
  await p.keyboard.press('Escape');
  await button('Cargo XXL').waitFor();
  assert.ok(await button('Cargo XXL').evaluate(el=>el.matches(':focus')));
  await p.keyboard.press('Enter');
  await button('Свернуть').waitFor();
  assert.ok(await section.evaluate(el=>el.contains(el.getRootNode().activeElement)));
  assert.deepEqual(errors,[]);
  console.log('PASS',engine.name(),b.version(),'dates, keyboard, 180 orders, pagination, refresh, draft and JSON');
  const shops=await checkShopPanels(b,folder);
  console.log('PASS',engine.name(),'Taobao and 1688 panels, original image ratios, stable rows and downloaded packets');
  return {states,geometry,rows,shops}
 }finally{await b.close()}
}
(async()=>{
 const a=await compare(firefox,roots[0]),b=await compare(chromium,roots[1]);
 assert.deepEqual(a.states,b.states);assert.deepEqual(a.rows,b.rows);assert.deepEqual(a.shops,b.shops);
 let max=0;
 for(const [key,boxes] of Object.entries(a.geometry)){
  for(const [sel,box] of Object.entries(boxes)){
   if(sel==='overflow')continue;
   const delta=Math.max(...box.map((n,i)=>Math.abs(n-b.geometry[key][sel][i])));
   assert.ok(delta<=1,key+' '+sel+' differs by '+delta+'px');
   max=Math.max(max,delta)
  }
 }
 console.log('PASS identical order data and totals, max layout delta',max,'CSS px')
})().catch(err=>{console.error(err.stack.slice(0,700));process.exitCode=1})
