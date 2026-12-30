const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const addon=require('node:path').resolve('build/extensions/CargoXXL-Chromium');
(async()=>{
 const ctx=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,
  args:['--disable-extensions-except='+addon,'--load-extension='+addon,'--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
  ctx.setDefaultTimeout(9000);
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
  const menu=await ctx.newPage();
  const url=file=>new URL(file,worker.url()).href;
  await menu.goto(url('popup.html'));
  await menu.locator('#orders').click();
  let settings;
  for(let i=0;i<80&&!settings;i++){
   settings=ctx.pages().find(p=>p.url()===url('settings.html#access-pdd'));
   if(!settings)await new Promise(resolve=>setTimeout(resolve,100))
  }
  assert.ok(settings,'expected access prompt, open pages '+ctx.pages().map(p=>p.url()).join(', '));
  await settings.waitForFunction(()=>document.querySelector('#access-pdd button')?.disabled===false);
  assert.equal(await settings.evaluate(()=>chrome.extension.inIncognitoContext),false);
  assert.equal(await settings.evaluate(async()=>(await chrome.scripting.getRegisteredContentScripts()).length),0);
  assert.ok(!ctx.pages().some(p=>p.url().startsWith('https://mobile.yangkeduo.com')));
  await settings.getByText('Нет активных магазинов').waitFor();
  assert.match(await settings.locator('#diag-version').textContent(),/Cargo XXL /);
  assert.match(await settings.locator('#diag-server').textContent(),/127.0.0.1/);
  assert.match(await settings.locator('#usage').textContent(),/МБ/);
  await settings.setViewportSize({width:320,height:680});
  assert.equal(await settings.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log('PASS unmodified Chromium package routes ungranted access to settings');
  const cdp=await ctx.newCDPSession(settings);
  let current;
  cdp.on('ServiceWorker.workerVersionUpdated',({versions})=>{
   for(const v of versions)if(v.scriptURL===worker.url())current=v
  });
  const until=async status=>{
   for(let i=0;i<80&&current?.runningStatus!==status;i++)await new Promise(r=>setTimeout(r,60));
   assert.equal(current?.runningStatus,status)
  };
  await cdp.send('ServiceWorker.enable');
  await until('running');
  await settings.evaluate(()=>chrome.storage.session.set({'list-25000':{time:Date.now(),id:'fixture',rows:[{id:'one'}]}}));
  await cdp.send('ServiceWorker.stopWorker',{versionId:current.versionId});
  await until('stopped');
  assert.equal(await settings.evaluate(()=>chrome.runtime.sendMessage({type:'cancel',operation:'plan'})),true);
  await until('running');
  assert.equal(await settings.evaluate(async()=>(await chrome.storage.session.get('list-25000'))['list-25000']?.id),'fixture');
  await cdp.detach();
  console.log('PASS Chromium stopped the worker, woke it by message and retained the session draft')
 }finally{await ctx.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
