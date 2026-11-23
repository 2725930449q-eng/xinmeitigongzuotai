// Isolated HTTP workflow: real SQL + local AI adapter with mocked provider. No customer writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const postgres = require('postgres');
const { drizzle } = require('drizzle-orm/postgres-js');
const { sql } = require('drizzle-orm');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { CapabilityService, FileService } = require('@lark-apaas/fullstack-nestjs-core');
const { ClientsService } = require('../dist/server/modules/clients/clients.service');
const { ClientsController } = require('../dist/server/modules/clients/clients.controller');
const { FileParserService } = require('../dist/server/modules/clients/file-parser.service');
const { LocalCapabilityService } = require('../dist/server/ai/local-capability.service');
const { Readable } = require('node:stream');
const env = require('dotenv').parse(fs.readFileSync('.env.local'));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname));
const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
const rollback = new Error('intentional rollback');
const realFetch = global.fetch;
let app, calls = 0, inputs = [], failAI = false;
const summary = { overview:'测试客户资料', business:'文档提及企业服务', targets:'未提供', keyInfo:'待核实', todoList:[{ item:'确认目标',priority:'高'}], categories:[{title:'业务与产品',content:'企业服务；来源：产品资料.txt'},{title:'待核实事项',content:'目标与预算未提供'}],sources:[] };
(async () => {
  try {
    const before = await client`SELECT count(*)::int AS n FROM public.clients`;
    try {
      await drizzle(client).transaction(async tx => {
        for (const table of ['clients','accounts','client_documents']) {
          await tx.execute(sql.raw(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL) ON COMMIT DROP`));
        }
        await tx.execute(sql.raw('SET LOCAL search_path=pg_temp,public'));
        for (const table of ['clients','client_documents']) {
          const ns = await tx.execute(sql`SELECT n.nspname AS ns FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=to_regclass(${table})`);
          assert(ns[0].ns.startsWith('pg_temp_'));
        }
        const fakeFiles = { from: () => ({ download: file => ({ asStream: async () => ({ content: Readable.from([Buffer.from(file === 'empty.txt' ? '' : '企业服务。不详：预算。')]) }) }), createSignedUrl: async file => '/local-files/fixture/'+file }) };
        const service = new ClientsService(tx, {}, fakeFiles);
        const fakeSettings = { current:()=>({baseUrl:'https://provider.invalid',model:'test-only',apiKey:'not-a-real-key'}) };
        const capability = new LocalCapabilityService(fakeSettings);
        global.fetch = async (url, options) => {
          assert.equal(url, 'https://provider.invalid/chat/completions');
          calls++; inputs.push(JSON.parse(options.body));
          return new Response(JSON.stringify(failAI ? {error:'mock failure'} : {choices:[{message:{content:JSON.stringify(summary)}}]}),{status:failAI?500:200});
        };
        class FixtureModule {}
        Module({ controllers:[ClientsController], providers:[{provide:ClientsService,useValue:service},{provide:FileParserService,useValue:new FileParserService()},{provide:CapabilityService,useValue:capability},{provide:FileService,useValue:fakeFiles}] })(FixtureModule);
        app = await NestFactory.create(FixtureModule,{logger:['error']});
        await app.listen(0,'127.0.0.1');
        const base = await app.getUrl();
        async function req(method,route,body,want=200){
          const r = await realFetch(base+'/api/clients'+route,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
          const value = await r.json(); assert.equal(r.status,want,method+' '+route+': '+JSON.stringify(value)); return value;
        }
        const created = await req('POST','',{clientName:'资料优先测试客户'},201);
        assert.equal(created.clientName,'资料优先测试客户');
        await req('POST','',{clientName:'  '},400);
        const prefix = '/'+created.id;
        await req('POST',prefix+'/organize',{},400);
        const uploaded = await req('POST',prefix+'/documents',{fileName:'产品资料.txt',fileSize:1,fileUrl:'https://untrusted.example/fake',filePath:'product.txt',bucketId:'fixture'},201);
        assert.equal(uploaded.parseStatus,'success');
        assert.equal(uploaded.fileUrl,'/local-files/fixture/product.txt');
        const emptyDoc = await req('POST',prefix+'/documents',{fileName:'empty.txt',fileSize:0,fileUrl:'',filePath:'empty.txt',bucketId:'fixture'},201);
        assert.equal(emptyDoc.parseStatus,'failed');
        await req('POST',prefix+'/documents',{fileName:'legacy.doc',fileSize:1,fileUrl:'',filePath:'legacy.doc',bucketId:'fixture'},400);
        const organized = await req('POST',prefix+'/organize',{notes:'补充：需要确认目标'},201);
        assert.equal(organized.summary.categories.length,2);
        assert.equal(calls,1);
        assert(JSON.stringify(inputs[0]).includes('企业服务'));
        const reloaded = await req('GET',prefix);
        assert.equal(reloaded.kbSummary.categories[0].title,'业务与产品');
        const edited = {...organized.summary,categories:[{title:'人工确认',content:'已核实分类内容'}]};
        const saved = await req('PATCH',prefix+'/knowledge',{summary:edited});
        assert.equal(saved.kbSummary.categories[0].content,'已核实分类内容');
        const doc = await req('POST',prefix+'/knowledge/document',{summary:edited},201);
        assert.equal(doc.fileType,'knowledge'); assert.match(doc.parsedText,/人工确认/);
        let docs = await req('GET',prefix+'/documents'); const initialCount = docs.total;
        await req('POST',prefix+'/organize',{notes:'补充：需要确认目标'},201);
        docs = await req('GET',prefix+'/documents'); assert.equal(docs.total,initialCount,'identical notes must not duplicate');
        assert(!JSON.stringify(inputs[1]).includes('已核实分类内容'),'generated document must not feed back as raw source');
        failAI = true;
        const failed = await realFetch(base+'/api/clients'+prefix+'/organize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({notes:'新的原始补充：失败后保留'})});
        assert(failed.status>=400);
        const afterFail = await req('GET',prefix+'/documents');
        assert(afterFail.items.some(d=>d.parsedText?.includes('失败后保留')));
        const unchanged = await req('GET',prefix); assert.equal(unchanged.kbSummary.categories[0].title,'业务与产品');
        await req('PATCH',prefix+'/knowledge',{summary:{...summary,categories:[{title:'',content:'x'}]}},400);
        await req('POST','/00000000-0000-4000-8000-000000000000/knowledge/document',{summary},404);
        await app.close(); app=undefined;
        throw rollback;
      });
    } catch(e){if(e!==rollback)throw e;}
    const after = await client`SELECT count(*)::int AS n FROM public.clients`;
    assert.equal(after[0].n,before[0].n);
    console.log('PASS: name-only create; HTTP organize + real adapter/mock AI; categories persist/reload/edit; Markdown archive; notes dedup and failure preservation; original-source-only input; invalid and wrong-client rejection. Temp tables rolled back; public clients unchanged.');
  } finally {global.fetch=realFetch;if(app)await app.close();await client.end();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
