import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setImmediate as tick} from 'node:timers/promises';
const {parseHTML}=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:'linkedom');
const source=file=>fs.readFileSync(new URL('../firefox/'+file,import.meta.url),'utf8');
const manifest=JSON.parse(source('manifest.json'));
assert.equal(manifest.action.default_popup,'popup.html');
assert.equal(manifest.options_ui.page,'settings.html');
assert.equal(manifest.permissions.includes('cookies'),false);
assert.doesNotMatch(source('background.js'),/action.onClicked/);
const local='http://127.0.0.1:8777',remote='https://cargo.example:8443';
let server,queries=0,tabs=[],mode='ok',grants=true,receiver,closes=0,created;
const events=[],requests=[],origins=new Set(['http://127.0.0.1/*']);
const browser={
 runtime:{sendMessage:async m=>{
  if(m.type==='diagnostics')return {enabled:m.action==='start',capacity:64,usage:{used:100,limit:10485760},rows:[]};
  events.push(m.type+' '+m.market);return true},getManifest:()=>manifest,openOptionsPage:async()=>events.push('settings'),
  getURL:path=>'moz-extension://cargo-test/'+path},
 tabs:{
  query:async filter=>{
   assert.equal(filter.currentWindow,true);queries++;
   assert.deepEqual([...filter.url].sort(),['https://air.1688.com/*','https://buyertrade.taobao.com/*','https://mobile.yangkeduo.com/*']);
   return tabs
  },
  create:async options=>{created=options;events.push(options.url)},
  update:async(id,options)=>events.push('activate '+id+' '+options.active),
  sendMessage:async(id,message)=>{events.push(message.type+' '+id);return true}
 },
 storage:{local:{get:async()=>({server}),set:async value=>{assert.deepEqual(Object.keys(value),['server']);server=value.server}}},
 permissions:{
  contains:async x=>origins.has(x.origins[0])||/yangkeduo|taobao|1688|dewu/.test(x.origins[0]),
  getAll:async()=>({data_collection:['personallyIdentifyingInfo']}),
  request:async x=>{requests.push(x.origins[0]);if(grants)origins.add(x.origins[0]);return grants},
  remove:async x=>origins.delete(x.origins[0])
 },
 scripting:{
  unregisterContentScripts:async()=>{receiver=undefined},
  getRegisteredContentScripts:async({ids})=>ids[0].startsWith('shop-')?ids.map(id=>({id})):receiver?[receiver]:[],
  registerContentScripts:async ([script])=>{
   assert.equal(script.js.join(','),'protocol.js,deliver.js');assert.equal(script.persistAcrossSessions,true);receiver=script
  },
  updateContentScripts:async ([script])=>{assert.equal(script.id,receiver.id);receiver=script}
 }
};
const calls=[];
async function probe(url,opts){
 assert.ok(url.endsWith('/api/health'));assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
 calls.push(url);
 if(mode==='offline')throw Error('offline');
 if(mode==='wrong')return Response.json({other:true});
 return Response.json({service:'cargo-xxl',protocol:1})
}
async function load(file){
 const {document}=parseHTML(source(file));
 const get=id=>document.getElementById(id);
 const ctx=vm.createContext({document,window:{close(){closes++}},browser,URL,AbortSignal,fetch:probe});
 for(const script of document.querySelectorAll('script'))vm.runInContext(source(script.getAttribute('src')),ctx);
 await tick();
 return get
}
let p=await load('popup.html');
assert.equal(queries,1);assert.deepEqual(events,[]);
assert.deepEqual(calls,[local+'/api/health']);
assert.equal(p('state').dataset.status,'ok');assert.equal(p('address').textContent,local);
assert.equal(p('login'),null);
assert.doesNotMatch(source('settings.html'),/login\.html/);
for(const [id,key,label] of [['orders','pdd','Pinduoduo'],['ordersTaobao','taobao','Taobao'],['orders1688','1688','1688']]){
 const tile=p(id);
 assert.equal(tile.textContent.trim(),label);
 assert.equal(tile.dataset.open,'false');
 assert.ok(source(tile.querySelector('img').getAttribute('src')).length);
 await tile.onclick();assert.equal(events.pop(),'open-orders '+key)
}
const beforeDewu={queries,closes};
await p('ordersDewu').onclick();
assert.deepEqual({...created},{url:'moz-extension://cargo-test/dewu.html',active:true});
assert.equal(events.pop(),created.url);
assert.equal(queries,beforeDewu.queries,'Dewu must not reuse marketplace tabs');
assert.equal(closes,beforeDewu.closes+1,'the popup closes after opening Dewu');
await p('app').onclick();assert.equal(events.pop(),local+'/#orders');
await p('settings').onclick();assert.equal(events.pop(),'settings');
await p('configure').onclick();assert.equal(events.pop(),'settings');
await p('refresh').onclick();assert.equal(p('state').dataset.status,'ok');
tabs=[{url:'https://mobile.yangkeduo.com/orders.html?tab=all',id:10,active:true}];
p=await load('popup.html');
assert.equal(events.length,0);
await p('orders').onclick();assert.deepEqual(events.splice(0),['open 10']);
tabs[0].active=false;
await p('orders').onclick();assert.deepEqual(events.splice(0),['open 10','activate 10 true']);
tabs=[
 {id:11,url:'https://mobile.yangkeduo.com/goods.html'},
 {id:12,url:'https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm'},
 {id:13,url:'https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm?tab=all',active:true},
 {id:14,url:'https://air.1688.com/app/ctf-page/trade-order-list/buyer-order-list.html'},
 {id:15}
];
p=await load('popup.html');
assert.equal(p('orders').dataset.open,'false');
assert.equal(p('ordersTaobao').dataset.open,'true');
assert.equal(p('orders1688').dataset.open,'true');
assert.equal(p('ordersTaobao').textContent.trim(),'Taobao');
await p('ordersTaobao').onclick();await p('orders1688').onclick();
assert.deepEqual(events.splice(0),['open 13','open 14','activate 14 true']);
tabs=[];
await p('orders1688').onclick();assert.equal(events.pop(),'open-orders 1688');
const send=browser.runtime.sendMessage,create=browser.tabs.create;
browser.runtime.sendMessage=async()=>{throw Error('Receiver unavailable')};
tabs=[{id:16,url:'https://buyertrade.taobao.com/trade/itemlist/other.htm'}];
await p('ordersTaobao').onclick();
assert.deepEqual(events.splice(0),['https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm']);
browser.runtime.sendMessage=async()=>undefined;
await p('orders1688').onclick();
assert.deepEqual(events.splice(0),['https://air.1688.com/app/ctf-page/trade-order-list/buyer-order-list.html']);
browser.tabs.create=async()=>{throw Error('Navigation unavailable')};
await p('orders').onclick();
assert.equal(p('error').hidden,false);
assert.equal(p('orders').disabled,false);
browser.tabs.create=create;
browser.runtime.sendMessage=send;
tabs=[];
console.log('PASS: rejected and missing replies, other Taobao pages and retryable navigation failure.');
mode='offline';await p('refresh').onclick();
assert.equal(p('state').dataset.status,'error');assert.equal(events.length,0);
console.log('PASS: toolbar opens a menu without navigation, actions, tab reuse and server status.');
const s=await load('settings.html'),field=s('server'),result=s('result');
assert.match(s('usage').textContent,/10 МБ/);
await s('record').onclick();assert.match(s('profile-result').textContent,/Идёт запись/);
await s('record').onclick();assert.match(s('profile-result').textContent,/выключена/);
const save=()=>s('connection').onsubmit({preventDefault(){}});
assert.equal(field.value,local);
for(const value of ['','javascript:alert(1)','http://cargo.example','https://*.example','https://me:password@cargo.example','https://example.org/path','https://example.org?x','https://example.org/#foo','https://example.org:0','https://mobile.yangkeduo.com','https://market.m.taobao.com']){
 field.value=value;await save();assert.equal(result.dataset.status,'error',value);assert.equal(field.getAttribute('aria-invalid'),'true');
 assert.equal(server,undefined);assert.equal(requests.length,0)
}
field.value='http://localhost:8780/';
await save();assert.equal(server,undefined);
mode='wrong';await save();assert.equal(server,undefined);assert.equal(field.getAttribute('aria-invalid'),'false');
mode='ok';await s('test').onclick();assert.equal(server,undefined);
await save();assert.equal(server,'http://127.0.0.1:8780');
field.value=remote;
grants=false;await save();assert.equal(server,'http://127.0.0.1:8780');
assert.equal(requests.at(-1),'https://cargo.example/*');
grants=true;await s('test').onclick();assert.equal(server,'http://127.0.0.1:8780');
assert.equal(origins.has('https://cargo.example/*'),false);
await save();assert.equal(server,remote);
p=await load('popup.html');
assert.equal(events.length,0);assert.equal(p('address').textContent,remote);
await p('app').onclick();assert.equal(events.pop(),remote+'/#orders');
const second='https://new.example:9443';
field.value=second;
await save();
assert.equal(server,second);
assert.equal(receiver?.matches[0],'https://new.example/');
assert.equal(origins.has('https://cargo.example/*'),false);
field.value='https://test.example';
await s('test').onclick();
assert.equal(receiver?.matches[0],'https://new.example/');
assert.equal(origins.has('https://test.example/*'),false);
const persist=browser.storage.local.set;
browser.storage.local.set=async()=>{throw Error('Storage unavailable')};
field.value='https://cannot-save.example';await save();
assert.equal(result.dataset.status,'error');assert.equal(server,second);
assert.equal(receiver?.matches[0],'https://new.example/');
assert.equal(origins.has('https://cannot-save.example/*'),false);
browser.storage.local.set=persist;
s('local').onclick();assert.equal(field.value,local);
await save();assert.equal(server,local);
assert.equal(origins.has('https://new.example/*'),false);
assert.equal(receiver,undefined);
console.log('PASS: URL validation, local and HTTPS connections, refusal, protocol mismatch, test without changing settings, saving and reset.');
const beforeRevoke=events.length;
browser.permissions.contains=async()=>false;
p=await load('popup.html');
await p('ordersTaobao').onclick();
assert.deepEqual(events.slice(beforeRevoke),['moz-extension://cargo-test/settings.html#access-taobao']);
console.log('PASS withheld site access opens the specific settings row without visiting a shop');
