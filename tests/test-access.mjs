import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read=f=>fs.readFileSync(new URL('../firefox/'+f,import.meta.url),'utf8');
const manifest=JSON.parse(read('manifest.json'));
assert.equal(manifest.incognito,'not_allowed');
assert.deepEqual(manifest.host_permissions,['http://127.0.0.1/*']);
assert.deepEqual(manifest.content_scripts.map(s=>s.js),[['protocol.js','deliver.js']]);
const scripts=new Map(),origins=new Set(),phone='personallyIdentifyingInfo',data=new Set();
let allow=false;
const disk={server:'https://cargo.example',dewuSession:{user:{userId:1,extra:'old'}}};
const login={token:'test-session',user:{userId:1}};
disk.dewuLogin=login;
const memory={dewuSession:{user:{userId:1}}};
const browser={
 runtime:{getManifest:()=>manifest,getURL:f=>f},tabs:{query:async()=>[]},
 storage:{local:{remove:async k=>delete disk[k]},session:{remove:async k=>delete memory[k]}},
 permissions:{
  getAll:async()=>({data_collection:[...data]}),
  request:async spec=>{
   if(!allow)return false;
   for(const v of spec.origins||[])origins.add(v);
   for(const v of spec.data_collection||[])data.add(v);
   return true
  },
  contains:async spec=>spec.origins.every(o=>origins.has(o)),
  remove:async spec=>{
   for(const v of spec.origins||[])origins.delete(v);
   for(const v of spec.data_collection||[])data.delete(v)
  }
 },
 scripting:{
  getRegisteredContentScripts:async({ids})=>ids.map(id=>scripts.get(id)).filter(Boolean),
  unregisterContentScripts:async({ids})=>ids.forEach(id=>scripts.delete(id)),
  registerContentScripts:async list=>list.forEach(item=>{item.js.forEach(read);scripts.set(item.id,item)})
 }
};
const access=vm.runInNewContext(read('access.js')+';CargoAccess',{browser,fetch:async f=>Response.json(JSON.parse(read(f)))});
await access.upgrade();assert.deepEqual(disk,{server:'https://cargo.example',dewuLogin:login});
assert.equal(await access.requestPhone(),false);
assert.equal(await access.enable('pdd'),false);assert.equal(scripts.size,0);
allow=true;
await access.enable('pdd');
assert.deepEqual([...origins],['https://mobile.yangkeduo.com/*']);
assert.equal(await access.active('pdd'),true);assert.equal(await access.active('taobao'),false);
assert.equal(await access.needsPhone('dewu'),true);
await access.requestPhone();
assert.ok(await access.enable('dewu'));
data.delete(phone);
await access.onRemoved({data_collection:[phone]});
assert.equal(await access.active('dewu'),false);assert.equal(memory.dewuSession,undefined);
assert.equal(disk.dewuLogin,undefined,'revocation clears the persistent Dewu login');
assert.equal(await access.active('pdd'),true);
await access.onRemoved({origins:[...origins]});
assert.equal(scripts.size,0);
await access.enable('pdd');
await access.revoke('pdd');
assert.equal(await access.active('pdd'),false);
console.log('PASS optional shop access, refusal, revocation, restoration, private mode, update and server preservation');
