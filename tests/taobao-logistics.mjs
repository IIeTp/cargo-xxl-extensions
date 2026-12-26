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
   assert.deepEqual(structuredClone(options.data),{orderId:id});
   return reply
 }}}},URL,setTimeout,clearTimeout};
const browser={runtime:{onMessage:{addListener:fn=>listen=fn}},storage:{session:{}},
 tabs:{onRemoved:{addListener(){}}},scripting:{executeScript:async({target,world,func,args})=>{
  injections++;assert.equal(target.tabId,sender.tab.id);assert.equal(world,'MAIN');
  return [{frameId:0,result:await vm.runInNewContext('('+func.toString()+')(...input)',{...page,input:args})}]
 }}};
vm.runInNewContext(manifest.background.scripts.map(source).join('\n'),{browser,URL,crypto,setTimeout,clearTimeout});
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
// One official viewer can run two distinct, explicitly selected lookups.
const viewerBase='https://market.m.taobao.com/app/dinamic/pc-trade-logistics/home.html';
assert.ok(manifest.host_permissions.includes('https://market.m.taobao.com/*'));
const tab={id:178,url:viewerBase+'?orderId='+id+'&entrance=pc',status:'complete',windowId:5};
const buyer={...sender,tab:{id:123,windowId:5}};
let opens=0,available=[],lookups=0;
browser.tabs.query=async filter=>{assert.equal(filter.windowId,5);return available};
browser.tabs.get=async n=>{assert.equal(n,tab.id);return tab};
browser.tabs.create=async opts=>{
 assert.equal(opts.active,false);assert.equal(opts.url,tab.url);assert.equal(opts.windowId,5);
 opens++;available=[tab];return tab
};
const viewerPage={...page,location:new URL(tab.url),document:{},window:{lib:{mtop:{request:async opts=>{
 lookups++;
 const value=packet();
 value.data.global.utData.orderId=opts.data.orderId;
 return value
}}}}};
browser.scripting.executeScript=async({target,world,func,args})=>{
 assert.equal(target.tabId,tab.id);assert.equal(world,'MAIN');
 return [{frameId:0,result:await vm.runInNewContext('('+func.toString()+')(...input)',{...viewerPage,input:args})}]
};
const via=(orderId,anchor=id)=>send({...request,orderId,anchor},buyer);
assert.equal((await via(other)).error,'viewer');
assert.equal(opens,0);
assert.equal((await via(id)).orderId,id);
assert.equal((await via(other)).orderId,other);
assert.equal(opens,1);assert.equal(lookups,2);
viewerPage.location=new URL(tab.url.replace(id,other));
assert.equal((await via(other)).error,'viewer');
viewerPage.location=new URL(tab.url.replace('market.m.','other.'));
assert.equal((await via(other)).error,'viewer');
assert.equal(lookups,2);
assert.equal(await via(other,'oops'),undefined);
available=[{...tab,url:tab.url+'&orderId='+other}];
assert.equal((await via(other)).error,'viewer');
assert.equal(opens,1);
browser.scripting.executeScript=async()=>{throw Error('PRIVATE')};
assert.deepEqual(structuredClone(await send()),{error:'bridge'});
