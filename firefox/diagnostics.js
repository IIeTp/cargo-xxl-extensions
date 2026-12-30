'use strict';
(()=>{
 const get=id=>document.getElementById(id);
 const record=get('record'),read=get('read-profile'),download=get('export'),clear=get('clear-profile');
 const status=get('profile-result'),list=get('slowest');
 const titles={put:'Сохранение выбора',get:'Чтение черновика',plan:'Сверка с Cargo XXL',deliver:'Передача заказов',
  receive:'Получение в Cargo XXL',saved:'Подтверждение',sync:'Запрос обновления',destination:'Адрес сервера',
  'taobao-track':'Поиск трека','dewu-list':'Загрузка страницы','dewu-detail':'Карточка заказа',
  'dewu-trace':'Сведения о доставке','dewu-transfer':'Передача заказов','dewu-target':'Проверка сервера',
  'shop-filter':'Фильтрация','shop-read':'Чтение заказов',intent:'Проверка открытия',edit:'Изменение выбора',
  clear:'Удаление выбора','open-orders':'Открытие магазина'};
 const ms=value=>value.toLocaleString('ru-RU',{maximumFractionDigits:2})+' мс';
 let latest;
 const health=get('refresh-health');
 get('diag-version').textContent='Cargo XXL '+ext.runtime.getManifest().version;
 async function describe(){
  const allowed=[];
  for(const [market,[name]] of Object.entries(CargoAccess.shops)){
   if(await CargoAccess.active(market).catch(()=>false))allowed.push(name)
  }
  get('diag-shops').textContent=allowed.join(', ')||'Нет активных магазинов';
  get('diag-server').textContent=await CargoServer.current().catch(()=>'Проверь адрес')
 }
 document.addEventListener('cargo-settings-changed',describe);
 ext.permissions.onRemoved?.addListener(describe);
 ext.permissions.onAdded?.addListener(describe);
 async function refresh(action='read'){
  for(const button of [record,read,download,clear,health])button.disabled=true;
  describe();
  try{
   const report=await CargoProtocol.send(ext.runtime,'diagnostics',{action});
   const {enabled,capacity,usage,rows}=report;
   const mb=bytes=>(bytes/1048576).toLocaleString('ru-RU',{maximumFractionDigits:2});
   const label=mb(usage.used)+' из '+mb(usage.limit)+' МБ';
   get('usage').textContent=label;
   get('quota').value=usage.used/usage.limit;
   get('quota').setAttribute('aria-valuetext',label);
   get('quota-warning').hidden=usage.used<usage.limit*0.85;
   record.textContent=enabled?'Остановить запись':'Начать запись';
   status.textContent=(enabled?'Идёт запись':'Запись выключена')+' · '+rows.length+' из '+capacity+' замеров';
   list.replaceChildren();
   const ranked=[...rows].sort((a,b)=>b.totalMs-a.totalMs);
   for(const row of ranked.slice(0,5)){
    const item=document.createElement('li'),time=document.createElement('b'),name=document.createElement('span');
    const shop=CargoAccess.shops[row.shop]?.[0]||'Cargo XXL';
    name.textContent=shop+' · '+(titles[row.operation]||row.operation);
    time.textContent=ms(row.totalMs);
    item.append(name,time);list.append(item)
   }
   const last=rows.findLast(r=>r.endToEndMs!=null);
   if(last)status.textContent+=' · От выбора до получения '+ms(last.endToEndMs);
   latest=report;
   record.disabled=false;
   clear.disabled=download.disabled=!rows.length
  }catch{status.textContent='Не удалось прочитать замеры. Нажми «Обновить».'}
  finally{read.disabled=health.disabled=false}
 }
 record.onclick=()=>refresh(latest?.enabled?'stop':'start');
 health.onclick=read.onclick=()=>refresh();
 clear.onclick=()=>refresh('clear');
 download.onclick=()=>{
  const data={schema:1,version:ext.runtime.getManifest().version,rows:latest.rows,usage:latest.usage};
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  link.download='cargo-xxl-profile.json';
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 };
 refresh()
})();
