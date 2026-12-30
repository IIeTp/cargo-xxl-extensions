// @ts-check
'use strict';
function createDewuStorage(global){
  // Separate from the pre-0.8.7 full profile, which is deleted on upgrade.
  const key='dewuLogin';
  const storage=(global.browser||global.chrome).storage;
  const local=storage.local;
  const locks=global.navigator?.locks;
  const write=task=>locks?locks.request(key,task):task();
  function account(user,token){
    if(typeof token!=='string'||!token.trim())return null;
    const uid=user?.userId??user?.id??user?.userid;
    const profile=typeof uid==='string'||typeof uid==='number'?{userId:uid}:null;
    return {user:profile,token}
  }
  async function read(){
    const value=(await local.get(key))[key];
    return account(value?.user,value?.token)
  }
  async function save(user,token){
    const value=account(user,token);
    if(!value)throw Error('Dewu не подтвердил вход.');
    await write(()=>local.set({[key]:value}));
    return value
  }
  // An old request can finish after a different tab has signed in again.
  function remove(expected=undefined){
    return write(async()=>{
      if(expected!==undefined&&(await read())?.token!==expected)return false;
      await local.remove(key);
      return true
    })
  }
  function onEnded(notify){
    storage.onChanged?.addListener((changes,area)=>{
      const change=changes[key];
      if(area==='local'&&change?.oldValue?.token&&change.oldValue.token!==change.newValue?.token)
        notify(!!change.newValue?.token)
    })
  }
  return {read,save,remove,onEnded}
}
