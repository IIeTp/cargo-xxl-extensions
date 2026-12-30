// @ts-check
'use strict';
/**
 * @typedef {'pdd'|'1688'|'taobao'|'dewu'} Shop
 * @typedef {{id:string,market?:Shop,account?:string}} CargoRow
 * @typedef {{space:string,known:Record<string,object>}} ImportPlan
 * @typedef {{id:string,rows:CargoRow[],time:number,market?:Shop,origin?:string,space?:string}} Draft
 * @typedef {{code:string,error:string,tooLarge?:boolean}} CargoFailure
 * @typedef {{ok?:boolean,changed?:boolean,error?:string,code?:string}} TransferResult
 * @typedef {{diagnostics:[{action:string},{enabled:boolean,capacity:number,rows:object[],usage:{limit:number,used:number}}],
 * timing:[{token:string,elapsed:number,received?:boolean,jsonMs?:number,bytes?:number,dispatchMs?:number},void],
 * settings:[{},boolean],sample:[{operation:string,elapsed:number,networkMs?:number},void],get:[{},Draft|null],put:[{rows:CargoRow[],started?:number,space?:string,origin?:string,delivery?:object},Draft|CargoFailure],
 * edit:[{id:string},boolean],clear:[{},boolean],plan:[{},ImportPlan|null],intent:[{},boolean],
 * destination:[{},string],deliver:[{origin:string},TransferResult],receive:[{packet:string,space?:string},CargoRow[]|object|null],
 * saved:[{packet:string,space?:string},boolean],sync:[{plan:ImportPlan,market?:Shop,order?:string,alias?:string},TransferResult],
 * 'dewu-target':[{tabId?:number},{origin:string,space?:string,error?:string}],
 * cancel:[{operation:string,tabId?:number},boolean],
 * 'dewu-transfer':[{tabId?:number,requestId?:string,started?:number,origin:string,space?:string,file:object},TransferResult],
 * 'open-orders':[{market:Shop},boolean],'taobao-track':[{orderId:string},object],uiFont:[{},ArrayBuffer|null]}} CargoCalls
 */
const CargoProtocol=(()=>{
 let measuring=false;
 const clock=()=>globalThis.performance?.now()??Date.now();
 const fields={
  settings:{},diagnostics:{action:'string'},sample:{operation:'string',elapsed:'number',networkMs:'?number'},
  timing:{token:'string',elapsed:'number',received:'?boolean',jsonMs:'?number',bytes:'?number',dispatchMs:'?number'},
  get:{},put:{rows:'array',started:'?number',space:'?string',origin:'?string',delivery:'?object'},edit:{id:'string'},clear:{},plan:{},
  intent:{},destination:{},deliver:{origin:'string'},receive:{packet:'string',space:'?string'},saved:{packet:'string',space:'?string'},
  sync:{plan:'object',market:'?string',order:'?string',alias:'?string'},
  'dewu-target':{tabId:'?number'},cancel:{operation:'string',tabId:'?number'},
  'dewu-transfer':{tabId:'?number',requestId:'?string',started:'?number',origin:'string',space:'?string',file:'object'},
  'open-orders':{market:'?string'},'taobao-track':{orderId:'string'},uiFont:{}
 };
 // Verify the shape at both ends. Sender, origin, shop and ownership checks stay in the receiver.
 function accepts(value){
  if(!value||typeof value.type!=='string'||!Object.hasOwn(fields,value.type))return false;
  const schema=fields[value.type];
  if(Object.keys(value).some(k=>k!=='type'&&!Object.hasOwn(schema,k)))return false;
  for(const [key,expected] of Object.entries(schema)){
   const v=value[key];
   if(expected.startsWith('?')&&v==null)continue;
   if(v==null||(Array.isArray(v)?'array':typeof v)!==expected.replace('?',''))return false
  }
  return true
 }
 /** @template {keyof CargoCalls} K
  * @param {K} type
  * @param {CargoCalls[K][0]} data
  */
 function message(type,data){
  const value={...data,type};
  if(!accepts(value))throw TypeError('Неверные параметры сообщения Cargo XXL');
  return value
 }
 /** @template {keyof CargoCalls} K
  * @param {typeof chrome.runtime} runtime
  * @param {K} type
  * @param {CargoCalls[K][0]} data
  * @param {((finish:Function)=>void)} [onTiming]
  * @returns {Promise<CargoCalls[K][1]>}
  */
 async function send(runtime,type,data,onTiming=undefined){
  const start=clock();
  const reply=await runtime.sendMessage(message(type,data));
  if(!reply?.timingId){
   if(type!=='cancel')measuring=false;
   return reply
  }
  measuring=true;
  const elapsed=clock()-start;
  const finish=(extra={})=>runtime.sendMessage(message('timing',{token:reply.timingId,elapsed,...extra})).catch(()=>{});
  if(onTiming)onTiming(finish);else finish();
  return reply.value
 }
 function sample(runtime,operation,elapsed,networkMs=0){
  if(measuring)runtime.sendMessage(message('sample',{operation,elapsed,networkMs})).catch(()=>{})
 }
 const errors={
  quota:'Не хватило памяти расширения. Скачай выбранные заказы или сократи период.',
  storage:'Не удалось записать данные в хранилище браузера. Повтори попытку или скачай JSON.',
  server:'Сервер изменился. Начни выбор заказов заново.',
  cancelled:'Операция остановлена.',offline:'Нет связи. Проверь адрес и запусти сервер Cargo XXL.',
  space:'Рабочее пространство изменилось. Снова открой предпросмотр.'
 };
 /** @param {keyof errors} code @returns {CargoFailure} */
 function failure(code){return {code,error:errors[code],...(code==='quota'?{tooLarge:true}:{})}}
 return Object.freeze({message,send,accepts,failure,clock,sample,setMeasuring:value=>{measuring=value===true}})
})();
