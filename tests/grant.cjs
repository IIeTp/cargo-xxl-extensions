const assert=require('node:assert/strict');
module.exports=async function grant(context,worker,markets){
 const page=await context.newPage();
 try{
  await page.goto(new URL('settings.html',worker.url()).href);
  for(const key of markets){
   const row=page.locator('#access-'+key);
   await row.locator('button').click();
   await page.waitForFunction(k=>document.querySelector('#access-'+k+' span').textContent.includes('разрешено')||
    /не удалось|не предоставлен/i.test(document.querySelector('#access-result').textContent),key);
   assert.match(await row.innerText(),/разрешено/,await page.locator('#access-result').textContent())
  }
 }finally{await page.close()}
};

// Native origin prompts are outside Playwright's page. Use a disposable fixture
// with just the tested hosts pre-granted. The release archive stays untouched.
module.exports.fixture=(addon,domains)=>{
 const fs=require('node:fs'),path=require('node:path');
 const folder=fs.mkdtempSync(path.join(path.dirname(addon),'origin-fixture-'));
 fs.cpSync(addon,folder,{recursive:true});
 const filename=path.join(folder,'manifest.json');
 const manifest=JSON.parse(fs.readFileSync(filename));
 manifest.host_permissions.push(...domains.map(host=>'https://'+host+'/*'));
 fs.writeFileSync(filename,JSON.stringify(manifest));
 process.on('exit',()=>fs.rmSync(folder,{recursive:true,force:true}));
 return folder
};
