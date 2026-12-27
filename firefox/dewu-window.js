'use strict';
// A single window for CSS Grid, the list view and the scrollable import preview.
// Only mounted cards own DOM. Off-screen rows take up their measured space via padding.
function createDewuWindow(grid,render,release,{dialog=null,onEnd=null}={}){
 const mounted=new Map();
 const root=dialog||document.scrollingElement,scrollTarget=dialog||window;
 let items=[],columns=0,width=0,gap=0,mode='',estimate=0,heights=[],offsets=[0];
 let frame=0,first=0,last=0,dirty=true,lastY=0;
 const observer=new ResizeObserver(invalidate);
 function schedule(){
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;layout()})
 }
 function invalidate(){dirty=true;schedule()}
 function setLayout(next){
  if(grid.dataset.layout===next)return;
  grid.dataset.layout=next;
  // A scroll to End can follow the switch before the next animation frame.
  // Commit the new column count, measured row height and padding in this event.
  layout()
 }
 function unmount(item,card){
  observer.unobserve(card);
  mounted.delete(item);
  card.remove();
  release(item)
 }
 function clear(){
  observer.disconnect();
  scrollTarget.removeEventListener('scroll',schedule);
  window.removeEventListener('resize',invalidate);
  if(frame)cancelAnimationFrame(frame);
  frame=0;
  for(const [item,card] of mounted)unmount(item,card);
  items=[];columns=width=first=last=lastY=0;heights=[];offsets=[0];
  grid.style.removeProperty('padding-block')
 }
 function set(next){
  if(!next.length){clear();return}
  if(!items.length){
   observer.observe(grid);
   scrollTarget.addEventListener('scroll',schedule,{passive:true});
   window.addEventListener('resize',invalidate)
  }
  // An appended page can change the height of the last, partly filled row.
  let common=0;
  while(common<items.length&&common<next.length&&items[common]===next[common])common++;
  if(common===items.length&&common===next.length){schedule();return}
  if(columns&&common<items.length)heights.length=Math.floor(common/columns);
  items=next;dirty=true;
  layout()
 }
 function indexRows(){
  const n=Math.ceil(items.length/columns);
  offsets.length=n+1;
  for(let r=0;r<n;r++)offsets[r+1]=offsets[r]+(heights[r]||estimate)+gap
 }
 function rowAt(y){
  let lo=0,hi=offsets.length-1;
  while(lo+1<hi){
   const mid=(lo+hi)>>1;
   if(offsets[mid]<=y)lo=mid;else hi=mid
  }
  return lo
 }
 function pad(){
  // The missing gap between each padded region and the CSS grid is in the offsets.
  const top=offsets[first],bottom=Math.max(0,offsets.at(-1)-offsets[last]);
  grid.style.paddingBlock=top+'px '+bottom+'px'
 }
 function reconcile(){
  const from=first*columns,to=Math.min(items.length,last*columns);
  const keep=new Set(items.slice(from,to));
  for(const [item,card] of mounted)if(!keep.has(item))unmount(item,card);
  let next=null;
  for(let i=to-1;i>=from;i--){
   const item=items[i];
   let card=mounted.get(item);
   if(!card){
    card=render(item);
    mounted.set(item,card);observer.observe(card)
   }
   card.setAttribute('aria-posinset',String(i+1));
   card.setAttribute('aria-setsize',String(items.length));
   if(card.nextSibling!==next||card.parentNode!==grid)grid.insertBefore(card,next);
   next=card
  }
 }
 function layout(){
  if(!items.length||!grid.isConnected||!grid.clientWidth)return;
  const viewport=dialog?dialog.clientHeight:window.innerHeight;
  const origin=dialog?dialog.getBoundingClientRect().top+dialog.clientTop:0;
  const top=origin-grid.getBoundingClientRect().top;
  const scroll=root.scrollTop;
  let y=top,resize=false;
  if(dirty||width!==grid.clientWidth||mode!==grid.dataset.layout){
   const css=getComputedStyle(grid);
   const count=dialog?1:css.gridTemplateColumns.trim().split(/\s+/).length;
   const spacing=parseFloat(css.rowGap)||0;
   resize=count!==columns||spacing!==gap||width!==grid.clientWidth||mode!==grid.dataset.layout;
   if(resize){
    // Keep the first visible order in view when the number of columns changes.
    const preserve=columns&&lastY>0,old=preserve?rowAt(lastY):0;
    const index=old*columns,inside=lastY-offsets[old];
    columns=count;gap=spacing;mode=grid.dataset.layout;width=grid.clientWidth;
    estimate=dialog?104:mode==='rows'?132:width/count+135;
    heights=[];indexRows();
    if(preserve)y=offsets[Math.min(Math.floor(index/count),offsets.length-2)]+inside
   }else indexRows()
  }
  const anchor=rowAt(y),start=Math.max(0,anchor-2);
  const end=Math.min(offsets.length-1,rowAt(y+viewport)+3);
  lastY=y;
  if(dirty||resize||first!==start||last!==end){
   dirty=false;first=start;last=end;
   reconcile();pad();
   const prior=offsets[anchor];
   let measured=false;
   for(let r=first;r<last;r++){
    const height=mounted.get(items[r*columns]).getBoundingClientRect().height;
    if(height&&height!==heights[r]){heights[r]=height;measured=true}
   }
   if(measured){
    if(resize&&heights[first])estimate=heights[first];
    indexRows();pad();
    lastY+=offsets[anchor]-prior;
    schedule()
   }
   // The browser may have clamped scrollTop between removing and inserting rows.
   if((top>=0||resize&&lastY>0)&&(root.scrollTop!==scroll||lastY!==top))
    root.scrollTop=scroll+(lastY-top)
  }
  if(onEnd&&offsets.at(-1)-lastY<viewport*1.8)onEnd()
 }
 return {set,setLayout,clear,invalidate,mounted}
}
