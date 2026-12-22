'use strict';
const $=id=>document.getElementById(id);
const field=$('server'),result=$('result');
function report(message,status='pending',invalid=false){
 result.dataset.status=status;result.textContent=message;
 field.setAttribute('aria-invalid',String(invalid))
}
function busy(value){
 for(const el of document.querySelectorAll('input,button'))el.disabled=value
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
  if(save)await CargoServer.save(origin);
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
