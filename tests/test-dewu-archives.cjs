'use strict';
// Exercise the distributable ZIPs, not an earlier unpacked development folder.
// The marketplace and the destination are offline fixtures. All UI files are real.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {chromium,firefox}=require('playwright');
const verifyTransfer=require('./dewu-transfer.cjs');
const root=path.resolve(__dirname,'..');
const output=path.join(root,'build','dewu-previews');
const host='https://gallery.example';
const server='https://cargo.example';

function fixture(){
 const products=['Настольная лампа','Беспроводные наушники','Термос','Рюкзак'];
 const orders=Array.from({length:300},(_,i)=>({
  orderNo:'DEMO-'+(1000+i),subOrderNo:'SUB-'+(2000+i),
  statusInfo:{statusDesc:i%4===3?'交易关闭':'待收货'},
  addTime:Date.UTC(2026,1,1,22,15),payAmount:1200+i,payAmountName:'实付款',
  skuInfo:{skuTitle:products[i%4],skuProp:'Модель '+(1000+i),skuQuantity:1,
   skuPic:'https://cdn.poizon.com/demo/'+(i%4)+'.svg?test=1'},
  testOnly:'EXCLUDED_FIELD'
 }));
 window.requests=[];
 window.transfers=[];
 window.CargoDewu={
  session:async()=>({}),
  fetchOrders:async()=>({data:{orderList:orders}}),
  fetchDetail:async id=>{
   requests.push('detail '+id);
   return {data:{basicOrderInfo:{subOrderNo:id},trackingNo:'TEST-'+id}}
  },
  fetchTrace:async id=>{
   requests.push('trace '+id);
   return {data:{shippingInfo:{expressNo:id==='SUB-2001'?'DIFFERENT':'TEST-'+id,channelName:'Test'},hasReceived:true}}
  }
 };
 window.browser={permissions:{contains:async()=>true},scripting:{getRegisteredContentScripts:async({ids})=>ids.map(id=>({id}))},
  runtime:{getManifest:()=>({}),sendMessage:async msg=>{
  transfers.push(msg);
  if(msg.type==='dewu-target')return {origin:'https://cargo.example',space:'a'.repeat(24)};
  return {ok:true}
 }}}
}

function illustration(index){
 const shapes=[
  '<path d="M75 143h90l-33-10V75h-24v58z"/><path d="M50 82a70 55 0 0 1 140 0z"/>',
  '<path d="M55 108V85a65 60 0 0 1 130 0v23" stroke="currentColor" stroke-width="15" fill="none"/><rect x="36" y="78" width="47" height="70" rx="22"/><rect x="157" y="78" width="47" height="70" rx="22"/>',
  '<rect x="84" y="40" width="72" height="122" rx="17"/><rect x="88" y="17" width="64" height="20" rx="7"/>',
  '<rect x="60" y="27" width="120" height="132" rx="40"/><rect x="77" y="84" width="86" height="60" rx="16" fill="white" opacity=".3"/>'
 ];
 const color=['#c15e2b','#70835b','#3961a8','#ba8852'][index];
 return '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640" viewBox="0 -70 240 320"><rect y="-70" width="240" height="320" fill="#f3eee6"/><g color="'+color+'" fill="currentColor">'+shapes[index]+'</g></svg>'
}

// Switch and go to the last order in the same event. Waiting before scrolling
// would hide a stale height left behind by the previous layout.
async function switchAndScroll(page,view){
 const result=await page.evaluate(async view=>{
  const grid=document.querySelector('#dewu-order-list'),root=document.scrollingElement;
  const frames=async()=>{for(let i=0;i<4;i++)await new Promise(requestAnimationFrame)};
  document.querySelector('[data-view="'+view+'"]').click();
  const height=root.scrollHeight;
  scrollTo(0,height);
  await frames();
  const last=grid.lastElementChild;
  const result={view:grid.dataset.layout,height,after:root.scrollHeight,scrollY,
   index:last.getAttribute('aria-posinset'),visible:last.getBoundingClientRect().top<innerHeight&&last.getBoundingClientRect().bottom>0};
  scrollTo(0,0);
  await frames();
  result.first=grid.firstElementChild.getAttribute('aria-posinset');
  return result
 },view);
 console.log('Dewu fast scroll',result);
 assert.equal(result.view,view);
 assert.equal(result.index,'300');
 assert.equal(result.visible,true);
 assert.equal(result.first,'1')
}

