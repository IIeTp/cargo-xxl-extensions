import globals from 'globals';
const imports={
 'work':'CargoProtocol',
 'profile':'cargoShop ext','background':'createCargoProfile createWorkQueue ext CargoProtocol CargoServer cargoShop taobaoLogistics CargoShops openKey CargoAccess',
 'deliver':'CargoProtocol','dewu-core':'createDewuStorage createDewuOrders','dewu-transfer':'CargoProtocol',
 'dewu-view':'DewuModel','dewu':'CargoProtocol DewuModel createDewuView createDewuSelection createDewuTransfer createDewuWindow CargoAccess',
 'market-page':'CargoTaobao Cargo1688','market-pages':'CargoMarket','market':'CargoTaobao Cargo1688',
 'panel':'CargoMarket createOrdersAdapter CargoPdd CargoPages CargoProtocol CargoPanelStyle createCalendar',
 'popup':'CargoShops ext cargoShop CargoProtocol CargoAccess rememberOpen CargoServer',
 'diagnostics':'ext CargoProtocol CargoAccess CargoServer','settings':'CargoServer ext CargoAccess CargoProtocol'
};
export default [{
 files:['firefox/**/*.js'],
 languageOptions:{sourceType:'script',globals:{...globals.browser,...globals.webextensions}},
 rules:{
  'no-undef':'error','no-unreachable':'error','no-dupe-keys':'error','no-redeclare':'error',
  'no-dupe-args':'error','no-duplicate-case':'error','no-func-assign':'error',
  'no-cond-assign':'error','no-self-assign':'error','no-constant-binary-expression':'error',
  'no-async-promise-executor':'error','no-fallthrough':'error',
  'no-unsafe-finally':'error','no-unexpected-multiline':'error','valid-typeof':'error',
  'no-eval':'error','no-implied-eval':'error','no-script-url':'error'
 }
},...Object.entries(imports).map(([file,names])=>({
 files:['firefox/'+file+'.js'],
 languageOptions:{globals:Object.fromEntries(names.split(' ').map(name=>[name,'readonly']))}
}))];
