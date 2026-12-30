import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const load=name=>fs.readFileSync(new URL('../firefox/'+name+'.js',import.meta.url),'utf8');
const channel=vm.runInNewContext(load('protocol')+'\nCargoProtocol');
for(const invalid of [null,{},[],{type:'constructor'},{type:'get',rows:[{}]},{type:'put',rows:'broken'},
 {type:'receive',packet:45},{type:'edit',id:[]},{type:'sync',plan:null}])assert.equal(channel.accepts(invalid),false);
assert.throws(()=>channel.message('unknown'));
assert.equal(channel.message('deliver',{origin:'http://127.0.0.1:8777'}).type,'deliver');
assert.equal(channel.failure('quota').tooLarge,true);
assert.equal(channel.failure('storage').tooLarge,undefined);
const adapter=vm.runInNewContext(load('orders-adapter')+'\ncreateOrdersAdapter');
let clean=0;
for(const m of [null,{source:'taobao',name:'Taobao',snapshot:(account,file)=>({cards:[file||account]}),clear:()=>clean++}]){
 const reader=adapter(m,{scan:()=>({cards:['pdd']})},{read:(id,f)=>f(),reset:()=>clean++},{});
 assert.equal((await reader.read('main')).cards[0],m?'main':'pdd');
 reader.clear();
}
assert.equal(clean,2);
console.log('PASS: shared messages, rejection of malformed parameters, storage errors, shop adapters.');
