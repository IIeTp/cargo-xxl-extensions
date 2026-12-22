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
 ['split decimals','<b>实付</b><span>：￥</span><strong>6</strong><i>.</i><em>08</em>',608],
 ['split label','<span>实</span><span>付</span><b>￥6.08</b>',608],
 ['split decimal digits','<b>实付￥</b><span>6</span><i>.</i><em>0</em><em>8</em>',608],
 ['unrelated counter','<div>实付￥6.08</div><button>2人团</button>',608],
 ['trailing button','<span>实付￥6.08</span><button>物流</button>',608],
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
    const row={id:'261105-10000000001',path:'goods/1.jpg',time:1793857200,sku:'Orange',qty:1,status:3};
    document.addEventListener('cargo-xxl-read-list',()=>{
     document.dispatchEvent(new CustomEvent('cargo-xxl-list',{detail:JSON.stringify([row])}))
    });
    for(const [name,markup,price,title='商品',attr='',expected=price||608] of cases){
     main.innerHTML='<article '+attr+'><div data-test="商品图片"><img src="https://img.pddpic.com/goods/1.jpg"></div>'+
      '<p><span data-test="商品名称">'+title+'</span></p><div>×1，Orange</div>'+
      '<span data-test="订单状态">运输中</span>'+markup+'</article>';
     row.original=title;row.cny=expected;
     const [item]=CargoPdd.list(document);
     const eligible=price>0&&price===expected;
     if(item?.item.cny!==price||!!item.ready!==eligible)
      fail.push({name,price,actual:item?.item.cny,ready:!!item?.ready})
    }
    return fail
   },cases);
   assert.deepEqual(failures,[],engine.name()+' '+JSON.stringify(failures));
   console.log('PASS',engine.name(),cases.length,'payment layouts and comparison with structured orders')
  }finally{await browser.close()}
 }
})().catch(err=>{console.error(err.message);process.exitCode=1})
