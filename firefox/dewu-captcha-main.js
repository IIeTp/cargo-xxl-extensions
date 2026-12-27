'use strict';
// Main-world bridge for the public Dewu captcha page. It only forwards
// pixJS calls to the extension page and replays host callbacks back into the
// page. It never performs network requests or touches credentials.
(()=>{
 const SOURCE='cargo-dewu-captcha',HOST='cargo-dewu-captcha-host';
 const METHODS=['c','f','r','vc','webpCheck','webpError'];
 const queue=[];
 let timer=0;
 function postCallback(callback,data){
  const target=window[callback];
  if(typeof target!=='function')return false;
  try{target.call(window,data)}catch{}
  return true
 }
 function flush(){
  while(queue.length){
   const item=queue[0];
   if(!postCallback(item.callback,item.data))break;
   queue.shift()
  }
  if(queue.length)schedule();
 }
 function schedule(){
  if(timer||typeof setTimeout!=='function')return;
  timer=setTimeout(()=>{timer=0;flush()},10)
 }
 function receive(event){
  const message=event&&event.data;
  if(!message||typeof message!=='object'||message.source!==HOST)return;
  if(typeof message.callback!=='string'||!message.callback)return;
  queue.push({callback:message.callback,data:message.data});
  flush()
 }
 function send(method,arg){
  const parent=window.parent;
  if(!parent||typeof parent.postMessage!=='function')return;
  try{parent.postMessage({source:SOURCE,method,arg},'*')}catch{}
 }
 const pixJS={};
 for(const method of METHODS)pixJS[method]=arg=>send(method,arg);
 try{
  Object.defineProperty(window,'pixJS',{value:pixJS,writable:true,configurable:true})
 }catch{
  try{window.pixJS=pixJS}catch{}
 }
 if(typeof window.addEventListener==='function'){
  window.addEventListener('message',receive);
  window.addEventListener('DOMContentLoaded',flush);
  window.addEventListener('load',flush)
 }
})();
