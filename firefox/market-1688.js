'use strict';
// The rendered list, site-loaded buyer data and selected files all pass
// through the same payment and shipment checks. No requests for details.
const Cargo1688=(()=>{
 const text=v=>typeof v==='string'?v.replace(/\s+/gu,' ').trim():Number.isFinite(v)?String(v):'';
 const list=v=>Array.isArray(v)?v:[];
 const id=v=>(typeof v==='string'||Number.isSafeInteger(v)&&v>0)&&/^[A-Za-z0-9_-]{1,36}$/.test(text(v))?text(v):'';
 const numeric=v=>/^\d{1,32}$/.test(id(v))?id(v):'';
 const quantity=v=>/^\d{1,4}(?:\.0+)?$/.test(text(v))?Number(v):0;
 const orderKey=o=>id(o?.baseInfo?.idOfStr)||id(o?.baseInfo?.id);
 const itemKey=p=>id(p?.subItemIDString)||id(p?.subItemID??p?.subItemId);
 function cents(v){
  const m=text(v).match(/^(\d{1,7})(?:\.(\d{1,2}))?$/);
  return m?Number(m[1])*100+Number((m[2]||'').padEnd(2,'0')):0
 }
 function photo(url){
  if(typeof url!=='string'||!/^(?:https?:)?\/\//i.test(url))return '';
  try{
   const u=new URL(url,'https://www.1688.com/');
   if(!/^(?:[a-z0-9-]+\.)+alicdn\.com$/.test(u.hostname)||u.username||u.password||u.port||
      !/^\/(?:[\w./!-]|%21){3,511}$/.test(u.pathname)||/\.\.|\/\//.test(u.pathname))return '';
   const path='https://'+u.hostname+u.pathname.replaceAll('!','%21');
   return path.length<=512?path:''
  }catch{return ''}
 }
 function chinaTime(value){
  const s=text(value);
  // 1688 can supply yyyyMMddHHmmssSSS+ZZZZ in the API and local time in the list.
  const compact=s.match(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:\d{3})?([+-]\d\d\d\d)?$/);
  const a=compact||s.match(/(20\d\d)[-/.年](\d\d?)[-/.月](\d\d?)日?[T ](\d\d?):(\d\d)(?::(\d\d))?(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?(?!\d)/);
  if(!a)return '';
  const [,y,m,d,h,mi,sec='00',offset='+0800']=a;
  const stamp=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0')+'T'+h.padStart(2,'0')+':'+mi+':'+sec;
  const ms=Date.parse(stamp+offset);
  if(!Number.isFinite(ms)||y<'2000'||y>'2099'||new Date(stamp+'Z').toISOString().slice(0,19)!==stamp)return '';
  return new Date(ms+28800000).toISOString().slice(0,19).replace('T',' ')
 }
 // Missing item IDs occur on the website. Use product identity, independent
 // of pricing, shipment progress and the position in the list.
 function fallback(p,sku){
  const key=JSON.stringify([numeric(p.productID)||text(p.name),numeric(p.skuID)||sku]);
  let hash=2166136261;
  for(let i=0;i<key.length;i++)hash=Math.imul(hash^key.charCodeAt(i),16777619);
  return 'item-'+(hash>>>0).toString(36)
 }
 const normal=v=>text(v).replace(/[_\s]/g,'').toLowerCase();
 function phase(v){
  const s=normal(v);
  if(/^(?:ожидаетотправки|ожидаетсяотправка|покупательоплатил|оплачено|заказоплачен)$/.test(s))return 'waiting';
  if(/^(?:впути|отправлено|заказотправлен|ожидаетполучения)$/.test(s))return 'transit';
  if(/^(?:получено|товарполучен|заказполучен|доставлено)$/.test(s))return 'signed';
  if(/^(?:заказвыполнен|заказзавершен|заказзавершён|сделказавершена)$/.test(s))return 'completed';
  if(/^(?:waitsellersend|等待卖家发货|待发货|买家已付款|已付款|已支付)$/.test(s))return 'waiting';
  if(/^(?:waitbuyerreceive|等待买家收货|等待买家确认收货|卖家已发货|已发货|待收货|运输中|部分发货)$/.test(s))return 'transit';
  if(/^(?:confirmgoods|已收货|已签收|已妥投)$/.test(s))return 'signed';
  if(/^(?:success|交易成功|已完成|交易完成|待评价)$/.test(s))return 'completed';
  if(/^(?:refundsuccess|退款成功|已全额退款)$/.test(s))return 'refunded';
  return ''
 }
 function paidStage(base,p,single){
  const pay=normal(p.payStatus??base.payStatus);
  const refund=normal(p.refundStatus||(single?base.refundStatus:''));
  const line=phase(p.status||p.statusStr),order=phase(base.status);
  if(refund&&!['refundclose','refundclosed','refundsuccess'].includes(refund))return '';
  if(pay==='4'||refund==='refundsuccess'||line==='refunded'||single&&order==='refunded'){
   if(cents(p.refund)>0&&cents(p.refund)<cents(p.itemAmount))return '';
   return 'refunded'
  }
  if(pay&&!['2','6','payerpaid','paysuccess','success'].includes(pay))return '';
  if((base.status&&!order)||((p.status||p.statusStr)&&!line)||['4','7'].includes(text(p.logisticsStatus)))return '';
  if(!pay&&['8','10'].includes(text(base.tradeType)))return '';
  return order==='completed'&&line==='signed'?order:line||order||(pay?'waiting':'')
 }
 function refIds(v){
  return (Array.isArray(v)?v:text(v).split(/[,，]/)).filter(x=>text(x)).map(id)
 }
 const boxGoods=box=>list(box.logisticsOrderGoods).length?box.logisticsOrderGoods:list(box.logisticsOrderSendGood);
 function shipmentIndex(external,issues){
  const index=new Map();
  for(const box of external){
   const refs=[id(box.orderId),...refIds(box.orderEntryIds??box.subItemIds)];
   for(const g of boxGoods(box))refs.push(id(g?.tradeOrderId)||id(g?.tradeOrderItemId));
   if(!refs.some(Boolean))issues.add('В файле есть отправление без номера заказа и позиции. Оно пропущено.');
   for(const key of refs)if(key){
    if(!index.has(key))index.set(key,new Set());
    index.get(key).add(box)
   }
  }
  return index
 }
 function shipments(order,index,issues){
  const orderId=orderKey(order),items=order.productItems,byLine=new Map();
  const ids=new Set(items.map(itemKey).filter(Boolean));
  const local=[...list(order.nativeLogistics?.logisticsItems),...list(order.logisticsItems),...list(order.logisticsInfos)];
  function attach(box,localBox){
   if(!box||/^(cancel|canceled|cancelled)$/i.test(text(box.status)))return;
   const goods=boxGoods(box);
   if(box.orderId!=null&&id(box.orderId)!==orderId)return;
   const refs=goods.length?goods.filter(g=>g&&(g.tradeOrderId==null||id(g.tradeOrderId)===orderId))
    .map(g=>({key:id(g.tradeOrderItemId),qty:g.quantity==null?undefined:quantity(g.quantity)})):
    refIds(box.subItemIds??box.orderEntryIds).map(key=>({key}));
   const belongs=localBox||id(box.orderId)===orderId||goods.some(g=>id(g?.tradeOrderId)===orderId)||
    refs.some(r=>r.key===orderId||ids.has(r.key));
   if(!belongs)return;
   if(!refs.length&&!goods.length||refs.length===1&&refs[0].key===orderId){
    if(items.length===1)refs.splice(0,1,{key:itemKey(items[0])||'@single',qty:refs[0]?.qty});
    else{issues.add(orderId+' — в отправлении не указаны позиции. Трек не привязан.');return}
   }
   for(const {key,qty} of refs){
    if(!ids.has(key)&&key!=='@single'){
     issues.add(orderId+' — не удалось сопоставить отправление с позицией.');continue
    }
    const tracking=typeof box.logisticsBillNo==='string'||Number.isSafeInteger(box.logisticsBillNo)?text(box.logisticsBillNo).toUpperCase():'';
    if(!byLine.has(key))byLine.set(key,new Map());
    const boxes=byLine.get(key),previous=boxes.get(tracking);
    if(!/^[A-Za-z0-9]{6,48}$/.test(tracking)){
     boxes.set('',{conflict:true});continue
    }
    const carrier=text(box.logisticsCompanyName||box.logisticsCompanyNo).slice(0,96);
    boxes.set(tracking,{tracking,carrier:carrier||previous?.carrier||'',qty:qty??previous?.qty,
     conflict:previous?.conflict||qty!=null&&previous?.qty!=null&&previous.qty!==qty,
     signed:previous?.signed||/^(?:sign|signed|已签收|已妥投)$/i.test(text(box.status))})
   }
  }
  for(const box of local)attach(box,true);
  const matching=new Set(index.get(orderId));
  for(const key of ids)for(const box of index.get(key)||[])matching.add(box);
  for(const box of matching)attach(box,false);
  return byLine
 }
 function linkParcels(row,boxes,issues,partial){
  if(!boxes)return;
  const all=[...boxes.values()];
  if(all.some(b=>b.conflict)||(partial||all.length>1||all[0].qty!=null)&&
     (all.some(b=>!b.qty)||all.reduce((sum,b)=>sum+b.qty,0)!==row.qty)){
   issues.add(row.orderId+' — проверь номера и состав посылок для позиции '+row.lineId+'. Треки не привязаны.');
   return
  }
  if(all.length===1){
   row.tracking=all[0].tracking;row.carrier=all[0].carrier
  }else row.parcels=all.map(({tracking,carrier,qty})=>({tracking,carrier,qty}));
  if(row.stage!=='refunded'&&row.stage!=='completed'&&all.every(b=>b.signed))row.stage='signed'
 }
 function convert(orders,external,issues){
  const unique=new Map(),index=shipmentIndex(external,issues);
  for(const order of orders){
   const orderId=orderKey(order),base=order?.baseInfo,items=list(order?.productItems);
   if(!orderId){issues.add('Пропущен заказ 1688 без точного номера. Сохрани длинные номера строками.');continue}
   const date=chinaTime(base.createTime);
   if(!date||!items.length){issues.add(orderId+' — нет даты или списка товаров.');continue}
   const boxes=shipments(order,index,issues);
   const payments=list(order.tradeTerms).map(term=>term?.payStatus).filter(v=>v!=null);
   const payment=payments.find(v=>!['2','6','payerpaid','paysuccess','success'].includes(normal(v)))??payments[0];
   const status={...base,payStatus:base.payStatus??payment};
   for(const p of items){
    if(!p||typeof p!=='object'){issues.add(orderId+' — повреждена позиция.');continue}
    const original=text(p.name),sku=list(p.skuInfos).map(a=>[text(a?.name),text(a?.value)].filter(Boolean).join(': ')).filter(Boolean).join(', ')||text(p.sku);
    const lineId=itemKey(p)||fallback(p,sku);
    const stage=paidStage(status,p,items.length===1),qty=quantity(p.quantity),cny=cents(p.itemAmount);
    const unknown=[status.status,p.status||p.statusStr].find(v=>text(v)&&!phase(v));
    const reason=!stage?'оплата или итог возврата не подтверждены'+(unknown?' (статус «'+text(unknown).slice(0,64)+'»)':''):
     !qty?'не удалось определить целое количество':
     !cny?'нет точной суммы позиции после скидок':
     !original||original.length>512||sku.length>512?'проверь название и вариант товара':'';
    if(reason){issues.add(orderId+' — позиция '+lineId+' пропущена, '+reason+'.');continue}
    const images=Array.isArray(p.productImgUrl)?p.productImgUrl:[p.productImgUrl];
    const path=images.map(photo).find(Boolean)||'';
    const row={orderId,lineId,date,original,sku,qty,cny,paid:true,path,stage,tracking:'',carrier:''};
    if(numeric(p.productID))row.goodsId=numeric(p.productID);
    if(numeric(p.skuID))row.skuId=numeric(p.skuID);
    linkParcels(row,boxes.get(itemKey(p)||'@single'),issues,text(p.logisticsStatus)==='5'||base.status==='部分发货');
    const key=orderId+':'+lineId;
    if(unique.has(key)){
     unique.set(key,null);
     issues.add(orderId+' — повтор номера позиции '+lineId+'. Нельзя однозначно различить товары.')
    }else unique.set(key,row)
   }
  }
  return {rows:[...unique.values()].filter(Boolean),issues:[...issues]}
 }
 // The desktop list nests a JSON string inside its result. Its amounts
 // are integer hundredths of a yuan, unlike the decimal TradeInfo format.
 function buyerOrders(value){
  if(value?.api!=='mtop.1688.trading.dataline.service')return null;
  const raw=value.data?.data?.result;
  let page;
  try{page=typeof raw==='string'?JSON.parse(raw):raw}catch{return []}
  if(page?.success!==true||!Array.isArray(page.data?.data))return null;
  const orders=[];
  orders.pages=page.data.pages;
  orders.total=page.data.total;
  for(const order of list(page.data?.data)){
   const idOfStr=numeric(order?.idStr)||numeric(order?.id);
   if(!idOfStr)continue;
   const entries=list(order.orderEntries),steps=list(order.newStepOrders);
   const payments=list(order.orderExtension?.stepOrderList);
   const total=text(order.sumPayment);
   const paid=phase(order.status)&&Number(order.gmtPayment)>0&&/^[1-9]\d{0,8}$/.test(total)&&steps.length===1&&
    text(steps[0]?.paidFee)===total&&text(steps[0]?.payFee)===total&&
    payments.length===1&&['2','6'].includes(text(payments[0]?.payStatus));
   const baseInfo={idOfStr,createTime:text(order.gmtCreate),status:text(order.status),payStatus:paid?'2':'1'};
   const productItems=[],logisticsItems=[];
   // A multi-line list can show undiscounted prices. Do not copy the full
   // order payment onto each line or invent a split for discounts or freight.
   const reconciled=entries.length===1||entries.every(e=>/^\d{1,9}$/.test(text(e?.amount)))&&
    entries.reduce((sum,e)=>sum+Number(e.amount),0)===Number(total)&&text(order.carriage)==='0';
   for(const e of entries){
    const line=numeric(e?.entryId),ext=e?.entryExtension;
    if(!line){productItems.push(null);continue}
    const amount=entries.length===1?total:e.amount;
    const refund=ext?.refundComplaintDoing||ext?.afterSaleComplaintDoing||order.refundStatus||e.refundStatus;
    productItems.push({subItemIDString:line,productID:numeric(e.sourceId),skuID:numeric(e.skuId),
     name:text(e.productName),status:text(e.entryStatus),refundStatus:refund?'review':'',
     quantity:text(e.quantity?.realAmountStr),productImgUrl:photo(e.mainSummImageUrl),
     skuInfos:list(e.specInfo?.specItems).map(s=>({name:text(s?.specName),value:text(s?.specValue)})),
     itemAmount:reconciled?(Number(amount)/100).toFixed(2):''});
    const tracking=text(ext?.trackingNo);
    if(tracking){
     const agrees=!ext.logisticsBillNo||text(ext.logisticsBillNo)===tracking;
     logisticsItems.push({subItemIds:line,logisticsBillNo:tracking,status:text(ext.lgType),
      logisticsCompanyName:agrees?carrierName(ext.logisticsCompanyName||ext.expressCompanyName||ext.carrierName):''})
    }
   }
   orders.push({baseInfo,productItems,logisticsItems})
  }
  return orders
 }
 // Accept an individual TradeInfo, either buyer API wrapper, or a bundle
 // of orders plus getLogisticsInfos.buyerView results in the same file.
 function fromJSON(value){
  const orders=[],external=[],issues=new Set();
  function read(v,depth=0){
   if(!v||typeof v!=='object'||depth>8)return;
   if(Array.isArray(v)){for(const part of v)read(part,depth+1);return}
   if(v.success===false){issues.add('В файле есть ответ 1688 с ошибкой.');return}
   const page=buyerOrders(v);
   if(page){for(const order of page)orders.push(order);return}
   if(v.baseInfo){orders.push(v);return}
   if(v.logisticsBillNo!=null){external.push(v);return}
   for(const k of ['result','orders','logisticsInfos','logistics'])if(v[k]!=null)read(v[k],depth+1)
  }
  read(value);
  if(!orders.length)issues.add('Нужны данные заказов 1688 с baseInfo и productItems. Одних треков недостаточно.');
  return convert(orders,external,issues)
 }
 // 1688 renders the list, each order and each product inside separate
 // open shadow trees. Read visible text once, including assigned slot nodes.
 function hidden(node){
  if(node.matches('script,style,noscript,template,del,s,strike,[hidden],[aria-hidden="true"]'))return true;
  const css=node.ownerDocument.defaultView?.getComputedStyle?.(node)||node.style;
  return css.display==='none'||css.visibility==='hidden'||css.opacity==='0'||css.textDecorationLine?.includes('line-through')
 }
 function contents(node){
  const slots=node.localName==='slot'&&node.assignedNodes?.({flatten:true});
  return slots?.length?slots:(node.shadowRoot||node).childNodes
 }
 function rendered(node){
  if(node.nodeType===3)return {value:node.data};
  if(node.nodeType!==1||hidden(node))return null;
  const children=Array.from(contents(node),rendered).filter(Boolean);
  return {node,children,value:text(children.map(c=>c.value).join(' '))}
 }
 function all(root,selector,out=[]){
  for(const c of root?.children||[]){
   if(!c.node)continue;
   if(c.node.matches(selector))out.push(c);
   else all(c,selector,out)
  }
  return out
 }
 const one=(root,sel)=>all(root,sel)[0];
 const field=(root,sel)=>one(root,sel)?.value||'';
 const attr=(root,name)=>root?.node.getAttribute(name)||'';
 function amount(s){
  if(/[-−]/.test(s))return 0;
  const values=s.replace(/[,，](?=\d{3}\b)/g,'').replace(/\s*\.\s*/g,'.').match(/\d+(?:\.\d+)?/g);
  return values?.length===1?cents(values[0]):0
 }
 const paidLabel=/(?:实付款?|实际支付|实付金额|已付金额|фактически оплачено|итого оплачено|сумма оплаты)\s*[:：]?\s*[¥￥]?\s*([\d.,]+)/gi;
 function paidAmount(s){
  const matches=[...s.matchAll(paidLabel)];
  return matches.length===1?amount(matches[0][1]):0
 }
 const qtyPattern=/(?:数量\s*[:：]?|[xX×*])\s*(\d{1,4})(?![.\d])/;
 function domProduct(entry){
  const name=one(entry,'.product-name,.product-title,.item-title,[data-test="商品名称"]')||
   all(entry,'a[href*="/offer/"]').find(a=>a.value);
  const link=attr(name,'href')||attr(one(entry,'a[href*="/offer/"]'),'href');
  const snapshot=attr(one(entry,'a[href*="order_entry_id="]'),'href');
  const img=one(entry,'.product-image img,.product-img img,img');
  const unit=field(entry,'.unit-price,order-item-entry-unit-price,.product-price');
  const qty=field(entry,'.quantity,.product-quantity,.product-count,.item-quantity,order-item-entry-quantity,order-item-entry-count,order-item-entry-num,order-item-entry-amount');
  const paid=field(entry,'.item-amount,.item-paid,.entry-paid,.line-paid,.entry-total-price,[data-test="实付金额"]');
  const status=field(entry,'.item-status,.entry-status,.refund-status');
  return {
   name:name?.value,sku:field(entry,'.product-sku-info,.sku-info,.sku,[data-test="商品规格"]'),
   subItemIDString:attr(entry,'data-sub-item-id')||attr(entry,'data-entry-id')||attr(entry,'data-line-id')||
    snapshot.match(/[?&]order_entry_id=(\d+)/)?.[1],
   productID:attr(entry,'data-product-id')||link.match(/\/offer\/(\d+)/)?.[1],
   skuID:attr(entry,'data-sku-id')||link.match(/[?&]skuId=(\d+)/i)?.[1],
   productImgUrl:[img?.node.currentSrc,attr(img,'src'),attr(img,'data-src')],
   quantity:qty.match(/^(?:数量\s*[:：]?|[xX×*])?\s*(\d{1,4})\s*[^\d.¥￥]*$/)?.[1]||
    unit.match(qtyPattern)?.[1]||entry.value.match(/(?:^|\s)数量\s*[:：]?\s*(\d{1,4})(?![.\d])/)?.[1],
   itemAmount:((paidAmount(paid)||amount(paid)||paidAmount(entry.value))/100).toFixed(2),
   unitCents:amount(unit.replace(qtyPattern,'')),status
  }
 }
 const logisticsBox='.parcel,.logistics-item,.order-logistics-container,.logistics-info,[data-test="物流信息"]';
 function carrierName(s){
  const name=text(s);
  return name.length<=64&&/^[\p{L}][\p{L} ._()（）-]*$/u.test(name)?name:''
 }
 function labelledCarrier(card){
  const match=card.value.match(/(?:物流公司|快递公司|承运商|物流名称|Логистическая компания|Название логистики|Перевозчик)\s*[:：]?\s*(.{1,64}?)(?=\s+(?:中国大陆运单号码|运单号|物流单号|快递单号|单号|电话|Номер|Телефон|Время|Курьер)|$)/iu);
  return carrierName(field(card,'.carrier,.logistics-company,.company-name')||match?.[1])
 }
 function labelledTracks(card){
  const numbers=all(card,'.tracking-number,.logistics-bill-no,.waybill-no,[data-test="运单号"]').map(c=>c.value.replace(/^.*[：:]\s*/,''));
  if(!numbers.length)for(const m of card.value.matchAll(/(?:快递单号|中国大陆运单号码|运单号|物流单号|Номер (?:отправления|накладной|транспортной накладной материкового Китая))\s*[:：]?\s*([a-z0-9]{6,48})(?![a-z0-9*_-])/ig))numbers.push(m[1]);
  return numbers
 }
 function domBoxes(root,key){
  const cards=all(root,logisticsBox);
  const result=[];
  for(const card of cards.length?cards:[root]){
   const numbers=labelledTracks(card);
   const logisticsCompanyName=labelledCarrier(card);
   const qty=field(card,'.parcel-quantity,.sent-quantity')||card.value.match(/(?:发货数量|包裹数量)\s*[:：]?\s*(\d+)/)?.[1];
   const status=/已签收|已妥投/.test(field(card,'.logistics-status,.parcel-status'))?'SIGN':'';
   for(const logisticsBillNo of numbers){
    const box={logisticsBillNo,logisticsCompanyName,status,subItemIds:key};
    if(qty&&numbers.length===1)box.logisticsOrderGoods=[{tradeOrderItemId:key,quantity:qty.match(/\d+/)?.[0]}];
    result.push(box)
   }
  }
  return result
 }
 function domOrder(card,issues){
  const linkIds=all(card,'a.order-detail-action,a[href*="orderId="]').map(a=>attr(a,'href').match(/[?&]orderId=([\w-]+)/)?.[1]);
  const numbers=new Set([attr(card,'data-order-id'),attr(card,'data-tracker-args').match(/(?:^|&)orderId=([\w-]+)/)?.[1],
   field(card,'.order-id,.order-id-action,.order-number').match(/\d{5,36}/)?.[0],
   card.value.match(/(?:订单号|订单编号)\s*[:：]?\s*(\d{5,36})(?!\d)/)?.[1],...linkIds].filter(Boolean));
  if(numbers.size!==1){issues.add('Пропущен заказ 1688 без однозначного номера.');return}
  const [idOfStr]=numbers;
  const baseInfo={idOfStr,createTime:field(card,'.order-time,.create-time,time')||card.value,
   status:field(card,'.order-status,[data-test="订单状态"]')||field(card,'order-item-status')};
  let entries=all(card,'.order-item-entry,order-item-entry,.product-item,.order-entry,[data-entry-id],[data-sub-item-id],[data-line-id]');
  if(!entries.length)entries=[card];
  const more=field(card,'.show-more-entries');
  if(all(card,'.product-name,.product-title,.item-title').length>entries.length||
     Number(more.match(/共\s*(\d+)\s*种货品/)?.[1])>entries.length||/展开|查看更多/.test(more)){
   issues.add(idOfStr+' — раскрой все позиции в заказе и повтори поиск.');return
  }
  const productItems=entries.map(domProduct);
  const totalText=field(card,'.total-price,.order-paid,[data-test="实付"]')||field(card,'order-item-total-price');
  const total=paidAmount(totalText)||amount(totalText)||paidAmount(card.value);
  const freight=card.value.match(/(?:运费|快递费)\s*[:：]?\s*[¥￥]?\s*([\d.]+)/)?.[1];
  // Never distribute a discount or freight across different lines. A unit
  // price is usable only if the total proves the entire calculation.
  if(total&&!cents(freight)&&!/(?:含运费|另付运费)/.test(card.value)){
   const sum=productItems.reduce((sum,p)=>sum+(cents(p.itemAmount)||p.unitCents*quantity(p.quantity)),0);
   for(const p of productItems)if(!cents(p.itemAmount)&&(entries.length===1||sum===total)){
    p.itemAmount=((entries.length===1?total:p.unitCents*quantity(p.quantity))/100).toFixed(2)
   }
  }
  const logisticsItems=[];
  for(const [i,p] of productItems.entries()){
   const key=itemKey(p)||fallback(p,p.sku);
   p.subItemIDString=key;
   logisticsItems.push(...domBoxes(entries[i],key))
  }
  if(entries[0]!==card){
   const unlinked=domBoxes(card,entries.length===1?itemKey(productItems[0]):'');
   for(const box of unlinked)if(!logisticsItems.some(b=>b.logisticsBillNo===box.logisticsBillNo))logisticsItems.push(box)
  }
  return {baseInfo,productItems,logisticsItems}
 }
 function scan(doc,lookup){
  const issues=new Set(),orders=[],carriers=new Map();
  // Avoid copying unrelated page text and the extension's own picker.
  function visit(node){
   if(node.nodeType!==1||hidden(node))return;
   if(node.matches('order-item,.order-item,.order-card,[data-order-id]')){
    const order=domOrder(rendered(node),issues);
    if(order)orders.push(order);
    return
   }
   // A portal may render the carrier outside the order, in an open popup.
   // Do not copy the contact block or match a popup by its position.
   if(node.matches(logisticsBox+',[role="tooltip"],[role="dialog"],.next-balloon,.ant-popover-inner')){
    const box=rendered(node),numbers=labelledTracks(box),name=labelledCarrier(box);
    if(numbers.length===1&&name){
     const key=numbers[0].toUpperCase();
     carriers.set(key,carriers.has(key)&&carriers.get(key)!==name?'':name)
    }
    if(numbers.length)return
   }
   for(const child of contents(node))visit(child)
  }
  visit(doc.body||doc.documentElement);
  if(!orders.length&&!issues.size)issues.add('На странице нет видимых заказов 1688. Открой список покупок и дождись загрузки.');
  const recent=lookup?.(orders.map(orderKey)),previous=new Map();
  const resolved=orders.map(order=>{
   const key=orderKey(order),latest=recent?.get(key);
   if(!latest||/待付款|未付款|取消|не оплач|отмен|ожидает оплаты/i.test(order.baseInfo.status))return order;
   const lines=list(latest.productItems);
   if(lines.length!==order.productItems.length)return {...order,productItems:[]};
   const logisticsItems=[...list(latest.logisticsItems)];
   for(const line of lines){
    const native=itemKey(line);
    if(!native)continue;
    const matches=order.productItems.filter(p=>itemKey(p)===native||itemKey(p).startsWith('item-')&&
     text(p.name)===text(line.name)&&quantity(p.quantity)===quantity(line.quantity)&&
     (lines.length===1||numeric(p.skuID)&&numeric(p.skuID)===numeric(line.skuID)));
    if(matches.length!==1)continue;
    const item=matches[0],local=itemKey(item);
    if(local!==native)previous.set(key+'/'+native,local);
    if(!line.productImgUrl)line.productImgUrl=item.productImgUrl;
    // Keep visible parcels even when the list response omits tracking.
    // The usual shipment checks reject conflicting or partial quantities.
    for(const box of order.logisticsItems){
     if(box.subItemIds!==local)continue;
     logisticsItems.push({...box,subItemIds:native,
      logisticsOrderGoods:box.logisticsOrderGoods?.map(g=>({...g,tradeOrderItemId:native}))})
    }
   }
   return {...latest,logisticsItems}
  });
  const result=convert(resolved,[],issues);
  for(const row of result.rows){
   for(const parcel of row.parcels||[row]){
    if(parcel.tracking&&!parcel.carrier)parcel.carrier=carriers.get(parcel.tracking)||''
   }
   const legacy=previous.get(row.orderId+'/'+row.lineId);
   if(legacy)row.previousLineId=legacy
  }
  return result
 }
 return {scan,fromJSON,buyerOrders,orderKey,carrierName}
})();
