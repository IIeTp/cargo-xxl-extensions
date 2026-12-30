import globals from 'globals';
export default [{
 files:['firefox/**/*.js'],
 languageOptions:{sourceType:'script',globals:{...globals.browser,...globals.webextensions}},
 rules:{
  'no-unreachable':'error','no-dupe-keys':'error','no-redeclare':'error',
  'no-dupe-args':'error','no-duplicate-case':'error','no-func-assign':'error',
  'no-cond-assign':'error','no-self-assign':'error','no-constant-binary-expression':'error',
  'no-async-promise-executor':'error','no-fallthrough':'error',
  'no-unsafe-finally':'error','no-unexpected-multiline':'error','valid-typeof':'error',
  'no-eval':'error','no-implied-eval':'error','no-script-url':'error'
 }
}];
