'use strict';
// The buyer list or a verified, same-window Taobao logistics viewer.
// This function must be self-contained for scripting.executeScript.
async function taobaoLogistics(orderId,anchor){
 if(!/^[1-9]\d{5,31}$/.test(orderId))return {error:'missing'};
 if(anchor){
  const url=new URL(location.href);
  if(url.origin!=='https://market.m.taobao.com'||url.pathname!=='/app/dinamic/pc-trade-logistics/home.html'||
     url.searchParams.getAll('orderId').length!==1||url.searchParams.get('orderId')!==anchor)return {error:'viewer'};
 }else if(location.origin!=='https://buyertrade.taobao.com'||!location.pathname.startsWith('/trade/itemlist/')||
    !document.getElementById('shopOrderContainer_'+orderId))return {error:'missing'};
 const client=window.lib?.mtop;
 if(typeof client?.request!=='function')return {error:'client'};
 const api='mtop.taobao.logistics.detailorlist.query';
 function failure(packet){
  // Only return a category. MTOP messages may include private data.
  const ret=packet?.ret;
  const code=String((Array.isArray(ret)?ret[0]:ret)||'').split('::')[0];
  if(/VALIDATE|LIMIT|TRAFFIC|FREQUENT|RISK|CAPTCHA|THROTTL|FLOW_CONTROL|RGV587|USER_INPUT/.test(code))return {error:'limited'};
  if(/SESSION|LOGIN|SID_INVALID|UNIT_PROTECT/.test(code))return {error:'login'};
  if(/AUTH|FORBIDDEN|PERMISSION|ILLEGAL_ACCESS|ACCESS_DENIED|TOKEN|SIGN_ERROR/.test(code))return {error:'denied'};
  if(/API_NOT_FOUND|API_NOT_EXIST|API_VERSION/.test(code))return {error:'api'};
  if(/TTID|APPKEY|APP_KEY/.test(code))return {error:'clientId'};
  if(/PARAM|ARGUMENT/.test(code))return {error:'params'};
  if(/SERVICE_(?:INNER_)?FAULT|SERVICE_UNAVAILABLE|SYSTEM_BUSY|SYSTEM_ERROR/.test(code))return {error:'service'};
  if(/DATA_PARSE|INVALID_JSON|PARSE_JSON/.test(code))return {error:'format'};
  if(/TIMEOUT/.test(code))return {error:'timeout'};
  if(/NETWORK|ABORT|REQUEST_ERROR|LOAD_ERROR|UNEXCEPT_REQUEST/.test(code))return {error:'network'};
  if(/NOT_EXIST|NOT_FOUND|NO_LOGISTIC|NO_PACKAGE|EMPTY/.test(code))return {error:'empty'};
  if(/^FAIL_BIZ_/.test(code))return {error:'business'};
  if(!code)return {error:'sdk'};
  return {error:'failed'}
 }
 let timer;
 try{
  const result=await Promise.race([
   new Promise((resolve,reject)=>{
    // The desktop logistics viewer uses the site's JSONP transport, unlike
    // the order list. MTOP manages the request and parses the response.
    const task=client.request({api,v:'1.0',type:'GET',dataType:'jsonp',needLogin:true,LoginRequest:true,
     data:{orderId},timeout:10000},resolve,reject);
    if(typeof task?.then==='function')task.then(resolve,reject)
   }),
   new Promise(resolve=>{timer=setTimeout(()=>resolve(null),12000)})
  ]);
  if(!result)return {error:'timeout'};
  if(!/^SUCCESS(?:$|::)/.test(result.ret?.[0]))return failure(result);
  if(result.api!==api||result.v!=='1.0')return {error:'format'};
  const info=result.data?.global?.utData,cells=result.data?.data;
  if(!info&&!cells?.package&&!cells?.popupBodyCompony)return {error:'empty'};
  if(info?.orderId!==orderId)return {error:'mismatch'};
  const carrier=cells?.popupBodyCompony?.fields,parcel=cells?.package?.fields;
  if(!carrier?.mailNo||!info.mailNo)return {error:'empty'};
  const packages=result.data?.hierarchy?.structure?.packageContainer;
  if(!parcel||!Array.isArray(packages)||packages.length!==1||packages[0]!=='package'||
     Object.keys(cells).some(k=>/^(?:package|popupBodyCompony)[_-]?\d/.test(k)))return {error:'ambiguous'};
  const tracking=carrier.mailNo;
  if(typeof tracking!=='string'||tracking!==info.mailNo||!/^[a-zA-Z0-9]{6,48}$/.test(tracking))return {error:'mismatch'};
  const name=typeof carrier.name==='string'?carrier.name.trim():'';
  // Never send the address, phone, route text or raw payload to the extension.
  return {orderId,tracking:tracking.toUpperCase(),carrier:name.length<=96&&!/[\x00-\x1f\x7f]/.test(name)?name:'',
   signed:['已签收','已妥投','已收货'].includes(parcel.title)}
 }catch(error){return failure(error)}
 finally{clearTimeout(timer)}
}