async function check(browserType,name,folder){
 const browser=await browserType.launch(browserType===chromium?{channel:'chromium'}:{});
 try{
  const page=await browser.newPage({locale:'ru-RU',timezoneId:'Europe/Minsk',reducedMotion:'reduce'});
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url()),file=url.pathname.slice(1);
   if(url.origin==='https://cdn.poizon.com'&&/^demo\/[0-3]\.svg$/.test(file))
    return route.fulfill({contentType:'image/svg+xml',body:illustration(+file[5])});
   if(url.origin!==host||!/^[a-zA-Z0-9.-]+\.(js|html|jpg|svg|css|woff2)$/.test(file)){
    errors.push(url.href);
    return route.abort()
   }
   if(file==='dewu-core.js')return route.fulfill({contentType:'application/javascript',body:'('+fixture.toString()+')()'});
   return route.fulfill({path:path.join(folder,file)})
  });
  const click=selector=>page.locator(selector).first().click();
  let sample;
  for(const [width,columns,title] of [[1280,4,20],[390,2,18]]){
   await page.setViewportSize({width,height:844});
   await page.goto(host+'/dewu.html');
   await page.locator('.dw-media img').first().waitFor();
   const metrics=await page.evaluate(async()=>{
    await document.fonts.ready;
    const one=s=>document.querySelector(s);
    await one('.dw-media img').decode();
    const media=one('.dw-media').getBoundingClientRect();
    return {
     columns:getComputedStyle(one('#dewu-order-list')).gridTemplateColumns.split(' ').length,
     title:parseInt(getComputedStyle(one('.dw-content h3')).fontSize),
     font:document.fonts.check('16px "Cargo XXL UI"'),ratio:media.width/media.height,
     count:document.querySelectorAll('.dewu-order').length,
     overflow:document.documentElement.scrollWidth-innerWidth
    }
   });
   assert.equal(metrics.columns,columns);
   assert.equal(metrics.title,title);
   assert.ok(metrics.font&&Math.abs(metrics.ratio-.75)<.01&&metrics.count<60&&metrics.overflow<=1,JSON.stringify(metrics));
   assert.equal(await page.locator('.dewu-order').first().getAttribute('aria-setsize'),'300');
   await page.screenshot({path:path.join(output,name+'-'+width+'.png')});
   await click('.dw-open');
   await click('.dw-dialog[open] .dw-picture');
   await page.locator('.dw-dialog.zooming').waitFor();
   await page.evaluate(()=>history.back());
   await page.locator('.dw-dialog[open]:not(.zooming)').waitFor();
   await page.evaluate(()=>history.back());
   await page.locator('dialog[open]').waitFor({state:'detached'});
   for(const view of ['rows','grid','rows','grid'])await switchAndScroll(page,view);
   await click('[data-filter="closed"]');
   assert.equal(await page.locator('.dw-pick').count(),0);
   await click('[data-filter="paid"]');
   assert.deepEqual(await page.evaluate(()=>requests),[]);
   const search=page.locator('#dewu-search');
   await search.fill('DEMO-1000');
   await click('#dewu-select-all');
   await search.fill('DEMO-1001');
   await click('.dw-pick');
   await search.fill('');
   await page.waitForFunction(()=>requests.length===4);
   assert.deepEqual(await page.evaluate(()=>transfers),[]);
   await click('#dewu-preview');
   await page.locator('#dewu-transfer:enabled').waitFor();
   assert.equal(await page.locator('.dw-review-row').count(),2);
   assert.equal(await page.evaluate(()=>transfers.length),1);
   const download=page.waitForEvent('download');
   await click('#dewu-download');
   const file=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
   assert.deepEqual(file.orders.map(o=>o.orderId),['DEMO-1000','DEMO-1001']);
   assert.equal(file.orders[0].shipments[0].tracking,'TEST-SUB-2000');
   assert.equal(file.orders[1].shipments[0].tracking,null);
   assert.equal(file.orders[1].shipments[0].trackingConflict,true);
   assert.equal(file.orders[0].items[0].photo,'https://cdn.poizon.com/demo/0.svg');
   assert.equal(file.orders[0].createdChina,'2026-02-02 06:15:00');
   assert.ok(!JSON.stringify(file).includes('EXCLUDED_FIELD'));
   await click('#dewu-transfer');
   await page.locator('#dewu-review-note[data-state="ok"]').waitFor();
   const sent=await page.evaluate(()=>transfers.at(-1));
   assert.equal(sent.origin,server);
   assert.deepEqual(sent.file,file);
   if(sample)assert.deepEqual(sample,file);
   sample=file;
   await page.keyboard.press('Escape');
   await page.locator('#dewu-review').waitFor({state:'hidden'});
   await page.waitForFunction(()=>document.activeElement?.id==='dewu-preview');
   assert.deepEqual(errors,[]);
   console.log('PASS Dewu ZIP',name,width,metrics)
  }
  return sample
 }finally{await browser.close()}
}

(async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cargo-archives-'));
 fs.mkdirSync(output,{recursive:true});
 try{
  const samples=[];
  for(const [name,engine] of [['Chromium',chromium],['Firefox',firefox]]){
   const folder=path.join(temp,name);
   execFileSync('python3',['-m','zipfile','-e',path.join(root,'build/extensions','CargoXXL-'+name+'.zip'),folder]);
   const manifest=JSON.parse(fs.readFileSync(path.join(folder,'manifest.json')));
   assert.equal(manifest.version,require('../firefox/manifest.json').version);
   for(const asset of fs.readdirSync(path.join(root,'firefox')).filter(n=>/^(dewu[.-]|popup\.|menu\.|theme\.|AdwaitaSans-UI\.)/.test(n))){
    const actual=fs.readFileSync(path.join(folder,asset));
    assert.ok(actual.equals(fs.readFileSync(path.join(root,'firefox',asset))),name+' '+asset)
   }
   samples.push(await check(engine,name,folder))
  }
  assert.deepEqual(samples[0],samples[1]);
  await verifyTransfer(samples[0])
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
})().catch(err=>{console.error(err);process.exitCode=1});
