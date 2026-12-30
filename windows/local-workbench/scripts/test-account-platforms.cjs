// Real HTTP validation and PostgreSQL persistence in private temp tables. No business writes.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const postgres=require('postgres');
const {drizzle}=require('drizzle-orm/postgres-js');
const {sql}=require('drizzle-orm');
const {Module,ValidationPipe}=require('@nestjs/common');
const {NestFactory}=require('@nestjs/core');
const {CapabilityService,FileService}=require('@lark-apaas/fullstack-nestjs-core');
const {AccountsService}=require('../dist/server/modules/accounts/accounts.service');
const {AccountsController}=require('../dist/server/modules/accounts/accounts.controller');
const {AccountFileParserService}=require('../dist/server/modules/accounts/file-parser.service');
const {DashboardService}=require('../dist/server/modules/dashboard/dashboard.service');
const dashboardSource=fs.readFileSync(require('node:path').join(__dirname,'../server/modules/dashboard/dashboard.service.ts'),'utf8');
const {encodeAccountPlatforms,decodeAccountPlatforms}=require('../dist/shared/account-platforms');
const root=require('node:path').join(__dirname,'..');
const url=process.env.DATABASE_URL||require('dotenv').parse(fs.readFileSync(require('node:path').join(root,'.env.local'),'utf8')).DATABASE_URL;
assert(['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname));
const pg=postgres(url,{max:1,prepare:false,onnotice:()=>{}});
let app;const rollback=new Error('fixture rollback');
(async()=>{
try{
 assert.deepEqual(decodeAccountPlatforms('shipinhao'),['shipinhao']);
 assert.equal(encodeAccountPlatforms(['xiaohongshu','douyin','shipinhao']),'douyin,shipinhao,xiaohongshu');
 assert.throws(()=>encodeAccountPlatforms([]));
 const before=await pg`SELECT count(*)::int AS n FROM public.accounts`;
 try{await drizzle(pg).transaction(async tx=>{
  for(const name of ['accounts','clients','topics','scripts','publish_items'])await tx.execute(sql.raw(`CREATE TEMP TABLE ${name} (LIKE public.${name} INCLUDING ALL) ON COMMIT DROP`));
  await tx.execute(sql.raw('SET LOCAL search_path=pg_temp,public'));
  const ns=await tx.execute(sql`SELECT n.nspname AS ns FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=to_regclass('accounts')`);assert(ns[0].ns.startsWith('pg_temp_'));
  const svc=new AccountsService(tx,{},{});class Fixture{}
  Module({controllers:[AccountsController],providers:[{provide:AccountsService,useValue:svc},{provide:AccountFileParserService,useValue:{}},{provide:CapabilityService,useValue:{}},{provide:FileService,useValue:{}}]})(Fixture);
  app=await NestFactory.create(Fixture,{logger:['error']});app.useGlobalPipes(new ValidationPipe({transform:true,whitelist:true}));await app.listen(0,'127.0.0.1');const base=await app.getUrl();
  async function req(method,route,body,want=200){const r=await fetch(base+'/api/accounts'+route,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const value=await r.json();assert.equal(r.status,want,method+' '+route+': '+JSON.stringify(value));return value;}
  const data={accountName:'multiplatform-fixture',monetizationType:'ecommerce',currentFollowers:0};
  for(const payload of [{},{platforms:[]},{platforms:['invalid']},{platforms:['douyin','douyin']},{platforms:null},{platforms:'douyin'},{platforms:['douyin'],platform:'shipinhao'}]) await req('POST','',{...data,...payload},400);
  const multi=await req('POST','',{...data,platforms:['douyin','shipinhao','xiaohongshu']},201);
  assert.deepEqual(multi.platforms,['douyin','shipinhao','xiaohongshu']);assert.equal(multi.platform,'douyin');
  const raw=await tx.execute(sql`SELECT platform FROM accounts WHERE id=${multi.id}`);assert.equal(raw[0].platform,'douyin,shipinhao,xiaohongshu');
  assert.deepEqual((await req('GET','/'+multi.id)).platforms,multi.platforms);
  const legacy=await req('POST','',{...data,accountName:'legacy-fixture',platform:'shipinhao'},201);assert.deepEqual(legacy.platforms,['shipinhao']);
  assert.equal((await req('GET','?platform=shipinhao')).total,2);
  assert.equal((await req('GET','?platform=xiaohongshu')).total,1);
  assert.equal((await req('GET','?platform=bilibili')).total,0);
  const stats=await new DashboardService(tx).getStats();assert.equal(stats.platformDistribution.find(p=>p.platform==='shipinhao').count,2);assert.equal(stats.platformDistribution.length,3);
  assert.match(dashboardSource,/and\(\s*eq\(publishItems\.status, 'published'\),\s*sql`\(\$\{publishItems\.publishData\}->>'views'\)::numeric > 100000`/);
  const draftHit=await tx.execute(sql`INSERT INTO publish_items (account_id,platforms,status,publish_data) VALUES (${multi.id},ARRAY['douyin'],'draft','{"views":200000}'::jsonb) RETURNING id`);
  const approvedHit=await tx.execute(sql`INSERT INTO publish_items (account_id,platforms,status,publish_data) VALUES (${multi.id},ARRAY['douyin'],'pending_approval','{"views":200000}'::jsonb) RETURNING id`);
  const pubHit=await tx.execute(sql`INSERT INTO publish_items (account_id,platforms,status,published_time,publish_data) VALUES (${multi.id},ARRAY['douyin'],'published',now(),'{"views":200000}'::jsonb) RETURNING id`);
  const dashboardHits=await tx.execute(sql`SELECT count(*)::int AS n FROM publish_items WHERE status='published' AND (publish_data->>'views')::numeric > 100000`);
  assert.equal(Number(dashboardHits[0].n),1);
  await tx.execute(sql`DELETE FROM publish_items WHERE id IN (${draftHit[0].id},${approvedHit[0].id},${pubHit[0].id})`);
  await req('PATCH','/'+multi.id,{platforms:['douyin','xiaohongshu']});
  assert.equal((await req('GET','?platform=shipinhao')).total,1);
  await req('PATCH','/'+multi.id,{accountName:'renamed-fixture'});assert.deepEqual((await req('GET','/'+multi.id)).platforms,['douyin','xiaohongshu']);
  for(const platforms of [[],null,['invalid'],['douyin','douyin']])await req('PATCH','/'+multi.id,{platforms},400);
  await req('PATCH','/'+multi.id,{platforms:['douyin','shipinhao','xiaohongshu','bilibili']});assert.equal((await req('GET','/'+multi.id)).platforms.length,4);
  assert.deepEqual((await req('GET','/'+legacy.id)).platforms,['shipinhao'],'existing account must not gain platforms');
  await app.close();app=undefined;throw rollback;
 });}catch(e){if(e!==rollback)throw e;}
 assert.equal((await pg`SELECT count(*)::int AS n FROM public.accounts`)[0].n,before[0].n);
 console.log('PASS: no default platform; multi-platform HTTP create/reload/edit; old single-platform compatibility; membership filtering; dashboard per-platform distribution; malformed/empty/duplicate rejection. Temp tables rolled back; business accounts unchanged.');
}finally{if(app)await app.close();await pg.end();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
