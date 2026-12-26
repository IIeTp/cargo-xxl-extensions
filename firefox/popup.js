'use strict';
const $=id=>document.getElementById(id);
const shops=document.querySelectorAll('[data-market]');
const shopUrls=Object.values(CargoShops).map(url=>new URL(url).origin+'/*');
async function orderTabs(){
 const tabs=await ext.tabs.query({currentWindow:true,url:shopUrls});
 const lists=new Map();
 for(const tab of tabs){
  if(!tab.url)continue;
  const market=cargoShop(new URL(tab.url));
  if(market&&(tab.active||!lists.has(market)))lists.set(market,tab)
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
for(const button of shops)command(button.id,async()=>{
 const market=button.dataset.market;
 const tab=(await orderTabs()).get(market);
 if(!tab)return ext.runtime.sendMessage({type:'open-orders',market});
 try{await ext.tabs.sendMessage(tab.id,{type:'open'})}
 catch{throw Error('Обнови вкладку заказов и проверь доступ Cargo XXL к '+button.textContent+'.')}
 if(!tab.active)await ext.tabs.update(tab.id,{active:true})
});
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
