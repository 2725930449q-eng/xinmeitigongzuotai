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

    // ---------- 1. 初始状态与校验 ----------
    const service = new AiSettingsService();
    assert.equal(service.status().active.hasApiKey, false);
    assert.equal(service.status().providers.length, 1);
    assert.throws(() => service.save({}), /配置格式/);
    for (const baseUrl of [
      'http://evil.example',
      'https://user:key@evil.example',
      'https://evil.example?key=abc',
      'https://api.deepseek.com/chat/completions',
    ]) {
      assert.throws(() =>
        service.save({ providers: [{ label: 'bad', baseUrl, model: 'x' }] }),
      );
    }

    // ---------- 2. 保存密钥、持久化、密钥不外泄 ----------
    const secret = 'test-only-not-a-real-key';
    service.save({ apiKey: secret });
    assert.equal(service.status().active.hasApiKey, true);
    assert(!JSON.stringify(service.status()).includes(secret));

    service.save({ model: 'another-model', apiKey: '' });
    assert.equal(service.current().apiKey, secret);
    assert.equal(service.current().model, 'another-model');
    assert.equal(new AiSettingsService().current().model, 'another-model');
    assert.throws(
      () => service.save({ baseUrl: 'https://other.example' }),
      /重新填写/,
    );

    // ---------- 3. 连接测试（mock fetch） ----------
    let observed;
    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ choices: [{ message: { content: '连接成功' } }] }), {
        status: 200,
      });
    };
    assert.equal((await service.test({})).ok, true);
    assert.equal(observed.options.headers.Authorization, `Bearer ${secret}`);
    assert.equal(observed.options.redirect, 'error');

    const ai = new LocalCapabilityService(service);
    const output = await ai.load('new_media_operation_assistant_1').call('textGenerate', {
      user_prompt: '测试',
    });
    assert.equal(output.content, '连接成功');
    assert.equal(JSON.parse(observed.options.body).model, 'another-model');

    for (const status of [401, 402, 403, 404, 429, 500]) {
      global.fetch = async () => new Response(secret, { status });
      const result = await service.test({});
      assert.equal(result.ok, false);
      assert(!JSON.stringify(result).includes(secret));
    }
    global.fetch = async () => {
      const e = new Error(secret);
      e.name = 'TimeoutError';
      throw e;
    };
    assert.match((await service.test({})).message, /超时/);

    // ---------- 4. 多服务商：新增 / 切换 / 独立密钥 ----------
    const geminiKey = 'test-only-gemini-key';
    const base = service.status().providers.map((p) => ({
      id: p.id,
      label: p.label,
      baseUrl: p.baseUrl,
      model: p.model,
    }));
    service.save({
      providers: [
        ...base,
        {
          id: 'gemini',
          label: 'Gemini 中转',
          baseUrl: 'https://relay.example.com/v1',
          model: 'gemini-2.5-flash',
          apiKey: geminiKey,
        },
      ],
    });
    assert.equal(service.status().providers.length, 2);
    assert(!JSON.stringify(service.status()).includes(geminiKey));

    service.save({ activeId: 'gemini' });
    assert.equal(service.status().activeId, 'gemini');
    assert.equal(service.current().model, 'gemini-2.5-flash');
    assert.equal(service.current().baseUrl, 'https://relay.example.com/v1');
    assert.equal(service.current().apiKey, geminiKey);

    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
        status: 200,
      });
    };
    await ai.load('new_media_operation_assistant_1').call('textGenerate', { user_prompt: 'x' });
    assert.equal(observed.url, 'https://relay.example.com/v1/chat/completions');
    assert.equal(JSON.parse(observed.options.body).model, 'gemini-2.5-flash');

    // 切回原服务商后密钥仍是自己的
    service.save({ activeId: 'deepseek' });
    assert.equal(service.current().apiKey, secret);
    assert.equal(service.current().model, 'another-model');

    // 没有密钥的服务商不能被设为当前
    service.save({
      providers: [
        ...service.status().providers.map((p) => ({
          id: p.id,
          label: p.label,
          baseUrl: p.baseUrl,
          model: p.model,
        })),
        { id: 'nokey', label: '无密钥', baseUrl: 'https://nokey.example.com', model: 'x' },
      ],
    });
    assert.throws(() => service.save({ activeId: 'nokey' }), /API Key/);

    // ---------- 5. 工具通道与对话模型分离 ----------
    const beforeTools = service.tools();
    service.save({ tools: { baseUrl: beforeTools.baseUrl } });
    assert.equal(service.tools().apiKey, beforeTools.apiKey);
    assert.throws(
      () => service.save({ tools: { baseUrl: 'https://other-tools.example.com' } }),
      /重新填写/,
    );
    service.save({
      tools: { baseUrl: 'https://tools.example.com', apiKey: 'tools-key-not-real' },
    });
    assert.equal(service.tools().baseUrl, 'https://tools.example.com');
    assert.equal(service.tools().apiKey, 'tools-key-not-real');
    // 对话切回后工具通道不受影响
    service.save({ activeId: 'deepseek' });
    assert.equal(service.tools().baseUrl, 'https://tools.example.com');

    // ---------- 6. 网关来源保护 ----------
    const ctrl = new AiSettingsController(service);
    const req = {
      socket: { remoteAddress: '127.0.0.1' },
      headers: {
        host: '127.0.0.1:3000',
        origin: 'http://127.0.0.1:8080',
        'x-local-workbench': '1',
      },
      is: () => true,
    };
    const res = { setHeader() {} };
    assert.equal(ctrl.get(req, res).active.hasApiKey, true);
    assert.throws(
      () => ctrl.get({ ...req, headers: { ...req.headers, origin: 'https://evil.example' } }, res),
      /本机工作台/,
    );
    assert.throws(
      () => ctrl.save({ ...req, headers: { ...req.headers, 'x-local-workbench': undefined } }, res, {}),
      /本机工作台/,
    );
    assert.throws(
      () => ctrl.get({ ...req, socket: { remoteAddress: '192.168.0.2' } }, res),
      /本机工作台/,
    );

    console.log(
      'PASS: 多服务商切换、独立密钥、工具通道分离、校验、密钥不外泄、持久化、来源保护、provider 错误、超时、业务配置联动。未向真实服务商发请求。',
    );
  } finally {
    global.fetch = originalFetch;
    process.chdir(root);
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
    assert(
      path.dirname(dir) === path.join(root, 'data') &&
        path.basename(dir).startsWith('ai-settings-test-'),
    );
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
