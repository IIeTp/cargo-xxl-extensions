'use strict';
const $=id=>document.getElementById(id);
const shops=document.querySelectorAll('[data-market]');
const shopUrls=Object.values(CargoShops).map(url=>new URL(url).origin+'/*');
async function orderTabs(){
 const tabs=await ext.tabs.query({currentWindow:true,url:shopUrls});
 const lists=new Map();
 for(const tab of tabs){
  if(!tab.url||!Number.isInteger(tab.id))continue;
  const page=new URL(tab.url),market=cargoShop(page);
  if(!market||page.pathname!==new URL(CargoShops[market]).pathname)continue;
  if(tab.active||!lists.has(market))lists.set(market,tab)
 }
 return lists
}
function command(id,action){
 const button=$(id);
 button.onclick=async()=>{
  $('error').hidden=true;button.disabled=true;
  try{await action();window.close()}
  catch(error){$('error').textContent=error.message;$('error').hidden=false}
  finally{button.disabled=false}
 }
}
async function newList(market){
 // Only an explicit acknowledgement means that the worker opened a tab.
 // A missing receiver or an empty reply must not silently dismiss the menu.
 const opened=await ext.runtime.sendMessage({type:'open-orders',market}).catch(()=>false);
 if(opened!==true)await ext.tabs.create({url:CargoShops[market],active:true})
}
async function openList(market){
 const lists=await orderTabs().catch(()=>null);
 const tab=lists?.get(market);
 if(!tab)return newList(market);
 const ready=!tab.discarded&&await ext.tabs.sendMessage(tab.id,{type:'open'}).catch(()=>false);
 if(ready===true&&tab.active)return;
 const change={active:true};
 if(ready!==true){
  // The tab may predate installation or be waking up. Arm the panel before
  // activating the tab because the browser can destroy this popup on focus.
  await rememberOpen(tab.id);
  if(!tab.discarded&&tab.status!=='loading')change.url=CargoShops[market]
 }
 try{await ext.tabs.update(tab.id,change)}
 catch{
  // A tab can be closed between query and activation.
  if((await orderTabs()).has(market))throw Error('Не удалось переключиться на вкладку заказов. Повтори попытку.');
  await newList(market)
 }
}
for(const button of shops)command(button.id,()=>openList(button.dataset.market));
command('ordersDewu',()=>ext.tabs.create({url:ext.runtime.getURL('dewu.html'),active:true}));
command('app',async()=>ext.tabs.create({url:await CargoServer.current()+'/#orders'}));
for(const id of ['settings','configure'])command(id,()=>ext.runtime.openOptionsPage());
async function refresh(){
 $('refresh').disabled=true;
 const state=$('state');
 state.dataset.status='pending';state.textContent='Проверяю связь…';
 try{
  const server=await CargoServer.current();
  $('address').textContent=server;$('address').title=server;
  await CargoServer.check(server);
  state.dataset.status='ok';state.textContent='Сервер доступен';
  $('configure').title='Настройки подключения'
 }catch(error){
  state.dataset.status='error';state.textContent='Нет связи с сервером';
  $('configure').title=error.message
 }finally{$('refresh').disabled=false}
}
$('refresh').onclick=refresh;
refresh();
orderTabs().then(tabs=>{
 for(const button of shops){
  const open=tabs.has(button.dataset.market);
  button.dataset.open=String(open);
  button.title=(open?'Перейти к открытым заказам ':'Открыть заказы ')+button.textContent;
  button.setAttribute('aria-label',button.title)
 }
}).catch(()=>{});
