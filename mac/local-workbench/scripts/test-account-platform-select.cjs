// Tests the actual JSX component and checkbox callbacks without a browser or business data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
function loadTs(file) {
  const source = fs.readFileSync(file,'utf8');
  const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const mod={exports:{}};
  vm.runInNewContext(compiled,{module:mod,exports:mod.exports,require:request=>request.startsWith('@shared/')?loadTs(path.join('shared',request.slice(8)+'.ts')):require(request)}, {filename:file});
  return mod.exports;
}
const { AccountPlatformSelect } = loadTs('client/src/components/AccountPlatformSelect.tsx');
function inputs(element) {
  if (!React.isValidElement(element)) return [];
  return [...(element.type==='input'?[element]:[]), ...React.Children.toArray(element.props.children).flatMap(inputs)];
}
let selected=[];
const tree=()=>AccountPlatformSelect({value:selected,onChange:next=>{selected=next;}});
const checkbox=platform=>inputs(tree()).find(input=>input.props.value===platform);
assert(inputs(tree()).length >= 3);
assert(inputs(tree()).every(input=>input.props.type==='checkbox' && !input.props.checked),'new account must select no platforms');
for(const platform of ['douyin','shipinhao','xiaohongshu']) checkbox(platform).props.onChange({target:{checked:true}});
assert.deepEqual(Array.from(selected),['douyin','shipinhao','xiaohongshu']);
assert(inputs(tree()).filter(input=>input.props.checked).length===3);
checkbox('shipinhao').props.onChange({target:{checked:false}});
assert.deepEqual(Array.from(selected),['douyin','xiaohongshu']);
// Reopen an existing record with the persisted platform array.
const markup=renderToStaticMarkup(React.createElement(AccountPlatformSelect,{value:Array.from(selected),onChange:()=>{}}));
assert.equal((markup.match(/checked=""/g)||[]).length,2);
assert(markup.includes('可多选') && markup.includes('抖音') && markup.includes('视频号') && markup.includes('小红书'));
for(const platform of Array.from(selected)) checkbox(platform).props.onChange({target:{checked:false}});
assert.equal(selected.length,0,'user may clear all choices; submit guards must then reject');
for(const file of ['client/src/pages/accounts/index.tsx','client/src/pages/accounts/AccountDetailPage.tsx']) {
  const source=fs.readFileSync(file,'utf8');
  assert.match(source,/platforms: \[\]/);
  assert.match(source,/请至少选择一个平台/);
  assert(!source.includes("platform: 'douyin'"));
}
console.log('PASS: actual checkbox JSX starts empty; select 3 platforms; unselect one; two checked on SSR/edit reopen; clear all supported with both forms guarded. No database, browser or AI calls.');
