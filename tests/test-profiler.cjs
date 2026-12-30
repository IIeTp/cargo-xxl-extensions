// Exercise the actual browser harness. The fixture must not measure failed photo
// requests, and a sample must belong to exactly one action and one source.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {chromium}=require('playwright');
const output=fs.mkdtempSync(path.join(os.tmpdir(),'cargo-profile-'));
process.env.CARGO_CPU_DIR=output;
const {page,fixture,bench,summarize}=require('./profile-extension.cjs');
const dir=path.resolve(__dirname,'../firefox');

(async()=>{
 const browser=await chromium.launch({channel:'chromium'});
 try{
  const p=await browser.newPage(),requests=[];
  await p.route('**/*',r=>{requests.push(r.request().url());return r.abort()});
  const {scripts,...data}=page(dir,180);
  assert.deepEqual(data.repetitions,{},'no batch metadata without the list probe');
  const legacy=path.join(output,'legacy');
  fs.cpSync(dir,legacy,{recursive:true});
  const extract=path.join(legacy,'extract.js');
  fs.writeFileSync(extract,fs.readFileSync(extract,'utf8').replaceAll('readPage','legacyReadPage'));
  assert.deepEqual(page(legacy,180,true).repetitions,{},'unavailable phases in older builds');
  await p.evaluate(fixture,data);
  await p.addScriptTag({content:scripts});
  await p.evaluate(()=>runPanel({type:'open'}));
  await p.locator('.items label').first().waitFor();
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(requests.length,0,'unexpected thumbnail requests in isolated panel');
  const replacement=await p.evaluate(async()=>{
   const cards=document.querySelectorAll('body > article');
   const query=Element.prototype.querySelector;
   const visited=new Set();
   Element.prototype.querySelector=function(selector){
    if(selector==='[data-test="订单状态"]')visited.add(this.closest('article'));
    return query.call(this,selector)
   };
   try{
    const count=()=>reader.list(document).filter(r=>r.ready).length;
    count();
    visited.clear();
    const copy=cards[0].cloneNode(true);
    cards[0].replaceWith(copy);
    await Promise.resolve();
    const ready=count(),first=visited.size===1&&visited.has(copy);
    visited.clear();
    cards[1].before(cards[2]);
    const reordered=count();
    return {ready,first,reordered,moved:visited.size===1&&visited.has(cards[2])}
   }finally{Element.prototype.querySelector=query}
  });
  assert.deepEqual(replacement,{ready:180,first:true,reordered:180,moved:true});
  await p.close();

  // Chromium omits the URL of some inlined JS frames. Its native caller
  // must still resolve to the correct extension file via the script ID.
  const small=summarize({nodes:[
   {id:1,children:[2],callFrame:{scriptId:'3',url:'firefox/extract.js',functionName:'parseCard',lineNumber:156}},
   {id:2,children:[3],callFrame:{scriptId:'3',url:'',functionName:'usable',lineNumber:22}},
   {id:3,callFrame:{scriptId:'0',url:'',functionName:'closest',lineNumber:-1}}
  ],samples:[3,3,2]});
  assert.deepEqual(small.owners,{'firefox/extract.js':3});
  assert.equal(small.self[0].caller,'usable @ firefox/extract.js:23');
  const stacked=summarize({nodes:[
   {id:1,children:[2],callFrame:{scriptId:'2',url:'firefox/panel.js',functionName:'choose',lineNumber:42}},
   {id:2,children:[3],callFrame:{scriptId:'3',url:'firefox/extract.js',functionName:'scan',lineNumber:120}},
   {id:3,callFrame:{scriptId:'3',url:'',functionName:'parseCard',lineNumber:156},
    positionTicks:[{line:161,ticks:1},{line:161,ticks:1},{line:162,ticks:5}]}
  ],samples:[3,3,3]});
  assert.deepEqual(stacked.owners,{'firefox/extract.js':3});
  assert.deepEqual(stacked.inclusive,{'firefox/extract.js':3,'firefox/panel.js':3});
  assert.deepEqual(stacked.lines,[{file:'firefox/extract.js',line:161,samples:2},{file:'firefox/extract.js',line:162,samples:1}]);

  const {profiles,med,repetitions}=await bench(browser,dir,180);
  console.log('180 orders, median ms',JSON.stringify(med));
  // Generous cold/shared-runner ceilings. Operation-count checks below catch smaller changes.
  const budget={open:65,refresh:65,read:18,rescan3:60,readChanged:18,prices:6,sendList:0.6,
   buildIndex:7,recheck:0.6,all:20,toggle200:14,filter4:95};
  for(const [phase,limit] of Object.entries(budget)){
   assert.ok(Number.isFinite(med[phase])&&med[phase]<=limit,phase+' median '+med[phase]+' exceeds '+limit+' ms')
  }
  assert.ok(med.readChanged>0,'measure a scan after a card replacement');
  assert.ok(med.prices>0,'measure payment extraction separately from list transport and matching');
  assert.ok(med.sendList>=0&&med.buildIndex>=0&&med.recheck>=0,'separate serialization, indexing and revalidation');
  for(const name of ['sendList','recheck']){
   assert.ok(repetitions?.[name]>1,'short '+name+' needs a batch');
   assert.ok(med[name]>0,'mean time per invocation must be measurable')
  }
  assert.deepEqual(Object.keys(profiles).sort(),Object.keys(med).sort());
  for(const [phase,file] of Object.entries(profiles)){
   const raw=JSON.parse(fs.readFileSync(file,'utf8'));
   const summary=JSON.parse(fs.readFileSync(path.join(path.dirname(file),'summary.json'),'utf8'))[phase];
   assert.ok(raw.samples.length);
   assert.equal(summary.self.reduce((sum,row)=>sum+row.samples,0),raw.samples.length);
   assert.equal(Object.values(summary.owners).reduce((a,b)=>a+b,0),raw.samples.length);
   assert.ok(Array.isArray(summary.calls));
   assert.equal(summary.repetitions,repetitions[phase]||1);
   if(phase==='recheck'){
    const read=summary.calls.find(row=>row.name==='readPage');
    assert.equal(read.calls,repetitions[phase])
   }
   for(const row of summary.calls){
    assert.ok(row.calls>0&&row.ms>=row.selfMs&&row.selfMs>=0);
    const text=fs.readFileSync(path.join(dir,path.basename(row.file)),'utf8').split('\n');
    assert.ok(text[row.line-1]?.includes('function '+row.name+'('),row.name)
   }
   if(phase==='prices'){
    const paid=summary.calls.find(row=>row.name==='paidAmount');
    assert.equal(paid.caller,'prices');
    assert.equal(paid.calls,180)
   }
   if(phase==='readChanged'){
    const titleLookup=summary.calls.find(row=>row.name==='cardLayout');
    assert.ok(titleLookup.operations.querySelectorAll>0);
    assert.equal(summary.calls.find(row=>row.name==='parseCard').calls,180);
    const changed=summary.calls.find(row=>row.name==='cardFields');
    assert.ok(changed.operations.querySelector>0);
    assert.equal(changed.calls,1,'only the replacement needs new field references')
    const checked=summary.calls.find(row=>row.name==='usable').operations;
    assert.ok(checked.checkVisibility>=180&&checked.closest<=4,'only the replacement needs ancestor checks')
   }
   if(phase==='rescan3'){
    const parse=summary.calls.find(row=>row.name==='parseCard');
    assert.equal(parse.caller,'scan');
    assert.equal(parse.file,'firefox/extract.js');
    assert.equal(parse.calls,540);
    assert.ok(!summary.calls.some(row=>row.operations.querySelector||row.operations.querySelectorAll),'repeated lookup of unchanged card structure');
    assert.ok(parse.operations.textContent>=540*3,'still read live status, title and quantity');
    assert.equal(summary.calls.find(row=>row.name==='paidAmount'&&row.caller==='parseCard').calls,540);
    assert.ok(summary.calls.some(row=>row.operations.checkVisibility>=540));
    assert.ok(!summary.calls.some(row=>row.operations.closest||row.operations.createTreeWalker),
     'stable card elements should not need ancestor searches or another tree walk');
    const scan=raw.nodes.find(n=>n.callFrame.functionName==='scan')?.callFrame;
    assert.equal(scan?.url,'firefox/extract.js');
    const source=fs.readFileSync(path.join(dir,'extract.js'),'utf8').split('\n');
    assert.match(source[scan.lineNumber],/function scan\(/);
    assert.ok(summary.self.some(row=>row.owner==='firefox/extract.js'&&row.caller));
    for(const n of raw.nodes)if(n.callFrame.scriptId===scan.scriptId)assert.equal(n.callFrame.url,scan.url);
   }
  }
  console.log('PASS offline panel, action-specific CPU attribution and source locations');
  const search=await bench(browser,dir,180,{scroll:true});
  assert.ok(search.scroll&&search.med.grow>0&&search.med.idle>0);
  const actions=JSON.parse(fs.readFileSync(path.join(path.dirname(search.profiles.grow),'summary.json'),'utf8'));
  const calls=(mode,name)=>actions[mode].calls.filter(r=>r.name===name).reduce((sum,r)=>sum+r.calls,0);
  assert.equal(calls('grow','scan'),5);
  assert.equal(calls('idle','scan'),1);
  assert.equal(calls('grow','parseCard'),180);
  assert.equal(calls('grow','fromList'),180,'recheck uniqueness without recreating unchanged orders');
  assert.equal(calls('idle','fromList'),180,'start a new search with a fresh check');
  assert.equal(calls('grow','cardFields'),80,'only new cards need new selector lookups');
  console.log('PASS growing list, idle scans and cross-search validation');
 }finally{
  await browser.close();
  fs.rmSync(output,{recursive:true,force:true})
 }
})().catch(err=>{console.error(err);process.exitCode=1});
