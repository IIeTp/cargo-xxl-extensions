import fs from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {withFirefox} from './firefox-profile.mjs';
const profile=fs.mkdtempSync(path.join(tmpdir(),'cargo-firefox-'));
try{
 await withFirefox(profile,'build/extensions/CargoXXL-Firefox.zip',async({call,evaluate,id,manifest})=>{
  assert.equal(await evaluate('browser.runtime.getManifest().version'),manifest.version);
  assert.equal(await evaluate('browser.extension.inIncognitoContext'),false);
  assert.equal(await evaluate('CargoAccess.needsPhone("dewu")'),true);
  assert.equal(await evaluate('CargoAccess.active("pdd")'),false);
  assert.equal(await evaluate('CargoAccess.active("dewu")'),false);
  await evaluate("browser.storage.local.set({server:'https://demo.invalid',dewuSession:{extra:'old-test-field'}})");
  await evaluate("CargoAccess.upgrade()");
  assert.equal(await evaluate("browser.storage.local.get('dewuSession').then(v=>Object.hasOwn(v,'dewuSession'))"),false);
  assert.equal(await evaluate("CargoServer.current()"),'https://demo.invalid');
  await evaluate("browser.storage.local.remove('server')");
  const diagnostics=action=>evaluate("CargoProtocol.send(browser.runtime,'diagnostics',{action:'"+action+"'}).then(d=>d.enabled&&d.usage.limit>0)");
  assert.equal(await diagnostics('start'),true);
  assert.equal(await diagnostics('stop'),false);
  await call('webExtension.uninstall',{extension:id});
  console.log('PASS Firefox installed release ZIP, settings, consent and inactive Dewu')
 })
}finally{fs.rmSync(profile,{recursive:true,force:true})}
