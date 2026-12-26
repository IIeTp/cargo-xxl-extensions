'use strict';
// Inputs are the rendered buyer list or a file selected by the buyer.
// Both paths use the same price, identity and shipment checks.
const CargoTaobao=(()=>{
 const text=v=>typeof v==='string'?v.replace(/\s+/gu,' ').trim():Number.isSafeInteger(v)?String(v):'';
 const id=v=>/^[A-Za-z0-9_-]{1,36}$/.test(text(v))?text(v):'';
 const digits=v=>/^\d{1,32}$/.test(text(v))?text(v):'';
 const track=v=>/^[A-Za-z0-9]{6,48}$/.test(text(v))?text(v).toUpperCase():'';
 const name=v=>text(v).length<=96?text(v):'';
 const qty=v=>/^\d{1,4}$/.test(text(v))?Number(v):0;
 // TOP's normal mode wraps lists by their element type. Its simplified
 // output and some exports use arrays directly.
 function list(value,key){
  const items=Array.isArray(value)?value:value?.[key];
  return Array.isArray(items)?items:[]
 }
 function cents(v){
  const s=typeof v==='number'?String(v):text(v);
  const m=s.match(/^[¥￥]?\s*(\d{1,7}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?\s*元?$/);
  if(!m)return null;
  const n=Number(m[1].replace(/,/g,''))*100+Number((m[2]||'').padEnd(2,'0'));
  return n<=999999999?n:null
 }
 function dateOf(v){
  const m=text(v).match(/^(20\d\d)[年/-](\d\d?)[月/-](\d\d?)日?(?:[ T](\d\d?):(\d\d)(?::(\d\d))?)?$/);
  if(!m)return '';
  const [year,month,day,hour,minute,second]=m.slice(1).map(n=>Number(n||0));
  const date=new Date(Date.UTC(year,month-1,day,hour,minute,second));
  const str=date.toISOString().slice(0,19).replace('T',' ');
  return str.split(/\D/).every((n,i)=>Number(n)===Number(m[i+1]||0))?str:''
 }
 function url(raw){
  try{
   const s=text(raw);
   const u=new URL(s.startsWith('//')?'https:'+s:s);
   if(/^https?:$/.test(u.protocol)&&!u.port&&!u.username&&!u.password)return u
  }catch{}
 }
 function picture(raw){
  const u=url(raw);
  if(!u||!/^([a-z0-9-]+\.)+alicdn\.com$/.test(u.hostname)||!/^\/(?:[\w./!-]|%21)+$/.test(u.pathname)||
     /\.\.|\/\//.test(u.pathname))return '';
  // AliCDN uses !! in object names. Encode it for existing Cargo XXL servers.
  // Only remove an AliCDN resizing suffix following a complete image name.
  const file=u.hostname==='img.alicdn.com'?
   u.pathname.replace(/(\.(?:png|jpe?g|webp))_\d{2,4}x\d{2,4}\.(?:jpg|webp)(?:_\.webp)?$/i,'$1'):u.pathname;
  const path='https://'+u.hostname+file.replaceAll('!','%21');
  return path.length<=512?path:''
 }
 function linePicture(links,block){
  // Only item links can supply a background. The same cell also contains
  // a search icon and badges, sometimes on the same CDN.
  for(const a of links){
   if(!product(a.getAttribute('href')).num_iid)continue;
   const css=a.style?.backgroundImage||a.style?.getPropertyValue('background-image')||'';
   const src=css.match(/^url\(\s*(["']?)([^"'()\s]+)\1\s*\)$/i)?.[2];
   const path=picture(src);
   if(path)return path
  }
  const images=select(block,'img');
  for(const img of images){
   for(const src of [img.currentSrc,img.getAttribute('data-src'),img.getAttribute('src')]){
    const path=picture(src);
    if(path)return path
   }
  }
  return ''
 }
 function product(link){
  const u=url(link);
  if(!u||!['item.taobao.com','detail.tmall.com','item.tmall.com'].includes(u.hostname))return {};
  return {num_iid:u.searchParams.get('id'),sku_id:u.searchParams.get('skuId')}
 }
 // When the page or export lacks an oid, keep the same line across
 // changes in delivery, discounts and list sorting.
 function fallback(item,counts){
  const key=JSON.stringify([text(item.title),text(item.sku_properties_name)]);
  let hash=2166136261;
  for(let i=0;i<key.length;i++)hash=Math.imul(hash^key.charCodeAt(i),16777619);
  const n=(counts.get(key)||0)+1;
  counts.set(key,n);
  return 'item-'+(hash>>>0).toString(36)+'-'+n
 }
 const unpaid=/TRADE_NO_CREATE_PAY|PAY_PENDING|WAIT_PRE_AUTH_CONFIRM|WAIT_BUYER_PAY|TRADE_CLOSED_BY_TAOBAO|待付款|待支付|等待买家付款|未付款|取消/;
 const closed=/TRADE_CLOSED|交易关闭|已关闭/;
 const partial=/^(SELLER_CONSIGNED_PART|部分发货)$/;
 const signed=/^(TRADE_BUYER_SIGNED|已签收|已妥投|已收货)$/;
 function stageOf(status){
  if(signed.test(status))return 'signed';
  if(/^(TRADE_FINISHED|交易成功|交易完成|已完成|待评价)$/.test(status))return 'completed';
  if(/^(WAIT_SELLER_SEND_GOODS|待发货|等待卖家发货|买家已付款|已付款|已支付)$/.test(status))return 'waiting';
  if(/^(WAIT_BUYER_CONFIRM_GOODS|待收货|等待买家确认收货|卖家已发货|已发货|运输中|派送中|待取件)$/.test(status))return 'transit'
 }
 // Split shipments may refer to a bundle's components. Only quantities
 // of the purchased product (type 0) can be compared with the order line.
 function packageQty(detail){
  const goods=list(detail?.send_goods_detail,'send_goods_detail');
  if(!goods.length||goods.some(g=>text(g?.type)!=='0'||!qty(g.amount)))return 0;
  return goods.reduce((sum,g)=>sum+qty(g.amount),0)
 }
 function shipment(row,item,order,only,boxes,traces,warn){
  const ambiguous=()=>warn('Проверь состав посылок. Не удалось однозначно привязать трек к позиции '+row.lineId+'.');
  const parts=boxes.filter(b=>id(b?.sub_order_id)===row.lineId);
  const split=partial.test(text(order.status))||[true,'true',1,'1'].includes(order.is_part_consign);
  const direct=track(item.invoice_no);
  let parcels=[];
  if(parts.length){
   parcels=parts.map(b=>({tracking:track(b.invoice_no),carrier:name(b.logistics_company),qty:packageQty(b)}));
   if(parcels.some(p=>!p.tracking||!p.qty)||new Set(parcels.map(p=>p.tracking)).size!==parcels.length||
      parcels.reduce((sum,p)=>sum+p.qty,0)!==row.qty||direct&&!parcels.some(p=>p.tracking===direct))return ambiguous()
  }else{
   // A parent-level sid or trace has no oid. Never assign it to every line.
   const single=only&&!split&&!boxes.length;
   const parent=single?track(order.sid):'';
   if(item.invoice_no!=null&&item.invoice_no!==''&&!direct||single&&order.sid&&!parent||
      only&&traces.length>1||direct&&parent&&direct!==parent||
      partial.test(text(item.status))||only&&split&&direct)return ambiguous();
   const tracking=direct||parent||(single&&track(traces[0]?.out_sid));
   if(!tracking){
    if(order.sid||traces.length)return ambiguous();
    return
   }
   if(single&&traces.length&&track(traces[0].out_sid)!==tracking)return ambiguous();
   parcels=[{tracking,carrier:name(item.logistics_company)||(single?name(order.logistics_company):''),qty:row.qty}]
  }
  let allSigned=true;
  for(const p of parcels){
   const found=traces.filter(t=>track(t.out_sid)===p.tracking);
   if(found.length>1||found.length&&p.carrier&&name(found[0].company_name)&&p.carrier!==name(found[0].company_name))return ambiguous();
   const trace=found[0];
   p.carrier||=name(trace?.company_name);
   if(!signed.test(text(trace?.status)))allSigned=false
  }
  if(allSigned&&row.stage!=='refunded'&&row.stage!=='completed')row.stage='signed';
  if(parcels.length>1)row.parcels=parcels;
  else{row.tracking=parcels[0].tracking;row.carrier=parcels[0].carrier}
 }
 function parse(orders,events=[]){
  const rows=[],issues=[],byOrder=new Map();
  for(const t of events){
   const key=id(t?.tid);
   if(!key)continue;
   if(!byOrder.has(key))byOrder.set(key,[]);
   byOrder.get(key).push(t)
  }
  for(const order of orders){
   const orderId=id(order?.tid),date=dateOf(order?.created),items=list(order?.orders,'order');
   const warn=why=>issues.push((orderId?'Заказ '+orderId+'. ':'Taobao. ')+why);
   if(!orderId){warn('Не удалось прочитать номер заказа. Длинные номера в JSON должны быть строками.');continue}
   if(!date||!items.length||items.some(i=>!i||typeof i!=='object')){
    warn('Проверь дату оформления и список товаров.');continue
   }
   const status=text(order.status);
   if(unpaid.test(status)){warn('Оплата не подтверждена или заказ отменён.');continue}
   const only=items.length===1,total=cents(order.payment),post=cents(order.post_fee)||0;
   // A line payment already includes the quantity. Never multiply a TOP
   // payment or HKmario852's line price by the number of units.
   const amounts=items.map(i=>cents(i.payment));
   if(only&&items[0].payment==null)amounts[0]=total;
   const sum=amounts.reduce((n,v)=>n+v,0);
   if(amounts.some(n=>!n)||order.payment!=null&&(!total||sum!==total&&sum+post!==total)){
    warn('Проверь оплату. Суммы позиций не указаны или не совпадают с итогом заказа.');continue
   }
   if(post&&sum+post===total)warn('Стоимость доставки не входит в суммы позиций. Проверь её отдельно.');
   const counts=new Map();
   const lines=items.map(i=>i.oid==null||i.oid===''?fallback(i,counts):id(i.oid));
   const seen=new Set(lines);
   if(seen.has('')||seen.size!==lines.length){
    warn('Номера позиций повторяются или повреждены. Проверь исходный файл.');continue
   }
   const boxes=list(order.combine_logistics_details,'combine_logistics_detail');
   const uncertain=boxes.some(b=>!seen.has(id(b?.sub_order_id)));
   if(uncertain)warn('В разбивке на посылки есть неизвестные позиции. Треки не привязаны.');
   for(const [index,item] of items.entries()){
    const original=text(item.title),sku=text(item.sku_properties_name),num=qty(item.num),lineId=lines[index];
    if(!original||original.length>512||sku.length>512||!num){
     warn('Проверь название, вариант и количество в позиции '+lineId+'.');continue
    }
    const state=text(item.status)||status,refund=text(item.refund_status);
    const refunded=refund==='SUCCESS'||state==='退款成功';
    if(refunded&&item.refund_fee!=null&&cents(item.refund_fee)!==amounts[index]){
     warn('Проверь сумму частичного возврата позиции '+lineId+'.');continue
    }
    const stage=refunded?'refunded':stageOf(state);
    if(!refunded&&(closed.test(status)||closed.test(state))){
     warn('Сделка закрыта. Нет подтверждения оплаты или полного возврата по позиции '+lineId+'.');continue
    }
    if(unpaid.test(state)||!refunded&&(!stage&&!partial.test(state)||
       refund&&!['NO_REFUND','CLOSED','NONE'].includes(refund))){
     warn('Проверь статус оплаты или возврата позиции '+lineId+'.');continue
    }
    const row={orderId,lineId,date,original,sku,qty:num,cny:amounts[index],paid:true,
     path:picture(item.pic_path),carrier:'',tracking:''};
    if(stage)row.stage=stage;
    if(digits(item.num_iid))row.goodsId=digits(item.num_iid);
    if(digits(item.sku_id))row.skuId=digits(item.sku_id);
    if(!uncertain)shipment(row,item,order,only,boxes,byOrder.get(orderId)||[],warn);
    rows.push(row)
   }
  }
  return {rows,issues}
 }
 // Never invoke the repeat-purchase action. Its product must match exactly.
 function repeatSku(action,line){
  if(!line?.num_iid||!Array.isArray(action)||action.length!==1)return '';
  const u=url(action[0]?.fields?.url);
  if(!u||!['item.taobao.com','detail.tmall.com'].includes(u.hostname)||u.pathname!=='/item.htm'||
     u.searchParams.getAll('id').length!==1||u.searchParams.get('id')!==line.num_iid||
     u.searchParams.getAll('skuId').length!==1)return '';
  const sku=digits(u.searchParams.get('skuId'));
  return sku==='0'?'':sku
 }
 // Keep just the availability of the desktop action, never a site-provided URL.
 function hasViewer(actions,tid){
  if(!Array.isArray(actions)||actions.length!==1)return false;
  const u=url(actions[0]?.fields?.url);
  return u?.origin==='https://market.m.taobao.com'&&u.pathname==='/app/dinamic/pc-trade-logistics/home.html'&&
   u.searchParams.getAll('orderId').length===1&&u.searchParams.get('orderId')===tid&&u.searchParams.get('entrance')==='pc'
 }
 // Join the desktop list components by string ID, never by title.
 function buyerOrders(value){
  if(value?.api!=='mtop.taobao.order.queryboughtlistv2')return null;
  const cells=value.data?.data;
  if(!cells||typeof cells!=='object')return [];
  const groups=new Map();
  for(const [key,cell] of Object.entries(cells)){
   const match=key.match(/^orderItemInfo_(\d{1,32})_(\d{1,32})$/);
   if(!match)continue;
   const [,tid,oid]=match,fields=cell?.fields,item=fields?.item;
   if(!groups.has(tid))groups.set(tid,[]);
   const rows=groups.get(tid);
   if(!item||digits(fields.orderId)!==tid){rows.push(null);continue}
   // The optional SKU reference is scoped to this exact item. Read only
   // the identifiers, never invoke an action or save its parameters.
   const ref=cell.events?.subAddBagAgain?.[0]?.fields?.mtopConfig?.data;
   const sku_id=digits(item.skuId)||(digits(item.itemId)&&digits(ref?.itemId)===digits(item.itemId)?digits(ref?.skuId):'');
   rows.push({oid,num_iid:digits(item.itemId),sku_id,title:text(item.title),num:text(item.quantity),
    sku_properties_name:text(item.skuText),pic_path:picture(item.pic),
    payment:text(item.priceInfo?.actualTotalFee),refund_status:text(item.refundStatus)})
  }
  const orders=[];
  const pager=cells.pagination?.fields;
  if(pager){
   orders.total=pager.totalNum;
   orders.index=pager.currentPage;
   orders.pages=Math.ceil(Number(pager.totalNum)/Number(pager.pageSize))
  }
  for(const [tid,lines] of groups){
   const shop=cells['shopInfo_'+tid]?.fields,pay=cells['orderPayment_'+tid]?.fields;
   const payment=text(pay?.actualFee?.value),post_fee=text(pay?.pcPostFee?.value);
   const total=cents(payment),post=cents(post_fee),status=text(shop?.tradeTitle);
   const order={tid,created:digits(shop?.orderId)===tid?text(shop?.createTime):'',status,payment,post_fee,orders:lines};
   if(hasViewer(cells['operations_'+tid]?.events?.viewLogistic,tid))order.viewer=true;
   if(lines.length===1&&lines[0]){
    const item=lines[0],amount=cents(item.payment);
    if(!item.sku_id||item.sku_id==='0')item.sku_id=repeatSku(cells['operations_'+tid]?.events?.buyAgainTao,item);
    // Match the actual debit, including domestic shipping exactly once.
    if(amount&&post!==null&&total&&
       (amount+post===total||qty(item.num)>1&&amount*qty(item.num)+post===total))item.payment=payment;
    if(item.refund_status==='退款成功'){
     const refund=text(cells['orderStatus_'+tid]?.fields?.subTitle).match(/[¥￥]\s*([\d.,]+)$/)?.[1];
     if(refund&&cents(refund)===total){item.refund_status='SUCCESS';item.refund_fee=refund}
    }
   }
   orders.push(order)
  }
  return orders
 }
 function fromJSON(value){
  const page=buyerOrders(value);
  if(page?.length)return parse(page);
  if(value?.format==='taobao-order-export'&&value.version===1&&Array.isArray(value.orders)){
   return parse(value.orders.map(o=>({
    tid:o?.id,created:o?.time,status:o?.status,payment:o?.paid,post_fee:o?.postFee,
    orders:Array.isArray(o?.items)?o.items.map(i=>({title:i?.title,sku_properties_name:i?.sku,
     num:i?.qty,payment:i?.price,pic_path:i?.pic,...product(i?.url)})):[]
   })))
  }
  const source=value?.trades_bought_get_response??value;
  const trades=list(source?.trades,'trade');
  if(!trades.length)return {rows:[],issues:['Не найден список покупок Taobao. Выбери JSON покупателя или файл taobao-order-export версии 1.']};
  return parse(trades,list(value?.logistics_trace_get_response?.result,'transit_step_result'))
 }
 // Avoid generated class suffixes. The order header and product blocks
 // are separate scopes, so a product title can't masquerade as a payment.
 const cardSelector='.trade-bought-list-order-container,.trade-container-shopOrderContainer,.js-order-container,tr.order-row,[class*="bought-list-order-container"],[data-order-id],[data-tid]';
 const lineSelector='[class*="bought-list-order-info"],[class*="orderItemInfo"],[class*="itemInfo"],[class*="suborder-mod__production"],[data-sub-order-id],[data-suborder-id],[data-oid],.order-item';
 const titleSelector='[class*="titleText"],[class*="item-title"],[class*="itemTitle"],[data-item-title]';
 const hrefSelector='a[href*="item.taobao.com/"],a[href*="detail.tmall.com/"],a[href*="item.tmall.com/"]';
 function visible(el){
  if(el.closest('script,style,noscript,template,del,s,strike,[hidden],[aria-hidden="true"]'))return false;
  if(el.checkVisibility)return el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
  for(let n=el;n;n=n.parentElement){
   if(/display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:;|$)/i.test(n.getAttribute('style')||''))return false
  }
  return true
 }
 const select=(root,sel)=>[...root.querySelectorAll(sel)].filter(visible);
 function rendered(el,skip=[]){
  if(!el)return '';
  const parts=[];
  function walk(node){
   if(node.nodeType===3)parts.push(node.data);
   else if(node.nodeType===1&&!skip.includes(node)&&visible(node)){
    for(const child of node.childNodes)walk(child)
   }
  }
  walk(el);
  return text(parts.join(' ')).replace(/(\d)\s*\.\s*(?=\d)/g,'$1.')
 }
 function labelled(source,re){
  const hits=[...source.matchAll(re)];
  return hits.length>1?'?':hits[0]?.[1]
 }
 const paid=source=>labelled(source,/(?:实付(?:款|金额)?|实际支付|实支付)\s*[:：]?\s*[¥￥]?\s*([\d,]+(?:\.\d+)?)(?![\d.,])/g);
 const tracking=source=>labelled(source,/(?:物流单号|快递单号|运单号)\s*[:：]?\s*([a-zA-Z0-9_*-]+)/g);
 const company=source=>source.match(/(?:物流公司|快递公司|承运商)\s*[:：]?\s*([\u3400-\u9fffA-Za-z0-9]{2,30})/)?.[1];
 const statusOf=source=>source.match(/待付款|待支付|等待买家付款|未付款|交易关闭|已关闭|交易取消|已取消|退款成功|退款中|部分发货|交易成功|交易完成|已完成|待评价|已签收|已妥投|已收货|等待卖家发货|待发货|买家已付款|已付款|已支付|待收货|等待买家确认收货|卖家已发货|已发货|运输中|派送中|待取件/)?.[0];
 const parcelSelector='.parcel,.logistics-item,[data-parcel]';
 function packageFrom(el,oid){
  const info=rendered(el);
  const number=el.getAttribute('data-qty')||info.match(/(?:发货数量|包裹数量|数量)\s*[:：]?\s*(\d+)(?![.\d])/)?.[1];
  return {sub_order_id:oid,invoice_no:el.getAttribute('data-tracking')||tracking(info),
   logistics_company:el.getAttribute('data-carrier')||company(info),send_goods_detail:[{type:0,amount:number}]}
 }
 function lineFrom(block){
  const attr=k=>block.getAttribute('data-'+k);
  const field=s=>rendered(select(block,s)[0]);
  const links=select(block,hrefSelector),img=select(block,'img')[0];
  const title=select(block,titleSelector)[0]||links.find(a=>rendered(a));
  const sku=select(block,'[class*="sku"],[class*="spec"],[class*="subInfo"]')[0];
  const info=rendered(block,[title,sku,...select(block,parcelSelector)]);
  const number=field('[class*="quantity"],[class*="Quantity"],[class*="itemCount"]');
  const num=attr('qty')||attr('quantity')||number.match(/^[×xX*]?\s*(\d+)\s*件?$/)?.[1]||
   info.match(/(?:[×xX*]|数量\s*[:：]?)\s*(\d+)(?![.\d])/)?.[1]||info.match(/(\d+)\s*件/)?.[1];
  const amount=field('[class*="actualTotalFee"],[class*="item-total"],[class*="line-payment"],.item-paid');
  const link=links[0]?.getAttribute('href');
  const oid=attr('sub-order-id')||attr('suborder-id')||attr('oid')||
   info.match(/子订单(?:编号|号)\s*[:：]?\s*(\d+)/)?.[1]||url(link)?.searchParams.get('subOrderId');
  return {
   ...product(link),oid,title:attr('item-title')||rendered(title)||img?.getAttribute('alt'),
   sku_properties_name:attr('sku')||rendered(sku),num,
   payment:attr('payment')||attr('paid')||paid(info)||amount||undefined,
   unit:field('.unit-price,[class*="unitPrice"],[class*="itemInfoColPrice"] .trade-price-container')||
    info.match(/单价\s*[:：]?\s*[¥￥]?\s*([\d,.]+)/)?.[1],
   pic_path:linePicture(links,block),
   invoice_no:attr('tracking')||tracking(info),logistics_company:attr('carrier')||company(info),
   status:attr('status')||statusOf(info)
  }
 }
 function orderFrom(card){
  const attr=k=>card.getAttribute('data-'+k);
  const blocks=select(card,lineSelector).filter(b=>{
   const outer=b.parentElement.closest(lineSelector);
   return !outer||!card.contains(outer)
  });
  const header=rendered(card,blocks);
  const detail=url(select(card,'a[href*="bizOrderId="],a[href*="biz_order_id="]')[0]?.getAttribute('href'));
  const tid=attr('order-id')||attr('tid')||detail?.searchParams.get('bizOrderId')||detail?.searchParams.get('biz_order_id')||
   header.match(/(?:订单编号|订单号)\s*[:：]?\s*(\d{6,36})(?!\d)/)?.[1];
  const created=attr('created')||attr('order-date')||header.match(/20\d\d[-年/]\d\d?[-月/]\d\d?日?(?:[ T]\d\d?:\d\d(?::\d\d)?)?/)?.[0];
  const total=attr('paid')||attr('payment')||paid(header)||rendered(select(card,'.order-paid,[class*="actualFee"]')[0])||undefined;
  const status=attr('status')||statusOf(header);
  if(!blocks.length){
   const urls=new Set(select(card,hrefSelector).map(a=>product(a.getAttribute('href')).num_iid));
   if(urls.size===1&&select(card,titleSelector).length<=1)blocks.push(card)
  }
  const orders=blocks.map(lineFrom);
  const counts=new Map(),combine_logistics_details=[];
  for(const [index,item] of orders.entries()){
   item.oid||=fallback(item,counts);
   // A displayed unit price is usable only if the complete order
   // subsequently reconciles to the visible payment, down to one fen.
   if(orders.length>1&&total&&item.payment==null&&cents(item.unit))
    item.payment=(cents(item.unit)*qty(item.num)/100).toFixed(2);
   for(const box of select(blocks[index],parcelSelector))combine_logistics_details.push(packageFrom(box,item.oid))
  }
  if(select(card,titleSelector).length>orders.length||/展开剩余商品|展开全部商品/.test(header))orders.length=0;
  return {tid,created,status,payment:total,orders,combine_logistics_details,sid:attr('tracking')||tracking(header),
   logistics_company:attr('carrier')||company(header),
   post_fee:header.match(/(?:运费|快递费)\s*[:：]?\s*[¥￥]?\s*([\d,]+(?:\.\d+)?)/)?.[1]}
 }
 function scan(doc,lookup){
  const cards=select(doc,cardSelector).filter(card=>!card.parentElement?.closest(cardSelector));
  if(!cards.length)return {rows:[],issues:['На странице нет видимых заказов Taobao. Открой раздел «已买到的宝贝» и дождись загрузки списка.']};
  const orders=cards.map(orderFrom),recent=lookup?.(orders.map(o=>o.tid));
  const previous=new Map();
  const resolved=orders.map(order=>{
   const latest=recent?.get(order.tid);
   if(!latest||unpaid.test(order.status)||!order.orders.length)return order;
   const lines=list(latest.orders,'order'),combine_logistics_details=[];
   if(lines.length!==order.orders.length)return {...order,orders:[]};
   for(const line of lines){
    if(!line)continue;
    const matches=order.orders.filter(i=>i.oid===line.oid||i.oid?.startsWith('item-')&&
     text(i.title)===text(line.title)&&qty(i.num)===qty(line.num)&&
     (!i.num_iid||!line.num_iid||i.num_iid===line.num_iid)&&
     (lines.length===1||text(i.sku_properties_name)===text(line.sku_properties_name)));
    if(matches.length!==1)continue;
    const item=matches[0];
    if(item.oid!==line.oid)previous.set(order.tid+'/'+line.oid,item.oid);
    line.pic_path||=item.pic_path;
    if(line.num_iid&&line.num_iid===item.num_iid)line.sku_id||=digits(item.sku_id);
    line.invoice_no||=item.invoice_no;
    line.logistics_company||=item.logistics_company;
    for(const box of order.combine_logistics_details){
     if(box.sub_order_id===item.oid)combine_logistics_details.push({...box,sub_order_id:line.oid})
    }
   }
   return {...latest,combine_logistics_details,sid:order.sid,logistics_company:order.logistics_company}
  });
  const result=parse(resolved);
  result.viewers=new Set(resolved.filter(o=>o.viewer===true).map(o=>o.tid));
  // The detail API links a parcel to the parent order only. Check the
  // complete order before any date filters, selection or rejected lines.
  const eligible=new Set(),review=new Set();
  for(const order of resolved){
   const lines=list(order.orders,'order');
   if(!lines.length||lines.some(i=>!i||i.invoice_no||!qty(i.num)||i.refund_status&&i.refund_status!=='NO_REFUND')||
      order.sid||order.combine_logistics_details?.length||partial.test(order.status)||order.is_part_consign||
      !doc.getElementById('shopOrderContainer_'+order.tid))continue;
   // A parent-level number for several items must be confirmed by the buyer.
   (lines.length===1&&qty(lines[0].num)===1?eligible:review).add(order.tid)
  }
  result.trackable=eligible;
  result.review=review;
  for(const row of result.rows){
   const legacy=previous.get(row.orderId+'/'+row.lineId);
   if(legacy)row.previousLineId=legacy
  }
  return result
 }
 return {scan,fromJSON,buyerOrders,orderKey:o=>o?.tid}
})();
