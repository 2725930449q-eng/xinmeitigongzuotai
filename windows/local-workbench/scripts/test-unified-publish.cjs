'use strict';
const assert = require('node:assert/strict');
const {computePublishStatsFromRows: compute}=require('../dist/server/modules/ai-assistant/publish-stats');
const time=new Date('2026-12-20T16:00:00Z'), tomorrow=new Date('2026-12-21T16:00:00Z');
const main={id:'parent',work_group_id:'g',account_id:'a',platforms:['douyin','shipinhao'],status:'failed',finished_at:time};
const a={...main,platform:'douyin',status:'success'}, b={...main,platform:'shipinhao',status:'published'};
const item={id:'calendar',account_id:'a',platforms:main.platforms,status:'published',published_time:time};
const run=(children,opts={})=>compute({mainTasks:[main],childrenByParent:new Map([['parent',children]]),items:[{...item,source_task_id:'parent'}],accountIdFilter:new Set(['a']),...opts});
for(const status of ['failed','pending','scheduled','cancelled','pending_qr','running']){
 const r=run([a,{...b,status}]);assert.deepEqual(r.platformCounts,{douyin:1});assert.equal(r.partialSuccessWorks,1);assert.equal(r.works.length,1);
 assert.equal(run([{...a,status}]).works.length,0);
}
assert.deepEqual(run([a,b,a,b]).platformCounts,{douyin:1,shipinhao:1});
assert.equal(run([a,b],{mainTasks:[main,{...main,id:'retry',status:'success'}]}).works.length,1);
assert.equal(run([a,b],{mainTasks:[{...main,drill:true}]}).works.length,0);
assert.equal(run([],{mainTasks:[{...main,failure_reason:'用户已取消'}]}).cancelledTasks,1);
assert.equal(run([a],{accountIdFilter:new Set(['other'])}).works.length,0);
assert.equal(run([{...a,account_id:'other'}]).works.length,0);
assert.equal(run([],{items:[{...item,platform_status:{douyin:'failed',shipinhao:'cancelled'}}]}).works.length,0);
assert.deepEqual(run([],{items:[{...item,platform_status:{douyin:'failed',shipinhao:'published'}}]}).platformCounts,{shipinhao:1});
assert.deepEqual(run([],{items:[item]}).platformCounts,{douyin:1,shipinhao:1});
const range={start:time,endExclusive:tomorrow};assert.deepEqual(run([a,{...b,finished_at:tomorrow}],{range}).platformCounts,{douyin:1});
assert.deepEqual(run([a],{range,mainTasks:[{...main,finished_at:tomorrow,drill:true}]}).drillCount,0);
for (const invalid of ['bad-json', ['published'], 1]) assert.equal(run([], {items:[{...item,platform_status:invalid}]}).works.length,0);
assert.equal(run([{...a,platform:'multi'}]).works.length,0);
assert.equal(run([{...a,id:'child'}],{items:[{...item,source_task_id:'child'}]}).works.length,1);
assert.equal(run([a,{...a,finished_at:tomorrow}],{range:{start:tomorrow,endExclusive:new Date(+tomorrow+86400000)}}).works.length,0);
assert.equal(run([], {mainTasks:[{...a,platforms:['douyin']},{...main,id:'other',platforms:['shipinhao']}]}).partialSuccessWorks,1);
const month={start:new Date('2026-12-01T00:00:00+08:00'),endExclusive:new Date('2027-01-01T00:00:00+08:00')};
const fake={_created_at:time,_updated_at:time,scheduled_time:time};
const missing={mainTasks:[{...a,...fake,finished_at:null}],items:[{...item,...fake,published_time:null}],range:month};
const undated=run([],missing);
assert.equal(undated.works.length,0,'无实际发布时间不能计入当月');
assert.deepEqual(undated.platformCounts,{});assert.deepEqual(undated.taskQueueStats,{});assert.deepEqual(undated.publishItemStats,{});
assert.equal(undated.unknownTimeWorks.length,2);
assert.equal(run([],{...missing,range:null}).works.length,2);
assert.equal(run([{...a,...fake,finished_at:null}],{range:month}).works.length,0,'子任务不可借用父任务时间');
for(const [date,count] of [[+month.start-1,0],[+month.start,1],[+month.endExclusive-1,1],[+month.endExclusive,0]]) {
 assert.equal(run([{...a,finished_at:new Date(date)}],{range:month}).works.length,count);
 assert.equal(run([],{items:[{...item,published_time:new Date(date)}],range:month}).works.length,count);
}
const retryTasks=[
 {...main,id:'retry-parent-1',work_group_id:'retry-group',platforms:['douyin'],finished_at:time},
 {...main,id:'retry-parent-2',work_group_id:'retry-group',platforms:['douyin'],finished_at:tomorrow},
];
const retryRows=compute({mainTasks:retryTasks,childrenByParent:new Map([
 ['retry-parent-1',[{...a,id:'retry-child-1',parent_id:'retry-parent-1',platform:'douyin',finished_at:time}]],
 ['retry-parent-2',[{...a,id:'retry-child-2',parent_id:'retry-parent-2',platform:'douyin',finished_at:tomorrow}]],
]),items:[],accountIdFilter:new Set(['a'])});
assert.equal(retryRows.works.length,1);assert.deepEqual(retryRows.platformCounts,{douyin:1});
const legacySuccess=run([],{mainTasks:[{...main,id:'legacy-success',status:'success',platforms:['douyin','shipinhao']}],items:[]});
assert.deepEqual(legacySuccess.platformCounts,{douyin:1,shipinhao:1});
assert.equal(run([], {items:[{...item,source_task_id:'missing-task'}]}).works.length,1);
console.log('PASS 双平台、部分成功、重试跨日/同平台、作品组、演练、取消、排期、父子日历、非法状态、账号隔离、旧任务兼容');
