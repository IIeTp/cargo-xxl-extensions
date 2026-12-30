// Isolated Firefox and Chromium harness. Only the local synthetic fixture and packaged scripts are executed.
const fs=require('node:fs'),{firefox,chromium}=require('playwright');
const read=f=>fs.readFileSync(f,'utf8');
const path=require('node:path');
const extension=path.resolve(__dirname,'../firefox');
const runs=9;
const cpuDir=process.env.CARGO_CPU_DIR;
const engine=process.env.CARGO_BROWSER||(cpuDir?'chromium':'firefox');
if(!['firefox','chromium'].includes(engine)||cpuDir&&engine!=='chromium')throw Error('Use firefox or chromium. CPU tracing requires Chromium.');
const defaultScroll=process.env.CARGO_SCROLL==='1';
const mixed=process.env.CARGO_MIXED==='1';
// In-page instrumentation is limited to this fixture. The installed extension
// still uses a closed shadow root, trusted clicks and extension messaging.
function page(root,n,split=false,{diagnostic=false,scroll=defaultScroll,photos=false}={}){
 const code=name=>{
  const text=read(path.join(root,name));
  return diagnostic?probeFunctions(text,name):text
 };
 const readers=fs.existsSync(path.join(root,'readers.json'))?JSON.parse(code('readers.json')):JSON.parse(code('manifest.json')).content_scripts;
 const files=readers.find(c=>c.js.includes('panel.js')).js;
 // Keep the first line of each wrapper on the first source line. Every
 // substitution below is line-preserving, even on an earlier release.
 const parts=[['orders-page.js',"(function(location,window){"+code('orders-page.js')+"})(shopUrl,source);"]];
 for(const file of files){
  let body=code(file)
   .replace("attachShadow({mode:'closed'})","attachShadow({mode:'open'})")
   .replace("img?.currentSrc||img?.getAttribute('src')","img?.dataset.source")
   .replace('open();return Promise.resolve(true)','return open()')
   .replace('open();reply?.(true)','return open()');
  // The layout test supplies its own offline images, including a delayed
  // response. Only suppress thumbnail requests for the timing fixture.
  if(!photos)body=body.replace(/pic\.src=(?:market\?path:)?'https:\/\/img\.pddpic\.com\/'\+path[^;\n]*;?/g,'productPhoto(pic,path);');
  if(file==='extract.js'&&split&&!scroll)
   body=body.replace('function paidAmount(','window.profilePrice=paidAmount;function paidAmount(')
    .replace('function readPage(doc,previous){','window.profileIndex=readPage;function readPage(doc,previous){');
  if(file==='panel.js'){
   if(scroll){
    const fast=body.replace('sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))','sleep=()=>Promise.resolve()');
    if(fast===body)throw Error('Search delay hook not found');
    body=fast
   }
   body="(function(location,browser){"+body+"\nwindow.reader=CargoPdd})(shopUrl,stub)"
  }
  parts.push([file,body])
 }
 const font=fs.readFileSync(path.join(root,'AdwaitaSans-UI.woff2')).toString('base64');
 const scripts=split?parts.map(([file,code])=>code+'\n//# sourceURL=firefox/'+file):
  parts.map(([,code])=>code).join('\n');
 const repeat=n<=200?64:8;
 const indexed=split&&!scroll&&parts.some(([file,code])=>file==='extract.js'&&code.includes('window.profileIndex=readPage;'));
 const repetitions=indexed?{sendList:repeat,recheck:repeat}:{};
 return {size:n,font,scroll,mixed,scripts,repetitions}
}
function probeFunctions(text,file){
 const names=new Set(['scan','readPage','parseCard','cardFields','cardLayout','image','paidAmount','usable','cents','fromList','issues',
  'choose','orderRow','thumbnail','orderList','remember','project','initial']);
 if(!['extract.js','orders-page.js','panel.js'].includes(file))return text;
 return text.split('\n').map((source,i)=>{
  const name=/^ function (\w+)\(/.exec(source)?.[1];
  if(!names.has(name))return source;
  const location=JSON.stringify({name,file:'firefox/'+file,line:i+1});
  return ';'+name+'=globalThis.cargoCalls.wrap('+name+','+location+');'+source
 }).join('\n')
}
// Install only in a fresh diagnostic document. Attribute a DOM operation
// to the innermost measured function, without retaining its arguments.
function installCounters(){
 let active,action;
 const calls=new Map(),results={};
 function count(name){
  if(!active)return;
  const ops=active.row.operations;
  ops[name]=(ops[name]||0)+1
 }
 for(const [proto,names] of [
  [Element.prototype,['closest','querySelector','querySelectorAll','checkVisibility']],
  [Document.prototype,['querySelectorAll','createTreeWalker']],
  [TreeWalker.prototype,['nextNode']]
 ]){
  for(const name of names){
   const original=proto[name];
   if(original)proto[name]=function(...args){count(name);return original.apply(this,args)}
  }
 }
 for(const [proto,name] of [[Node.prototype,'textContent'],[HTMLElement.prototype,'innerText']]){
  const desc=Object.getOwnPropertyDescriptor(proto,name);
  Object.defineProperty(proto,name,{...desc,get(){count(name);return desc.get.call(this)}})
 }
 window.cargoCalls={results,start(name){action=name;calls.clear()},end(){
  results[action]=[...calls.values()].sort((a,b)=>b.selfMs-a.selfMs);
  action=null
 },wrap(fn,location){
  return function(...args){
   if(!action)return fn.apply(this,args);
   const parent=active,caller=parent?.row.name||action;
   const key=location.file+':'+location.line+'<'+caller;
   if(!calls.has(key))calls.set(key,{...location,caller,calls:0,ms:0,selfMs:0,operations:{}});
   const row=calls.get(key),frame=active={row,children:0};
   const start=performance.now();
   try{return fn.apply(this,args)}
   finally{
    const ms=performance.now()-start;
    row.calls++;
    row.ms+=ms;row.selfMs+=Math.max(0,ms-frame.children);
    if(parent)parent.children+=ms;
    active=parent
   }
  }
 }}
}
function fixture({size,font,scroll,mixed,repetitions={}}){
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
 // CPU capture runs in a separate pass. Keep setup, warm-up, assertions
 // and the profiling commands themselves outside the wall-clock samples.
 window.measure=async(name,trace,act)=>{
  if(trace==='calls')cargoCalls.start(name);
  else if(trace)console.profile(name);
  const runs=repetitions[name]||1,start=performance.now();
  try{
   await act(runs);
   if(!window.root.querySelector('section').offsetHeight)throw Error('No panel');
   return +((performance.now()-start)/runs).toFixed(runs>1?4:2)
  }finally{
   if(trace==='calls')cargoCalls.end();
   else if(trace)console.profileEnd(name)
  }
 };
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
async function measureSearch(trace){
 await runPanel({type:'open'});
 const panel=[...document.documentElement.children].find(e=>e.shadowRoot).shadowRoot;
 window.root=panel;
 const result={};
 let batches=0;
 document.addEventListener('cargo-xxl-list',()=>batches++);
 for(const name of ['grow','idle']){
  const find=[...panel.querySelectorAll('button')].find(e=>e.textContent==='Найти заказы');
  if(!find||find.disabled)throw Error('Search button unavailable');
  batches=0;
  result[name]=await measure(name,trace,()=>find.onclick({isTrusted:true}));
  result[name+'Batches']=batches;
  if(panel.querySelector('.summary strong')?.textContent!=='Выбрано 0 из '+orderCount)
   throw Error('Incomplete results for '+orderCount)
 }
 return result
}
async function prepareControls(){
  window.root=[...document.documentElement.children].find(e=>e.shadowRoot).shadowRoot;
  const cards=[...document.querySelectorAll('body > article')];
  window.press=async label=>{
   const btn=[...root.querySelectorAll('button')].find(e=>e.textContent===label||e.getAttribute('aria-label')===label);
   if(!btn||btn.disabled)throw Error('button '+label);
   await btn.onclick({isTrusted:true})
  };
  window.flush=()=>root.querySelector('section').offsetHeight;
  window.loop=async trace=>{
    const result={};
    result.open=await measure('open',trace,()=>runPanel({type:'open'}));
    result.refresh=await measure('refresh',trace,()=>press('Обновить'));
    const seen=new Map();
    let m;
    result.read=await measure('read',trace,()=>{m=reader.list(document,seen).filter(x=>x.ready).length});
    if(m!==window.orderCount)throw Error('read '+m+' of '+window.orderCount);
    result.rescan3=await measure('rescan3',trace,()=>{
     for(let i=0;i<3;i++)reader.scan(document,seen)
    });
    // Invalidate element references as a virtualized list would. Keep
    // replacement and layout cost outside the subsequent reading time.
    const index=Math.floor(cards.length/2),replacement=cards[index].cloneNode(true);
    cards[index].replaceWith(replacement);
    cards[index]=replacement;
    flush();
    result.readChanged=await measure('readChanged',trace,()=>{m=reader.list(document,seen).filter(x=>x.ready).length});
    if(m!==window.orderCount)throw Error('read after replacement '+m+' of '+window.orderCount);
    if(window.profilePrice){
     const prices=new Array(cards.length);
     result.prices=await measure('prices',trace,()=>{
      for(let i=0;i<cards.length;i++)prices[i]=profilePrice(cards[i])
     });
     if(prices.length!==orderCount||prices.some((amount,i)=>amount!==1200+i))throw Error('Incorrect paid amount')
    }
    if(window.profileIndex){
     let chunks=0,index;
     const count=()=>chunks++;
     document.addEventListener('cargo-xxl-list',count);
     result.sendList=await measure('sendList',trace,runs=>{
      for(let i=0;i<runs;i++)document.dispatchEvent(new Event('cargo-xxl-read-list'))
     });
     document.removeEventListener('cargo-xxl-list',count);
     if(!chunks)throw Error('Missing structured list');
     result.buildIndex=await measure('buildIndex',trace,()=>{index=profileIndex(document,null)});
     if(index.dates.size!==orderCount||index.index.size!==orderCount)throw Error('Incomplete structured list')
     result.recheck=await measure('recheck',trace,runs=>{
      for(let i=0;i<runs;i++)index=profileIndex(document)
     });
     if(index.dates.size!==orderCount||index.index.size!==orderCount)throw Error('Incomplete refresh')
    }
    result.all=await measure('all',trace,()=>press('Выбрать все'));
    const box=root.querySelector('.items input');
    result.toggle200=await measure('toggle200',trace,()=>{
     for(let i=0;i<200;i++){box.checked=!box.checked;box.onchange()}
    });
    if(!box.checked)throw Error('choose');
    const date=root.querySelector('input[aria-label="Дата с"]');
    result.filter4=await measure('filter4',trace,()=>{
     for(let i=0;i<4;i++){date.value=i%2?'':'2026-11-05';date.oninput();flush()}
    });
    if(root.querySelectorAll('.items input').length!==60)throw Error('pagination');
    // Both versions start the next sample with every order unselected.
    await press('Снять');
    if(root.querySelector('.items input').checked)throw Error('reset');
    await press('Свернуть');
    return result
  };
  flush();await document.fonts.ready
}
// Attribute native calls to their nearest script, but keep the native
// operation and its caller visible. Count each sampled stack exactly once.
function scriptURLs(profiles){
 const urls=new Map();
 for(const {nodes} of profiles)for(const {callFrame:f} of nodes)if(f.url)urls.set(f.scriptId,f.url);
 return urls
}
function summarize(profile,urls=scriptURLs([profile])){
 const nodes=new Map(),parents=new Map(),owners={},inclusive={},rows=new Map(),lines=new Map();
 for(const {id,callFrame,children=[]} of profile.nodes){
  // V8 can omit the URL for an inlined frame. Resolve IDs only within
  // this page's capture, never against a previous comparison build.
  if(!callFrame.url&&urls.has(callFrame.scriptId))callFrame.url=urls.get(callFrame.scriptId);
  nodes.set(id,callFrame);
  for(const child of children)parents.set(child,id)
 }
 const source=f=>f.url||(+f.scriptId?'harness':'');
 function describe(f){
  const place=source(f);
  return (f.functionName||'(anonymous)')+(place?' @ '+place+':'+(f.lineNumber+1):'')
 }
 const counts=new Map();
 for(const id of profile.samples)counts.set(id,(counts.get(id)||0)+1);
 for(const {id,positionTicks=[]} of profile.nodes){
  const n=counts.get(id);
  if(!n)continue;
  const frame=nodes.get(id);
  let parent=parents.get(id);
  while(parent&&!source(nodes.get(parent)))parent=parents.get(parent);
  const owner=source(frame)||(parent?source(nodes.get(parent)):'runtime');
  const caller=parent?describe(nodes.get(parent)):null;
  const name=describe(frame),key=JSON.stringify([owner,name,caller]);
  owners[owner]=(owners[owner]||0)+n;
  const stack=new Set([owner]);
  for(let p=parent;p;p=parents.get(p)){
   const file=source(nodes.get(p));
   if(file)stack.add(file)
  }
  for(const file of stack)inclusive[file]=(inclusive[file]||0)+n;
  let left=n;
  for(const {line,ticks} of positionTicks){
   if(!frame.url||line<1||!left)continue;
   const file=frame.url,id=file+':'+line,amount=Math.min(ticks,left);
   if(!lines.has(id))lines.set(id,{file,line,samples:0});
   lines.get(id).samples+=amount;
   left-=amount
  }
  if(!rows.has(key))rows.set(key,{owner,name,caller,samples:0});
  rows.get(key).samples+=n
 }
 const rank=map=>[...map.values()].sort((a,b)=>b.samples-a.samples);
 return {samples:profile.samples.length,owners,inclusive,self:rank(rows),lines:rank(lines)}
}
async function bench(b,dir,n,{scroll=defaultScroll}={}){
 const p=await b.newPage({viewport:{width:1366,height:900},locale:'ru-RU',timezoneId:'Europe/Minsk'});
 try{
  const errors=[];
  p.on('pageerror',err=>errors.push(err.message));
  await p.route('**/*',r=>{errors.push('Unexpected request in offline fixture');return r.abort()});
  const {scripts,...data}=page(dir,n,true,{scroll});
  async function setup(diagnostic=false){
   await p.evaluate(fixture,data);
   if(diagnostic)await p.evaluate(installCounters);
   const sources=diagnostic?page(dir,n,true,{scroll,diagnostic}).scripts:scripts;
   for(const content of sources)await p.addScriptTag({content})
  }
  if(!scroll){
   await setup();
   await p.evaluate(prepareControls)
  }
  async function run(trace){
   if(scroll){
    await p.goto('about:blank');
    await setup(trace==='calls')
   }
   const sample=await p.evaluate(scroll?measureSearch:t=>window.loop(t),trace);
   if(errors.length)throw Error(errors.join('\n'));
   return sample
  }
  const samples=[];for(let i=-2;i<runs;i++){
   const sample=await run(false);
   if(i>=0)samples.push(sample)
  }
  const med=Object.fromEntries(Object.keys(samples[0]).map(k=>[k,samples.map(s=>s[k]).sort((a,b)=>a-b)[runs>>1]]));
  const version=JSON.parse(read(path.join(dir,'manifest.json'))).version;
  const browser=b.browserType().name()+'-'+b.version();
  const result={version,browser,n,scroll,mixed,med,samples,source:dir,repetitions:data.repetitions};
  if(cpuDir){
   const cdp=await p.context().newCDPSession(p);
   await cdp.send('Profiler.enable');
   await cdp.send('Profiler.setSamplingInterval',{interval:250});
   const captures=new Map();
   cdp.on('Profiler.consoleProfileFinished',({title,profile})=>captures.set(title,profile));
   await run(true);
   await cdp.send('Profiler.disable');
   if(!scroll){
    await p.goto('about:blank');
    await setup(true);
    await p.evaluate(prepareControls)
   }
   await run('calls');
   const actions=await p.evaluate(()=>cargoCalls.results);
   fs.mkdirSync(cpuDir,{recursive:true});
   const folder=fs.mkdtempSync(path.join(cpuDir,n+(mixed?'-mixed':'')+(scroll?'-search':'')+'-'));
   const summary={};
   const urls=scriptURLs(captures.values());
   result.profiles={};
   for(const key of Object.keys(med).filter(k=>!k.endsWith('Batches'))){
    const profile=captures.get(key);
    if(!profile)throw Error('Missing CPU profile for '+key);
    const file=path.join(folder,key+'.cpuprofile');
    summary[key]={medianMs:med[key],repetitions:data.repetitions[key]||1,...summarize(profile,urls),calls:actions[key]};
    fs.writeFileSync(file,JSON.stringify(profile));
    result.profiles[key]=file
   }
   fs.writeFileSync(path.join(folder,'summary.json'),JSON.stringify(summary,null,2));
   fs.writeFileSync(path.join(folder,'run.json'),JSON.stringify(result,null,2))
  }
  return result
 }finally{await p.close()}
}
module.exports={page,fixture,bench,summarize};
if(require.main===module)(async()=>{
 const b=await (engine==='chromium'?chromium.launch({channel:'chromium'}):firefox.launch());
 const dirs=process.argv.slice(2);
 try{
  for(const root of dirs.length?dirs:[extension]){
   for(const size of [180,2000])console.log(JSON.stringify(await bench(b,root,size)))
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
