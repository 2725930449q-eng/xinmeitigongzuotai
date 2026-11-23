// Source-level isolated service prototype tests. No Nest build, DB, credentials or AI network calls.
require('reflect-metadata');
const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');const ts=require('typescript');
const root=process.cwd();
const cache=new Map();
function load(file){if(cache.has(file))return cache.get(file);const module={exports:{}};cache.set(file,module.exports);
 const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true,esModuleInterop:true}});
 const localRequire=request=>request.startsWith('./')?load(path.resolve(path.dirname(file),request+'.ts')):request.startsWith('@server/')?require(path.join(root,'dist/server',request.slice(8))):request.startsWith('@shared/')?require(path.join(root,'dist/shared',request.slice(8))):require(request);
 vm.runInNewContext(compiled.outputText,{module,exports:module.exports,require:localRequire,console,Buffer,process,Date,Error,setTimeout,clearTimeout},{filename:file});return module.exports;}
const helpers=load(path.resolve('server/modules/plans/conversation-routing.ts'));
const {PlansService}=load(path.resolve('server/modules/plans/plans.service.ts'));
const full=['方案摘要','目标拆解','受众与平台适配','内容体系','阶段规划表','执行与复盘计划'].map((title,i)=>`## ${title}\n本章节包含真实测试资料与约束，第${i+1}阶段。重复内容重复内容。`).join('\n\n');
const generated='你只需要给我方案就行，有工作台的其他板块来执行内容规划和选题创作和脚本创作';
const marked='=== 思考 ===\n根据已确认的目标编排方案。\n=== 方案正文 ===\n'+full;
function fixture(output, options={}){
 const events=[],saved=[],prompts=[],writes=[];const s=Object.create(PlansService.prototype);
 const plan={id:'fixture-plan',accountId:'fixture-account',status:options.status||'in_progress',summary:options.existing?'已有方案':'',stages:[],goalBreakdown:{},audiencePlatform:{},contentSystem:{},executionReview:{}};
 s.logger={warn(){},error(){},log(){}};s.detail=async()=>plan;
 s.saveConversationMessage=async(id,role,content)=>{const row={id:'message-'+saved.length,planId:id,role,content,createdAt:'2026-01-01'};saved.push(row);return row;};
 s.getConversationMessages=async()=>({items:[...(options.history||[]),...saved]});
 s.fetchAccountAndClient=async()=>({accountInfo:{},clientInfo:{}});s.buildAccountClientPrompt=()=>({accountBlock:'fixture-account',clientBlock:'fixture-client'});s.buildBusinessFocusPrompt=()=>'';
 s.buildConversationHistoryPrompt=messages=>messages.map(m=>m.content).join('\n');
 s.textToStructuredPlan=async text=>{assert(text.includes('方案摘要'));if(options.structureFail)throw Error('fixture extraction failure');return {summary:'已结构化的测试方案'};};
 s.tryParsePlanFromText=()=>{throw Error('legacy fallback must not be called');};
 s.updatePlanFromStructured=async(id,structure)=>{if(options.saveFail)throw Error('fixture persistence failure');writes.push(structure);return {...plan,...structure};};
 s.updatePlanFromStructuredDelta=async(id,structure)=>{if(options.saveFail)throw Error('fixture persistence failure');writes.push(structure);return {...plan,...structure};};
 s.streamGenerateText=async prompt=>{prompts.push(prompt);return output;};
 s.capabilityService={load:()=>({callStream:async(_,args)=>{prompts.push(args.user_prompt);return (async function*(){for(const content of options.chunks||[output])yield {content};})();}})};
 const res={setHeader(){},write(text){const match=/event: (.*?)\ndata: (.*?)\n\n/s.exec(text);assert(match);events.push({type:match[1],...JSON.parse(match[2])});},end(){this.ended=true;}};
 return {s,res,events,saved,prompts,writes};
}
(async()=>{
 assert(helpers.isPlanGenerationRequest(generated));
 for(const text of ['请直接给我一份完整方案','可以帮我出个方案吗？','按刚才的沟通写一份方案','请输出方案即可'])assert(helpers.isPlanGenerationRequest(text),text);
 for(const text of ['不要生成方案，先讨论','怎么生成方案？','生成方案需要什么资料？','方案和内容规划有什么区别？'])assert(!helpers.isPlanGenerationRequest(text),text);
 assert(helpers.isPlanModificationRequest('能帮我把第二阶段延长到三周吗？',true));
 assert(!helpers.isPlanModificationRequest('方案应该怎么修改？',true));assert(!helpers.isPlanModificationRequest('暂时不要修改方案',true));assert(!helpers.isPlanModificationRequest('请修改方案',false));
 assert(helpers.extractCompletePlan(full));assert(!helpers.extractCompletePlan('章节包括：方案摘要、目标拆解、受众与平台适配、内容体系、阶段规划表、执行与复盘计划。'));
 for(let split=1;split<marked.length;split++){
  const out=[];const parser=new helpers.ConversationPlanStreamParser((type,text)=>out.push({type,text}));parser.push(marked.slice(0,split));parser.push(marked.slice(split));const result=parser.finish();
  assert.equal(result.plan,full);assert.equal(out.filter(e=>e.type==='plan_text').map(e=>e.text).join('').trim(),full);assert(!out.filter(e=>e.type==='thinking').some(e=>e.text.includes('===')||e.text.includes('方案摘要')));
 }
 let f=fixture(marked,{chunks:Array.from(marked)});await f.s.conversationChatStream('fixture',generated,f.res);
 assert(f.res.ended);assert.deepEqual(f.events.filter(e=>e.type!=='thinking'&&e.type!=='plan_text').map(e=>e.type),['plan_structured','chat_message','done']);
 assert.equal(f.events.filter(e=>e.type==='plan_text').map(e=>e.text).join('').trim(),full);assert.equal(f.writes.length,1);assert(f.saved.at(-1).content.length<120);assert(!f.saved.at(-1).content.includes('方案摘要'));
 f=fixture(full);await f.s.conversationChatStream('fixture',generated,f.res);assert.equal(f.writes.length,1);assert(f.events.some(e=>e.type==='plan_text'));
 f=fixture(full);await f.s.conversationChatStream('fixture','平台适配具体指什么？',f.res);assert.equal(f.writes.length,1);assert(!f.events.some(e=>e.type==='thinking'&&e.text.includes('方案摘要')));assert(f.saved.at(-1).content.length<120);
 f=fixture('平台适配是按不同平台受众调整表达。');await f.s.conversationChatStream('fixture','平台适配具体指什么？',f.res);assert.equal(f.writes.length,0);assert(f.events.some(e=>e.type==='thinking'));assert(!f.events.some(e=>e.type==='plan_text'));
 f=fixture(marked,{saveFail:true});await f.s.conversationChatStream('fixture',generated,f.res);assert(f.events.some(e=>e.type==='error'));assert(!f.events.some(e=>e.type==='plan_structured'||e.type==='done'||e.type==='chat_message'));assert(!f.saved.some(m=>m.role==='assistant'&&m.content.includes('已更新')));
 f=fixture(marked,{structureFail:true});await f.s.conversationChatStream('fixture',generated,f.res);assert.equal(f.writes.length,0);assert(f.events.some(e=>e.type==='error'&&e.error.includes('结构化保存失败')));assert(!f.events.some(e=>e.type==='plan_structured'||e.type==='chat_message'||e.type==='done'));
 f=fixture(marked,{existing:true});await f.s.conversationChatStream('fixture','能帮我把第二阶段延长到三周吗？',f.res);assert.equal(f.writes.length,1);assert(f.saved.at(-1).content.includes('修改并保存'));
 f=fixture(full,{structureFail:true});await assert.rejects(f.s.conversationChat('fixture',{message:generated}),/结构化保存失败/);assert.equal(f.writes.length,0);assert.equal(f.saved.filter(m=>m.role==='assistant').length,0);
 f=fixture('还需要了解你的需求。');await f.s.conversationChatStream('fixture',generated,f.res);assert.equal(f.writes.length,0);assert(f.events.some(e=>e.type==='error'));
 f=fixture(full);const nonstream=await f.s.conversationChat('fixture',{message:generated});assert(nonstream.updatedPlan);assert(nonstream.message.content.length<120);
 f=fixture(full);const generatedPlan=await f.s.conversationGenerate('fixture');assert(generatedPlan.plan);assert(f.prompts[0].includes('对话历史'));
 const history=[{role:'assistant',content:'预算是多少？'},{role:'assistant',content:'是否确认目标？'}];
 for(const text of ['别问了开始出方案吧','别问了，开始出正式方案吧','不要再问了，直接生成方案','不用再追问了','停止追问','结束提问','不问了，按已有资料出方案']) assert(helpers.isPlanGenerationRequest(text),text);
 for(const text of ['先别生成方案','先别问了，也不要生成方案','继续问吧','我的预算2000，目标获客']) assert(!helpers.isPlanGenerationRequest(text),text);
 const longHistory=Array.from({length:12},()=>history).flat();
 for(const existing of [false,true]) {
  f=fixture('根据你刚才提到的新业务，还有以下延伸问题：本次预算是否包含拍摄成本？',{history:longHistory,existing,status:'in_progress'});
  await f.s.conversationChatStream('fixture','预算2000，目标获客',f.res);
  assert(!f.prompts[0].includes('输出格式要求'));assert.equal(f.writes.length,0,'many previous questions must not force generation');
  f=fixture(marked,{history:longHistory,existing,status:'in_progress'});
  await f.s.conversationChatStream('fixture','别问了开始出方案吧',f.res);
  assert(f.prompts[0].includes('输出格式要求'));assert.equal(f.writes.length,1);assert(f.events.some(e=>e.type==='plan_structured'));
  f=fixture(full,{history:longHistory,existing,status:'in_progress'});
  const stopped=await f.s.conversationChat('fixture',{message:'停止追问'});assert(stopped.updatedPlan);assert.equal(f.writes.length,1);
 }
 f=fixture('已记录预算，还有与本次策略有关的延伸问题。',{history});await f.s.conversationChatStream('fixture','预算2000，目标获客',f.res);assert(!f.prompts[0].includes('输出格式要求'));assert.equal(f.writes.length,0);
 f=fixture('根据你刚才的回答，还有以下延伸问题。',{history,existing:true,status:'in_progress'});await f.s.conversationChatStream('fixture','预算2000，目标获客',f.res);assert(!f.prompts[0].includes('输出格式要求'));assert.equal(f.writes.length,0);
 f=fixture('已记录预算，本次不修改已完成的方案。',{history,existing:true,status:'completed'});await f.s.conversationChatStream('fixture','预算2000，目标获客',f.res);assert.equal(f.writes.length,0);assert(!f.prompts[0].includes('输出格式要求'));
 f=fixture(marked,{history,existing:true,status:'in_progress'});await f.s.conversationChatStream('fixture','请修改第二阶段预算',f.res);assert(f.saved.at(-1).content.includes('修改并保存'));
 const syncHistory=[{role:'assistant',content:'旧版\n'+full},{role:'assistant',content:'新版说明\n'+full.replace('第1阶段','最新完整方案')},{role:'assistant',content:'## 补充模块\n这不是整篇方案'}];
 for(const text of ['你把方案同步到左侧吧','补一下吧，然后把方案同步到左侧','把右边这篇保存到左侧']) assert(helpers.isPlanSyncRequest(text),text);
 for(const text of ['不要把方案同步到左侧','如何同步到左侧','同步客户档案']) assert(!helpers.isPlanSyncRequest(text),text);
 f=fixture('',{history:syncHistory,existing:true});await f.s.conversationChatStream('fixture','把方案同步到左侧吧',f.res);
 assert.equal(f.prompts.length,0,'do not ask the chat model to regenerate');assert.equal(f.writes.length,1);
 assert(f.events.find(e=>e.type==='plan_text').text.includes('最新完整方案'));assert(!f.events.find(e=>e.type==='plan_text').text.includes('补充模块'));
 assert.deepEqual(f.events.map(e=>e.type),['plan_text','plan_structured','chat_message','done']);assert(f.saved.at(-1).content.includes('保存到左侧'));
 f=fixture('',{history:syncHistory,structureFail:true});await f.s.conversationChatStream('fixture','同步到左侧',f.res);assert.equal(f.writes.length,0);assert.deepEqual(f.events.map(e=>e.type),['plan_text','error']);
 f=fixture('',{history:[syncHistory.at(-1)]});await f.s.conversationChatStream('fixture','同步到左侧',f.res);assert.equal(f.writes.length,0);assert(f.events[0].error.includes('未找到'));
 f=fixture('',{history:syncHistory});const synced=await f.s.conversationChat('fixture',{message:'同步到左侧'});assert(synced.updatedPlan);assert.equal(f.prompts.length,0);
 console.log('PASS: historical plan sync, missing-source and conversion-error guards; natural intent, negative/consulting guards, polite modification, all marker split positions and character chunks, missing-marker recovery, full-plan chat recovery, short saved chat, no false save success, unlimited valuable intake without forced generation; user stop -> formal plan, nonstream chat/generate history. Isolated source prototype mocks; no DB or AI calls; no build.');
})().catch(error=>{console.error(error);process.exitCode=1;});
