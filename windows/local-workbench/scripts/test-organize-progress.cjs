// Test the same frontend deadline and status helpers without customer data or real AI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('client/src/lib/organize-progress.ts','utf8');
const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod={exports:{}};
vm.runInNewContext(js,{exports:mod.exports,module:mod,setTimeout,clearTimeout,AbortController,Error,Promise});
const { boundedOrganizeRequest, OrganizeWaitTimeout, organizeWaitMessage, ORGANIZE_WAIT_LIMIT_MS }=mod.exports;
(async()=>{
  assert.equal(ORGANIZE_WAIT_LIMIT_MS,150000);
  assert.match(organizeWaitMessage(0),/尚未收到完成确认/);
  assert.match(organizeWaitMessage(30),/无法确认服务器实时进度/);
  assert.match(organizeWaitMessage(90),/等待上限/);
  assert.equal(await boundedOrganizeRequest(async()=>42,new AbortController(),1000),42);
  await assert.rejects(boundedOrganizeRequest(async()=>{throw Error('fixture network failure');},new AbortController(),1000),/fixture network failure/);
  const controller = new AbortController(); let signal;
  await assert.rejects(boundedOrganizeRequest(s=>{signal=s;return new Promise(()=>{});},controller,20),error=>error instanceof OrganizeWaitTimeout);
  assert(signal.aborted,'deadline must abort the HTTP wait');
  const leave=new AbortController();
  const leaving=boundedOrganizeRequest(()=>new Promise(()=>{}),leave,1000);leave.abort();
  await assert.rejects(leaving,/页面已离开/);
  const already=new AbortController();already.abort();
  await assert.rejects(boundedOrganizeRequest(()=>{throw Error('must not call request');},already,1000),/已停止等待/);
  // A late success cannot turn a timed-out mutation back into success.
  let resolveLate; const late=boundedOrganizeRequest(()=>new Promise(resolve=>{resolveLate=resolve;}),new AbortController(),20);
  await assert.rejects(late,error=>error instanceof OrganizeWaitTimeout);resolveLate('too late');
  await assert.rejects(late,error=>error instanceof OrganizeWaitTimeout);
  console.log('PASS: wait messages at 0/30/90s; 150s hard limit; success; network failure; hanging transport timeout; abort on page leave; pre-abort; late success ignored. No AI, browser or database calls.');
})().catch(error=>{console.error(error);process.exitCode=1;});
