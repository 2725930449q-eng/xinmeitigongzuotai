// Actual multipart -> LocalFileService -> client document extraction -> original download.
// Only an owned temporary storage directory and temporary DB tables are modified.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const postgres = require('postgres');
const { drizzle } = require('drizzle-orm/postgres-js');
const { sql } = require('drizzle-orm');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { CapabilityService, FileService } = require('@lark-apaas/fullstack-nestjs-core');
const { LocalFileService } = require('../dist/server/files/local-file.service');
const { LocalFileController } = require('../dist/server/files/local-file.controller');
const { ClientsService } = require('../dist/server/modules/clients/clients.service');
const { ClientsController } = require('../dist/server/modules/clients/clients.controller');
const { FileParserService } = require('../dist/server/modules/clients/file-parser.service');
const root = process.cwd();
const storage = fs.mkdtempSync(path.join(root,'data','multipart-test-'));
const oldStorage = process.env.LOCAL_STORAGE_DIR, oldPublic = process.env.LOCAL_PUBLIC_BASE_URL;
process.env.LOCAL_STORAGE_DIR = storage;
const env = require('dotenv').parse(fs.readFileSync('.env.local'));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname));
const client = postgres(url,{max:1,prepare:false,onnotice:()=>{}});
const rollback = new Error('intentional fixture rollback');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
let app;
(async()=>{
  try {
    const before = await client`SELECT count(*)::int AS n FROM public.client_documents`;
    try {
      await drizzle(client).transaction(async tx=>{
        for(const table of ['clients','accounts','client_documents']) await tx.execute(sql.raw(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL) ON COMMIT DROP`));
        await tx.execute(sql.raw('SET LOCAL search_path=pg_temp,public'));
        for(const table of ['clients','client_documents']) {
          const ns=await tx.execute(sql`SELECT n.nspname AS ns FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=to_regclass(${table})`);
          assert(ns[0].ns.startsWith('pg_temp_'));
        }
        const files = new LocalFileService();
        const customers = new ClientsService(tx,{},files);
        class FixtureModule{}
        Module({controllers:[LocalFileController,ClientsController],providers:[
          {provide:LocalFileService,useValue:files},{provide:FileService,useValue:files},
          {provide:ClientsService,useValue:customers},{provide:FileParserService,useValue:new FileParserService()},
          {provide:CapabilityService,useValue:{load(){throw Error('No AI permitted in upload test');}}},
        ]})(FixtureModule);
        app=await NestFactory.create(FixtureModule,{logger:false});
        app.useStaticAssets(storage,{prefix:'/local-files/'});
        await app.listen(0,'127.0.0.1');
        const base=await app.getUrl(); process.env.LOCAL_PUBLIC_BASE_URL=base;
        async function request(method,route,body,want=200){
          const r=await fetch(base+route,{method,headers:body instanceof FormData?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)})});
          const value=await r.json();assert.equal(r.status,want,method+' '+route+': '+JSON.stringify(value));return value;
        }
        const customer=await request('POST','/api/clients',{clientName:'multipart-fixture-only'},201);
        await request('POST','/api/local-files/upload',new FormData(),400);
        for(const [index,name] of ['公司简介.txt','基础信息.txt','公司发展历程.txt'].entries()){
          const original=Buffer.from(`中文客户原始资料${index}：测试业务，预算待核实。\nCLIENT_UPLOAD_FIXTURE_${index}`);
          const form=new FormData();form.append('file',new File([original],name,{type:'text/plain'}));
          const upload=await request('POST','/api/local-files/upload',form,201);
          assert.equal(upload.bucket_id,'local');assert(upload.file_path);
          const document=await request('POST',`/api/clients/${customer.id}/documents`,{fileName:name,fileSize:original.length,fileUrl:upload.download_url,filePath:upload.file_path,bucketId:upload.bucket_id},201);
          assert.equal(document.parseStatus,'success');assert.equal(document.fileName,name);
          const download=await fetch(upload.download_url);assert.equal(download.status,200);
          assert.equal(hash(Buffer.from(await download.arrayBuffer())),hash(original));
        }
        const documents=await request('GET',`/api/clients/${customer.id}/documents`);
        assert.equal(documents.total,3);
        assert(documents.items.every(doc=>doc.parsedText.includes('中文客户原始资料')));
        const tooLarge=new FormData();tooLarge.append('file',new File([Buffer.alloc(25*1024*1024+1)],'oversized.txt'));
        await request('POST','/api/local-files/upload',tooLarge,413);
        assert.equal(fs.readdirSync(storage).length,3,'oversized/missing upload must not persist extra files');
        await app.close();app=undefined;throw rollback;
      });
    }catch(error){if(error!==rollback)throw error;}
    const after=await client`SELECT count(*)::int AS n FROM public.client_documents`;
    assert.equal(after[0].n,before[0].n);
    console.log('PASS: 3 real Chinese-name multipart TXT uploads -> real local storage -> real document parsing -> original byte-identical downloads; missing field 400; >25MB 413; temp DB rolled back. No real customer records or AI calls.');
  }finally{
    if(app)await app.close();await client.end();
    if(oldStorage===undefined)delete process.env.LOCAL_STORAGE_DIR;else process.env.LOCAL_STORAGE_DIR=oldStorage;
    if(oldPublic===undefined)delete process.env.LOCAL_PUBLIC_BASE_URL;else process.env.LOCAL_PUBLIC_BASE_URL=oldPublic;
    assert(path.dirname(storage)===path.join(root,'data')&&path.basename(storage).startsWith('multipart-test-'));
    fs.rmSync(storage,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error.message);process.exitCode=1;});
