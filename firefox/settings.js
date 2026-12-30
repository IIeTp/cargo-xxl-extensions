'use strict';
const $=id=>document.getElementById(id);
const field=$('server'),result=$('result');
function settingsChanged(){
 document.dispatchEvent(new document.defaultView.Event('cargo-settings-changed'))
}
function report(message,status='pending',invalid=false){
 result.dataset.status=status;result.textContent=message;
 field.setAttribute('aria-invalid',String(invalid))
}
function busy(value){
 for(const el of document.querySelectorAll('#connection input,#connection button'))el.disabled=value
}
async function connect(save){
 let origin,granted=false;
 try{
  origin=CargoServer.normalize(field.value);
  // Keep the permission request within the user action, before the first await.
  const allowed=ext.permissions.request(CargoServer.access(origin));
  busy(true);report('Проверяю подключение…');
  granted=await allowed;
  if(!granted)throw Error('Нет разрешения на доступ к серверу. Прежний адрес сохранён.');
  await CargoServer.check(origin);
  field.value=origin;
  if(save){await CargoServer.save(origin);settingsChanged()}
  const selected=await CargoServer.current();
  report(save?'Адрес сохранён. Сервер доступен.':origin===selected?'Сервер доступен.':'Сервер доступен. Нажми «Сохранить» для смены адреса.','ok')
 }catch(error){
  report(error.message,'error',!origin);
  if(!origin)field.focus()
 }finally{
  // Discard a temporary host grant if the user was only testing a different server.
  if(granted&&origin.startsWith('https:')){
   const selected=await CargoServer.current().catch(()=>null);
   if(selected&&new URL(origin).hostname!==new URL(selected).hostname)
    await ext.permissions.remove(CargoServer.access(origin)).catch(()=>{})
  }
  busy(false)
 }
}
$('connection').onsubmit=event=>{event.preventDefault();return connect(true)};
$('test').onclick=()=>connect(false);
field.oninput=()=>report('');
$('local').onclick=()=>{field.value=CargoServer.local;report('Нажми «Сохранить», чтобы применить адрес.');field.focus()};
$('version').textContent='v'+ext.runtime.getManifest().version;
busy(true);
CargoServer.current().then(origin=>{field.value=origin}).catch(error=>report(error.message,'error')).finally(()=>busy(false));

async function accessRows(){
 const result=$('access-result');
 for(const [market,[name]] of Object.entries(CargoAccess.shops)){
  const row=document.createElement('div'),label=document.createElement('span'),button=document.createElement('button');
  row.className='shop-grant';row.id='access-'+market;
  button.type='button';button.disabled=true;
  row.append(label,button);$('shop-access').append(row);
  async function update(){
   const phone=await CargoAccess.needsPhone(market);
   const enabled=!phone&&await CargoAccess.active(market);
   label.textContent=name+(enabled?' · разрешено':' · отключено');
   button.className=enabled?'secondary':'primary';
   const title=enabled?'Отключить':phone?'Разрешить номер':'Согласен, разрешить';
   button.textContent=title;button.setAttribute('aria-label',title+' · '+name);
   button.onclick=async()=>{
    button.disabled=true;
    try{
     if(enabled){await CargoAccess.revoke(market);result.textContent=name+' отключён.'}
     else if(phone){
      result.textContent=await CargoAccess.requestPhone()?'Теперь разреши доступ к сайту Dewu.':'Номер не передан. Остальные магазины доступны.'
     }else if(await CargoAccess.enable(market)){
      result.textContent=name+' подключён. Открой магазин из меню расширения.'
     }else result.textContent='Доступ не предоставлен. Можно повторить запрос.'
    }catch{result.textContent='Не удалось изменить доступ. Проверь разрешения сайта в браузере.'}
    await update();settingsChanged()
   };
   button.disabled=false
  }
  try{
   await update();
   if(globalThis.location?.hash==='#'+row.id)button.focus()
  }catch{label.textContent=name+' · проверь настройки браузера'}
  ext.permissions.onRemoved?.addListener(()=>update().catch(()=>{}));
  ext.permissions.onAdded?.addListener(()=>update().catch(()=>{}))
 }
}
accessRows();
