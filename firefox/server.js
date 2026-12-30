'use strict';
const ext=typeof browser==='undefined'?chrome:browser;
// Host permissions omit ports. Keep the exact origin for each transfer.
const CargoServer=(()=>{
 const local='http://127.0.0.1:8777';
 const invalid='Укажи адрес без логина, пути и параметров. Например, '+local;
 function normalize(value){
  const text=String(value).trim();
  if(!/^https?:\/\/[a-z\d.-]+(?::\d+)?\/?$/i.test(text))throw Error(invalid);
  let url;
  try{url=new URL(text)}catch{throw Error(invalid)}
  if(url.port==='0'||url.hostname.endsWith('.')||url.hostname.includes('..'))throw Error(invalid);
  if(url.protocol==='http:'){
   if(url.hostname==='localhost')url.hostname='127.0.0.1';
   if(url.hostname!=='127.0.0.1')throw Error('Для другого компьютера нужен адрес с HTTPS.');
  }
  if(['mobile.yangkeduo.com','buyertrade.taobao.com','market.m.taobao.com','air.1688.com','app.dewu.com','davstatic.dewu.com'].includes(url.hostname))throw Error('Здесь нужен адрес Cargo XXL.');
  return url.origin
 }
 async function current(){
  const {server}=await ext.storage.local.get('server');
  return normalize(server??local)
 }
 const pattern=origin=>{const url=new URL(origin);return url.protocol+'//'+url.hostname+'/*'};
 const access=origin=>({origins:[pattern(origin)]});
 async function check(origin,signal=undefined){
  if(!await ext.permissions.contains(access(origin)))throw Error('В настройках расширения разреши доступ к серверу.');
  let response;
  try{
   response=await fetch(origin+'/api/health',{cache:'no-store',redirect:'error',credentials:'omit',
    referrerPolicy:'no-referrer',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(4500)]):AbortSignal.timeout(4500)})
  }catch{throw Error('Нет связи. Проверь адрес и запусти сервер Cargo XXL.')}
  if(!response.ok||!response.headers.get('content-type')?.startsWith('application/json')){
   throw Error('Сервер не подтвердил подключение. Проверь адрес и версию Cargo XXL.')
  }
  const health=await response.json().catch(()=>null);
  if(health?.service!=='cargo-xxl'||health.protocol!==1)throw Error('Этот сервер не поддерживает импорт Cargo XXL.')
  return health
 }
 // Local delivery is declared in the manifest. Register the receiver only for a chosen HTTPS host.
 const receiver='cargo-xxl-receive';
 async function prepare(origin){
  if(!origin.startsWith('https:'))return;
  const [previous]=await ext.scripting.getRegisteredContentScripts({ids:[receiver]});
  const match=pattern(origin).slice(0,-1);
  if(previous?.matches[0]===match&&previous.js?.includes('protocol.js'))return;
  /** @type {chrome.scripting.RegisteredContentScript} */
  const script={id:receiver,matches:[match],js:['protocol.js','deliver.js'],runAt:'document_idle',persistAcrossSessions:true};
  if(previous)await ext.scripting.updateContentScripts([script]);
  else await ext.scripting.registerContentScripts([script])
 }
 async function save(origin){
  const before=await current();
  await prepare(origin);
  try{await ext.storage.local.set({server:origin})}
  catch(error){
   // Restore the receiver if the browser could not persist the new destination.
   if(before.startsWith('https:'))await prepare(before).catch(()=>{});
   else await unregister();
   throw error
  }
  if(before.startsWith('https:')&&pattern(before)!==pattern(origin)){
   // Both HTTPS hosts use the same registration ID. prepare() already repointed it.
   if(!origin.startsWith('https:'))await unregister();
   await ext.permissions.remove(access(before)).catch(()=>{})
  }
 }
 async function unregister(){
  await ext.scripting.unregisterContentScripts({ids:[receiver]}).catch(()=>{})
 }
 return {local,normalize,current,check,prepare,save,access}
})();

const CargoShops={
 pdd:'https://mobile.yangkeduo.com/orders.html',
 taobao:'https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm',
 '1688':'https://air.1688.com/app/ctf-page/trade-order-list/buyer-order-list.html'
};
const openKey=id=>'open-'+id;
async function rememberOpen(id){
 // Panel expansion is optional. A full session store cannot undo navigation.
 try{await ext.storage.session.set({[openKey(id)]:Date.now()})}catch{}
}
function cargoShop(page){
 for(const [key,base] of Object.entries(CargoShops)){
  const url=new URL(base);
  if(url.origin===page.origin&&(key==='taobao'?page.pathname.startsWith('/trade/itemlist/'):page.pathname===url.pathname))return key
 }
 return null
}
