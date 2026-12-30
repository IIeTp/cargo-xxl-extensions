// The page API in this test is an in-memory fixture. No shopper or network data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=name=>fs.readFileSync(new URL('../firefox/'+name,import.meta.url),'utf8');
const manifest=JSON.parse(source('manifest.json'));
const api='mtop.taobao.logistics.detailorlist.query';
const id='9100000000000000001',other='9100000000000000002';
const url='https://buyertrade.taobao.com/trade/itemlist/list_bought_items.htm';
const sender={frameId:0,tab:{id:123},url};
const request={type:'taobao-track',orderId:id};
function packet(){
 return {api,v:'1.0',ret:['SUCCESS::ok'],data:{global:{utData:{orderId:id,mailNo:'SF12008999',sellerId:'PRIVATE'}},
  hierarchy:{structure:{packageContainer:['package']}},
  data:{package:{fields:{desc:'书',title:'已签收'}},popupBodyCompony:{fields:{name:'快递',mailNo:'SF12008999',phoneNum:'PRIVATE'}},
   popupBodyAdress:{fields:{desc:'PRIVATE'}}}}}
}
let listen,calls=0,injections=0,reply,rendered=true;
const page={location:new URL(url),document:{getElementById:key=>rendered&&key==='shopOrderContainer_'+id?{}:null},
 window:{lib:{mtop:{request:async options=>{
   calls++;
   assert.equal(options.api,api);
   assert.equal(options.v,'1.0');
   assert.equal(options.type,'GET');
   assert.equal(options.dataType,'jsonp');
   assert.equal(options.needLogin,true);
   assert.equal(options.LoginRequest,true);
   assert.equal(options.ttid,'#t#ip##_h5_web_default');
   assert.equal(options.timeout,20000);
   assert.deepEqual(structuredClone(options.data),{orderId:id});
   return reply
 }}}},URL,setTimeout,clearTimeout};
const browser={runtime:{onMessage:{addListener:fn=>listen=fn}},storage:{session:{}},
 tabs:{onRemoved:{addListener(){}}},scripting:{executeScript:async({target,world,func,args})=>{
  injections++;assert.equal(target.tabId,sender.tab.id);assert.equal(world,'MAIN');
  return [{frameId:0,result:await vm.runInNewContext('('+func.toString()+')(...input)',{...page,input:args})}]
 }}};
vm.runInNewContext(manifest.background.scripts.map(source).join('\n'),{browser,URL,crypto,AbortController,setTimeout,clearTimeout});
const send=(m=request,s=sender)=>new Promise(resolve=>{if(listen(m,s,resolve)!==true)resolve()});
await send(request,{...sender,frameId:1});
await send(request,{...sender,url:'https://air.1688.com/app/ctf-page/trade-order-list/buyer-order-list.html'});
await send({...request,orderId:'1234?a=1'});
assert.equal(injections,0);
reply=packet();
assert.deepEqual(structuredClone(await send()),{orderId:id,tracking:'SF12008999',carrier:'快递',signed:true});
assert.equal(calls,1);
for(const mutate of [
 p=>p.data.global.utData.orderId=other,
 p=>p.data.global.utData.mailNo='SF12000000',
 p=>p.data.hierarchy.structure.packageContainer.push('package2'),
 p=>p.data.data.package2=p.data.data.package,
 p=>p.ret=['FAIL_SYS_USER_VALIDATE::PRIVATE'],
 p=>p.api='unrelated',
 p=>p.data.global.utData.mailNo=p.data.data.popupBodyCompony.fields.mailNo='SF****999'
]){
 reply=packet();mutate(reply);
 const result=await send();
 assert.ok(result?.error);
 assert.ok(!result.tracking&&!JSON.stringify(result).includes('PRIVATE'))
}
rendered=false;
const before=calls;
assert.ok((await send()).error);
assert.equal(calls,before);
console.log('PASS: user-selected Taobao logistics, order matching, ambiguous parcels, no contact details');

rendered=true;
for(const [code,reason] of [['FAIL_BIZ_ORDER_NOT_EXIST','empty'],['FAIL_SYS_SESSION_EXPIRED','login'],['FAIL_SYS_USER_VALIDATE','limited']]){
 reply={api,v:'1.0',ret:[code+'::PRIVATE']};
 assert.deepEqual(structuredClone(await send()),{error:reason})
}
reply=packet();
reply.data.data.popupBodyCompony.fields.mailNo=undefined;
assert.deepEqual(structuredClone(await send()),{error:'empty'});
reply=packet();
reply.data.data.package.fields.title='运输中';
assert.equal((await send()).signed,false);
for(const [code,reason] of [['FAIL_SYS_REQUEST_TIMEOUT','timeout'],['FAIL_SYS_SERVICE_FAULT','service'],
 ['NoSuchOrder','noHistory'],['ParamError','params'],
 ['FAIL_SYS_PARAM_ERROR','params'],['FAIL_SYS_H5_TTID_ERROR','clientId'],['FAIL_SYS_UNKNOWN','failed'],
 ['FAIL_SYS_DATA_PARSE_ERROR','format'],['FAIL_SYS_LOAD_ERROR','network'],
 ['PARSE_JSON_ERROR','format'],['UNEXCEPT_REQUEST','network'],['RGV587_ERROR','limited'],
 ['FAIL_SYS_UNIT_PROTECT','login'],['FAIL_SYS_SERVICE_INNER_FAULT','service'],
 ['ERR_SID_INVALID','login'],['SYSTEM_ERROR','service'],['USER_INPUT_CANCEL','limited'],
 ['FAIL_SYS_ILLEGAL_ACCESS','denied'],['FAIL_SYS_API_NOT_FOUNDED','api'],['FAIL_SYS_FLOW_CONTROL','limited']]){
 reply={api,v:'1.0',ret:[code+'::PRIVATE']};
 assert.deepEqual(structuredClone(await send()),{error:reason})
}
reply=packet();reply.api='another';
assert.deepEqual(structuredClone(await send()),{error:'format'});
assert.ok(!manifest.host_permissions.includes('https://market.m.taobao.com/*'));
reply=Promise.reject({ret:['NoSuchOrder::PRIVATE']});
assert.deepEqual(structuredClone(await send()),{error:'noHistory'});
browser.scripting.executeScript=async()=>{throw Error('PRIVATE')};
assert.deepEqual(structuredClone(await send()),{error:'bridge'});
