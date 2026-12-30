'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {parseHTML}=require('linkedom'),{webcrypto:crypto}=require('node:crypto');
const path=require('node:path');
const read=f=>fs.readFileSync(path.resolve(__dirname,'../firefox',f),'utf8');
// Same reviewed selection as the archive test. The browser owns the source tab.
module.exports=async function verifyTransfer(file){
 const id='a'.repeat(24);
 const url='moz-extension://example/dewu.html',server='https://cargo.example:8443';
 const source={url,tab:{id:9},frameId:0};
 const job={type:'dewu-transfer',tabId:9,origin:server,space:id,file};
 let listener,active=server,space=id,version=27,requests=0;
 const storage={},targets=[];
 const tab={id:3,url:server+'/#orders'};
 const ext={
  runtime:{getURL:n=>'moz-extension://example/'+n,onMessage:{addListener:fn=>listener=fn}},
  storage:{local:{get:async()=>({server:active})},
  session:{get:async k=>k===null?storage:{[k]:storage[k]},set:async o=>Object.assign(storage,structuredClone(o)),remove:async k=>{for(const key of [].concat(k))delete storage[key]}}},
  permissions:{contains:async()=>true},scripting:{getRegisteredContentScripts:async()=>[],registerContentScripts:async()=>{}},
  tabs:{onRemoved:{addListener(){}},get:async k=>({id:k,url}),query:async()=>[tab],create:async opts=>{const dest={id:55+targets.length,...opts};targets.push(dest);return dest},
   sendMessage:async(k,m)=>{if(m.type==='cargo-plan'){assert.equal(m.spaceOnly,true);return {space}}}}
 };
 const fetch=async (target,opts)=>{
  assert.equal(target,server+'/api/health');assert.equal(opts.credentials,'omit');assert.ok(!opts.body);requests++;
  return Response.json({service:'cargo-xxl',protocol:1,...(version>=27?{imports:['dewu']}:{})})
 };
 vm.runInNewContext(read('protocol.js')+'\n'+read('server.js')+'\n'+read('work.js')+'\n'+read('profile.js')+'\n'+read('background.js'),{browser:ext,URL,AbortSignal,AbortController,crypto,fetch});
 const call=(m,s=source)=>new Promise(resolve=>listener(m,s,resolve));
 for(const sender of [source,{url},{url,frameId:0}]){
  const t=await call({type:'dewu-target',tabId:9},sender);assert.equal(t.origin,server);assert.equal(t.space,id)
 }
 assert.equal(requests,3);
 assert.equal(await call(job,{...source,frameId:1}),undefined);
 assert.equal(await call({...job,file:{...job.file,demo:true}}),undefined);
 assert.equal(await call({...job,file:{...job.file,orders:[]}}),undefined);
 assert.equal(requests,3);
 active='https://other.example';assert.ok((await call(job)).changed);active=server;
 space='b'.repeat(24);assert.match((await call(job)).error,/пространство/);space=id;
 assert.equal(requests,3);version=26;
 const unsupported=await call({type:'dewu-target',tabId:9});
 assert.match(unsupported.error,/1\.0\.27/);assert.equal(targets.length,0);
 assert.match((await call(job)).error,/1\.0\.27/);
 assert.equal(targets.length,0);assert.equal(Object.keys(storage).length,0);
 version=27;
 assert.equal((await call(job,{url})).ok,true);
 const target=targets[0],location=new URL(target.url),dest={tab:target,frameId:0,url:target.url};
 const packet=location.hash.slice('#pdd-import-'.length),request={type:'receive',space,packet};
 assert.equal(location.origin,server);assert.equal(packet.length,36);
 assert.equal((await call({...request,space:'c'.repeat(24)},dest)).mismatch,true);
 assert.equal(await call(request,{...dest,tab:{id:999}}),undefined);
 const {document,Event}=parseHTML('<html><body><textarea id="pddInbox" data-ready="yes" data-space="'+space+'"></textarea></body></html>');
 const box=document.getElementById('pddInbox');
 let sends=0;box.addEventListener('input',()=>sends++);
 await vm.runInNewContext(read('protocol.js')+'\n'+read('deliver.js'),{document,Event,browser:{runtime:{sendMessage:m=>call(m,dest)}},location,setTimeout});
 assert.equal(sends,1);const handed=JSON.parse(box.value);
 assert.deepEqual(handed,job.file);assert.ok(!box.value.includes('EXCLUDED_FIELD'));
 box.dispatchEvent(new Event('cargo-xxl-saved'));await new Promise(r=>setImmediate(r));
 assert.equal(await call(request,dest),undefined);assert.equal(Object.keys(storage).length,0);
 assert.equal(requests,6);
 console.log('PASS Dewu handoff, server capability, destination and workspace checks, saved cleanup')
}
