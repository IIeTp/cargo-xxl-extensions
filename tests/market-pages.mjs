import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {parseHTML}=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2])).href:'linkedom');
const src=fs.readFileSync(new URL('../firefox/market-pages.js',import.meta.url),'utf8');
for(const shadow of [false,true]){
 const {document}=parseHTML('<html><body><aside></aside><order-item><button>下一页</button></order-item></body></html>');
 const container=document.querySelector('aside');
 const nav=shadow?container.attachShadow({mode:'open'}):container;
 nav.innerHTML='<div class="pagination"><button>上一页</button><button>下一页</button></div>';
 const [prev,next]=nav.querySelectorAll('button');
 let current=0,advances=0;
 prev.onclick=()=>current--;
 next.onclick=()=>{advances++;current++};
 const market={withDelivery:card=>card};
 const pages=vm.runInNewContext(src+'\nCargoPages',{CargoMarket:market,document,setTimeout:fn=>setImmediate(fn)});
 const part=(ids,index)=>({page:{index,ids,pages:3,total:4,matched:ids.length,size:ids.length},
  cards:ids.map(id=>({id,ready:{orderId:id}})),issues:[]});
 const data=[part(['1','2'],1),part(['2','3'],2),part(['4'],3)];
 const read=async()=>data[current];
 const collect=()=>pages.collect('main',read,()=>true,()=>{});
 await collect();
 assert.equal(advances,2);
 const all=await pages.read('main',read);
 assert.equal(all.cards.length,4);
 assert.equal(all.page.loaded,3);
 assert.deepEqual(pages.ordered([['1'],['4'],['3']]),[['1'],['3'],['4']]);
 assert.equal(await pages.focus('1',read,()=>true),true);
 assert.equal(current,0);
 assert.equal((await pages.read('second',read)).cards.length,2);
 pages.reset();
 assert.equal((await pages.read('main',read)).cards.length,2);
 next.disabled=true;await collect();assert.equal(advances,2);
 next.disabled=false;next.onclick=()=>advances++;
 assert.match(await collect(),/не обновился/);
 assert.equal(advances,3);
 nav.innerHTML='<div class="pagination"><a href="https://other.invalid">下一页</a></div>';
 assert.match(await collect(),/недоступна/);
 assert.equal(current,0);
 // Start on a middle page. Some shops only provide the total count.
 nav.replaceChildren(prev,next);
 const pager=document.createElement('div');pager.className='pagination';
 nav.append(pager);pager.append(prev,next);
 if(shadow)for(const page of data)delete page.page.index;
 const show=i=>{current=i;prev.disabled=i===0;next.disabled=i===2};
 prev.onclick=()=>show(current-1);
 next.onclick=()=>show(current+1);
 show(1);
 await collect();
 const complete=await pages.read('main',read);
 assert.deepEqual(Array.from(complete.cards,c=>c.id),['1','2','3','4']);
 assert.equal(complete.page.loaded,3);
 assert.equal(await pages.focus('1',read,()=>true),true);
 assert.equal(current,0)
}
console.log('PASS: next/previous, open shadow roots, duplicates, disabled/foreign controls and stalled pages');
