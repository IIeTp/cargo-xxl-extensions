// Exercise the packaged add-on through WebDriver BiDi in a fresh Firefox profile.
// No Marketplace tabs, account data or remote APIs are used by the fixture.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const profile=fs.mkdtempSync(path.join(tmpdir(),'cargo-firefox-'));
const manifest=JSON.parse(fs.readFileSync('firefox/manifest.json'));
const id=manifest.browser_specific_settings.gecko.id;
const prefs={
 'browser.shell.checkDefaultBrowser':false,'browser.startup.page':0,
 'app.update.auto':false,'browser.startup.homepage':'about:blank'
};
fs.writeFileSync(path.join(profile,'user.js'),Object.entries(prefs).map(([k,v])=>'user_pref('+JSON.stringify(k)+','+JSON.stringify(v)+');').join('\n'));
const proc=spawn(process.env.FIREFOX_BIN||'firefox',['--headless','--no-remote','--profile',profile,'--remote-debugging-port=0','about:blank'],{stdio:['ignore','pipe','pipe']});
let ws,seq=0;
const waiting=new Map();
function call(method,params={}){
 return new Promise((resolve,reject)=>{
  const id=++seq;waiting.set(id,{resolve,reject});
  ws.send(JSON.stringify({id,method,params}))
 })
}
const deadline=setTimeout(()=>{console.error('Firefox BiDi timeout on command',seq);proc.kill()},45000);
try{
 const address=await new Promise((resolve,reject)=>{
  proc.once('error',reject);proc.once('exit',()=>reject(Error('Firefox exited')));
  for(const out of [proc.stdout,proc.stderr])out.on('data',bytes=>{
   const url=String(bytes).match(/WebDriver BiDi listening on (ws:\/\/(?:localhost|127\.0\.0\.1):\d+)/);
   if(url)resolve(url[1])
  })
 });
 ws=new WebSocket(address+'/session');
 await once(ws,'open');
 ws.addEventListener('close',()=>{for(const pending of waiting.values())pending.reject(Error('Browser closed'))});
 ws.addEventListener('message',e=>{
  const msg=JSON.parse(e.data),p=waiting.get(msg.id);
  if(!p)return;
  waiting.delete(msg.id);
  if(msg.type==='error')p.reject(Error(msg.error+' '+msg.message));else p.resolve(msg.result)
 });
 await call('session.new',{capabilities:{alwaysMatch:{}}});
 const installed=await call('webExtension.install',{extensionData:{type:'path',path:path.resolve('build/extensions/CargoXXL-Firefox.zip')}});
 assert.equal(installed.extension,id);
 let context;
 for(let i=0;i<80&&!context;i++){
  const {contexts}=await call('browsingContext.getTree',{maxDepth:0});
  context=contexts.find(t=>t.url.startsWith('moz-extension://')&&t.url.endsWith('/settings.html'))?.context;
  if(!context)await new Promise(r=>setTimeout(r,100))
 }
 assert.ok(context,'first installation opens the settings page');
 const evaluate=async expression=>{
  const result=await call('script.evaluate',{expression,target:{context},awaitPromise:true});
  if(result.type==='exception')throw Error(result.exceptionDetails.text);
  return result.result.value
 };
 await evaluate("document.readyState==='complete'||new Promise(r=>window.addEventListener('load',()=>r(true),{once:true}))");
 assert.equal(await evaluate('browser.runtime.getManifest().version'),manifest.version);
 assert.equal(await evaluate('browser.extension.inIncognitoContext'),false);
 assert.equal(await evaluate('CargoAccess.needsPhone("dewu")'),true);
 assert.equal(await evaluate('CargoAccess.active("pdd")'),false);
 assert.equal(await evaluate('CargoAccess.active("dewu")'),false);
 await evaluate("browser.storage.local.set({server:'https://demo.invalid',dewuSession:{extra:'old-test-field'}})");
 await evaluate("CargoAccess.upgrade()");
 assert.equal(await evaluate("browser.storage.local.get('dewuSession').then(v=>Object.hasOwn(v,'dewuSession'))"),false);
 assert.equal(await evaluate("CargoServer.current()"),'https://demo.invalid');
 await evaluate("browser.storage.local.remove('server')");
 const diagnostics=action=>evaluate("CargoProtocol.send(browser.runtime,'diagnostics',{action:'"+action+"'}).then(d=>d.enabled&&d.usage.limit>0)");
 assert.equal(await diagnostics('start'),true);
 assert.equal(await diagnostics('stop'),false);
 await call('webExtension.uninstall',{extension:id});
 console.log('PASS Firefox installed release ZIP, settings, consent and inactive Dewu')
}finally{
 clearTimeout(deadline);ws?.close();
 if(proc.exitCode===null&&proc.signalCode===null){proc.kill();await once(proc,'exit').catch(()=>{})}
 fs.rmSync(profile,{recursive:true,force:true})
}
