#!/usr/bin/env node
'use strict';

/**
 * 飞书隔离行为验证（隔离测试环境）：
 * - 创建独立临时数据库与临时工作目录（不触碰生产库、生产 data/ 与上传目录）
 * - 通过预加载拦截器记录所有 fetch / http / https 出站请求，并阻断非回环与飞书域名
 * - 在隔离服务上验证：启动、档案浏览、保存、知识库生成均不向飞书发送请求
 * - 使用本地 Mock AI（仅 127.0.0.1）完成知识库生成，不连接真实 AI / 飞书
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const PORT = 3199;
const MOCK_PORT = 3198;
const DB_NAME = `liangce_rework_test_${Date.now()}`;
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'liangce-feishu-isolation-'));
const tempCwd = path.join(tempRoot, 'workdir');
const uploadDir = path.join(tempRoot, 'uploads');
const probeLog = path.join(tempRoot, 'outbound.log');

require('dotenv').config({ path: path.join(root, '.env.local'), quiet: true });
const prodUrl = process.env.DATABASE_URL;
if (!prodUrl) throw new Error('缺少 DATABASE_URL');

function dbUrlWithName(name) {
  const u = new URL(prodUrl);
  u.pathname = '/' + name;
  return u.toString();
}
const isolatedDbUrl = dbUrlWithName(DB_NAME);
const adminUrl = dbUrlWithName('postgres');

const interceptorFile = path.join(tempRoot, 'interceptor.cjs');
fs.writeFileSync(
  interceptorFile,
  `'use strict';
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const logFile = process.env.FEISHU_PROBE_LOG;
const loopback = (h) => ['127.0.0.1', 'localhost', '::1', '[::1]', ''].includes(String(h || '').replace(/^\\[|\\]$/g, ''));
const feishu = (h) => /(^|\\.)(feishu\\.cn|feishu-pre\\.cn|feishu-tenant\\.cn|feishu\\.net|larksuite\\.com|larkoffice\\.com|feishucdn\\.com|larksuitecdn\\.com)$/i.test(h) || /feishu|lark/i.test(h);
const record = (kind, host, url) => { try { fs.appendFileSync(logFile, JSON.stringify({ kind, host, url }) + '\\n'); } catch {} };
function hostOf(input) {
  try {
    if (typeof input === 'string') return new URL(input).hostname;
    if (input instanceof URL) return input.hostname;
    if (input && typeof input === 'object') return new URL(input.url || input.href).hostname;
  } catch {}
  return '';
}
const origFetch = globalThis.fetch;
if (origFetch) {
  globalThis.fetch = async function patchedFetch(input, init) {
    const host = hostOf(input);
    const url = typeof input === 'string' ? input : (input && (input.url || input.href)) || '';
    record('fetch', host, url);
    if (feishu(host) || (!loopback(host) && process.env.FEISHU_BLOCK_EXTERNAL === '1')) {
      throw new Error('BLOCKED_OUTBOUND_REQUEST ' + host);
    }
    return origFetch.call(this, input, init);
  };
}
for (const [name, mod] of [['http', http], ['https', https]]) {
  const orig = mod.request;
  mod.request = function patchedRequest(urlOrOptions, options, cb) {
    let host = '';
    let href = '';
    try {
      const target = typeof urlOrOptions === 'string' || urlOrOptions instanceof URL ? new URL(urlOrOptions) : null;
      if (target) { host = target.hostname; href = target.href; }
      else {
        const o = urlOrOptions || options || {};
        host = o.hostname || o.host || '';
        href = (o.protocol || name + ':') + '//' + host + (o.path || '');
      }
    } catch {}
    record(name + '.request', host, href);
    if (feishu(host) || (!loopback(host) && process.env.FEISHU_BLOCK_EXTERNAL === '1')) {
      throw new Error('BLOCKED_OUTBOUND_REQUEST ' + host);
    }
    return orig.apply(this, arguments);
  };
}
`,
  'utf8',
);

const cleanup = { worker: null, mock: null, sql: null, dropped: false };
async function dropDatabase() {
  if (cleanup.dropped) return;
  cleanup.dropped = true;
  try {
    const postgres = require('postgres');
    const admin = postgres(adminUrl, { max: 1, idle_timeout: 2, onnotice: () => {} });
    try {
      await admin.unsafe(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`);
    } finally {
      await admin.end({ timeout: 2 });
    }
  } catch (error) {
    console.error('[isolation] 清理隔离库失败（仅隔离库）：' + error.message);
  }
}
async function cleanupAll() {
  if (cleanup.worker) {
    try { cleanup.worker.kill('SIGKILL'); } catch {}
  }
  if (cleanup.mock) {
    try { cleanup.mock.close(); } catch {}
  }
  await dropDatabase();
  try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
}

async function main() {
  fs.mkdirSync(path.join(tempCwd, 'data'), { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  // 临时工作目录：仅隔离 AI 配置与 data 目录；复用构建产物
  fs.symlinkSync(path.join(root, 'dist'), path.join(tempCwd, 'dist'), 'dir');
  fs.writeFileSync(
    path.join(tempCwd, 'data', 'ai-settings.json'),
    JSON.stringify({
      version: 2,
      activeId: 'mock',
      providers: [{
        id: 'mock',
        label: 'Mock AI (isolated)',
        baseUrl: `http://127.0.0.1:${MOCK_PORT}`,
        model: 'mock-model',
        apiKey: 'mock-test-key',
      }],
      tools: { baseUrl: `http://127.0.0.1:${MOCK_PORT}`, apiKey: 'mock-test-key' },
    }),
    'utf8',
  );

  // 1) 创建隔离数据库并迁移
  const postgres = require('postgres');
  {
    const admin = postgres(adminUrl, { max: 1, idle_timeout: 2, onnotice: () => {} });
    try {
      await admin.unsafe(`CREATE DATABASE "${DB_NAME}"`);
    } finally {
      await admin.end({ timeout: 2 });
    }
  }
  const mig = spawnSync(process.execPath, [path.join(root, 'scripts', 'run-migrations.js')], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: isolatedDbUrl },
    encoding: 'utf8',
    timeout: 120000,
  });
  assert.equal(mig.status, 0, '隔离库迁移失败：' + (mig.stderr || mig.stdout).slice(-500));

  // 2) 本地 Mock AI（仅回环）
  const mockHits = [];
  cleanup.mock = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      mockHits.push({ url: req.url, method: req.method });
      const content = JSON.stringify({
        overview: 'MOCK_OVERVIEW_隔离测试',
        business: 'MOCK_BUSINESS_隔离测试',
        targets: 'MOCK_TARGETS_隔离测试',
        keyInfo: 'MOCK_KEYINFO_隔离测试',
        todoList: [{ item: 'MOCK_TODO_隔离测试', priority: '高' }],
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
    });
  });
  await new Promise((resolve) => cleanup.mock.listen(MOCK_PORT, '127.0.0.1', resolve));

  // 3) 启动隔离服务（拦截器预加载）
  const cleanEnv = {
    HOME: process.env.HOME,
    PATH: process.env.PATH,
    TMPDIR: process.env.TMPDIR || os.tmpdir(),
    TZ: process.env.TZ || 'Asia/Shanghai',
    NODE_ENV: 'production',
    SERVER_HOST: '127.0.0.1',
    SERVER_PORT: String(PORT),
    DATABASE_URL: isolatedDbUrl,
    LOCAL_STORAGE_DIR: uploadDir,
    LOCAL_PUBLIC_BASE_URL: `http://127.0.0.1:${PORT}`,
    VITE_LOCAL_MODE: 'true',
    FEISHU_PROBE_LOG: probeLog,
    FEISHU_BLOCK_EXTERNAL: '1',
    NODE_OPTIONS: `--require ${interceptorFile}`,
    DEEPSEEK_BASE_URL: `http://127.0.0.1:${MOCK_PORT}`,
    DEEPSEEK_API_KEY: 'mock-test-key',
    DEEPSEEK_MODEL: 'mock-model',
  };
  const serverLog = path.join(tempRoot, 'server.log');
  const logStream = fs.openSync(serverLog, 'w');
  cleanup.worker = spawn(process.execPath, [path.join(root, 'dist', 'server', 'main.js')], {
    cwd: tempCwd,
    env: cleanEnv,
    stdio: ['ignore', logStream, logStream],
  });

  const base = `http://127.0.0.1:${PORT}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let ready = false;
  for (let i = 0; i < 80; i += 1) {
    if (cleanup.worker.exitCode !== null) break;
    try {
      const res = await fetch(base + '/api/health');
      if (res.status === 200) { ready = true; break; }
    } catch {}
    await sleep(300);
  }
  if (!ready) {
    const log = fs.readFileSync(serverLog, 'utf8').slice(-1000);
    throw new Error('隔离服务未就绪：' + log);
  }

  async function call(method, p, body) {
    const res = await fetch(base + p, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
  }

  const results = [];
  const log = (label, ok, detail) => {
    results.push({ label, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ' -> ' + detail : ''}`);
  };

  // 启动
  const health = await call('GET', '/api/health');
  log('启动 /api/health', health.status === 200, 'HTTP ' + health.status);

  // 档案浏览（空库列表）
  const list0 = await call('GET', '/api/accounts');
  log('档案浏览 GET /api/accounts', list0.status === 200 && Array.isArray(list0.data?.items), 'HTTP ' + list0.status + ' items=' + (list0.data?.items?.length));
  const clients = await call('GET', '/api/clients');
  log('客户档案浏览 GET /api/clients', clients.status === 200, 'HTTP ' + clients.status);
  // 第二阶段已取消独立立项方案：旧入口必须下线（404），且不得影响档案浏览
  const plans = await call('GET', '/api/plans');
  log('旧立项方案入口已下线 GET /api/plans', plans.status === 404, 'HTTP ' + plans.status);

  // 保存：创建 + 更新（仅写入隔离库）
  const created = await call('POST', '/api/accounts', {
    accountName: '飞书隔离测试账号',
    monetizationType: 'private_domain',
    platform: 'douyin',
    currentFollowers: 0,
    accountPositioning: '隔离测试定位',
    targetAudience: '隔离测试人群',
  });
  assert.ok(created.status === 201 && created.data?.id, '隔离账号创建失败: ' + created.status + ' ' + JSON.stringify(created.data));
  const accountId = created.data.id;
  log('保存 POST /api/accounts', true, 'HTTP 201 id=' + accountId + '（写入隔离库）');

  const detail1 = await call('GET', '/api/accounts/' + accountId);
  log('档案详情 GET /api/accounts/:id', detail1.status === 200 && detail1.data?.accountName === '飞书隔离测试账号', 'HTTP ' + detail1.status);

  const patched = await call('PATCH', '/api/accounts/' + accountId, { accountPositioning: '隔离测试定位-已保存' });
  log('保存 PATCH /api/accounts/:id', patched.status === 200 && patched.data?.accountPositioning === '隔离测试定位-已保存', 'HTTP ' + patched.status);

  // 知识库生成（走本地 Mock AI，不连真实 AI/飞书）
  const kb = await call('POST', `/api/accounts/${accountId}/generate-kb`);
  const kbOk = kb.status === 201 && kb.data?.summary?.overview === 'MOCK_OVERVIEW_隔离测试' && kb.data?.summary?.positioning === 'MOCK_BUSINESS_隔离测试';
  log('知识库生成 POST /api/accounts/:id/generate-kb', kbOk, 'HTTP ' + kb.status + ' overview=' + JSON.stringify(kb.data?.summary?.overview));
  if (!kbOk) console.log('  kb response:', JSON.stringify(kb.data).slice(0, 500));

  const detail2 = await call('GET', '/api/accounts/' + accountId);
  log('知识库保存后回读', detail2.status === 200 && detail2.data?.kbSummary?.overview === 'MOCK_OVERVIEW_隔离测试', 'HTTP ' + detail2.status);

  // 4) 出站请求审计
  const entries = fs.existsSync(probeLog)
    ? fs.readFileSync(probeLog, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { kind: 'bad', host: l }; } })
    : [];
  const feishuEntries = entries.filter((e) => /feishu|lark/i.test(e.host || '') || /feishu|larksuite/i.test(e.url || ''));
  const externalEntries = entries.filter((e) => !['127.0.0.1', 'localhost', '::1', '[::1]', ''].includes(String(e.host || '').replace(/^\[|\]$/g, '')));
  log('无飞书/飞书域名请求', feishuEntries.length === 0, '拦截器记录出站请求 ' + entries.length + ' 条，飞书域名 ' + feishuEntries.length + ' 条');
  log('无非回环外部请求', externalEntries.length === 0, '外部主机 ' + externalEntries.length + ' 条' + (externalEntries.length ? '：' + externalEntries.map((e) => e.host).join(',') : ''));
  log('Mock AI 仅本地回环调用', mockHits.length >= 1 && mockHits.every((h) => h.url.includes('/chat/completions')), 'mock 调用 ' + mockHits.length + ' 次');
  const hosts = [...new Set(entries.map((e) => `${e.kind}:${e.host}`))].sort();
  console.log('[isolation] 出站请求主机汇总：' + (hosts.join(', ') || '（无）'));

  assert.equal(feishuEntries.length, 0, '检测到飞书域名请求');
  assert.equal(externalEntries.length, 0, '检测到非回环外部请求');
  assert.ok(results.every((r) => r.ok), '存在失败步骤');

  console.log('PASS: 飞书隔离验证通过：隔离环境启动、档案浏览、保存、知识库生成全程无飞书请求；生产库/生产配置/真实 AI 均未触碰。');
}

main()
  .catch((error) => {
    console.error('FAIL: ' + (error && error.stack ? error.stack : error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await cleanupAll();
  });
