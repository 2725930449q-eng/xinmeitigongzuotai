// Real PostgreSQL + real Nest HTTP + real Python client, but temporary tables only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const postgres = require('postgres');
const { drizzle } = require('drizzle-orm/postgres-js');
const { sql } = require('drizzle-orm');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const dir = '../dist/server/modules/publish-task-queue/';
const { PublishTaskQueueService } = require(dir + 'publish-task-queue.service');
const { PublishTaskQueueController } = require(dir + 'publish-task-queue.controller');
const { PublishTaskQueueOpenApiController } = require(dir + 'publish-task-queue.openapi.controller');
const env = require('dotenv').parse(fs.readFileSync('.env.local'));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname), 'test requires local database');
const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
const tables = ['clients', 'accounts', 'publish_task_queue', 'account_login_status'];
const rollback = new Error('intentional-test-rollback');
let app;
(async () => {
  try {
    const before = await client`SELECT count(*)::int AS count FROM public.publish_task_queue`;
    try {
      await drizzle(client).transaction(async tx => {
        // Explicit public source; writes resolve only to private temporary clones.
        for (const name of tables) await tx.execute(sql.raw(`CREATE TEMP TABLE ${name} (LIKE public.${name} INCLUDING ALL) ON COMMIT DROP`));
        await tx.execute(sql.raw('SET LOCAL search_path = pg_temp, public'));
        for (const name of tables) {
          const found = await tx.execute(sql`SELECT n.nspname AS ns FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=to_regclass(${name})`);
          assert(found[0].ns.startsWith('pg_temp_'), 'test isolation not established');
        }
        class FixtureModule {}
        Module({ controllers: [PublishTaskQueueController, PublishTaskQueueOpenApiController], providers: [{ provide: PublishTaskQueueService, useValue: new PublishTaskQueueService(tx) }] })(FixtureModule);
        app = await NestFactory.create(FixtureModule, { logger: false });
        await app.listen(0, '127.0.0.1');
        const base = await app.getUrl();
        async function request(method, route, body, want = 200, headers = {}) {
          const response = await fetch(base + route, { method, headers: { 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
          const value = await response.json();
          assert.equal(response.status, want, `${method} ${route}: ${JSON.stringify(value)}`);
          return value;
        }
        const route = '/api/publish-task-queue';
        const open = '/openapi/publish-task-queue';
        await request('POST', open + '/claim', { limit: -1 }, 400);
        await request('POST', open + '/claim', { platform: 'invalid' }, 400);
        await request('POST', open + '/claim', {}, 403, { Origin: 'https://untrusted.example' });
        await request('POST', route, { platform: 'douyin', title: 'bad-date', videoPath: 'no-upload.mp4', visibility: 'private', scheduledTime: 'tomorrow' }, 400);
        const ids = {};
        for (const title of ['fixture-success', 'fixture-failed', 'fixture-qr', 'fixture-ship-now', 'fixture-future']) {
          const item = await request('POST', route, { platform: title.includes('ship') || title.includes('future') ? 'shipinhao' : 'douyin', videoPath: 'never-opened-fixture.mp4', title, visibility: 'private', ...(title.includes('future') ? { scheduledTime: '2099-01-01T00:00:00Z' } : {}) }, 201);
          ids[title] = item.id;
        }
        const agentRoot = path.resolve('..', 'local-agent-working');
        await new Promise((resolve, reject) => {
          const child = spawn(path.join(agentRoot, 'venv', 'Scripts', 'python.exe'), [path.join(agentRoot, 'test_queue_transport.py'), base], { cwd: agentRoot, stdio: 'inherit' });
          child.on('error', reject);
          child.on('exit', code => code === 0 ? resolve() : reject(new Error(`Python transport test failed: ${code}`)));
        });
        const list = await request('GET', route, undefined);
        const states = Object.fromEntries(list.items.map(t => [t.title, t.status]));
        assert.deepEqual(states, { 'fixture-success': 'success', 'fixture-failed': 'failed', 'fixture-qr': 'pending_qr', 'fixture-ship-now': 'success', 'fixture-future': 'pending' });
        const login = await request('GET', route + '/login-status', undefined);
        assert.equal(login.items[0].status, 'pending_qr');
        const failed = await request('GET', route + '/' + ids['fixture-failed'], undefined);
        assert.match(failed.failureReason, /missing video/);
        await app.close(); app = undefined;
        throw rollback;
      });
    } catch (error) { if (error !== rollback) throw error; }
    const after = await client`SELECT count(*)::int AS count FROM public.publish_task_queue`;
    assert.equal(after[0].count, before[0].count, 'public queue row count changed');
    console.log('PASS: real queue SQL, temporary-table isolation + rollback, HTTP DTO validation, origin protection, future scheduling, all result states. Public queue unchanged.');
  } finally { if (app) await app.close(); await client.end(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
