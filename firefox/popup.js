'use strict';
const $=id=>document.getElementById(id);
const shop='https://mobile.yangkeduo.com';
async function orderTab(){
 const tabs=await ext.tabs.query({currentWindow:true,url:shop+'/orders.html*'});
 const lists=tabs.filter(tab=>tab.url&&new URL(tab.url).pathname==='/orders.html');
 return lists.find(t=>t.active)||lists[0]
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
command('orders',async()=>{
 const existing=await orderTab();
 if(!existing)return ext.runtime.sendMessage({type:'open-orders'});
 try{await ext.tabs.sendMessage(existing.id,{type:'open'})}
 catch{
  throw Error('Обнови вкладку заказов и проверь доступ Cargo XXL к Pinduoduo в этом браузере.')
 }
 if(!existing.active)await ext.tabs.update(existing.id,{active:true})
});
for(const [id,market] of [['orders1688','1688'],['ordersTaobao','taobao']])command(id,async()=>{
 const url=new URL(CargoShops[market]);
 const tabs=await ext.tabs.query({currentWindow:true,url:url.origin+'/*'});
 const lists=tabs.filter(t=>t.url&&cargoShop(new URL(t.url))===market);
 const tab=lists.find(t=>t.active)||lists[0];
 if(!tab)return ext.runtime.sendMessage({type:'open-orders',market});
 try{await ext.tabs.sendMessage(tab.id,{type:'open'})}
 catch{throw Error('Обнови вкладку заказов и разреши расширению доступ к этой площадке.')}
 if(!tab.active)await ext.tabs.update(tab.id,{active:true})
});
command('login',()=>ext.tabs.create({url:shop+'/login.html'}));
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
orderTab().then(tab=>{if(tab)$('ordersLabel').textContent='Выбрать заказы'}).catch(()=>{});
