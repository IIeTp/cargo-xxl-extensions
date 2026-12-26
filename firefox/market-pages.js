'use strict';
// Pagination stays in the buyer's tab. Only an explicit click starts a walk.
// Keep verified, normalized rows until refresh, account change or handoff.
const CargoPages=(()=>{
 let batch=null;
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const signature=s=>s.page.ids?.slice().sort().join('/')||'';
 const complete=s=>!!signature(s)&&(!s.page.size||
  s.page.size===s.page.matched&&s.page.size===s.page.ids.length);
 function control(forward){
  const direction=forward?'next':'prev';
  const label=forward?/^(下一页|下页|next(?: page)?|следующая(?: страница)?|далее|впер[её]д|[›»>])$/i:
   /^(上一页|上页|prev(?:ious)?(?: page)?|предыдущая(?: страница)?|назад|[‹«<])$/i;
  // 1688 uses open shadow roots. Avoid controls inside order and product cards.
  const scopes=[document.body];
  for(const scope of scopes){
   for(const node of scope.querySelectorAll('*')){
    if(node.shadowRoot)scopes.push(node.shadowRoot);
    if(!node.matches('button,a,[role=button],li,[class*="pagination-next"],[class*="pagination-prev"],.trade-button[class*="headerPage"]'))continue;
    if(node.closest('[hidden],[disabled],[aria-disabled=true],[aria-hidden=true],[data-order-id],order-item,.order-card')||
       node.checkVisibility&&!node.checkVisibility({checkVisibilityCSS:true}))continue;
    const cls=String(node.className);
    const pager=node.closest('.trade-bought-list-header-operate [class*="pageOp"],[class*="pagination" i],[class*="paginator" i],[class*="pager" i]')||
     scope.host?.localName.includes('pagination');
    if(!pager||node.closest('[class*="disabled" i]'))continue;
    const labels=[node.getAttribute('aria-label'),node.getAttribute('title'),node.textContent];
    if(!labels.some(v=>label.test(v?.trim()))&&!new RegExp('(?:pagination|pager)[-_]'+direction+'(?:\\b|_)','i').test(cls))continue;
    const button=node.matches('li')?node.querySelector('button,a')||node:node;
    if(button.disabled||button.getAttribute('aria-disabled')==='true'||button.closest('form')&&button.type==='submit')continue;
    const href=button.getAttribute('href');
    if(href&&!href.startsWith('#')&&!/^javascript:void\(0\);?$/i.test(href))continue;
    return button
   }
  }
 }
 function join(group){
  const rows=new Map(),conflicts=new Set(),issues=[],ids=new Set();
  for(const part of group.parts){
   issues.push(...part.issues);
   for(const id of part.page.ids)ids.add(id);
   for(const card of part.cards){
    const prev=rows.get(card.id);
    if(prev&&JSON.stringify(prev.ready)!==JSON.stringify(card.ready))conflicts.add(card.id);
    rows.set(card.id,card)
   }
  }
  for(const id of conflicts){
   issues.push('Данные заказа № '+rows.get(id).ready.orderId+' различаются на страницах. Позиция исключена.');
   rows.delete(id)
  }
  return {cards:Array.from(rows.values(),CargoMarket.withDelivery),issues,
   page:{...group.parts[group.at].page,loaded:group.parts.length,count:ids.size}}
 }
 async function turn(current,forward,read,active){
  const before=signature(current);
  const controlEl=control(forward);
  if(!controlEl)return null;
  controlEl.click();
  let stable='';
  // Wait for both the rendered rows and the matching list response.
  for(let n=0;n<40&&active();n++){
   await pause(250);
   if(!active())break;
   const page=await read();
   const key=signature(page);
   if(!key||key===before||!complete(page)||current.page.size&&!page.page.size||
     current.page.index&&page.page.index!==current.page.index+(forward?1:-1)){stable='';continue}
   if(stable===key)return page;
   stable=key
  }
  return null
 }
 async function collect(account,read,active,progress){
  batch=null;
  let first=await read();
  if(!complete(first))return 'Дождись полной загрузки страницы и повтори.';
  if(!active())return '';
  // An earlier search or a logistics lookup can leave the tab in the
  // middle. 1688 does not always return the current page number.
  const back=new Set([signature(first)]);
  while(first.page.index!==1&&(first.page.index||control(false))){
   const previous=await turn(first,false,read,active);
   if(!active())return '';
   if(!previous||back.has(signature(previous)))return 'Поиск неполный. Открой первую страницу заказов и повтори.';
   back.add(signature(previous));
   first=previous
  }
  const group={account,parts:[first],at:0};
  batch=group;
  const visited=new Set([signature(first)]),seen=new Set(first.page.ids);
  for(;active()&&batch===group;){
   const part=group.parts[group.at],current=part.page;
   progress(group.parts.length,seen.size,current.total,part.cards);
   if(current.index&&current.index===current.pages||current.total&&seen.size>=current.total)break;
   if(!control(true)){
    if(current.total&&seen.size<current.total)return 'Следующая страница недоступна. Собрана только часть заказов.';
    break
   }
   const next=await turn(part,true,read,active);
   if(!active()||batch!==group)return '';
   if(!next||visited.has(signature(next))||next.page.ids.every(id=>seen.has(id)))
    return 'Список не обновился. Проверь страницу магазина.';
   for(const id of next.page.ids)seen.add(id);
   visited.add(signature(next));group.at=group.parts.push(next)-1;
   await pause(350)
  }
  const total=group.parts[group.at].page.total;
  if(total&&seen.size<total)return 'Поиск неполный. Прочитано заказов · '+seen.size+' из '+total+'. Повтори поиск.';
  return 'Собрано страниц · '+group.parts.length+' · Заказов · '+seen.size
 }
 async function read(account,raw){
  const group=batch;
  const page=await raw();
  if(!group||group!==batch||group.account!==account)return page;
  const at=group.parts.findIndex(p=>signature(p)===signature(page));
  if(at<0||!complete(page)){
   batch=null;
   page.issues.push('Страница изменилась. Загрузи страницы заново.');
   return page
  }
  group.at=at;group.parts[at]=page;
  return join(group)
 }
 // The MTOP call must run on the actual order page, even for an older page.
 function ordered(groups){
  if(!batch)return groups;
  const index=new Map();
  // The list walk finishes on the oldest page. Start logistics in list
  // order, so stale orders cannot exhaust retries before newer purchases.
  batch.parts.forEach((s,i)=>s.page.ids.forEach(id=>{if(!index.has(id))index.set(id,i)}));
  return groups.sort((a,b)=>index.get(a[0])-index.get(b[0]))
 }
 async function focus(id,read,active){
  const group=batch;
  if(!group)return true;
  const to=group.parts.findIndex(p=>p.page.ids.includes(id));
  if(to<0)return false;
  while(group.at!==to){
   const i=group.at+(to>group.at?1:-1);
   const page=await turn(group.parts[group.at],to>group.at,read,active);
   if(!active()||batch!==group||!page||signature(page)!==signature(group.parts[i]))return false;
   group.parts[i]=page;group.at=i
  }
  return true
 }
 return {read,collect,ordered,focus,reset(){batch=null}}
})();
