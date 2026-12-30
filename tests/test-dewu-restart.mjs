// Exercise the real form, session store, order loader and logout across fresh browser processes.
// Only the synthetic service and the pre-approved shop are fixtures. No account or network is used.
import {chromium} from 'playwright';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {withFirefox} from './firefox-profile.mjs';

function offline(){
 const byId=id=>document.getElementById('dewu-'+id);
 const storage=(globalThis.browser||chrome).storage;
 CargoAccess.active=async market=>market==='dewu';
 let mode='ok',logins=0,orders=0;
 const token='offline-fixture';
 globalThis.fetch=async target=>{
  const endpoint=new URL(target).pathname.split('/').pop();
  if(endpoint==='sendCaptcha')return Response.json({status:200,data:{}});
  if(endpoint==='unionLogin'){
   logins++;
   return Response.json({status:200,data:{loginInfo:{loginToken:token},userInfo:{userId:24,nickname:'excluded'}}})
  }
  if(endpoint!=='agg')throw Error('Unexpected request in offline fixture');
  orders++;
  if(mode==='expired')return Response.json({status:401},{status:401});
  if(mode==='offline')throw Error('offline');
  return Response.json({status:200,data:{orderList:[{orderNo:'TEST',skuTitle:'Fixture order',paid:true,payAmount:100}]}})
 };
 async function waitFor(test,step){
  for(let n=0;n<200;n++){
   if(test())return;
   await new Promise(resolve=>setTimeout(resolve,25))
  }
  throw Error('Timed out waiting for '+step)
 }
 const loginForm=()=>!byId('login').hidden&&!byId('fields').disabled;
 const loaded=()=>!byId('orders').hidden&&byId('order-list').childElementCount===1;
 const saved=async()=>{
  const entry=(await storage.local.get('dewuLogin')).dewuLogin;
  return entry?.token===token&&entry.user?.userId===24&&!JSON.stringify(entry).includes('excluded')
 };
 globalThis.checkDewu=async step=>{
  await waitFor(()=>loginForm()||loaded(),'initial state');
  if(step==='sign-in'||step==='logout'){
   if(!loginForm()||await saved()||orders)return false;
   byId('phone').value='+1 202 555 0142';
   byId('send-code').click();
   await waitFor(()=>!byId('sms-field').hidden,'test code');
   byId('code').value='123456';
   byId('enter').click();
   await waitFor(loaded,'first order');
   if(logins!==1||!await saved())return false;
   if(step==='sign-in')return true;
   byId('logout').click();
   await waitFor(loginForm,'logout');
   return !await saved()&&!byId('order-list').childElementCount
  }
  if(step==='restore'){
   if(!loaded()||logins!==0||orders!==1||!await saved())return false;
   mode='offline';
   byId('refresh').click();
   await waitFor(()=>!byId('reload-page').hidden,'offline retry');
   if(!loaded()||!await saved())return false;
   mode='ok';
   byId('reload-page').click();
   await waitFor(()=>orders===3&&!byId('refresh').disabled,'successful retry');
   if(!loaded()||logins!==0)return false;
   mode='expired';
   byId('refresh').click();
   await waitFor(loginForm,'session expiry');
   return !await saved()&&!byId('order-list').childElementCount&&byId('login-status').textContent.includes('Войдите снова')
  }
  return loginForm()&&orders===0&&logins===0&&!await saved()
 }
}

async function check(browser){
 const root=fs.mkdtempSync(path.join(tmpdir(),'cargo-restart-'));
 const profile=path.join(root,'profile'),addon=path.join(root,'addon');
 try{
  fs.mkdirSync(profile);
  execFileSync('python3',['-m','zipfile','-e','build/extensions/CargoXXL-'+browser+'.zip',addon]);
  const html=path.join(addon,'dewu.html');
  fs.writeFileSync(html,fs.readFileSync(html,'utf8').replace('<script src="dewu.js"','<script src="offline.js" defer></script>\n <script src="dewu.js"'));
  fs.writeFileSync(path.join(addon,'offline.js'),'('+offline.toString()+')();');
  const zip=path.join(root,'fixture.zip');
  if(browser==='Firefox')execFileSync('python3',['-m','zipfile','-c',zip,...fs.readdirSync(addon)],{cwd:addon});
  for(const step of ['sign-in','restore','logout','signed-out']){
   const checkPage=async({evaluate,navigate})=>{
    await navigate('dewu.html');
    assert.equal(await evaluate('checkDewu('+JSON.stringify(step)+')'),true,browser+' '+step)
   };
   if(browser==='Firefox')await withFirefox(profile,zip,checkPage);
   else{
    const ctx=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,
     args:['--disable-extensions-except='+addon,'--load-extension='+addon,'--host-resolver-rules=MAP * ~NOTFOUND']});
    try{
     const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
     const page=await ctx.newPage();
     await checkPage({evaluate:expr=>page.evaluate(expr),navigate:file=>page.goto(new URL(file,worker.url()).href)})
    }finally{await ctx.close()}
   }
   console.log('PASS',browser,'Dewu',step)
  }
 }finally{fs.rmSync(root,{recursive:true,force:true})}
}
for(const browser of process.argv.length>2?process.argv.slice(2):['Chromium','Firefox'])await check(browser)
