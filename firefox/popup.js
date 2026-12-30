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
 const opened=await CargoProtocol.send(ext.runtime,'open-orders',{market}).catch(()=>false);
 if(opened!==true)await ext.tabs.create({url:CargoShops[market],active:true})
}
async function accessSettings(market){
 return ext.tabs.create({url:ext.runtime.getURL('settings.html')+'#access-'+market,active:true})
}
async function openList(market){
 if(!await CargoAccess.active(market))return accessSettings(market);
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
// Dewu lives in an extension page. Reuse its selection without asking for tabs permission.
const dewuPage=ext.runtime.getURL('dewu.html'); // Internal page, never a marketplace host.
async function findDewu(){
 const win=await ext.windows.getCurrent();
 const views=ext.extension.getViews({type:'tab',windowId:win.id});
 let existing;
 for(const page of views){
  if(page.location.href.split('#')[0]!==dewuPage)continue;
  const tab=await (page.browser||page.chrome).tabs.getCurrent();
  if(!Number.isInteger(tab?.id)||tab.windowId!==win.id)continue;
  if(tab.active)return {tab,page};
  existing={tab,page}
 }
 return existing
}
const dewuTab=findDewu().catch(()=>null);
command('ordersDewu',async()=>{
 if(!await CargoAccess.active('dewu'))return accessSettings('dewu');
 const found=await dewuTab;
 if(found&&!found.page.closed&&found.page.location.href.split('#')[0]===dewuPage){
  if(found.tab.active||await ext.tabs.update(found.tab.id,{active:true}).catch(()=>null))return
 }
 await ext.tabs.create({url:dewuPage,active:true})
});
dewuTab.then(found=>{
 if(!found)return;
 const tile=$('ordersDewu');
 tile.dataset.open='true';
 tile.title='Перейти к открытым заказам Dewu';
 tile.setAttribute('aria-label',tile.title);
 if(!found.tab.active)return;
 const page=found.page.document;
 if(page.getElementById('dewu-orders')?.hidden!==false||page.querySelector('dialog[open]'))return;
 const prepare=page.getElementById('dewu-import');
 if(!prepare||prepare.disabled)return;
 $('dewuAction').hidden=false;
 command('dewuAction',()=>{
  if(prepare.disabled||!prepare.isConnected)throw Error('Обновите список заказов Dewu и попробуйте ещё раз.');
  prepare.click()
 })
}).catch(()=>{});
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
