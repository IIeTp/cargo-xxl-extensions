// Real layout matters here: the DOM shim cannot tell if a price is visible.
// This fixture uses only local JS, synthetic orders and in-memory HTML.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {firefox,chromium}=require('playwright');
const source=file=>fs.readFileSync(path.resolve(__dirname,'../firefox',file),'utf8');

const cases=[
 ['regular','<span>实付 ￥6.08</span>',608],
 ['discount','<span>原价 ￥81.02</span><div>减 9.00 实付：¥6.08元 (免运费)</div>',608],
 ['single decimal','<b>实付 ￥6.8</b>',680],
 ['no decimals','<div>实付:6元</div>',600],
 ['siblings','<div>实付</div><div>￥6.08</div>',608],
 ['siblings hidden label','<div hidden>实付</div><div>￥6.08</div>',0],
 ['siblings hidden amount','<div>实付</div><span class="gone">￥6.08</span>',0],
 ['siblings struck amount','<div>实付</div><del>￥6.08</del>',0],
 ['siblings followed by text','<div>实付</div><div>￥6</div>.08',608],
 ['two labels across hidden text','<i>实</i><b hidden>广告</b><i>付 ￥7.08</i><div>实付 ￥6.08</div>',0],
 ['two labels before siblings','<b>实付 ￥9.99</b><div>实付</div><div>￥6.08</div>',0],
 ['split decimals','<b>实付</b><span>：￥</span><strong>6</strong><i>.</i><em>08</em>',608],
 ['split label','<span>实</span><span>付</span><b>￥6.08</b>',608],
 ['split decimal digits','<b>实付￥</b><span>6</span><i>.</i><em>0</em><em>8</em>',608],
 ['shared amount element','<div><s>￥7.99</s><span>实付：</span><span class="amount">￥<b>6</b>.08</span></div><div>查看物流</div>',608],
 ['hidden middle digits','<span>实付￥6<b hidden>88</b>.08</span><button>确认</button>',608],
 ['hidden prefix and suffix','<i>实付</i><span style="visibility:hidden">￥1<b style="visibility:visible">6</b>.08</span>',600],
 ['unrelated counter','<div>实付￥6.08</div><button>2人团</button>',608],
 ['trailing button','<span>实付￥6.08</span><button>物流</button>',608],
 ['wrapped total','<div><s>￥7.99</s><strong>实付 ￥6.08</strong></div><footer><button>收货</button></footer>',608],
 ['wrapped duplicate','<b>实付￥7.08</b><div><strong>实付 ￥6.08</strong></div><footer>收货</footer>',0],
 ['wrapped hidden','<div hidden><strong>实付 ￥6.08</strong></div><footer>收货</footer>',0],
 ['wrapped struck','<div><s><i>实付 ￥6.08</i></s></div><footer>收货</footer>',0],
 ['wrapped title','<div data-test="店铺名称"><b>实付 ￥6.08</b></div><footer>收货</footer>',0],
 ['wrapped cents in footer','<div><b>实付 ￥6</b></div><footer><i>.08</i></footer>',608],
 ['wrapped trailing comma','<div><b>实付 ￥6</b></div><footer><span>,</span></footer>',0],
 ['wrapped hidden split label','<i>实</i><b hidden>广告</b><i>付 ￥1</i><div><em>实付 ￥6.08</em></div><footer>收货</footer>',0],
 ['wrapped trailing label','<div><b>实付 ￥6.08</b></div><footer><i>实</i><b>付</b></footer>',0],
 ['trailing punctuation','<span>实付￥6</span><i>.</i>',0],
 ['trailing comma','<span>实付￥6</span><i>,</i>',0],
 ['duplicate label completed at end','<b>实付 ￥6.08</b><i>实</i><b>付</b>',0],
 ['price with spaces','<div>实付 ： ¥ 6.08元</div>',608],
 ['no charge value','<span>实付￥0.00</span>',0],
 ['hidden before','<span hidden>实付 ￥8.81</span><span>实付 ￥6.08</span>',608],
 ['hidden wrapper','<span class="gone"><b>实付￥8.81</b></span><i>实付￥6.08</i>',608],
 ['hidden between','<b>实付</b><span class="gone">￥8.81</span><strong>￥6.08</strong>',608],
 ['transparent','<span style="opacity:0">实付￥9.99</span><i>实付￥6.08</i>',608],
 ['cancelled amount','<s>实付￥8.81</s><b>实付￥6.08</b>',608],
 ['struck price','<b>实付</b><del>￥9.99</del><b>￥6.08</b>',608],
 ['hidden only','<span hidden>实付 ￥6.08</span>',0],
 ['hidden line','<span style="visibility:hidden">实付 ￥6.08</span>',0],
 ['missing','<b>￥6.08</b>',0],
 ['two visible amounts','<span>实付￥6.08</span><span>实付￥9.99</span>',0],
 ['two visible in one node','<b>实付￥6.08 实付￥9.99</b>',0],
 ['too precise','<span>实付￥6.082</span>',0],
 ['thousands separator','<span>实付￥6,080.00</span>',0],
 ['outside order','<div>实付</div>',0],
 ['misleading name','<span>实付 ￥6.08</span>',608,'商品名 实付￥9.99'],
 ['title only','<span>原价 ￥9.99</span>',0,'商品名 实付￥6.08'],
 ['hidden card','<div>实付￥6.08</div>',0,'商品','hidden'],
 ['paid amount is different','<div>实付￥7.08</div>',708,'商品','',608]
];

