// @ts-check
'use strict';
function createDewuStorage(global){
  // The account is scoped to this browser session. Never fall back to disk.
  function storageArea() {
    return (global.browser || global.chrome).storage.session;
  }
  async function storageGet(key) { return (await storageArea().get(key))[key]; }
  async function storageSet(key, value) { await storageArea().set({[key]: value}); }
  async function storageRemove(key) { await storageArea().remove(key); }

  return {storageGet,storageSet,storageRemove}
}
