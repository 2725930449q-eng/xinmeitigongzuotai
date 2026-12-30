'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {LocalCapabilityService}=require('../dist/server/ai/local-capability.service');
const {audioJob}=require('../dist/server/ai/audio-job');
const {AiAssistantController}=require('../dist/server/modules/ai-assistant/ai-assistant.controller');
const {AiAssistantService}=require('../dist/server/modules/ai-assistant/ai-assistant.service');
const {resolveThinkingParams}=require('../dist/server/ai/protocol');
const {buildRuntimeRequest}=require('../dist/server/ai/provider-runtime');
const base=process.cwd(),root=fs.mkdtempSync(path.join(base,'.verify-audio-'));
const originalFetch=global.fetch;
function wav(seconds,bits=16){const bytes=seconds*16000*bits/8,h=Buffer.alloc(bytes+44);h.write('RIFF');h.writeUInt32LE(bytes+36,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(16000,24);h.writeUInt32LE(16000*bits/8,28);h.writeUInt16LE(bits/8,32);h.writeUInt16LE(bits,34);h.write('data',36);h.writeUInt32LE(bytes,40);for(let i=44;i<h.length;i+=3200)h[i]=i%251;return h;}
const openai={baseUrl:'https://api.openai.com/v1',protocol:'responses',model:'gpt-5',apiKey:'local-fixture'};
const gemini={baseUrl:'https://generativelanguage.googleapis.com/v1beta',protocol:'gemini',model:'gemini-2.5-flash',apiKey:'local-fixture'};
let cur=openai,tools={baseUrl:'https://example.invalid',apiKey:''};
const runtime=()=>new LocalCapabilityService({current:()=>cur,tools:()=>tools},{current:()=>({provider:'deepseek'})});
const api=new AiAssistantController(new AiAssistantService(null,runtime()));
const upload=(buf,destination,retry=false)=>api.audio({headers:{'x-local-workbench':'1'},socket:{remoteAddress:'127.0.0.1'}},{buffer:buf,originalname:'test.wav'},{destination,retry:retry?'yes':'no'});
const directory=buf=>path.join(root,'data/audio-jobs',crypto.createHash('sha256').update(buf).digest('hex'));
(async()=>{
 process.chdir(root);
 let calls=0,requests=[];
 global.fetch=async(url,opts)=>{calls++;requests.push([url,opts]);return Response.json({text:'原生逐字稿'});};
 const one=wav(1,8);
 await assert.rejects(()=>upload(one,'')); assert.equal(calls,0);
 const route=api.audioOptions()[0];assert.match(route,/openai/);
 assert.equal((await upload(one,route)).text,'原生逐字稿');
 const [url,opt]=requests[0];assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');assert.equal(opt.body.get('model'),'gpt-4o-mini-transcribe');assert.equal(opt.body.get('file').size,32044);
 await upload(one,route);assert.equal(calls,1);console.log('PASS assistant.controller -> assistant.service -> LocalCapability.transcribe -> audioJob -> OpenAI multipart; 8-bit conversion, no-consent block, completed replay 0 calls');
 cur=gemini;global.fetch=async(url,opts)=>{requests.push([url,opts]);return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:'逐字'},{text:'稿'}]}}]});};
 assert.equal((await upload(wav(2),api.audioOptions()[0])).text,'逐字稿');const [gu,go]=requests.at(-1);assert.match(gu,/generativelanguage.googleapis.com\/v1beta\/models\/gemini-2.5-flash:generateContent$/);assert.equal(Buffer.from(JSON.parse(go.body).contents[0].parts[1].inlineData.data,'base64').length,64044);console.log('PASS Gemini generateContent + inlineData audio/wav');
 tools.apiKey='independent-fixture';cur=openai;assert.equal(api.audioOptions().length,2);const source=wav(181);let sent=[];
 global.fetch=async(u,o)=>{sent.push(o.body.get('file').size);if(sent.length===2)throw Error('unknown');return Response.json({text:`part${sent.length}`});};
 await assert.rejects(()=>upload(source,route),/计费/);await assert.rejects(()=>runtime().transcribe(source,'x',route),/计费/);await assert.rejects(()=>upload(source,api.audioOptions()[1],true),/跨服务商/);assert.equal(sent.length,2);
 const resumed=await runtime().transcribe(source,'x',route,true);assert.deepEqual(sent,[2880044,2880044,2880044,32044]);assert.equal(resumed.text,'part1\npart3\npart4');console.log('PASS 181s restart: unknown second part blocked; confirmed replay 2+3 only, 1s tail retained, cross-provider blocked');
 global.fetch=async()=>new Response('',{status:403});const denied=wav(3);await assert.rejects(()=>upload(denied,route),/403/);
 let dest='';global.fetch=async u=>{dest=u;return Response.json({text:'独立转写'});};assert.equal((await upload(denied,api.audioOptions()[1])).text,'独立转写');assert.match(dest,/example.invalid\/v1\/tools\/asr/);console.log('PASS blocked native rejection -> explicitly approved independent ASR');
 for (const mins of [30,60,120]) {
   const buf=wav(mins*60), total=mins*60/90, failed=total/2, sentParts=[];
   let index=0, interrupt=true;
   const job={provider:'openai',destination:route,send:async block=>{
     assert.equal(block.length,2880044);
     const seq=index+1; sentParts.push(seq);
     assert.ok(block.subarray(44).equals(buf.subarray(44+index*2880000,44+seq*2880000)));
     if(interrupt && seq===failed){ interrupt=false; throw new Error('simulated disconnect'); }
     index++;return {text:`line-${seq}`,segments:[{speaker:'a',startMs:0,endMs:90000,text:`line-${seq}`}]};
   }};
   await assert.rejects(()=>audioJob(buf,job,route),/计费状态未知/);
   await assert.rejects(()=>audioJob(buf,job,route),/计费状态未知/);
   assert.equal(sentParts.length,failed);
   const result=await audioJob(buf,job,route,true);
   assert.equal(result.durationSeconds,mins*60);
   assert.deepEqual(sentParts,[...Array.from({length:failed},(_,i)=>i+1),...Array.from({length:total-failed+1},(_,i)=>i+failed)]);
   assert.equal(result.text,Array.from({length:total},(_,i)=>`line-${i+1}`).join('\n'));
   assert.equal(result.segments.at(-1).endMs,mins*60000);
   assert.ok(fs.readFileSync(path.join(directory(buf),'original')).equals(buf));
   assert.deepEqual(await audioJob(buf,job,route),result); assert.equal(sentParts.length,total+1);
   console.log(`PASS ${mins}m ${total} parts; interrupted #${failed}; consent required; ${sentParts.length} sends; 0 duplicates of successful parts; timestamps, merge, original and replay OK`);
 }
 for(const target of [openai,gemini,{...openai,protocol:'chat'}]){const values=['fast','standard','deep'].map(mode=>{const p=resolveThinkingParams(mode,target);assert.ok(p.enabled);const {body}=buildRuntimeRequest(target,[{role:'user',content:'test'}],{thinkingParams:p.params,stream:true});return body.reasoning?.effort??body.generationConfig?.thinkingConfig?.thinkingBudget??body.generationConfig?.thinkingConfig?.thinkingLevel??body.reasoning_effort;});assert.deepEqual(values,target===gemini?[0,-1,24576]:['low','medium','high']);console.log('PASS',target.protocol,values);}const gemini4={...gemini,model:'gemini-4-hydrogen'};for(const [mode,level] of [['fast','LOW'],['standard','MEDIUM'],['deep','HIGH']]){const p=resolveThinkingParams(mode,gemini4);assert.equal(p.params.thinkingConfig.thinkingLevel,level);assert.equal(p.params.thinkingConfig.thinkingBudget,undefined);const req=buildRuntimeRequest(gemini4,[{role:'user',content:'test'}],{thinkingParams:p.params,stream:false});assert.equal(req.body.generationConfig.thinkingConfig.thinkingLevel,level);}console.log('PASS Gemini 4 thinkingLevel LOW/MEDIUM/HIGH; no thinkingBudget');
 cur={...gemini,protocol:'chat',baseUrl:'https://example.invalid'};tools.apiKey='';assert.deepEqual(api.audioOptions(),[]);assert.equal(runtime().currentModelInfo().thinking.filter(x=>x.enabled).length,1);let wire=0;global.fetch=async()=>{wire++;throw Error('forbidden')};await assert.rejects(async()=>{for await(const d of runtime().streamAssistantChat([],{thinkingMode:'deep'}))assert.fail();},/禁用/);assert.equal(wire,0);console.log('PASS unsupported model: auto only; forced deep rejected before fetch. All providers mocked.');
})().catch(e=>{console.error(e.message,e.stack.split('\n').slice(1,3));process.exitCode=1;}).finally(()=>{global.fetch=originalFetch;process.chdir(base);fs.rmSync(root,{recursive:true,force:true});});
