'use strict';
(()=>{
 const market=typeof CargoMarket==='undefined'?null:CargoMarket;
 if(!market&&location.pathname!=='/orders.html')return;
 const adapter=createOrdersAdapter(market,market?null:CargoPdd,market?CargoPages:null,document);
 const shopName=adapter.name;
 let shopAccount='main',importFile=null;
 const readCurrent=()=>adapter.current(shopAccount,null,plan?.known);
 const readList=async(known=plan?.known)=>{
  const t=CargoProtocol.clock();
  const result=await adapter.read(shopAccount,importFile,known);
  CargoProtocol.sample(ext.runtime,'shop-read',CargoProtocol.clock()-t);
  return result
 };
 const $=document.createElement.bind(document),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const ext=typeof browser==='undefined'?chrome:browser;
 const pendingCalls=new Set();
 const cancel=operation=>{
  if(pendingCalls.has(operation))CargoProtocol.send(ext.runtime,'cancel',{operation}).catch(()=>{})
 };
 async function tell(type,data={}){
  if(!['plan','taobao-track','deliver'].includes(type))return CargoProtocol.send(ext.runtime,type,data);
  pendingCalls.add(type);
  try{return await CargoProtocol.send(ext.runtime,type,data)}finally{pendingCalls.delete(type)}
 }
 const host=$('div'),root=host.attachShadow({mode:'closed'}),style=$('style'),panel=$('section');
 panel.lang='ru';panel.setAttribute('aria-label','Cargo XXL');
 style.textContent=CargoPanelStyle.css;
 root.append(style,panel);
 // Use the packaged font for Russian and numbers. Keep system fallback for Chinese.
 async function loadTypeface(){
  if(!document.fonts||typeof FontFace==='undefined')return;
  const bytes=await tell('uiFont');
  if(!bytes)return;
  const face=new FontFace('Cargo XXL UI',bytes,{weight:'100 900'});
  document.fonts.add(await face.load())
 }
 loadTypeface().catch(()=>{});
 const node=(name,text,cls)=>{const e=$(name);if(text)e.textContent=text;if(cls)e.className=cls;return e};
 const paths={
  close:'M6 6l12 12M6 18 18 6',
  calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18',
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-2 6 6 6',
  back:'M20 12H4m6-6-6 6 6 6',
  minimize:'M5 12h14',refresh:'M20 5v6h-6 M4 19v-6h6 M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4',
  down:'M12 4v15m-6-6 6 6 6-6',next:'M4 12h16m-6-6 6 6-6 6',
  download:'M4 15v4h16v-4M12 3v11m-5-5 5 5 5-5',
  truck:'M3 16H2V5h12v11H8m6-8h4l4 5v3h-1m-5 0h-2M8 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0m13 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  done:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  parcel:'M3 7l9-4 9 4v10l-9 4-9-4zm0 0 9 4 9-4m-9 4v10M7.5 5l9 4v4'
 };
 // Inline vectors also work on shop pages with a restrictive image policy.
 const {brandLayers}=CargoPanelStyle;
 function icon(name){
  const drawing=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
  const svg=drawing('svg'),brand=name==='brand';
  svg.setAttribute('aria-hidden','true');svg.setAttribute('class',brand?'brand':'glyph');
  svg.setAttribute('viewBox',brand?'0 0 96 96':'0 0 24 24');
  for(const [fill,d] of brand?brandLayers:[[null,paths[name]]]){
   const path=drawing('path');path.setAttribute('d',d);if(fill)path.setAttribute('fill',fill);svg.append(path)
  }
  return svg
 }
 function button(label,fn,cls,glyph){
  const btn=node('button',label,cls);btn.type='button';
  if(glyph){
   if(cls==='icon'){btn.title=label;btn.setAttribute('aria-label',label);btn.textContent=''}
   if(glyph==='next')btn.append(icon(glyph));else btn.prepend(icon(glyph))
  }
  btn.onclick=async event=>{
   if(!event.isTrusted||btn.disabled||btn.hasAttribute('aria-busy'))return;
   const group=btn.closest('.actions');
   if(group?.querySelector('[aria-busy]'))return;
   btn.setAttribute('aria-busy','true');
   try{await fn()}
   catch{if(btn.isConnected)showError('Не удалось выполнить действие. Обнови вкладку и повтори.')}
   finally{btn.removeAttribute('aria-busy')}
  };
  return btn
 }
 function progressBar(label,max=0){
  const progress=$('progress');
  progress.setAttribute('aria-label',label);
  if(max>0){progress.max=max;progress.value=0}
  return progress
 }
 function showError(text){
  let error=panel.querySelector('[role="alert"]');
  if(!error){
   error=node('p','','error');error.setAttribute('role','alert');panel.append(error)
  }
  error.textContent=text
 }
 function mount(){
  host.removeAttribute('data-expanded');
  if(!host.isConnected)document.documentElement.append(host);
  panel.className='';panel.replaceChildren();panel.scrollTop=0
 }

 panel.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||!host.hasAttribute('data-expanded'))return;
  event.preventDefault();event.stopPropagation();compact(true)
 });
 function compact(focus=false){
  for(const operation of pendingCalls)cancel(operation);
  ++loadToken;restorePage();seenCards.clear();
  // Release DOM snapshots. A minimized panel keeps its explicit user choices and file.
  mount();panel.className='mini';
  const launcher=button('Cargo XXL',open,'','brand');
  launcher.setAttribute('aria-expanded','false');
  panel.append(launcher);
  if(focus)launcher.focus?.({preventScroll:true})
 }
 function heading(title,allowRefresh=false){
  const hadFocus=!!root.activeElement;
  mount();host.setAttribute('data-expanded','');
  const head=node('header'),intro=node('div','','title'),words=node('div'),tools=node('div','','commands');
  const h=node('h2','Cargo XXL');
  h.tabIndex=-1;h.setAttribute('aria-label','Cargo XXL · '+title);
  words.append(h,node('small',title));
  intro.append(icon('brand'),words);
  if(allowRefresh)tools.append(button('Обновить',()=>{
   if(market){importFile=null;CargoPages.reset()}
   return refresh()
  },'icon','refresh'));
  tools.append(button('Свернуть',()=>compact(true),'icon','minimize'));
  head.append(intro,tools);panel.append(head);
  if(hadFocus)h.focus({preventScroll:true})
 }
 const price=n=>(n/100).toFixed(2).replace('.',',')+' ¥';
 function download(rows){
  const url=URL.createObjectURL(new Blob([JSON.stringify({format:market?'cargoxxl/market-1':'cargoxxl/pdd-1',rows})],{type:'application/json'}));
  const link=node('a');link.href=url;link.download='CargoXXL-'+shopName+'.json';
  root.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),4000)
 }
 const seenCards=adapter.seen;
 let loadToken=0,scrollBeforeSearch=null,search=null;
 function restorePage(){
  search?.close();search=null;
  if(scrollBeforeSearch!==null)window.scrollTo(0,scrollBeforeSearch);
  scrollBeforeSearch=null
 }
 const range={from:'',to:''};
 const dayLabel=day=>day.split('-').reverse().join('.');
 const {dayValue,dayField,dateCalendar}=createCalendar({node,button,$,dayLabel});
 const inRange=day=>(!range.from||day>=range.from)&&(!range.to||day<=range.to);
 const periodLabel=()=>[range.from?'с '+dayLabel(range.from):'',range.to?'по '+dayLabel(range.to):''].filter(Boolean).join(' ')||'За всё время';
 let plan=null,requested=null;
 // A manual override wins over the automatic choice for this account.
 const manual=new Map();
 let editing=null,selectionStart=0;
 function resetChoices(){manual.clear();editing=null;selectionStart=0}
 function selected(row){
  return manual.get(row.id)??(editing?editing.has(row.id):!!plan?.known&&relevant(row))
 }
 const stageLabel={waiting:'Ждёт отправки',transit:'В пути по Китаю',signed:'Вручено в Китае',completed:'Сделка завершена',refunded:'Деньги возвращены'};
 function relevant(row){
  if(requested)return requested.has(row.id);
  const known=plan?.known?.[row.id];
  return row.stage==='refunded'?!known?.refunded:known?.refresh!==false
 }
 async function refresh(draft=null){
  const token=loadToken;
  if(!host.hasAttribute('data-expanded'))heading('Заказы '+shopName);
  const pending=node('p','Сверяю заказы с Cargo XXL…');
  pending.setAttribute('role','status');
  const progress=progressBar('Сверка с Cargo XXL');
  const stop=button('Остановить сверку',()=>{
   cancel('plan');compact(true)
  });
  panel.append(pending,progress,stop);
  let next;
  try{next=await tell('plan')}finally{progress.remove();pending.remove();stop.remove()}
  if(token!==loadToken)return;
  if(draft&&(next?.blocked||draft.space&&(draft.space!==next?.space||draft.origin!==next?.origin))){
   showError('Войди в исходный аккаунт Cargo XXL и повтори.');return
  }
  if(next?.blocked){
   heading('Обновление заказов',true);
   showError('Открой исходный аккаунт Cargo XXL в этом браузере и нажми «Обновить».');return
  }
  let source;
  // Only saved drafts and targeted refreshes can carry a legacy account label.
  const alias=draft?.rows[0].account||next?.alias||'main';
  if(plan?.space!==next?.space||plan?.origin!==next?.origin||shopAccount!==alias){
   resetChoices();adapter.clear();
  }
  shopAccount=alias;
  if(draft){
   // Reopening the browser tab can leave a draft whose source rows have
   // not loaded yet. Keep the download and transfer available in that case.
   const available=new Set();
   source=await readList(next?.known);
   if(token!==loadToken)return;
   for(const {ready} of source.cards)if(ready)available.add(ready.id);
   if(draft.rows.some(row=>!available.has(row.id))){
    showError('Не все выбранные заказы загружены. Проверь открытый список и повтори.');return
   }
   const accepted=await tell('edit',{id:draft.id});
   if(token!==loadToken)return;
   if(!accepted){showError('Выбор устарел. Открой панель заново.');return}
   resetChoices();editing=new Set(draft.rows.map(row=>row.id))
  }
  plan=next;
  requested=plan?.ids?new Set(plan.ids):null;
  if(market){
   source??=await readList();
   if(token!==loadToken)return;
   return choose('',source)
  }
  if(requested){
   const days=[...requested].map(id=>plan.known[id]?.day).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
   range.from=days[0]||'';range.to=days.at(-1)||'';
   return loadMore()
  }
  source??=await readList();
  if(token===loadToken)choose('',source)
 }
 async function start(picked){
  const started=selectionStart||Date.now();
  let delivery;
  if(market?.source==='taobao'&&!importFile&&picked.some(c=>c.canTrack)){
   delivery=await lookupTracks(picked);
   if(!delivery)return;
   // Preserve the original selection, allowing only the delivery changes
   // verified within this tab. The fresh list check below still applies.
   picked=picked.map(market.withDelivery)
  }
  const token=loadToken;
  // A refreshed list must not leak other dates into the selection.
  const current=new Map();
  const snapshot=await adapter.recheck(shopAccount,importFile,plan?.known),cards=snapshot.cards;
  if(token!==loadToken)return;
  for(const {ready} of cards)if(ready)current.set(ready.id,ready);
  const rows=[];
  for(const entry of picked){
   const prev=entry.ready,row=current.get(prev.id);
   if(!row||market&&JSON.stringify(row)!==JSON.stringify(prev)||!inRange(row.date.slice(0,10))||row.date!==prev.date||row.cny!==prev.cny||row.path!==prev.path||
      row.qty!==prev.qty||row.original!==prev.original||row.sku!==prev.sku||
      row.stage!==prev.stage||prev.tracking&&row.tracking!==prev.tracking){
    choose('Список изменился. Проверь заказ № '+(prev.orderId||prev.id)+' и отмеченные покупки.',market?snapshot:undefined);return
   }
   rows.push(row)
  }
  if(!rows.length)return;
  const job=await tell('put',{rows,started,space:plan?.space,origin:plan?.origin,delivery});
  if(token!==loadToken)return;
  if(!job){showError('Выбор устарел. Обнови список заказов и повтори.');return}
  if(job.tooLarge||job.error){
   showError(job.error||'Не хватило памяти расширения. Скачай выбранные заказы или сократи период.');
   panel.querySelector('.fallback')?.remove();
   panel.append(button('Скачать JSON',()=>download(rows),'fallback','download'));
   return
  }
  await showResults(job)
 }
 async function loadMore(){
  const token=++loadToken;
  scrollBeforeSearch=window.scrollY;
  heading('Поиск заказов · '+periodLabel());
  const status=node('p','Читаю покупки…'),progress=progressBar('Поиск заказов');
  status.setAttribute('role','status');
  function finish(note,snapshot){
   if(loadToken!==token)return;
   restorePage();choose(note,snapshot)
  }
  panel.append(status,progress,button('Остановить загрузку',()=>finish('Поиск остановлен. Показаны уже найденные покупки.')));
  try{
   search=CargoPdd.watch(document,seenCards);
   await scanPages(token,status,finish,search)
  }
  catch{
   if(token!==loadToken)return;
   restorePage();heading('Поиск заказов',true);
   showError('Не удалось прочитать список. Нажми «Обновить» или перезагрузи вкладку.')
  }
 }
 async function scanPages(token,status,finish,reader){
  const scanned=new Set();
  let last=null,previous=-1,stale=0,oldest='',olderBatches=0;
  while(token===loadToken){
   const snapshot=reader.read();
   if(last===snapshot)stale++;
   else{
    last=snapshot;
    const {cards,dates}=snapshot;
    let added=0,older=0;
    for(const [id,day] of dates){
     if(scanned.has(id))continue;
     scanned.add(id);added++;
     if(day&&(!oldest||day<oldest))oldest=day;
     if(day&&day<range.from)older++
    }
    let count=0;
    for(const {ready} of cards){
     if(ready&&(!requested||requested.has(ready.id))&&inRange(ready.date.slice(0,10)))count++
    }
    if(requested&&count===requested.size){finish('Найдены все запрошенные заказы.',snapshot);return}
    status.textContent='Просмотрено '+scanned.size+' · Найдено '+count+(oldest?' · Дошли до '+dayLabel(oldest):'');
    // A pinned or out-of-order older card alone must not end the search.
    // Wait for a group or two consecutive single rows before stopping.
    if(added)olderBatches=older===added?olderBatches+1:0;
    if(olderBatches&&(added>1||olderBatches>=2)){
     finish('Дошли до заказов раньше '+dayLabel(range.from)+'.',snapshot);return
    }
    const size=seenCards.size+cards.length+count;
    stale=!added&&previous===size?stale+1:0;
    previous=size
   }
   if(stale>=7){
    finish('Новых строк пока нет. Если список загрузился не полностью, повтори поиск.',snapshot);return
   }
   window.scrollBy(0,-260);
   await sleep(140);if(token!==loadToken)return;
   window.scrollTo(0,document.documentElement.scrollHeight);
   await sleep(950)
  }
 }
 function thumbnail(path){
  const photo=node('span','','thumbnail'),fallback=()=>photo.replaceChildren(icon('parcel'));
  if(!path){fallback();return photo}
  const pic=node('img');pic.alt='';pic.referrerPolicy='no-referrer';pic.loading='lazy';
  // Keep the full-size URL in the packet, but avoid decoding dozens of
  // full-resolution originals just for the picker.
  if(market?.source==='taobao'&&/^https:\/\/img\.alicdn\.com\/.+\.(?:jpe?g|png)$/i.test(path)){
   pic.onerror=()=>{pic.onerror=fallback;pic.src=path};
   pic.src=path+'_200x200.jpg'
  }else{
   pic.onerror=fallback;pic.src=market?path:'https://img.pddpic.com/'+path+'?imageMogr2/thumbnail/200x'
  }
  photo.append(pic);return photo
 }
 async function collectPages(){
  const token=++loadToken,active=()=>token===loadToken;
  heading('Поиск заказов · '+periodLabel());
  const status=node('p','Ищу начало списка '+shopName+'…'),found=new Set();
  status.setAttribute('role','status');
  async function finish(note){
   if(!active())return;
   const end=++loadToken,snapshot=await readList();
   if(end===loadToken)choose(note,snapshot)
  }
  const progress=progressBar('Поиск заказов');
  panel.append(status,progress,button('Остановить',()=>finish('Загрузка остановлена.')));
  const note=await CargoPages.collect(shopAccount,readCurrent,active,(pages,count,total,cards)=>{
   for(const {ready} of cards){
    if(ready&&(!requested||requested.has(ready.id))&&inRange(ready.date.slice(0,10)))found.add(ready.id)
   }
   if(total>0){progress.max=total;progress.value=Math.min(total,count)}
   status.textContent='Страниц · '+pages+' · Заказов · '+count+(total?' из '+total:'')+' · Найдено позиций · '+found.size
  }).catch(()=> 'Не удалось прочитать следующую страницу.');
  await finish(note)
 }
 const pageSize=60;
 function choose(note='',source=adapter.current(shopAccount,null,plan?.known)){
  ++loadToken;
  const ready=source.cards.filter(c=>c.ready&&(!requested||requested.has(c.ready.id)));
  const {orders,loose}=market?{orders:[],loose:[]}:CargoPdd.issues(source,requested);
  let report=false;
  if(requested&&ready.length!==requested.size)note=[note,'Найдено '+ready.length+' из '+requested.size+'. Остальные заказы не подтверждены списком.'].filter(Boolean).join(' ');
  heading(requested?'Обновление заказов':'Заказы '+shopName,true);
  panel.className='picker';
  const dates=node('div','','dates'),title=node('div','','line'),inputs=node('div','','bounds');
  const results=node('div','','results');
  // Only reuse the first screen of each filter, within this one snapshot.
  // Limit retained rows to two pages even when many dates are tried.
  const rows=new Map();
  function viewFor(entry){
   if(rows.has(entry))return rows.get(entry);
   if(rows.size===pageSize*2)rows.delete(rows.keys().next().value);
   const view=orderRow(entry);
   rows.set(entry,view);
   return view
  }
  const start=dayField('С',range.from,filter,()=>openStart());
  const end=dayField('По',range.to,filter,()=>openEnd());
  inputs.append(start.field,end.field);
  const from=start.input,to=end.input;
  const reset=button('Сбросить',()=>{from.value=to.value='';filter()},'plain');
  const find=importFile?button('К заказам',async()=>{importFile=null;CargoPages.reset();await refresh()},'more','back'):
   button('Найти заказы',market?collectPages:loadMore,'more','search');
  title.append(node('strong','Дата заказа · Китай'),reset);
  dates.append(title,inputs,find);
  const calendar=dateCalendar(dates,find,results,filter);
  const openStart=calendar.bind(start,end),openEnd=calendar.bind(end,start);
  if(market){
   const tools=node('div','','shop-tools'),chooser=$('input');
   chooser.type='file';chooser.accept='.json,application/json';chooser.hidden=true;
   const fileBtn=button('Загрузить JSON',()=>chooser.click(),'more','download');
   chooser.onchange=async()=>{
    const file=chooser.files[0];chooser.value='';
    if(!file)return;
    const token=loadToken;
    if(file.size>32*1024*1024){showError('Файл больше 32 МБ.');return}
    try{
     const value=market.parse(await file.text());
     if(!value)throw Error();
     const snapshot=await market.snapshot(shopAccount,value);
     if(token!==loadToken)return;
     if(!snapshot.cards.length&&!snapshot.issues.length)throw Error();
     importFile=value;CargoPages.reset();resetChoices();choose('',snapshot)
    }catch{if(token===loadToken)showError('Не удалось прочитать файл заказов '+shopName+'. Проверь формат JSON.')}
   };
   tools.append(find,fileBtn,chooser);
   dates.append(tools);
   if(!importFile){
    const {index,pages,total,ids,loaded,count}=source.page;
    const info=loaded?'Загружено страниц · '+loaded:index&&pages?'Страница '+index+' из '+pages:'Открытая страница';
    const number=count||ids?.length||0;
    dates.append(node('small',info+' · Заказов '+number+(total?' из '+total:'')));
    if(market.source==='1688'&&ready.some(c=>c.ready.tracking&&!c.ready.carrier)){
     dates.append(button('Считать перевозчиков',watchCarriers,'plain','truck'))
    }
   }else dates.append(node('small','Источник — файл JSON. Для возврата к списку магазина нажми «К заказам».'));
   if(source.issues.length){
    const warnings=node('details');
    warnings.append(node('summary','Замечания · '+source.issues.length));
    for(const text of source.issues)warnings.append(node('small',text));
    dates.append(warnings)
   }
  }
  panel.append(dates,results);
  function filter(){
   const t=CargoProtocol.clock();
   calendar.hide();note='';report=false;render();
   CargoProtocol.sample(ext.runtime,'shop-filter',CargoProtocol.clock()-t)
  }
  function render(){
   // Release the previous list and its selection totals before reusing a row.
   for(const {check} of rows.values())check.onchange=null;
   results.replaceChildren();
   const first=dayValue(from.value),last=dayValue(to.value);
   const bad=first===null||last===null;
   const reversed=!!(first&&last&&first>last);
   reset.disabled=!(from.value||to.value);
   find.disabled=bad||reversed;
   from.setAttribute('aria-invalid',String(first===null||reversed));
   to.setAttribute('aria-invalid',String(last===null||reversed));
   if(find.disabled){
    const error=node('p',bad?'Введи дату в формате ДД.ММ.ГГГГ.':'Дата начала должна быть не позже даты окончания.','error');
    error.setAttribute('role','alert');results.append(error);return
   }
   range.from=first;range.to=last;
   const limited=first||last;
   const cards=limited?ready.filter(c=>inRange(c.ready.date.slice(0,10))):ready;
   const rejected=orders.filter(c=>!c.day||inRange(c.day));
   const unknown=rejected.filter(c=>!c.day).length;
   if(source.page.invalid)results.append(node('p','Данные списка пришли не полностью. Обнови вкладку и повтори поиск.','error'));
   if(report){
    const back=button('К выбору заказов',()=>{report=false;render()},'','back');
    const summary=['Заказов с номером · '+rejected.length];
    if(unknown)summary.push('из них без даты · '+unknown);
    if(loose.length)summary.push('карточек без номера · '+loose.length);
    results.append(back,node('p',summary.join(' · '),'hint'));
    if(limited&&(unknown||loose.length))results.append(node('small','Для записей без даты период неизвестен.'));
    if(loose.length)results.append(node('small','Карточки без номера могут относиться к тем же заказам.'));
    results.append(orderList(rejected.concat(loose),viewFor));
    back.focus?.({preventScroll:true});return
   }
   if(rejected.length||loose.length){
    const label=rejected.length?'Причины пропуска · '+rejected.length:'Карточки без номера · '+loose.length;
    results.append(button(label,()=>{report=true;render()},'more','next'))
   }
   if(note)results.append(node('p',note,'hint'));
   else if(!plan?.known&&cards.length){
    const address=plan?.origin||'Cargo XXL';
    const hint=plan?.unavailable==='tab'?'Для автовыбора открой '+address+' в этом браузере и обнови панель.':
     plan?.unavailable==='account'?'Проверь вход в '+address+' и обнови панель.':
     'Для автовыбора обнови вкладку '+address+', затем эту панель.';
    results.append(node('p',hint,'hint'))
   }
   if(!cards.length){
    if(rejected.length||loose.length){
     results.append(node('p','Нет готовых к передаче заказов. Открой отчёт выше или повтори поиск после загрузки списка.','notice'));return
    }
    results.append(node('p',limited?'За этот период заказов пока нет. Проверь даты и загруженные страницы.':
     'Открой «Мои заказы» и дождись появления покупок.','notice'));return
   }
   results.append(orderList(cards,viewFor))
  }
  render()
 }
 function deliveryLine(row){
  const line=node('small','','track');
  const stage=node('span',stageLabel[row.stage]||'Нет статуса','stage '+row.stage);
  stage.prepend(icon(({signed:'done',waiting:'clock',completed:'parcel',refunded:'back'})[row.stage]||'truck'));
  line.append(stage);
  const tracks=row.parcels?.map(p=>p.tracking+' × '+p.qty).join(' · ')||row.tracking;
  if(tracks){
   if(market&&row.carrier)line.append(node('span',row.carrier,'carrier'));
   line.append(node('span',tracks,'tracking'));
   line.title=[row.carrier,tracks].filter(Boolean).join(' · ')
  }else if(row.stage!=='waiting'&&row.stage!=='refunded')line.append(node('span','Без трека','no-track'));
  return line
 }
 function orderRow({item,ready,reason,id,day}){
  const check=node('input');check.type='checkbox';check.disabled=!ready;
  const row=node('label'),body=node('span','','info'),line=node('span','','line');
  const name=node('strong',item.original||'Заказ '+shopName);
  name.title=name.textContent;
  line.append(name,node('b',item.cny?price(item.cny):'—'));body.append(line);
  if(ready){
   const qty=item.qty+' шт.';
   const parts=item.qty>1?[qty,item.sku]:[item.sku,qty];
   const variant=node('small',parts.filter(Boolean).join(' · '),'variant');
   variant.title=variant.textContent;
   const meta=node('small','','meta'),day=node('time',dayLabel(ready.date.slice(0,10)));
   day.dateTime=ready.date.slice(0,10);
   meta.append(day,node('span','№ '+(ready.orderId||ready.id)));
   if(!requested&&plan?.known&&!relevant(ready)){
    const saved=node('span','В базе','saved');
    saved.title='Уже в Cargo XXL. Для повторной передачи отметь вручную.';
    meta.append(saved)
   }
   body.append(variant,deliveryLine(ready),meta)
  }else{
   const meta=node('small',(day?dayLabel(day):'Без даты')+' · '+(id?'№ '+id:'Без номера'),'meta');
   body.append(meta,node('small',reason,'unavailable'))
  }
  row.append(check,thumbnail(item.path),body);
  return {row,check}
 }
 function trackSummary(count,tracks,returns){
  return 'С треком '+tracks+' · Без трека '+(count-tracks-returns)+(returns?' · Возвраты '+returns:'')
 }
 async function watchCarriers(){
  const token=++loadToken;
  heading('Перевозчики 1688');
  const status=node('p','Читаю сведения о доставке…');
  status.setAttribute('role','status');
  async function finish(){
   if(token!==loadToken)return;
   const end=++loadToken,snapshot=await readList();
   if(end===loadToken)choose('',snapshot)
  }
  const progress=progressBar('Сведения о доставке');
  panel.append(status,progress,node('small','Открой сведения о доставке в текущем списке 1688. Перевозчик привяжется только при совпадении полного трека.'),button('Готово',finish,'primary'));
  while(token===loadToken){
   const {cards}=await readCurrent();
   if(token!==loadToken)return;
   const tracked=cards.filter(c=>c.ready.tracking);
   const count=tracked.filter(c=>c.ready.carrier).length;
   if(tracked.length){progress.max=tracked.length;progress.value=count}
   status.textContent='Перевозчик указан · '+count+' из '+tracked.length;
   if(tracked.length&&count===tracked.length)return finish();
   await sleep(900)
  }
 }
 async function lookupTracks(picked){
  const token=++loadToken,groups=new Map();
  for(const entry of picked){
   if(!entry.canTrack)continue;
   const id=entry.ready.orderId;
   if(!groups.has(id))groups.set(id,[]);
   groups.get(id).push(entry)
  }
  const work=CargoPages.ordered([...groups]);
  const errors={missing:'Заказ исчез со страницы.',client:'Клиент Taobao ещё не загрузился. Обнови вкладку.',
   noHistory:'В логистике Taobao нет данных по заказу (NoSuchOrder).',
   login:'Проверь вход в Taobao.',limited:'Taobao ограничил запросы. Проверь уведомления магазина.',
   bridge:'Не удалось запустить проверку в этой вкладке. Обнови расширение и страницу.',
   denied:'Taobao отклонил доступ к логистике.',api:'Метод логистики Taobao недоступен.',
   clientId:'Taobao не принял идентификатор клиента.',params:'Taobao отклонил параметры запроса.',
   service:'Сервис доставки Taobao временно недоступен.',
   network:'Ошибка сети при запросе логистики.',sdk:'Клиент Taobao не вернул ответ API.',
   format:'Неожиданный формат ответа логистики Taobao.',business:'Taobao не выдал доставку по этому заказу.',
   timeout:'Taobao не ответил вовремя.',mismatch:'Номер заказа или трек не совпадает.',
   empty:'Taobao не указал трек.',ambiguous:'Проверь состав посылок.',failed:'Taobao не подтвердил данные доставки.'};
  heading('Доставка Taobao');
  const status=node('p'),progress=progressBar('Получение треков',work.length);
  status.setAttribute('role','status');
  const failures=[];
  let checked=0,consecutive=0;
  async function stopTracks(){
   cancel('taobao-track');
   if(token!==loadToken)return;
   const end=++loadToken,snapshot=await readList();
   if(end!==loadToken)return;
   snapshot.issues.push(...failures);
   choose('Сбор остановлен. Найденные треки сохранены в списке.',snapshot)
  }
  const stop=button('Остановить',stopTracks);
  panel.append(status,progress,stop);
  for(const [orderId,entries] of work){
   if(token!==loadToken)return;
   status.textContent='Получаю треки · Заказ '+(checked+1)+' из '+work.length;
   progress.value=checked;
   const visible=await CargoPages.focus(orderId,readCurrent,()=>token===loadToken);
   if(token!==loadToken)return;
   if(!visible||!document.getElementById('shopOrderContainer_'+orderId)){
    const snapshot=await readList();
    if(token===loadToken)choose(visible?errors.missing:'Не удалось вернуться к нужной странице заказов.',snapshot);
    return
   }
   const result=await tell('taobao-track',{orderId}).catch(()=>null);
   if(token!==loadToken)return;
   progress.value=++checked;
   if(result?.tracking&&entries.some(c=>c.confirm)){
    const chosen=await confirmParcel(entries,result);
    if(token!==loadToken)return;
    const assigned=chosen.filter(c=>market.remember(c.ready,result)).length;
    if(assigned<entries.length)failures.push('№ '+orderId+' · '+(assigned?'Подтверждена только часть позиций.':'Привязка пропущена.'));
    heading('Доставка Taobao');
    panel.append(status,progress,stop);
    consecutive=0
   }
   else if(entries.length===1&&market.remember(entries[0].ready,result))consecutive=0;
   else{
    const reason=result?.error||(result?.tracking?'mismatch':'bridge');
    failures.push('№ '+orderId+' · '+(errors[reason]||errors.failed));
    if(['login','limited','client','missing','mismatch','denied','api','bridge','format','sdk','clientId','params'].includes(reason))break;
    consecutive=['failed','timeout','network','business','service'].includes(reason)?consecutive+1:0;
    if(consecutive>=3)break
   }
   if(checked<work.length)await sleep(500)
  }
  if(token!==loadToken)return;
  stop.disabled=true;
  for(const [id] of work.slice(checked))failures.push('№ '+id+' · Не проверен после остановки очереди.');
  return {checked,total:work.length,failures}
 }
 function confirmParcel(entries,parcel){
  return new Promise(resolve=>{
   heading('Проверь состав посылки');
   const list=node('div','','items'),checks=[];
   const apply=button('Привязать трек',()=>resolve(checks.filter(c=>c.check.checked).map(c=>c.entry)),'primary');
   apply.disabled=true;
   for(const entry of entries){
    const {row,check}=orderRow(entry);
    check.checked=false;
    check.onchange=()=>{apply.disabled=!checks.some(c=>c.check.checked)};
    checks.push({entry,check});list.append(row)
   }
   panel.append(node('strong',[parcel.carrier,parcel.tracking].filter(Boolean).join(' · ')),
    node('small','Taobao указал трек для заказа целиком. Отметь только товары, которые целиком входят в эту посылку.'),
    list,apply,button('Пропустить',()=>resolve([])))
  })
 }
 function orderList(cards,viewFor){
  const options=cards.filter(c=>c.ready),bar=node('div','','bar'),list=node('div','','items'),total=node('div','','summary');
  const content=document.createDocumentFragment();
  list.tabIndex=0;list.setAttribute('role','group');list.setAttribute('aria-label',options.length?'Заказы за выбранный период':'Причины пропуска');
  total.setAttribute('aria-live','polite');total.setAttribute('aria-atomic','true');
  const collect=button('Собрать выбранные',()=>start(options.filter(c=>selected(c.ready))),'primary','next');
  const boxes=new Map();
  let count=0,tracks=0,sum=0,returns=0;
  function account(row,direction){
   count+=direction;
   if(row.stage==='refunded'){returns+=direction;return}
   sum+=row.cny*direction;
   if(row.tracking)tracks+=direction
  }
  const summary=node('div'),counter=node('strong'),tracking=node('small'),amount=node('b','','value');
  summary.append(counter,tracking);total.append(summary,amount);
  function update(){
   if(count&&!selectionStart)selectionStart=Date.now();
   if(!count)selectionStart=0;
   counter.textContent='Выбрано '+count+' из '+options.length;
   tracking.textContent=trackSummary(count,tracks,returns);
   amount.textContent=price(sum);
   collect.disabled=!count;
   clear.disabled=!count
  }
  function apply(test){
   count=tracks=sum=returns=0;
   for(const {ready} of options){
    const checked=test(ready);
    manual.set(ready.id,checked);
    const box=boxes.get(ready.id);
    if(box)box.checked=checked;
    if(checked)account(ready,1)
   }
   update()
  }
  const clear=button('Снять',()=>apply(()=>false),'plain');
  clear.title='Снять выделение за этот период';
  if(options.length){
   bar.append(node('strong','Найдено · '+options.length));
   if(plan?.known&&!requested)bar.append(button('Новые и в пути',()=>apply(relevant)));
   bar.append(button('Выбрать все',()=>apply(()=>true)),clear);
   content.append(bar)
  }
  // Totals include all pages. A single tick only changes one contribution.
  for(const {ready} of options)if(selected(ready))account(ready,1);
  let shown=0;
  const more=button('Показать ещё',appendCards,'plain','down');
  function appendCards(){
   const firstNew=shown;
   const next=Math.min(shown+pageSize,cards.length);
   for(;shown<next;shown++){
    const entry=cards[shown],row=entry.ready;
    const {row:label,check}=firstNew?orderRow(entry):viewFor(entry);
    if(row){
     check.checked=selected(row);boxes.set(row.id,check);
     check.onchange=()=>{
      if(selected(row)===check.checked)return;
      manual.set(row.id,check.checked);account(row,check.checked?1:-1);update()
     }
    }
    list.append(label)
   }
   more.hidden=shown>=cards.length;
   if(firstNew)list.children[firstNew].querySelector('input')?.focus()
  }
  // Keep the action outside virtual rows. Their measured heights change as
  // they scroll into view, and must not move the button during a click.
  appendCards();content.append(list,more);
  if(options.length)content.append(total,collect);
  update();return content
 }
 async function showResults(job){
  const pending=loadToken,origin=await tell('destination');
  if(pending!==loadToken)return;
  const token=++loadToken,rows=job.rows;
  heading('Проверка перед передачей · '+rows.length);
  if(market)panel.append(node('strong',shopName));
  const purchases=rows.filter(r=>r.stage!=='refunded'),returns=rows.length-purchases.length;
  const sum=purchases.reduce((s,r)=>s+r.cny,0),tracks=purchases.filter(r=>r.tracking).length;
  const ok=node('div','','ok'),info=node('div'),actions=node('div','','actions');
  info.append(node('b',price(sum)),node('small',trackSummary(rows.length,tracks,returns)));
  ok.append(icon('parcel'),info);panel.append(ok);
  if(returns)panel.append(node('p','Возвраты попадут в историю. В сумму покупок они не входят.'));
  if(job.delivery){
   const {checked,total,failures}=job.delivery;
   const report=node('div','','dates'),details=node('details');
   details.append(node('summary','Доставка Taobao · Проверено заказов '+checked+' из '+total));
   if(failures.length)report.append(node('p',failures[0],'notice'));
   for(const issue of failures)details.append(node('small',issue));
   const found=new Set(purchases.filter(r=>r.tracking).map(r=>'№ '+r.orderId+' · '+[r.carrier,r.tracking].filter(Boolean).join(' · ')));
   for(const text of found)details.append(node('small',text));
   report.append(details);panel.append(report)
  }else if(tracks<purchases.length)panel.append(node('p','Треки можно обновить позже из Cargo XXL.'));
  panel.append(node('p','Проверь покупки и назначь получателей в Cargo XXL. Заказы сохранятся после подтверждения.'));
  const destination=node('p','Сервер · '+origin,'destination'),notice=node('p');
  notice.setAttribute('role','status');notice.setAttribute('aria-atomic','true');notice.hidden=true;
  const settings=button('Настройки подключения',()=>tell('settings'),'plain');
  settings.hidden=true;
  const transfer=button('Передать в Cargo XXL',async()=>{
   settings.hidden=true;
   notice.hidden=false;notice.className='notice';notice.textContent='Проверяю подключение…';
   const stop=button('Остановить передачу',()=>cancel('deliver'));
   const progress=progressBar('Передача заказов');
   panel.append(progress,stop);
   let result;
   try{result=await tell('deliver',{origin})}
   catch{result={error:'Не удалось связаться с расширением. Повтори попытку.'}}
   finally{progress.remove();stop.remove()}
   if(token!==loadToken)return;
   if(result?.changed){
    await showResults(job);
    panel.append(node('p','Адрес сервера изменился. Проверь его и подтверди передачу ещё раз.','notice'));
   }else if(result?.code==='cancelled'){
    notice.textContent='Передача остановлена. Выбор сохранён.';
    transfer.focus?.()
   }else if(result?.ok){
    notice.textContent='Покупки переданы на проверку. Подтверди сохранение во вкладке Cargo XXL.';
    transfer.textContent='Открыть переданные заказы'
   }
   else{
    notice.className='error';
    if(result?.error){
     transfer.textContent='Повторить передачу';settings.hidden=false
    }
    notice.textContent=result?.error||'Время хранения истекло. Собери заказы заново.'
   }
  },'primary','next');
  const secondary=node('div','','secondary-actions');
  secondary.append(button('Изменить выбор',()=>refresh(job),'','back'),button('Скачать JSON',()=>download(rows),'','download'));
  const reset=button('Очистить и начать заново',async()=>{
   await tell('clear');
   if(token!==loadToken)return;
   resetChoices();adapter.clear();importFile=null;range.from=range.to='';await refresh()
  },'plain');
  actions.append(destination,transfer,secondary,reset);
  panel.append(actions,notice,settings)
 }
 async function open(){
  const token=++loadToken;
  restorePage();
  try{
   const job=await tell('get');
   if(token!==loadToken)return;
   if(job)await showResults(job);else await refresh()
  }catch{
   if(token!==loadToken)return;
   heading('Заказы '+shopName);
   showError('Не удалось открыть список. Повтори попытку или обнови вкладку.');
   panel.append(button('Повторить',open))
  }
 }
 let disabled=false;
 ext.runtime.onMessage.addListener((m,sender,reply)=>{
  if(disabled)return;
  if(m.type==='shop-disabled'&&m.market===adapter.source){
   disabled=true;document.dispatchEvent(new Event('cargo-xxl-stop'));
   compact();host.remove();resetChoices();plan=requested=importFile=null;
   adapter.clear();
   return
  }
  if(m.type==='open'){open();reply?.(true)}
  if(m.type==='committed'){resetChoices();adapter.clear();plan=requested=null;seenCards.clear();compact()}
 });
 window.addEventListener('pagehide',()=>{
  if(disabled)return;
  compact();resetChoices();plan=requested=importFile=null;
  adapter.clear();
 });
 compact();
 tell('intent').then(active=>{if(active)return open()}).catch(()=>{})
})();
