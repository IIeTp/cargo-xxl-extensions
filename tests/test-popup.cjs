// Real packaged MV3 extension in a disposable profile. A shop is always an
// offline page, including a client-side navigation with no content script.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const addon=require('./grant.cjs').fixture(path.resolve(__dirname,'../build/extensions/CargoXXL-Chromium'),['mobile.yangkeduo.com','buyertrade.taobao.com','air.1688.com']);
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
  await require('./grant.cjs')(ctx,worker,Object.keys(lists));
  const menu=new URL('popup.html',worker.url()).href;
  const settings=await ctx.newPage();
  await settings.goto(new URL('settings.html',worker.url()).href);
  await settings.locator('#profile summary').click();
  await settings.locator('#record').click();
  await settings.getByText(/^Идёт запись/).waitFor();
  async function click(shop,existing){
   const page=await ctx.newPage();
   await page.goto(menu);
   const button=page.locator('[data-market="'+shop+'"]');
   const next=existing||ctx.waitForEvent('page').catch(()=>null);
   await button.locator('img').click();
   if(!page.isClosed())await page.waitForEvent('close',{timeout:3500}).catch(()=>{});
   if(!page.isClosed())assert.fail(shop+' did not navigate: '+await page.locator('#error').textContent());
   const target=await next;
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
  console.log('PASS restored order tab without the panel');
  await settings.locator('#record').click();
  await settings.getByText(/^Запись выключена ·/).waitFor();
  const [file]=await Promise.all([settings.waitForEvent('download'),settings.locator('#export').click()]);
  const raw=require('node:fs').readFileSync(await file.path(),'utf8');
  assert.ok(!raw.includes('https:')&&!raw.includes('http:')&&!raw.includes('chrome-extension:'));
  const {rows}=JSON.parse(raw);
  assert.ok(rows.some(r=>r.operation==='plan'&&Number.isFinite(r.transportMs)));
  assert.ok(rows.some(r=>r.operation==='shop-read'&&r.shop==='pdd'));
  assert.ok(rows.length<=64);
  await settings.locator('#clear-profile').click();
  await settings.getByText(/0 из 64 замеров/).waitFor();
  console.log('PASS timed popup operations, local JSON report without URLs, pause and clear')
 }finally{await ctx.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
