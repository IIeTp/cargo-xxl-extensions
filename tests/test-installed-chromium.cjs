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
  console.log('PASS unmodified Chromium package routes ungranted access to settings')
 }finally{await ctx.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
