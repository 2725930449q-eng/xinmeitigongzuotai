'use strict';
// Run after build-local. No service, real profile or DB is opened.
const assert = require('node:assert/strict');
const test = require('node:test');
const launcher = require('../dist/server/modules/publish-task-queue/agent-launcher.js');
const { PublishTaskQueueService } = require('../dist/server/modules/publish-task-queue/publish-task-queue.service.js');
const id = 'abcdef12';
function fixture(changed = true) {
  const writes = [];
  const db = {
    select() { return this; }, from() { return this; }, innerJoin() { return this; },
    where() { return this; }, limit() { return [{id: 'mock', name: '演示', version: 'test'}]; },
    update() { return this; }, set(value) { writes.push(value); return this; },
    returning() { return changed ? [{id: 'mock'}] : []; },
  };
  return {service: new PublishTaskQueueService(db), writes};
}
test('占用、超时或代理异常不能覆盖原状态', async t => {
  const {service, writes} = fixture();
  const probe = t.mock.method(launcher, 'probeLogin', async () => ({status:'busy'}));
  assert.equal((await service.refreshLogin(id,'douyin')).status, 'busy');
  probe.mock.mockImplementation(async () => ({status:'error', remark:'启动失败'}));
  assert.equal((await service.refreshLogin(id,'douyin')).status, 'error');
  probe.mock.mockImplementation(async () => ({status:'unknown', remark:'昵称识别失败：后台检测超时'}));
  assert.equal((await service.refreshLogin(id,'douyin')).status, 'error');
  assert.equal(writes.length, 0);
});
test('清除失败不写成功，确实完成后才标记手动清除', async t => {
  const {service, writes} = fixture();
  const clear = t.mock.method(launcher, 'clearAccountProfiles', async () => false);
  assert.equal((await service.clearLoginSession(id,'shipinhao')).cleared, false);
  assert.equal(writes.length, 0);
  clear.mock.mockImplementation(async () => true);
  assert.equal((await service.clearLoginSession(id,'shipinhao')).cleared, true);
  assert.equal(writes.length, 1);
  assert.match(writes[0].remark, /^已手动清除/);
});
test('刷新与清除互斥，后到的过期结果不报成功', async t => {
  const {service} = fixture(false);
  t.mock.method(launcher, 'probeLogin', async () => ({status:'logged_in', remark:''}));
  const clear = t.mock.method(launcher, 'clearAccountProfiles', async () => true);
  const refresh = service.refreshLogin(id, 'douyin');
  assert.equal((await service.clearLoginSession(id, 'douyin')).cleared, false);
  assert.equal(clear.mock.callCount(), 0);
  assert.equal((await refresh).status, 'busy');
});
test('昵称冲突写入异常而不是待扫码', async t => {
  const {service,writes} = fixture();
  t.mock.method(launcher, 'probeLogin', async () => ({status:'unknown', remark:'昵称识别失败：结果冲突'}));
  assert.equal((await service.refreshLogin(id,'douyin')).status, 'unknown');
  assert.equal(writes[0].status, 'unknown');
  assert.match(writes[0].remark, /冲突/);
});
