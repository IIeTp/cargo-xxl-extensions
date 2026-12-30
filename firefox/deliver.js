'use strict';
(async()=>{
 if(location.pathname!=='/')return;
 const ext=typeof browser==='undefined'?chrome:browser;
 const space=()=>document.querySelector('#pddInbox')?.dataset.space;
 async function plan(){
  const id=space();
  if(!id||location.hash.startsWith('#recipient-'))return null;
  const response=await fetch('/api/pdd',{headers:{'X-Cargo':'8777','X-Cargo-Space':id},signal:AbortSignal.timeout(8000),credentials:'same-origin',cache:'no-store',redirect:'error'});
  return response.ok?{space:id,known:await response.json()}:null
 }
 ext.runtime.onMessage?.addListener((m,sender,reply)=>{
  if(m.type!=='cargo-plan'||m.origin!==location.origin)return;
  if(m.spaceOnly===true){reply({space:space()});return}
  plan().then(reply,()=>reply(null));
  return true
 });
 document.addEventListener('cargo-xxl-refresh',async()=>{
  const inbox=document.querySelector('#pddInbox');
  if(!inbox||!space())return;
  const order=inbox.dataset.order;
  try{
   const data=await plan();
   const result=data&&await CargoProtocol.send(ext.runtime,'sync',{order,market:inbox.dataset.market||'pdd',alias:inbox.dataset.alias,plan:data});
   inbox.dataset.reply=result?.ok?'ok':result?.empty?'empty':'failed'
  }catch{inbox.dataset.reply='failed'}
  inbox.dispatchEvent(new Event('cargo-xxl-opened'))
 });
 const match=location.hash.match(/^#pdd-import-([a-f0-9-]{36})$/);
 if(!match)return;

 // Use a string value across the isolated content-script boundary.
 for(let n=0;n<150;n++){
  const inbox=document.querySelector('#pddInbox[data-ready="yes"]');
  if(inbox){
   let finish;
   const rows=await CargoProtocol.send(ext.runtime,'receive',{packet:match[1],space:space()},ack=>{finish=ack});
   if(rows?.mismatch){finish?.();inbox.dataset.reply='mismatch';inbox.dispatchEvent(new Event('cargo-xxl-opened'));return}
   const file=rows?.format==='cargo-xxl/dewu-review'&&Array.isArray(rows.orders);
   if(!file&&(!Array.isArray(rows)||!rows.length)){finish?.();return}
   inbox.addEventListener('cargo-xxl-saved',()=>{
    CargoProtocol.send(ext.runtime,'saved',{packet:match[1],space:space()}).catch(()=>{})
   },{once:true});
   const before=CargoProtocol.clock();
   const text=JSON.stringify(file?rows:{format:rows[0]?.market?'cargoxxl/market-1':'cargoxxl/pdd-1',rows});
   const after=CargoProtocol.clock();
   function receipt(){
    if(finish)finish({received:true,dispatchMs:CargoProtocol.clock()-after,jsonMs:after-before,bytes:new TextEncoder().encode(text).length})
   }
   // A string can cross the isolated world without becoming textarea
   // content. Acknowledgment covers receipt only. Saving is still explicit.
   if(inbox.dataset.transfer==='event'&&typeof CustomEvent==='function'){
    const sent=new CustomEvent('cargo-xxl-import',{detail:text,cancelable:true});
    if(!inbox.dispatchEvent(sent)){receipt();return}
   }
   inbox.value=text;
   inbox.dispatchEvent(new Event('input'));
   receipt();return
  }
  await new Promise(done=>setTimeout(done,100))
 }
})();
