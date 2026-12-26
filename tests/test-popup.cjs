// Real packaged MV3 extension in a disposable profile. A shop is always an
// offline page, including a client-side navigation with no content script.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const addon=path.resolve(__dirname,'../build/extensions/CargoXXL-Chromium');
const lists={
 pdd:'https://mobile.yangkeduo.com/orders.html',
 taobao:'https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm',
 '1688':'https://air.1688.com/app/ctf-page/trade-order-list/buyer-order-list.html'
};
(async()=>{
 const ctx=await chromium.launchPersistentContext('',{
  channel:'chromium',headless:true,
  args:['--disable-extensions-except='+addon,'--load-extension='+addon,'--host-resolver-rules=MAP * ~NOTFOUND']
 });
 try{
  ctx.setDefaultTimeout(6000);
  const visits=[];
  await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.protocol==='chrome-extension:')return route.continue();
   if(!Object.values(lists).some(list=>new URL(list).origin===url.origin))return route.abort();
   visits.push(url.href);
   return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title><body>Orders</body>'})
  });
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
  const menu=new URL('popup.html',worker.url()).href;
  await worker.evaluate(()=>{
   globalThis.trace=[];
   chrome.runtime.onMessage.addListener((m,sender)=>{
    if(m.type==='open-orders')trace.push({market:m.market,fromPopup:sender.url===chrome.runtime.getURL('popup.html')})
   });
   chrome.tabs.onCreated.addListener(tab=>trace.push({created:tab.id,active:tab.active}))
  });
  async function click(shop,existing){
   const page=await ctx.newPage();
   await page.goto(menu);
   const button=page.locator('[data-market="'+shop+'"]');
   const next=existing||ctx.waitForEvent('page').catch(()=>null);
   await button.locator('img').click();
   if(!page.isClosed())await page.waitForEvent('close',{timeout:3500}).catch(()=>{});
   if(!page.isClosed())assert.fail(shop+' did not navigate: '+await page.locator('#error').textContent());
   const target=await next;
   console.log('Icon',shop,await worker.evaluate(()=>trace.splice(0)),ctx.pages().map(p=>p.url()));
   assert.ok(target,shop+' closed the menu without opening orders');
   await target.waitForURL(lists[shop]);
   const active=await worker.evaluate(async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0]?.url);
   assert.equal(active,lists[shop],shop+' must focus the orders tab');
   const pages=ctx.pages().filter(p=>p.url()===lists[shop]);
   assert.equal(pages.length,1,shop+' must reuse the list');
   await pages[0].locator('html > [data-expanded]').waitFor({state:'attached'});
   return pages[0]
  }
  for(const shop of Object.keys(lists)){
   const tab=await click(shop);
   await tab.reload();
   await tab.waitForFunction(()=>document.querySelector('html > div'));
   assert.equal(await click(shop,tab),tab);
   assert.equal(visits.filter(u=>u===lists[shop]).length,2,'a responsive tab must not be reloaded');
   console.log('PASS new and existing order lists via the packaged icon',shop)
  }
  const old=ctx.pages().find(p=>p.url()===lists.pdd);
  await old.goto('https://mobile.yangkeduo.com/goods.html');
  await old.evaluate(url=>history.replaceState(null,'',url),lists.pdd);
  assert.equal(await click('pdd',old),old);
  console.log('PASS restored order tab without the panel')
 }finally{await ctx.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
