import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto,createHash} from 'node:crypto';
const source=file=>fs.readFileSync(new URL('../firefox/'+file,import.meta.url),'utf8');
const manifest=JSON.parse(source('manifest.json'));
manifest.content_scripts.push(...JSON.parse(fs.readFileSync(new URL('../firefox/readers.json',import.meta.url))));
for(const [host,shop,prefix] of [['buyertrade.taobao.com','taobao','tb'],['air.1688.com','1688','a8']]){
 const spec=manifest.content_scripts.find(script=>script.matches[0].includes(host));
 assert.ok(spec&&spec.js.includes('market.js'));
 const ctx=vm.createContext({location:{hostname:host},crypto:webcrypto,TextEncoder,URL});
 for(const name of spec.js.slice(0,2))vm.runInContext(source(name),ctx);
 const adapter=vm.runInContext('CargoMarket',ctx);
 assert.equal(adapter.parse('{"oid":98765432109876543210}').oid,'98765432109876543210');
 const file=shop==='taobao'?{trades_bought_get_response:{trades:{trade:[{
  tid:'10000001',created:'2026-03-09 16:04:23',status:'WAIT_BUYER_CONFIRM_GOODS',payment:'12.20',
  orders:{order:[{oid:'20000002',title:'衬衣',num:1,payment:'12.20',invoice_no:'SF120001'}]}
 }]}}}:{baseInfo:{idOfStr:'10000001',createTime:'20260902214537000+0800',status:'waitbuyerreceive'},
 productItems:[{subItemIDString:'20000002',name:'衬衣',quantity:1,itemAmount:'12.20'}]};
 const result=await adapter.snapshot('main',file);
 assert.equal(result.cards.length,1,JSON.stringify(result.issues));
 const first=result.cards[0].ready;
 const hash=createHash('sha256').update(shop+'/main/10000001/20000002').digest('hex').slice(0,32);
 assert.equal(first.id,prefix+'-'+hash);
 assert.equal(first.cny,1220);
 assert.equal(first.market,shop);
 assert.notEqual((await adapter.snapshot('second',file)).cards[0].id,first.id);
 await assert.rejects(adapter.snapshot('a/b',file))
}
console.log('PASS: shared marketplace packet identity, real adapters and account boundaries');