(async()=>{
 for(const engine of [firefox,chromium]){
  const browser=await engine.launch();
  try{
   const p=await browser.newPage();
   await p.route('**/*',r=>r.abort());
   await p.setContent('<style>.gone{display:none}</style><main></main>');
   await p.addScriptTag({content:source('extract.js')});
   const failures=await p.evaluate(cases=>{
    const main=document.querySelector('main'),fail=[];
    let walks=0;
    const walker=document.createTreeWalker.bind(document);
    document.createTreeWalker=(...args)=>{walks++;return walker(...args)};
    const row={id:'261105-10000000001',path:'goods/1.jpg',time:1793857200,sku:'Orange',qty:1,status:3};
    document.addEventListener('cargo-xxl-read-list',()=>{
     document.dispatchEvent(new CustomEvent('cargo-xxl-list',{detail:JSON.stringify([row])}))
    });
    for(const [name,markup,price,title='商品',attr='',expected=price||608] of cases){
     main.innerHTML='<article '+attr+'><div data-test="商品图片"><img src="https://img.pddpic.com/goods/1.jpg"></div>'+
      '<p><span data-test="商品名称">'+title+'</span></p><div>×1，Orange</div>'+
      '<span data-test="订单状态">运输中</span>'+markup+'</article>';
     row.original=title;row.cny=expected;
     if(name==='trailing button')main.querySelector('button').checkVisibility=()=>{
      fail.push({name,reason:'checked layout of unrelated action'});return true
     };
     let checks=0;
     if(name==='shared amount element')main.querySelector('.amount').checkVisibility=function(options){
      checks++;
      return Element.prototype.checkVisibility.call(this,options)
     };
     walks=0;
     const [item]=CargoPdd.list(document);
     if((name==='regular'||name==='siblings')&&walks)fail.push({name,walks});
     if(name==='shared amount element'&&checks!==1)fail.push({name,checks});
     const eligible=price>0&&price===expected;
     if(item?.item.cny!==price||!!item.ready!==eligible)
      fail.push({name,price,actual:item?.item.cny,ready:!!item?.ready})
     if(name==='wrapped total'){
      const live=()=>CargoPdd.list(document)[0];
      const element=main.querySelector('strong'),container=element.parentElement;
      walks=0;
      if(!live()?.ready||walks)fail.push({name,reason:'repeated traversal',walks});
      element.firstChild.data='实付 ￥7.08';
      if(live()?.item.cny!==708||live()?.ready)fail.push({name,reason:'edited text'});
      element.firstChild.data='实付 ￥6.08';
      container.style.opacity='0';
      if(live()?.ready)fail.push({name,reason:'stale visibility'});
      container.style.opacity='1';
      container.style.display='block';
      container.hidden=true;
      if(live()?.ready)fail.push({name,reason:'ignored ancestor'});
      container.hidden=false;
      if(!live()?.ready)fail.push({name,reason:'restored ancestor'});
      container.dataset.test='店铺名称';
      if(live()?.ready)fail.push({name,reason:'renamed ancestor'});
      delete container.dataset.test;
      if(!live()?.ready)fail.push({name,reason:'removed attribute'});
      element.before('实付 ￥9.99');
      if(live()?.ready)fail.push({name,reason:'added label'})
     }
     if(name==='regular'){
      const amount=main.querySelector('article').lastElementChild;
      const status=main.querySelector('[data-test="订单状态"]');
      const title=main.querySelector('[data-test="商品名称"]');
      const live=()=>CargoPdd.list(document)[0];
      amount.className='gone';
      if(live()?.ready)fail.push({name,reason:'hidden total reused'});
      amount.className='';
      amount.firstChild.data='实付 ￥7.08';
      if(live()?.item.cny!==708||live()?.ready)fail.push({name,reason:'stale payment'});
      amount.firstChild.data='实付 ￥6.08';
      status.firstChild.data='交易已取消';
      if(live()?.ready)fail.push({name,reason:'stale status'});
      status.firstChild.data='运输中';
      if(!live()?.ready)fail.push({name,reason:'restored status'});
      title.removeAttribute('data-test');
      if(live())fail.push({name,reason:'removed title'});
      title.setAttribute('data-test','商品名称');
      if(!live()?.ready)fail.push({name,reason:'restored title'});
      title.after(title.cloneNode(true));
      if(live()?.ready)fail.push({name,reason:'duplicate title'})
     }
    }
    return fail
   },cases);
   assert.deepEqual(failures,[],engine.name()+' '+JSON.stringify(failures));
   console.log('PASS',engine.name(),cases.length,'payment layouts and comparison with structured orders')
  }finally{await browser.close()}
 }
})().catch(err=>{console.error(err.message);process.exitCode=1})
