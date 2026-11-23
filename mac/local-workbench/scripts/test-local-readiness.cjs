const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const childProcess = require('node:child_process');
const root = process.cwd();
const temp = fs.mkdtempSync(path.join(root, 'data', 'readiness-test-'));
const originalLoad = Module._load;
const originalSpawn = childProcess.spawnSync;
let mode = 'ready', calls = 0, starts = 0;
const tables = ['account_login_status','publish_task_queue','planning_doc_conversation_messages','planning_documents','account_documents','client_documents','plan_conversation_messages','reviews','publish_items','editing_tasks','materials','scripts','topics','content_plans','plans','clients','accounts','feishu_config'];
childProcess.spawnSync = (exe, args, options) => {
  starts++;
  assert(exe.endsWith('pg_ctl.exe'));
  assert(args.includes('-w') && args.includes('start'));
  assert(args.includes('-h 127.0.0.1 -p 5432'));
  assert.equal(options.stdio, 'inherit');
  return { status: 0 };
};
Module._load = function(name, ...rest) {
  if (name === 'postgres') return () => {
    const client = async strings => {
      const query = strings.join('');
      if (query.includes('SELECT 1')) {
        calls++;
        if (mode === 'offline' || mode === 'start' && calls === 1) throw Object.assign(new Error('must-not-echo-credentials'), { code: 'ECONNREFUSED' });
        return [{ ok: 1 }];
      }
      if (query.includes('information_schema')) return (mode === 'missing' ? [] : tables).map(table_name => ({ table_name }));
      throw new Error('Unexpected SQL: startup must not modify schema');
    };
    client.end = async () => {};
    return client;
  };
  return originalLoad.call(this, name, ...rest);
};
const { loadLocalEnv, localDatabaseUrl, checkDatabase } = require('./local-readiness.cjs');
(async () => {
  try {
    fs.writeFileSync(path.join(temp, '.env.local'), 'X=local\nQUOTED="a#b"\n');
    fs.writeFileSync(path.join(temp, '.env'), 'X=fallback\nY=fallback\n');
    const target = { X: 'existing' };
    loadLocalEnv(target, temp);
    assert.deepEqual(target, { X: 'existing', Y: 'fallback', QUOTED: 'a#b' });
    const url = 'postgresql://test:dummy@127.0.0.1:5432/test';
    for (const bad of ['', 'invalid-secret', 'postgresql://test:secret@remote.example/db', 'postgresql://localhost/db?host=remote.example']) {
      assert.throws(() => localDatabaseUrl(bad), error => !error.message.includes('secret'));
    }
    assert.equal((await checkDatabase(url)).tableCount, 18);
    mode = 'missing'; await assert.rejects(checkDatabase(url), /required tables missing/);
    mode = 'offline'; await assert.rejects(checkDatabase(url), /Cannot connect/); assert.equal(starts, 0);
    mode = 'start'; calls = 0;
    await checkDatabase(url, { start: true }); assert.equal(starts, 1);
    console.log('PASS: env precedence, credential redaction, loopback-only URLs, no query override, 18-table check, read-only SQL, check-only never starts, mocked safe pg_ctl restart. No real database/service changes.');
  } finally {
    Module._load = originalLoad; childProcess.spawnSync = originalSpawn;
    assert(path.dirname(temp) === path.join(root, 'data') && path.basename(temp).startsWith('readiness-test-'));
    fs.rmSync(temp, { recursive: true, force: true });
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
