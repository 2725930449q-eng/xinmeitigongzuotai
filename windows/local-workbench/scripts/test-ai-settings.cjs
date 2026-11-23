const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AiSettingsService } = require('../dist/server/ai/ai-settings.service');
const { AiSettingsController } = require('../dist/server/ai/ai-settings.controller');
const { LocalCapabilityService } = require('../dist/server/ai/local-capability.service');

(async () => {
  const root = process.cwd();
  const dir = fs.mkdtempSync(path.join(root, 'data', 'ai-settings-test-'));
  const savedEnv = { ...process.env };
  const originalFetch = global.fetch;
  try {
    process.chdir(dir);
    process.env.DEEPSEEK_API_KEY = '';
    process.env.DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
    process.env.DEEPSEEK_MODEL = 'deepseek-chat';
    const service = new AiSettingsService();
    assert.equal(service.status().hasApiKey, false);
    assert.throws(() => service.save({}), /API Key/);
    for (const baseUrl of ['http://evil.example', 'https://user:key@evil.example', 'https://evil.example?key=abc', 'https://api.deepseek.com/chat/completions']) {
      assert.throws(() => service.resolve({ baseUrl }));
    }
    const secret = 'test-only-not-a-real-key';
    service.save({ apiKey: secret });
    assert.equal(service.status().hasApiKey, true);
    assert(!JSON.stringify(service.status()).includes(secret));
    service.save({ model: 'another-model', apiKey: '' });
    assert.equal(service.current().apiKey, secret);
    assert.equal(new AiSettingsService().current().model, 'another-model');
    assert.throws(() => service.resolve({ baseUrl: 'https://other.example' }), /重新填写/);
    let observed;
    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ choices: [{ message: { content: '连接成功' } }] }), { status: 200 });
    };
    assert.equal((await service.test({})).ok, true);
    assert.equal(observed.options.headers.Authorization, `Bearer ${secret}`);
    assert.equal(observed.options.redirect, 'error');
    const ai = new LocalCapabilityService(service);
    const output = await ai.load('new_media_operation_assistant_1').call('textGenerate', { user_prompt: '测试' });
    assert.equal(output.content, '连接成功');
    assert.equal(JSON.parse(observed.options.body).model, 'another-model');
    for (const status of [401, 402, 403, 404, 429, 500]) {
      global.fetch = async () => new Response(secret, { status });
      const result = await service.test({});
      assert.equal(result.ok, false);
      assert(!JSON.stringify(result).includes(secret));
    }
    global.fetch = async () => { const e = new Error(secret); e.name = 'TimeoutError'; throw e; };
    assert.match((await service.test({})).message, /超时/);
    const ctrl = new AiSettingsController(service);
    const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:8080', 'x-local-workbench': '1' }, is: () => true };
    const res = { setHeader() {} };
    assert.equal(ctrl.get(req, res).hasApiKey, true);
    assert.throws(() => ctrl.get({ ...req, headers: { ...req.headers, origin: 'https://evil.example' } }, res), /本机工作台/);
    assert.throws(() => ctrl.save({ ...req, headers: { ...req.headers, 'x-local-workbench': undefined } }, res, {}), /本机工作台/);
    assert.throws(() => ctrl.get({ ...req, socket: { remoteAddress: '192.168.0.2' } }, res), /本机工作台/);
    console.log('PASS: validation, secret non-disclosure, persistence, blank-key preservation, origin protection, provider errors, timeout, business config integration. No real provider request sent.');
  } finally {
    global.fetch = originalFetch;
    process.chdir(root);
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    // Only remove the exact mkdtemp-owned directory, never the user's data directory.
    assert(path.dirname(dir) === path.join(root, 'data') && path.basename(dir).startsWith('ai-settings-test-'));
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
