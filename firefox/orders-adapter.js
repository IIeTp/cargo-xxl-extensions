// @ts-check
'use strict';
// The picker sees the same list and cache lifecycle for each site.
function createOrdersAdapter(market,pdd,pages,doc){
 const seen=new Map();
 function current(account,file,known){
  return market?market.snapshot(account,file,known):pdd.scan(doc,seen)
 }
 function read(account,file=null,known=undefined){
  return market&&!file?pages.read(account,()=>current(account,null,known)):current(account,file,known)
 }
 function clear(){
  seen.clear();
  if(market){pages.reset();market.clear()}
 }
 return {name:market?.name||'Pinduoduo',source:market?.source||'pdd',seen,current,read,clear,
  recheck:async(account,file,known)=>market?read(account,file,known):{cards:pdd.list(doc,seen)}}
}
