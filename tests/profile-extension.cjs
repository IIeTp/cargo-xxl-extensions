// Isolated Firefox and Chromium harness. Only the local synthetic fixture and packaged scripts are executed.
const fs=require('node:fs'),{firefox,chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
const path=require('node:path');
const extension=path.resolve(__dirname,'../firefox');
const runs=9;
const cpuDir=process.env.CARGO_CPU_DIR;
const engine=process.env.CARGO_BROWSER||(cpuDir?'chromium':'firefox');
if(!['firefox','chromium'].includes(engine)||cpuDir&&engine!=='chromium')throw Error('Use firefox or chromium. CPU tracing requires Chromium.');
const scroll=process.env.CARGO_SCROLL==='1';
const mixed=process.env.CARGO_MIXED==='1';
// In-page instrumentation is limited to this fixture. The installed extension
// still uses a closed shadow root, trusted clicks and extension messaging.
function page(root,n){
 const code=name=>read(root+'/'+name);
 const scripts=JSON.parse(code('manifest.json')).content_scripts.find(c=>c.js.includes('panel.js')).js.map(code).join('\n');
 const body=scripts.replace("attachShadow({mode:'closed'})","attachShadow({mode:'open'})")
 .replace("img?.currentSrc||img?.getAttribute('src')","img?.dataset.source")
 .replace(/pic\.src='https:\/\/img\.pddpic\.com\/'\+path[^;]*;/g,'productPhoto(pic,path);')
 .replace('open();return Promise.resolve(true)','return open()')
 .replace('open();reply?.(true)','return open()');
 // The search test measures list processing, excluding deliberate network waits.
 const panel=scroll?body.replace('sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))','sleep=()=>Promise.resolve()'):body;
 if(scroll&&panel===body)throw Error('Search delay hook not found');
 const font=fs.readFileSync(path.join(root,'AdwaitaSans-UI.woff2')).toString('base64');
 return {
  size:n,font,scroll,mixed,
  scripts:"(function(location,window){"+code('orders-page.js')+"})(shopUrl,source);\n"+
          "(function(location,browser){"+panel+"\nwindow.reader=CargoPdd})(shopUrl,stub)"
 }
}
function fixture({size,font,scroll,mixed}){
 const records=[],queued=[];
 window.source={rawData:{ordersStore:{orders:records}}};
 window.shopUrl=new URL('https://mobile.yangkeduo.com/orders.html');
 window.productPhoto=()=>{};
 const bytes=Uint8Array.from(atob(font),c=>c.charCodeAt(0)).buffer;
 window.stub={runtime:{
  onMessage:{addListener:fn=>window.runPanel=fn},
  sendMessage:async m=>m.type==='uiFont'?bytes:null
 }};
 for(let i=0;i<size;i++){
  const orderSn='261105-'+String(10000000000+i),displayAmount=1200+i;
  const goodsName='台灯 Настольная лампа '+i,trackingNumber=i%3?'ZTO'+(20000000+i):'';
  const date='2026-11-'+(i%2?'01':'05'),orderTime=Date.parse(date+'T17:20:00+08:00')/1000;
  const thumbUrl='https://img.pddpic.com/goods/item-'+i+'.jpg';
  const card=document.createElement('article');
  const amount=(displayAmount/100).toFixed(2);
  const simple='<span>实付 ￥'+amount+'</span>';
  const total=mixed?[
   simple,
   '<div>实付</div><div>￥'+amount+'</div>',
   '<div><s>￥419.2</s><span>实付：</span><span>￥<b>'+amount.slice(0,-3)+'</b>'+amount.slice(-3)+'</span></div><div>查看物流</div>',
   '<div><span style="display:none">原价 77</span><strong>实付 ￥'+amount+'</strong></div><footer><button>收货</button></footer>'
  ][i%4]:simple;
  card.innerHTML='<header>Shop <time>'+date+'</time></header>'+
   '<div><div data-test="商品图片"><img alt=""></div>'+
   '<div><p><strong data-test="商品名称">'+goodsName+'</strong></p><small>×1，Orange</small><small>№ '+orderSn+'</small></div>'+
   '<b>'+(displayAmount/100).toFixed(2)+' ¥</b></div>'+
   '<span data-test="订单状态" hidden>'+(trackingNumber?'运输中':'待发货')+'</span>'+
   total;
  card.querySelector('img').dataset.source=thumbUrl;
  const order={orderSn,trackingNumber,shippingName:'ZTO',orderTime,displayAmount,
   combinedOrderStatus:trackingNumber?3:2,orderGoods:[{goodsName,goodsNumber:1,spec:'Orange',thumbUrl}]};
  if(scroll&&i>=size-80)queued.push({order,card});
  else{document.body.append(card);records.push(order)}
 }
 window.orderCount=size;
 if(scroll){
  window.scrollBy=()=>{};
  window.scrollTo=(_,height)=>{
   if(!height)return;
   for(const {card,order} of queued.splice(0,20)){
    records.push(order);
    document.body.append(card)
   }
  }
 }
}
async function measureSearch(){
 await runPanel({type:'open'});
 const panel=[...document.documentElement.children].find(e=>e.shadowRoot).shadowRoot;
 const result={};
 let batches=0;
 document.addEventListener('cargo-xxl-list',()=>batches++);
 for(const name of ['grow','idle']){
  const find=[...panel.querySelectorAll('button')].find(e=>e.textContent==='Найти заказы');
  if(!find||find.disabled)throw Error('Search button unavailable');
  batches=0;
  const start=performance.now();
  await find.onclick({isTrusted:true});
  if(!panel.querySelector('section').offsetHeight)throw Error('No panel');
  result[name]=+(performance.now()-start).toFixed(2);
  result[name+'Batches']=batches;
  if(panel.querySelector('.summary strong')?.textContent!=='Выбрано 0 из '+orderCount)
   throw Error('Incomplete results for '+orderCount)
 }
 return result
}
async function prepareControls(){
  window.root=[...document.documentElement.children].find(e=>e.shadowRoot).shadowRoot;
  window.press=async label=>{
   const btn=[...root.querySelectorAll('button')].find(e=>e.textContent===label||e.getAttribute('aria-label')===label);
   if(!btn||btn.disabled)throw Error('button '+label);
   await btn.onclick({isTrusted:true})
  };
  window.flush=()=>root.querySelector('section').offsetHeight;
  window.loop=async()=>{
    const result={};let t=performance.now();
    const part=key=>{flush();const end=performance.now();result[key]=+(end-t).toFixed(2);t=end};
    await runPanel({type:'open'});part('open');
    await press('Обновить');part('refresh');
    const seen=new Map();
    const m=reader.list(document,seen).filter(x=>x.ready).length;
    if(m!==window.orderCount)throw Error('read '+m+' of '+window.orderCount);
    part('read');
    for(let i=0;i<3;i++)reader.scan(document,seen);
    part('rescan3');
    await press('Выбрать все');part('all');
    const box=root.querySelector('.items input');
    for(let i=0;i<200;i++){box.checked=!box.checked;box.onchange()}
    part('toggle200');
    if(!box.checked)throw Error('choose');
    const date=root.querySelector('input[aria-label="Дата с"]');
    for(let i=0;i<4;i++){date.value=i%2?'':'2026-11-05';date.oninput();flush()}
    part('filter4');
    if(root.querySelectorAll('.items input').length!==60)throw Error('pagination');
    // Both versions start the next sample with every order unselected.
    await press('Снять');
    if(root.querySelector('.items input').checked)throw Error('reset');
    await press('Свернуть');
    return result
  };
  flush();await document.fonts.ready
}
async function bench(b,dir,n){
 const p=await b.newPage({viewport:{width:1366,height:900},locale:'ru-RU',timezoneId:'Europe/Minsk'});
 await p.route('**/*',r=>r.abort());
 const {scripts,...data}=page(dir,n);
 async function setup(){
  await p.evaluate(fixture,data);
  await p.addScriptTag({content:scripts})
 }
 if(!scroll){
  await setup();
  await p.evaluate(prepareControls)
 }
 let cdp;
 if(cpuDir){
  cdp=await p.context().newCDPSession(p);
  await cdp.send('Profiler.enable');await cdp.send('Profiler.start')
 }
 const samples=[];for(let i=-2;i<runs;i++){
  if(scroll){
   await p.goto('about:blank');
   await setup()
  }
  const sample=await p.evaluate(scroll?measureSearch:()=>window.loop());
  if(i>=0)samples.push(sample)
 }
 const med=Object.fromEntries(Object.keys(samples[0]).map(k=>[k,samples.map(s=>s[k]).sort((a,b)=>a-b)[runs>>1]]));
 const version=JSON.parse(read(path.join(dir,'manifest.json'))).version;
 const browser=b.browserType().name()+'-'+b.version();
 console.log(JSON.stringify({version,browser,n,scroll,mixed,med,samples}));
 if(cdp){
  const {profile}=await cdp.send('Profiler.stop');
  fs.mkdirSync(cpuDir,{recursive:true});
  fs.writeFileSync(path.join(cpuDir,version+'-'+n+(mixed?'-mixed':'')+(scroll?'-search':'')+'.cpuprofile'),JSON.stringify(profile))
 }
 await p.close()
}
module.exports={page,fixture};
if(require.main===module)(async()=>{
 const b=await (engine==='chromium'?chromium.launch({channel:'chromium'}):firefox.launch());
 const dirs=process.argv.slice(2);
 try{
  for(const root of dirs.length?dirs:[extension]){
   for(const size of [180,2000])await bench(b,root,size)
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
