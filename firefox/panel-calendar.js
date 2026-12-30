'use strict';
function createCalendar({node,button,$,dayLabel}){
 // Store ISO days for the China-time filter. Display the same day-first
 // format regardless of browser language, with an in-panel calendar as a shortcut.
 function dayValue(text){
  if(!text)return '';
  const parts=text.match(/^(\d{2})(\.?)(\d{2})\2(\d{4})$/);
  const iso=parts?parts[4]+'-'+parts[3]+'-'+parts[1]:text;
  if(!/^[1-9]\d{3}-\d\d-\d\d$/.test(iso))return null;
  const time=Date.parse(iso+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===iso?iso:null
 }
 function dayField(label,value,filter,toggle){
  const field=node('div','','bound'),cell=node('div','','day-field');
  const input=$('input'),name='Дата '+label.toLowerCase();
  input.type='text';input.inputMode='numeric';input.maxLength=10;
  input.placeholder='дд.мм.гггг';input.autocomplete='off';
  input.setAttribute('aria-label',name);
  input.value=dayLabel(value);input.oninput=filter;
  input.onblur=()=>{
   const date=dayValue(input.value);
   if(date)input.value=dayLabel(date)
  };
  const open=button('Календарь · '+name,toggle,'icon','calendar');
  cell.append(input,open);
  const caption=node('label',label);
  input.id=label==='С'?'cargo-from':'cargo-to';caption.htmlFor=input.id;
  field.append(caption,cell);
  return {field,input,open}
 }
 // A single, non-modal calendar for both endpoints. All date arithmetic
 // uses UTC midnight. Only the definition of "today" depends on China time.
 function dateCalendar(container,find,results,filter){
  const calendar=node('div','','calendar');
  calendar.hidden=true;calendar.id='cargo-calendar';
  calendar.setAttribute('role','group');
  const top=node('div','','line'),heading=node('strong'),grid=node('div','','days');
  heading.setAttribute('aria-live','polite');
  const footer=node('div','','line');
  const prev=button('Предыдущий месяц',()=>shift(-1),'icon','back');
  const next=button('Следующий месяц',()=>shift(1),'icon','next');
  const close=button('Закрыть календарь',()=>hide(true),'icon','close');
  top.append(prev,heading,next,close);
  const weekdays=node('div','','weekdays');
  weekdays.setAttribute('aria-hidden','true');
  for(const name of ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'])weekdays.append(node('span',name));
  const clear=button('Очистить дату',()=>select(''),'plain');
  footer.append(clear,button('Сегодня',()=>select(today),'plain'));
  calendar.append(top,weekdays,grid,footer);container.append(calendar);
  const months=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  const iso=day=>new Date(day).toISOString().slice(0,10);
  let current=null,today='',cursor;
  function hide(focus=false){
   if(!current)return;
   const {open}=current;
   current=null;open.setAttribute('aria-expanded','false');
   calendar.hidden=true;find.hidden=results.hidden=false;
   if(focus)open.focus()
  }
  function select(value){
   current.input.value=dayLabel(value);
   hide(true);filter()
  }
  function draw(focus){
   const year=cursor.getUTCFullYear(),month=cursor.getUTCMonth();
   const offset=(new Date(Date.UTC(year,month,1)).getUTCDay()+6)%7;
   const count=new Date(Date.UTC(year,month+1,0)).getUTCDate();
   heading.textContent=months[month]+' '+year;
   prev.disabled=year===1000&&month===0;next.disabled=year===9999&&month===11;
   const selected=dayValue(current.input.value);
   clear.disabled=!current.input.value;
   grid.replaceChildren();
   for(let i=1;i<=count;i++){
    const value=iso(Date.UTC(year,month,i));
    const day=button(String(i),()=>select(value),'day');
    day.setAttribute('aria-label',dayLabel(value));
    day.setAttribute('aria-pressed',String(selected===value));
    if(i===1)day.style.gridColumnStart=String(offset+1);
    if(value===today)day.setAttribute('aria-current','date');
    day.tabIndex=i===cursor.getUTCDate()?0:-1;
    grid.append(day)
   }
   if(focus)grid.children[cursor.getUTCDate()-1].focus({preventScroll:true})
  }
  function shift(amount,focus=false){
   const day=cursor.getUTCDate();
   const year=cursor.getUTCFullYear(),month=cursor.getUTCMonth()+amount;
   const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
   move(new Date(Date.UTC(year,month,Math.min(last,day))),focus)
  }
  function move(day,focus){
   if(day.getUTCFullYear()<1000||day.getUTCFullYear()>9999)return;
   cursor=day;draw(focus)
  }
  grid.onkeydown=e=>{
   const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];
   if(step)move(new Date(cursor.getTime()+step*86400000),true);
   else if(e.key==='PageUp'||e.key==='PageDown')shift(e.key==='PageUp'?-1:1,true);
   else return;
   e.preventDefault();e.stopPropagation()
  };
  container.onkeydown=e=>{
   if(current&&e.key==='Escape'){e.preventDefault();e.stopPropagation();hide(true)}
  };
  function bind(field,other){
   const {open,input}=field;
   open.setAttribute('aria-expanded','false');
   open.setAttribute('aria-controls',calendar.id);
   function show(){
    if(current===field){hide(true);return}
    hide();current=field;
    today=iso(Date.now()+8*3600000);
    const start=dayValue(input.value)||dayValue(other.input.value)||today;
    cursor=new Date(start+'T00:00:00Z');
    calendar.setAttribute('aria-label',open.getAttribute('aria-label'));
    open.setAttribute('aria-expanded','true');
    find.hidden=results.hidden=true;calendar.hidden=false;
    draw(true);
    calendar.scrollIntoView?.({block:'nearest'})
   }
   input.onkeydown=e=>{
    if(e.key==='ArrowDown'&&e.altKey){e.preventDefault();show()}
   };
   input.onfocus=()=>hide();
   return show
  }
  return {bind,hide}
 }
 return {dayValue,dayField,dateCalendar}
}
