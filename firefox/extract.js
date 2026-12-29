'use strict';
// Reconcile structured orders with rendered product and order fields. Keep the order total in hundredths of CNY.
var CargoPdd=(()=>{
 function clean(value){
  const text=String(value||'').trim();
  return /[^\S ]|  /u.test(text)?text.replace(/\s+/gu,' '):text
 }
 // Reading innerText forces layout. Only composite fields need rendered text
 // (e.g. the paid amount beside a hidden list price).
 const rendered=node=>node?.firstElementChild&&node.innerText||node?.textContent;
 const content=node=>clean(rendered(node));
 const titleSel='[data-test="商品名称"]';
 // The paid label must be unambiguous. Never choose between two totals
 // based on which one happens to match the structured response.
 function cents(value){
  const text=String(value||''),start=text.indexOf('实付');
  if(start<0||text.indexOf('实付',start+2)>=0)return 0;
  const match=text.match(/实付\s*[:：]?\s*[,，]?\s*[¥￥]?\s*(\d{1,7})(?:\.(\d{1,2}))?(?![.\d,])/u);
  return match?Number(match[1])*100+Number((match[2]||'').padEnd(2,'0')):0
 }
 const visibility={checkOpacity:true,checkVisibilityCSS:true};
 const ignored='s,del,strike,[hidden],script,style,[data-test="商品名称"],[data-test="店铺名称"]';
 function usable(element,fields){
  // Only the ancestor selector is stable for this layout. A stylesheet
  // change can alter visibility without replacing any nodes.
  const allowed=fields?.allowed;
  if(!allowed||allowed.get(element)!==fields){
   if(element.closest(ignored))return false;
   allowed?.set(element,fields)
  }
  return element.checkVisibility?.(visibility)!==false
 }
 function paidAmount(card,fields){
  // A complete trailing line or two adjacent leaves need no tree walk.
  // Count label starts: hidden text can split another visible 实付 in two.
  const line=card.lastChild,leaf=line?.firstChild;
  if(leaf?.nodeType===3&&leaf===line.lastChild){
   const label=line.previousSibling,part=label?.firstChild;
   const single=leaf.data.includes('实付');
   if(single||part?.nodeType===3&&part===label.lastChild&&part.data.trim()==='实付'){
    const raw=card.textContent;
    if(raw.indexOf('实')===raw.lastIndexOf('实')&&usable(line,fields)&&(single||usable(label,fields)))
     return cents(single?leaf.data:'实付'+leaf.data)
   }
  }
  // Other layouts split the label, currency and fractional digits.
  // Restrict visibility checks to text from the first possible label.
  let nodes=fields?.priceNodes;
  if(!nodes){
   const walker=card.ownerDocument.createTreeWalker(card,4); // SHOW_TEXT
   nodes=[];
   for(let node=walker.nextNode();node;node=walker.nextNode())nodes.push(node);
   if(fields)fields.priceNodes=nodes
  }
  let text='',lastVisible,priorVisible;
  for(let i=0;i<nodes.length;i++){
   const node=nodes[i];
   const part=node.data;
   if(!text&&!part.includes('实'))continue;
   // A final action caption cannot extend the amount or add a second
   // label. Earlier text still matters because it can separate digits.
   if(i===nodes.length-1&&!/[0-9.,实付]/.test(part))break;
   // Currency and cents often share one element around a bold integer.
   // Visibility is valid only for this synchronous read of the card.
   const parent=node.parentElement;
   if(parent!==lastVisible&&parent!==priorVisible){
    if(!usable(parent,fields))continue;
    priorVisible=lastVisible;
    lastVisible=parent
   }
   // A following counter must not become a third decimal digit.
   if(/^\d/.test(part)&&/\.\d{2}$/.test(text))text+=' ';
   text+=part
  }
  return cents(text)
 }
 const imagePrefix='https://img.pddpic.com/';
 function image(img){
  const src=img?.currentSrc||img?.getAttribute('src');
  if(!src)return '';
  // The browser normally supplies an absolute currentSrc. The exact prefix
  // includes the slash after the hostname. Resolve other forms explicitly.
  let path;
  if(src.startsWith(imagePrefix)){
   const end=src.search(/[?#]/);
   path=src.slice(imagePrefix.length,end<0?undefined:end)
  }else{
   try{
    const url=new URL(src,'https://mobile.yangkeduo.com/');
    if(!['https://img.pddpic.com','https://himg.pddugc.com','https://t00img.yangkeduo.com'].includes(url.origin)||
       url.username||url.password)return '';
    path=url.pathname.slice(1)
   }catch{return ''}
  }
  return /^[\w.-][\w./-]{2,511}$/.test(path)&&!path.includes('..')&&!path.includes('//')?path:''
 }
 // An identical repurchase must not inherit the first order's refund.
 const keyFor=(path,name,sku,qty,cny,status)=>JSON.stringify([path,name,sku,qty,cny,status==='退款成功']);
 const productKey=({path,original,sku,qty})=>JSON.stringify([path,original,sku,qty]);
 function chinaTime(time){
  if(!Number.isSafeInteger(time)||time<1420070400||time>4102444799)return '';
  return new Date(time*1000+8*3600000).toISOString().slice(0,19).replace('T',' ')
 }
 // Only full reads share this immutable index. A scrolling reader has
 // its own maps because it extends them with newly received rows.
 const lastFull=new WeakMap();
 function readPage(doc,previous){
  let index=new Map(),dates=new Map(),byId=new Map(),cursor='',expected=null,invalid=false;
  const chunks=[];
  function state(event){
   const parts=typeof event.detail==='string'&&event.detail.match(/^(\d+):(\d+):(\d+)$/);
   if(!parts||expected!==null||chunks.length){invalid=true;return}
   const [,revision,size,skip]=parts;
   cursor=revision+':'+size;
   expected=Number(size);
   if(Number(skip)>0){
    if(previous?.cursor!==revision+':'+skip||previous.dates.size!==Number(skip)){invalid=true;return}
    index=previous.index;dates=previous.dates;byId=previous.byId
   }
  }
  function receive(event){
   const data=event.detail;
   if(typeof data!=='string'||data.length>1500000){invalid=true;return}
   if(!invalid)chunks.push(data)
  }
  function decode(data){
   if(invalid)return;
   try{
    const rows=JSON.parse(data);
    if(!Array.isArray(rows)){invalid=true;return}
    for(const r of rows){
     if(!r||typeof r.id!=='string'||!/^\d{6}-\d{10,24}$/.test(r.id))continue;
     if(dates.has(r.id)){invalid=true;return}
     r.date=chinaTime(r.time);
     byId.set(r.id,r);
     dates.set(r.id,r.date.slice(0,10));
     if(!r.path||typeof r.original!=='string'||typeof r.sku!=='string'||
        !Number.isInteger(r.qty)||!Number.isInteger(r.cny))continue;
     const key=keyFor(r.path,clean(r.original),clean(r.sku),r.qty,r.cny,r.prompt);
     if(!index.has(key))index.set(key,[]);
     index.get(key).push(r)
    }
   }catch{invalid=true}
  }
  doc.addEventListener('cargo-xxl-list-state',state);
  doc.addEventListener('cargo-xxl-list',receive);
  try{
   const type='cargo-xxl-read-list';
   doc.dispatchEvent(previous?.cursor?new doc.defaultView.CustomEvent(type,{detail:previous.cursor}):new Event(type))
  }catch{invalid=true}
  finally{
   doc.removeEventListener('cargo-xxl-list',receive);
   doc.removeEventListener('cargo-xxl-list-state',state)
  }
  // A revision and length alone cannot establish that the data is current.
  // Refresh and transfer still read every message and rescan the live cards.
  if(previous===undefined){
   const last=lastFull.get(doc);
   if(!invalid&&cursor&&last?.page.cursor===cursor&&chunks.length===last.chunks.length&&
      chunks.every((data,i)=>data===last.chunks[i]))return last.page;
   lastFull.delete(doc)
  }
  for(const data of chunks)decode(data);
  // Reject truncated chunks, duplicate IDs and invalid offsets. The next
  // poll must rebuild the index rather than continuing a partial response.
  if(invalid||expected!==null&&expected!==dates.size)
   return {index:new Map(),dates:new Map(),byId:new Map(),cursor:'',invalid:true};
  if(cursor&&cursor===previous?.cursor&&dates===previous.dates)return previous;
  const page={index,dates,byId,cursor};
  if(previous===undefined&&cursor)lastFull.set(doc,{page,chunks});
  return page
 }
 function statusIssue(status){
  if(/待付款/.test(status))return 'В списке Pinduoduo указан статус «Ожидает оплаты». Проверь, обновился ли список.';
  if(/取消|关闭/.test(status))return 'Pinduoduo отмечает отмену или закрытие заказа. Проверь статус в магазине.';
  if(/退款|退货|售后/.test(status))return 'Есть отметка о возврате или споре. Для импорта нужен подтверждённый итог возврата.';
  return ''
 }
 function fromList(item,r,unique){
  if(r.different)return {reason:'Не совпадают суммы или формат цены в данных Pinduoduo. Сверь фактическое списание.'};
  // Only a completed refund, independently confirmed by the card and the
  // list response, is a historical payment. An open claim is not a refund.
  const refunded=item.status==='退款成功'&&r.status===7&&r.pay===4&&r.prompt==='退款成功';
  if(!refunded){
   const issue=statusIssue(item.status)||statusIssue(r.prompt);
   if(issue)return {reason:issue};
   if(![2,3,4].includes(r.status))return {reason:'Неизвестный статус заказа в списке ('+
    (Number.isInteger(r.status)?r.status:'код отсутствует')+'). Обнови список Pinduoduo.'};
   if(r.pay!=null&&r.pay!==2)return {reason:'Не удалось подтвердить оплату по коду Pinduoduo ('+
    (Number.isInteger(r.pay)?r.pay:'неизвестен')+'). Проверь статус в магазине.'}
  }
  const date=r.date;
  if(!date)return {reason:'Нет даты заказа'};
  const tracking=typeof r.tracking==='string'?r.tracking.replace(/\s/g,''):'';
  if(tracking&&!/^[A-Za-z0-9]{6,48}$/.test(tracking))return {reason:'Неоднозначный трек-номер'};
  const carrier=typeof r.carrier==='string'&&r.carrier.length<=96?clean(r.carrier):'';
  const {path,original,sku,qty,cny}=item;
  const signed=/已签收|已妥投/.test(r.prompt)||unique&&/已签收|已妥投/.test(item.status);
  const stage=refunded?'refunded':signed?'signed':({2:'waiting',3:'transit',4:'completed'})[r.status];
  const ready={id:r.id,date,original,sku,qty,path,cny,tracking,carrier,paid:true,stage};
  for(const key of ['goodsId','skuId'])if(typeof r[key]==='string'&&/^\d{1,32}$/.test(r[key]))ready[key]=r[key];
  return {reason:'',ready}
 }
 // Cache structure, never displayed text. A selector change, insertion or
 // move invalidates the element and text references, even in this turn.
 const layouts=new WeakMap();
 function cardLayout(doc){
  const prior=layouts.get(doc);
  if(prior){
   prior.changed(prior.observer.takeRecords());
   if(layouts.get(doc)===prior){
    if(!prior.names){
     prior.names=doc.querySelectorAll(titleSel);
     prior.fields=Array.from(prior.names,name=>prior.retained.get(name));
     prior.retained=null
    }
    return prior
   }
  }
  const layout={names:doc.querySelectorAll(titleSel),fields:[]};
  const Observer=doc.defaultView?.MutationObserver;
  if(!Observer||!layout.names.length)return layout;
  layout.allowed=new WeakMap();
  layout.clear=()=>{
   layout.observer.disconnect();
   if(layouts.get(doc)===layout)layouts.delete(doc)
  };
  layout.changed=changes=>{
   if(!changes.length)return;
   const parent=changes[0].target;
   // Only retain direct siblings of the changed nodes. A reinserted card
   // may have been edited off the page, even if its identity is unchanged.
   if(!layout.names||changes.some(m=>m.type!=='childList'||m.target!==parent))return layout.clear();
   const added=new Set();
   for(const m of changes)for(const node of m.addedNodes)added.add(node);
   layout.retained=new WeakMap();
   for(let i=0;i<layout.fields.length;i++){
    const row=layout.fields[i];
    if(row?.statusNode&&row.card.parentElement===parent&&!added.has(row.card))
     layout.retained.set(layout.names[i],row)
   }
   layout.names=null;
   layout.fields=[]
  };
  layout.observer=new Observer(layout.changed);
  layout.observer.observe(doc,{subtree:true,childList:true,attributes:true,attributeFilter:['data-test','hidden']});
  layouts.set(doc,layout);
  return layout
 }
 function cardFields(name,doc,seen){
  let card=name.parentElement,statusNode;
  while(card&&card!==doc.body){
   statusNode=card.querySelector('[data-test="订单状态"]');
   if(statusNode)break;
   card=card.parentElement
  }
  if(!statusNode)return {card:name};
  if(seen.has(card))return null;
  return {card,statusNode,quantity:name.closest('p')?.nextElementSibling,
   img:card.querySelector('[data-test="商品图片"]')?.querySelector('img'),multiple:card.querySelectorAll(titleSel).length!==1}
 }
 function parseCard(name,fields){
  const {card,statusNode,quantity,img,multiple}=fields;
  if(!statusNode)return {card:name,item:{original:content(name)},reason:'Не найден статус в карточке. Дождись загрузки заказов и обнови список.'};
  const status=content(statusNode);
  const q=content(quantity).match(/^[×xX]\s*(\d+)\s*[,，]?\s*(.*)$/u);
  const path=image(img);
  const cny=paidAmount(card,fields),original=content(name),qty=Number(q?.[1]),sku=q?.[2]||'';
  const item={original,sku,qty,path,cny,status},key=keyFor(path,original,sku,qty,cny,status);
  let reason='';
  // 待评价 asks for a review. Keep payment and shipment checks in fromList.
  if(!/^(退款成功|交易成功|已完成|待评价|待发货|待收货|已发货|运输中|已签收|已妥投|商家已发货)$/.test(status))
   reason=statusIssue(status)||'Незнакомый статус карточки «'+status.slice(0,60)+'». Проверь его в Pinduoduo.';
  else if(multiple)reason=multipleReason;
  else if(!cny||cny>999999999)reason='Не удалось однозначно прочитать сумму «实付» в карточке. Проверь итог оплаты.';
  else if(!path)reason='Не удалось прочитать ссылку на фото. Дождись загрузки изображений и обнови список.';
  else if(!Number.isInteger(qty)||qty<1||qty>9999)reason='Не удалось прочитать количество товара в карточке.';
  else if(!original||original.length>512||sku.length>512)reason='Пустое название или слишком длинное описание товара.';
  return {card,item,key,reason}
 }
 // Preserve earlier rows across virtualised pages. Always rebuild counts
 // for the current page so newly duplicated products remain ambiguous.
 function scan(doc,seenCards=new Map(),memo=null,page=readPage(doc)){
  const {index:records,dates}=page,seen=new Set(),counts=new Map(),skipped=[];
  const mismatches=new Set();
  const layout=cardLayout(doc),names=layout.names;
  for(let i=0;i<names.length;i++){
   const name=names[i];
   let parsed=memo?.rows.get(name);
   if(!parsed){
    let fields=layout.fields[i];
    if(!fields){
     fields=cardFields(name,doc,seen);
     if(!fields)continue;
     fields.allowed=layout.allowed;
     layout.fields[i]=fields
    }
    parsed=parseCard(name,fields);
    if(memo){
     memo.rows.set(name,parsed);
     memo.parents.add(parsed.card.parentElement)
    }
   }
   const {card,item,key,reason}=parsed;
   seen.add(card);
   if(!records.has(key))mismatches.add(productKey(item));
   if(reason){
    if(!counts.has(key))seenCards.delete(key);
    skipped.push({item,key,reason,ready:null});continue
   }
   const count=(counts.get(key)||0)+1;counts.set(key,count);
   const prior=seenCards.get(key);
   if(prior?.item!==item||prior.count<count)seenCards.set(key,{item,count:Math.max(count,prior?.count||0)})
  }
  const entries=[];
  for(const [key,{item,count}] of seenCards){
   // A price can change in the DOM before the next list response arrives.
   // Do not recover the old price from the virtual scrolling history.
   if(!counts.has(key)&&(!records.has(key)||mismatches.size&&mismatches.has(productKey(item)))){
    seenCards.delete(key);
    continue
   }
   const rows=records.get(key)||[];
   if(rows.length!==count){
    entries.push({item,key,count,reason:rows.length?'Не удалось различить одинаковые покупки. Загрузи все повторы товара.':'Нет точного совпадения в данных списка. Обнови страницу и повтори поиск.',ready:null});
    continue
   }
   for(const r of rows){
    // A scroll may append a new batch while preserving old card and
    // response objects. Check multiplicity first: a new identical purchase
    // changes how a signed status can be attributed.
    const unique=rows.length===1;
    const prior=unique&&memo?.matches.get(r);
    if(prior&&prior.item===item){entries.push(prior);continue}
    const entry={item,id:r.id,ready:null,...fromList(item,r,unique)};
    if(memo&&unique)memo.matches.set(r,entry);
    entries.push(entry)
   }
  }
  return {cards:entries.concat(skipped),dates,page}
 }
 const multipleReason='Несколько товаров в заказе. Плагин пока не умеет делить общую сумму между ними.';
 // Build explanations only when opening the picker. A possible match may
 // explain a discrepancy, but can never authorize a purchase or its price.
 function issues({cards,page},requested){
  const found=new Set(),problems=new Map(),unlinked=[];
  function add(row,item,reason){
   if(requested&&!requested.has(row.id))return;
   problems.set(row.id,{id:row.id,day:row.date.slice(0,10),item,reason})
  }
  for(const entry of cards){
   if(entry.ready){found.add(entry.id);continue}
   if(entry.id){add(page.byId.get(entry.id),entry.item,entry.reason);continue}
   const exact=page.index.get(entry.key);
   if(exact)for(const r of exact)add(r,entry.item,entry.reason);
   else unlinked.push(entry)
  }
  const missing=[...page.byId.values()].filter(r=>!found.has(r.id)&&!problems.has(r.id));
  const candidates=new Map(),used=new Set();
  for(const entry of unlinked){
   const key=productKey(entry.item);
   candidates.set(key,candidates.has(key)||entry.count>1?null:entry)
  }
  const amount=n=>(n/100).toFixed(2).replace('.',',')+' ¥';
  for(const r of missing){
   const item={original:typeof r.original==='string'?r.original.slice(0,512):'',cny:Number.isInteger(r.cny)?r.cny:0};
   let reason;
   if(r.multiple)reason=multipleReason;
   else if(!item.original)reason='В данных списка нет названия товара. Повтори поиск после загрузки страницы.';
   else if(!r.path)reason='В списке нет доступной ссылки на фото товара.';
   else if(!Number.isInteger(r.qty))reason='В списке нет количества товара.';
   else if(r.different||!item.cny)reason='В данных списка нет однозначной суммы заказа.';
   else{
    const key=productKey({...r,original:clean(r.original),sku:clean(r.sku)});
    const possible=candidates.get(key);
    if(possible){
     used.add(possible);
     reason=possible.item.cny&&possible.item.cny!==r.cny?
      'У такого товара в карточке '+amount(possible.item.cny)+', в списке '+amount(r.cny)+'. Сверь сумму «实付».':possible.reason
    }else reason='Не нашлась совпадающая карточка товара. Прокрути список Pinduoduo и повтори поиск.'
   }
   add(r,item,reason)
  }
  if(requested)for(const id of requested){
   if(!page.byId.has(id))problems.set(id,{id,item:{},reason:'Номер не загружен. Проверь аккаунт Pinduoduo и повтори поиск.'})
  }
  return {orders:[...problems.values()],loose:requested?[]:unlinked.filter(e=>!used.has(e))}
 }
 // Only reuse a snapshot while automatically scrolling. A user refresh
 // and the final pre-transfer check always go through a fresh scan.
 function watch(doc,seenCards){
  const view=doc.defaultView;
  if(!view?.MutationObserver)return {read:()=>scan(doc,seenCards),close(){}};
  let page=null,snapshot=null,memo=null;
  const reset=()=>{snapshot=null;memo=null};
  function mutations(changes){
   if(!changes.length)return;
   // Reuse fields only when the site adds siblings to known order lists.
   // Edits, replacements, reordering and virtualised rows force a fresh read.
   if(memo&&changes.every(m=>m.type==='childList'&&!m.removedNodes.length&&memo.parents.has(m.target)))
    snapshot=null;
   else reset()
  }
  const observer=new view.MutationObserver(mutations);
  observer.observe(doc.documentElement,{subtree:true,childList:true,characterData:true,attributes:true});
  doc.addEventListener('load',reset,true);
  doc.addEventListener('error',reset,true);
  view.addEventListener('resize',reset);
  function read(){
   mutations(observer.takeRecords());
   const next=readPage(doc,page);
   if(!snapshot||page!==next){
    page=next;
    memo??={rows:new WeakMap(),matches:new WeakMap(),parents:new WeakSet()};
    snapshot=scan(doc,seenCards,memo,page)
   }
   return snapshot
  }
  function close(){
   observer.disconnect();
   page=null;
   doc.removeEventListener('load',reset,true);
   doc.removeEventListener('error',reset,true);
   view.removeEventListener('resize',reset);
   reset()
  }
  return {read,close}
 }
 const list=(doc,seenCards)=>scan(doc,seenCards).cards;
 return {list,scan,watch,cents,issues}
})();
