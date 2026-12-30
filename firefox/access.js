'use strict';
// Registration is the opt-in record. A host grant alone never starts a reader.
const CargoAccess=(()=>{
 const api=globalThis.browser||globalThis.chrome;
 const shops={
  pdd:['Pinduoduo','mobile.yangkeduo.com'],
  taobao:['Taobao','buyertrade.taobao.com'],
  '1688':['1688','air.1688.com'],
  dewu:['Dewu','app.dewu.com','davstatic.dewu.com']
 };
 const phone='personallyIdentifyingInfo';
 const origins=market=>shops[market].slice(1).map(host=>'https://'+host+'/*');
 const ids=market=>market==='dewu'?['shop-dewu-main']:['shop-'+market+'-main','shop-'+market+'-panel'];
 async function needsPhone(market){
  if(market!=='dewu'||!api.runtime.getManifest().browser_specific_settings?.gecko)return false;
  return !(await api.permissions.getAll()).data_collection?.includes(phone)
 }
 async function active(market){
  if(!Object.hasOwn(shops,market)||await needsPhone(market))return false;
  if(!await api.permissions.contains({origins:origins(market)}))return false;
  const scripts=await api.scripting.getRegisteredContentScripts({ids:ids(market)});
  return ids(market).every(id=>scripts.some(script=>script.id===id))
 }
 async function enable(market){
  // The prompt must be started by the click itself, before the first await.
  const scopes={origins:origins(market)};
  if(!await api.permissions.request(scopes))return false;
  if(await needsPhone(market))return false;
  const readers=await (await fetch(api.runtime.getURL('readers.json'))).json();
  const scripts=readers.filter(s=>scopes.origins.some(pattern=>s.matches[0].startsWith(pattern.slice(0,-1))))
   .map(({matches,js,world,all_frames,run_at})=>({
    id:'shop-'+market+(world==='MAIN'?'-main':'-panel'),matches,js,
    world:world||'ISOLATED',runAt:run_at,allFrames:!!all_frames,persistAcrossSessions:true
   }));
  if(scripts.length!==ids(market).length)throw Error('Missing reader');
  const current=await api.scripting.getRegisteredContentScripts({ids:ids(market)});
  if(current.length)await api.scripting.unregisterContentScripts({ids:current.map(s=>s.id)});
  await api.scripting.registerContentScripts(scripts);
  return active(market)
 }
 async function detach(market){
  if(market==='dewu')await Promise.all([
   api.storage.local.remove('dewuLogin'),api.storage.session.remove('dewuSession')
  ]);
  const current=await api.scripting.getRegisteredContentScripts({ids:ids(market)});
  if(current.length)await api.scripting.unregisterContentScripts({ids:current.map(s=>s.id)});
  // Unregistering leaves previously injected scripts running until navigation.
  const tabs=await api.tabs.query({});
  await Promise.all(tabs.map(tab=>api.tabs.sendMessage(tab.id,{type:'shop-disabled',market}).catch(()=>{})))
 }
 async function revoke(market){
  await detach(market);
  await api.permissions.remove({origins:origins(market)});
  if(market==='dewu'&&api.runtime.getManifest().browser_specific_settings?.gecko)
   await api.permissions.remove({data_collection:[phone]})
 }
 async function onRemoved(change){
  for(const market of Object.keys(shops)){
   if(market==='dewu'&&change.data_collection?.includes(phone)||
    change.origins?.some(o=>origins(market).includes(o)||o==='https://*/*'||o==='<all_urls>'))
    await detach(market)
  }
 }
 async function upgrade(){
  // 0.8.6 could retain a complete Dewu profile. Do not copy it or restore a login before consent.
  await api.storage.local.remove('dewuSession')
 }
 return {shops,origins,ids,active,enable,needsPhone,requestPhone:()=>api.permissions.request({data_collection:[phone]}),
         revoke,onRemoved,upgrade}
})();
