'use strict';
// A review is bound to the displayed destination. No transfers on selection or file open.
function createDewuTransfer(snapshot){
 const extension=typeof browser==='undefined'?chrome:browser;
 const {runtime}=extension;
 const get=name=>document.getElementById('dewu-'+name);
 const dialog=get('review'),send=get('transfer'),download=get('download'),note=get('review-note');
 const retry=get('target-retry');
 let reviewId,owner,started,revision=0,target=null,busy=false,ready=false,sent=false;
 function enable(){
  send.disabled=!target||!ready||busy||sent;
  download.disabled=!ready;
  const caption=busy?'Передаём…':sent?'Передано':ready&&target&&note.dataset.state==='error'?'Повторить передачу':
   ready?'Передать в Cargo XXL':'Проверяем…';
  if(send.textContent!==caption)send.textContent=caption
 }
 function report(text,state=''){
  retry.hidden=state!=='error'||!!target;
  note.setAttribute('role',state==='error'?'alert':'status');
  note.dataset.state=state;
  note.textContent=text
 }
 async function start(selectedAt){
  started=selectedAt||Date.now();
  const rev=++revision;
  reviewId=crypto.randomUUID();
  target=null;busy=false;sent=false;ready=false;enable();
  report('Проверяем адрес Cargo XXL…');
  try{
   const tabId=(await extension.tabs?.getCurrent?.())?.id;
   if(rev!==revision)return;
   owner=tabId;
   const next=await CargoProtocol.send(runtime,'dewu-target',{tabId});
   if(rev!==revision||!dialog.open)return;
   if(!next?.origin)throw Error();
   if(next.error){report(next.origin+' · '+next.error,'error');return}
   target={...next,tabId};
   report('Сервер '+target.origin+' · Сохранение после проверки в Cargo XXL.');
   enable()
  }catch{
   if(rev===revision)report('Не удалось определить адрес сервера. Проверь настройки расширения.','error')
  }
 }
 retry.onclick=()=>{
  if(!dialog.open||busy)return;
  const isReady=ready;
  start(started);ready=isReady;enable()
 };
 send.onclick=async()=>{
  if(!dialog.open||send.disabled||busy||sent||!target)return;
  const rev=revision;
  busy=true;enable();
  try{
   const file=snapshot();
   if(!file.orders.length)throw Error();
   const response=await CargoProtocol.send(runtime,'dewu-transfer',{requestId:reviewId,started,origin:target.origin,space:target.space,tabId:target.tabId,file});
   if(rev!==revision)return;
   if(response?.changed){target=null;report('Сервер изменился. Вернись к выбору и снова открой предпросмотр.','error')}
   else if(response?.error)report(response.error,'error');
   else if(response?.ok){
    sent=true;
    report('Заказы переданы на проверку. Сохрани выбранные покупки во вкладке Cargo XXL.','ok')
   }else throw Error()
  }catch{
   if(rev===revision)report('Не удалось передать заказы. Повтори попытку или скачай JSON.','error')
  }finally{if(rev===revision){busy=false;enable()}}
 };
 download.onclick=()=>{
  if(!dialog.open||!ready)return;
  const file=snapshot();
  if(!file.orders.length)return;
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)],{type:'application/json'}));
  link.download='dewu-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 };
 dialog.addEventListener('close',()=>{
  if(runtime?.sendMessage&&(busy||!target))CargoProtocol.send(runtime,'cancel',{
   operation:busy?'dewu-transfer':'dewu-target',tabId:owner
  }).catch(()=>{});
  revision++;target=null;ready=false;enable()
 });
 return {start,ready(value){if(value!==ready){ready=value;enable()}}}
}
