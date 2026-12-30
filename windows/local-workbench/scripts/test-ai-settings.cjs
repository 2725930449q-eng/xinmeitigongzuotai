const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AiSettingsService } = require('../dist/server/ai/ai-settings.service');
const { AiSettingsController } = require('../dist/server/ai/ai-settings.controller');
const { LocalCapabilityService } = require('../dist/server/ai/local-capability.service');
const runtime = require('../dist/server/ai/provider-runtime');
const protocol = require('../dist/server/ai/protocol');

(async () => {
    const root = path.resolve(__dirname, '..');
    process.chdir(root);
    fs.mkdirSync(path.join(root, 'data'), { recursive: true });
    const dir = fs.mkdtempSync(path.join(root, 'data', 'ai-settings-test-'));
  const savedEnv = { ...process.env };
  const originalFetch = global.fetch;
  try {
    process.chdir(dir);
    process.env.DEEPSEEK_API_KEY = '';
    process.env.DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
    delete process.env.DEEPSEEK_MODEL;
    const defaults = new AiSettingsService().current();
    assert.equal(defaults.model, 'deepseek-flash');
    const page = fs.readFileSync(path.join(root, 'client/src/pages/settings/ai/index.tsx'), 'utf8');
    assert.match(page, /deepseek:\s*\{[^}]*model: 'deepseek-flash'/);
    for (const baseUrl of ['https://relay.example/v1', 'https://api.deepseek.com.example', 'https://api.deepseek.com:8443', 'http://api.deepseek.com']) {
      assert.equal(runtime.effectiveModel(baseUrl, 'deepseek-chat'), 'deepseek-chat');
      assert.equal(runtime.buildChatRequest({ ...defaults, baseUrl }, [], { stream: true }).body.thinking, undefined);
    }
    for (const relaxed of [false, true]) {
      const explicit = { thinking: { type: 'enabled' } };
      const options = { stream: true, relaxed };
      assert.deepEqual(runtime.buildChatRequest(defaults, [], options).body.thinking, { type: 'disabled' });
      assert.deepEqual(runtime.buildChatRequest(defaults, [], { ...options, thinkingParams: explicit }).body.thinking, explicit.thinking);
    }
    process.env.DEEPSEEK_MODEL = 'deepseek-chat';
    assert.equal(new AiSettingsService().current().model, 'deepseek-flash');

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

    // ---------- 3. 三协议推断、能力识别与纯请求构造 ----------
    assert.equal(protocol.inferProtocol('https://api.openai.com/v1', 'gpt-5').suggested, 'responses');
    assert.equal(protocol.inferProtocol('https://generativelanguage.googleapis.com', 'gemini-2.5-flash').suggested, 'gemini');
    assert.equal(protocol.inferProtocol('https://relay.example.com/v1', 'gemini-2.5-flash').suggested, 'chat');
    assert.equal(protocol.detectCapabilities({ protocol: 'responses', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5' }).webSearchNative, true);
    assert.equal(protocol.detectCapabilities({ protocol: 'responses', baseUrl: 'https://relay.example.com/v1', model: 'gpt-5' }).webSearchNative, false);
    assert.equal(protocol.detectCapabilities({ protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash' }).webSearchNative, true);
    const target = { baseUrl: 'https://relay.example.com/v1', model: 'fixture', apiKey: 'test-key', protocol: 'chat' };
    const msgs = [{ role: 'system', content: 'system' }, { role: 'user', content: 'hello' }];
    assert.equal(runtime.buildChatRequest(target, msgs, { stream: true }).url, 'https://relay.example.com/v1/chat/completions');
    const responseReq = runtime.buildResponsesRequest({ ...target, protocol: 'responses' }, msgs, { stream: false });
    assert.equal(responseReq.url, 'https://relay.example.com/v1/responses');
    assert.equal(responseReq.body.instructions, 'system');
    const geminiReq = runtime.buildGeminiRequest({ ...target, baseUrl: 'https://generativelanguage.googleapis.com', protocol: 'gemini' }, msgs, { stream: false });
    assert.match(geminiReq.url, /models\/fixture:generateContent$/);
    assert.equal((geminiReq.body.contents)[0].parts[0].text, 'hello');
    assert.equal(service.protocolOf({ id: 'old', label: 'old', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5', apiKey: 'x' }), 'responses');
    const previousProtocolConfig = JSON.parse(fs.readFileSync(service.file, 'utf8'));
    const ds = { id: 'ds', label: 'DS', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-reasoner', apiKey: secret };
    fs.writeFileSync(service.file, JSON.stringify({ version: 1, ...ds }));
    assert.equal(new AiSettingsService().current().model, 'deepseek-flash');
    const providers = [ds, { ...ds, id: 'relay', baseUrl: 'https://relay.example/v1' },
      { ...ds, id: 'custom', model: 'deepseek-chat-custom' }];
    const saved = JSON.stringify({ version: 2, activeId: 'ds', providers, probes: { ds: { note: 'old' } } });
    fs.writeFileSync(service.file, saved);
    const upgraded = new AiSettingsService();
    assert.deepEqual(upgraded.status().providers.map(p => p.model), ['deepseek-flash', 'deepseek-reasoner', 'deepseek-chat-custom']);
    assert.equal(upgraded.status().active.probe, null);
    assert.equal(fs.readFileSync(service.file, 'utf8'), saved);
    assert.equal(upgraded.resolveTestTarget({ model: 'deepseek-chat' }).model, 'deepseek-flash');
    assert.equal(upgraded.buildProbeRequest({ ...providers[2], protocol: 'chat' }).body.thinking, undefined);
    fs.writeFileSync(service.file, JSON.stringify({ version: 1, baseUrl: 'https://api.openai.com/v1', model: 'gpt-5', apiKey: 'legacy-key' }));
    const migratedLegacy = new AiSettingsService();
    assert.equal(migratedLegacy.current().model, 'gpt-5');
    assert.equal(migratedLegacy.current().apiKey, 'legacy-key');
    assert.equal(migratedLegacy.current().protocol, 'responses');
    fs.writeFileSync(service.file, JSON.stringify({ ...previousProtocolConfig, providers: [{ id: 'old', label: '旧 Gemini', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-flash', apiKey: 'old-key' }] }));
    const migratedProvider = new AiSettingsService();
    assert.equal(migratedProvider.current().protocol, 'gemini');

    // ---------- 4. 连接测试（mock fetch） ----------
    let observed;
    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ choices: [{ message: { content: '连接成功' } }] }), {
        status: 200,
      });
    };
    fs.writeFileSync(service.file, saved);
    const summary = await upgraded.test({ providerId: 'ds', model: 'deepseek-chat', unified: true, confirmed: true });
    assert.deepEqual(summary.sections.map(s => s.ok), [true, null, null]);
    const probeBody = JSON.parse(observed.options.body);
    assert.equal(probeBody.model, 'deepseek-flash');
    assert.deepEqual(probeBody.thinking, { type: 'disabled' });
    assert.equal(JSON.parse(fs.readFileSync(service.file, 'utf8')).providers[0].model, 'deepseek-reasoner');
    await new LocalCapabilityService(upgraded).load('new_media_operation_assistant_1').call('textGenerate', { user_prompt: '测试' });
    const chatBody = JSON.parse(observed.options.body);
    assert.equal(chatBody.model, probeBody.model);
    assert.deepEqual(chatBody.thinking, probeBody.thinking);
    upgraded.save({ providers: providers.map(p => ({ ...p, apiKey: '' })) });
    const persisted = JSON.parse(fs.readFileSync(service.file, 'utf8'));
    assert.equal(persisted.activeId, 'ds');
    assert.equal(persisted.providers[0].apiKey, secret);
    assert.deepEqual(persisted.providers.map(p => p.model), ['deepseek-flash', 'deepseek-reasoner', 'deepseek-chat-custom']);
    upgraded.save({ model: 'deepseek-chat' });
    assert.equal(upgraded.current().model, 'deepseek-flash');
    assert.equal((await service.test({})).ok, true);
    assert.equal(JSON.parse(observed.options.body).thinking, undefined);
    assert.equal(observed.options.headers.Authorization, `Bearer ${secret}`);
    assert.equal(observed.options.redirect, 'error');

    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ output_text: 'Responses 连接成功' }), { status: 200 });
    };
    const responsesTest = await service.test({ protocol: 'responses', baseUrl: 'https://relay.example.com/v1', model: 'fixture-gpt', apiKey: 'test-responses-key' });
    assert.equal(responsesTest.ok, true);
    assert.equal(observed.url, 'https://relay.example.com/v1/responses');
    assert.equal(JSON.parse(observed.options.body).store, false);

    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini 连接成功' }] } }] }), { status: 200 });
    };
    const geminiTest = await service.test({ protocol: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash', apiKey: 'test-gemini-key' });
    assert.equal(geminiTest.ok, true);
    assert.equal(observed.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    assert.equal(observed.options.headers['x-goog-api-key'], 'test-gemini-key');

    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ choices: [{ message: { content: '连接成功' } }] }), { status: 200 });
    };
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

    // ---------- 专项检测契约：线路绑定、字段与引用证据 ----------
    assert.equal(protocol.resolveThinkingParams('fast', { protocol: 'gemini', baseUrl: 'https://relay.example.com/v1', model: 'gemini-4-hydrogen', checkedModes: ['fast'] }).params.thinkingConfig.thinkingLevel, 'LOW');
    assert.equal(protocol.resolveThinkingParams('standard', { protocol: 'gemini', baseUrl: 'https://relay.example.com/v1', model: 'gemini-4-hydrogen', checkedModes: ['standard'] }).params.thinkingConfig.thinkingLevel, 'MEDIUM');
    assert.equal(protocol.resolveThinkingParams('deep', { protocol: 'gemini', baseUrl: 'https://relay.example.com/v1', model: 'gemini-4-hydrogen', checkedModes: ['deep'] }).params.thinkingConfig.thinkingLevel, 'HIGH');
    const searchRequest = runtime.buildChatRequest({ ...target, model: 'gpt-4o-search-preview' }, msgs, { stream: false, nativeWebSearch: true });
    assert.deepEqual(searchRequest.body.web_search_options, {});
    assert.equal(runtime.parseStreamData('chat', JSON.stringify({ choices: [{ delta: { annotations: [{ type: 'url_citation', url_citation: { url: 'https://example.org/source', title: 'Source' } }] } }] }), { geminiCallIndex: 0 })[0].citations[0].url, 'https://example.org/source');

    const serviceScriptDir = path.join(dir, 'scripts');
    fs.mkdirSync(serviceScriptDir, { recursive: true });
    fs.copyFileSync(path.join(root, 'scripts', 'probe-speech.wav'), path.join(serviceScriptDir, 'probe-speech.wav'));
    service.save({ providers: service.status().providers.map(p => p.id === 'gemini' ? { id: p.id, label: p.label, baseUrl: p.baseUrl, model: 'gemini-4-hydrogen', protocol: 'gemini' } : { id: p.id, label: p.label, baseUrl: p.baseUrl, model: p.model, protocol: p.protocol }) });
    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '能力检测通过' }] }, groundingMetadata: { groundingChunks: [{ web: { uri: 'https://example.org/public', title: 'Public source' } }] } }] }), { status: 200 });
    };
    const searchCheck = await service.checkCapability({ providerId: 'gemini', kind: 'search', confirmed: true });
    assert.equal(searchCheck.ok, true);
    assert.match(observed.url, /models\/gemini-4-hydrogen:generateContent$/);
    assert.deepEqual(JSON.parse(observed.options.body).tools, [{ google_search: {} }]);
    assert.equal(service.status().providers.find(p => p.id === 'gemini').capabilityChecks.search.ok, true);
    assert.equal(new AiSettingsService().status().providers.find(p => p.id === 'gemini').capabilityChecks.search.ok, true);

    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '能力检测通过' }] } }] }), { status: 200 });
    };
    const thinkingCheck = await service.checkCapability({ providerId: 'gemini', kind: 'thinking', mode: 'deep', confirmed: true });
    assert.equal(thinkingCheck.ok, true);
    assert.equal(JSON.parse(observed.options.body).generationConfig.thinkingConfig.thinkingLevel, 'HIGH');
    assert.equal(service.current().checkedModes.includes('deep'), true);
    assert.equal(service.current().checkedModes.includes('fast'), false);
    assert.equal(service.status().providers.find(p => p.id === 'gemini').thinking.find(t => t.mode === 'deep').enabled, true);
    assert.equal(service.status().providers.find(p => p.id === 'gemini').thinking.find(t => t.mode === 'fast').enabled, false);

    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Seven, five, two.' }] } }] }), { status: 200 });
    };
    const destination = service.status().providers.find(p=>p.id==='gemini').audioDestination;
    const probe = {providerId: 'gemini', kind: 'audio', confirmed:true, destination};
    const previousWire=observed;
    await assert.rejects(()=>service.checkCapability({...probe,confirmed:false}),/确认/);
    await assert.rejects(()=>service.checkCapability({...probe,destination:'different'}),/线路/);
    assert.equal(previousWire,observed);
    const audioCheck = await service.checkCapability(probe);
    assert.equal(audioCheck.ok, true);
    assert.match(observed.url, /^https:\/\/relay\.example\.com\/v1\/models\/gemini-4-hydrogen:generateContent$/);
    assert.equal(observed.options.headers['x-goog-api-key'], geminiKey);
    assert.equal(service.status().providers.find(p => p.id === 'gemini').capabilities.asrNative, true);

    global.fetch = async (url, options) => {
      observed = { url, options };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '文字但无结构化来源' }] } }] }), { status: 200 });
    };
    const failedSearchCheck = await service.checkCapability({ providerId: 'gemini', kind: 'search', confirmed: true });
    assert.equal(failedSearchCheck.ok, false);
    assert.equal(service.status().providers.find(p => p.id === 'gemini').capabilities.webSearchNative, false);
    await assert.rejects(() => service.checkCapability({ providerId: 'gemini', kind: 'search' }), /明确确认/);

    // 同一入口：正文来源、协议参数、部分失败及草稿隔离。
    const unified = { providerId: 'gemini', unified: true, confirmed: true };
    const calls = [];
    const inline = '[span_0](start_span)A year of sunsets, Aaron Wilhelm[span_0](end_span) [出处](https://example.org/apod)';
    assert.equal(runtime.searchEvidence(inline).summary.includes('span_'), false);
    assert.equal(runtime.searchEvidence(inline).refs[0].url, 'https://example.org/apod');
    assert.equal(runtime.searchEvidence('https://127.0.0.1/test https://user:pass@invalid.org').refs.length, 0);
    global.fetch = async (url, options) => {
      const b = JSON.parse(options.body); calls.push(b);
      assert.equal(options.redirect, 'error');
      assert.equal(new URL(url).hostname, 'relay.example.com');
      const text = b.tools || b.web_search_options ? inline : '能力检测通过';
      const payload = b.contents ? { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] } : b.input ? { output_text: text } : { choices: [{ message: { content: text } }] };
      return Response.json(payload);
    };
    await assert.rejects(() => service.test({ ...unified, confirmed: false }), /确认/);
    assert.equal(calls.length, 0);
    const all = await service.test(unified);
    assert.deepEqual(all.sections.map(s => s.ok), [true,true,true]);
    assert.equal(all.message, '正常');
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[1].tools, [{ google_search: {} }]);
    assert.equal(calls[2].generationConfig.thinkingConfig.thinkingLevel, 'MEDIUM');
    assert.equal(new AiSettingsService().current().checkedSearch, true);
    assert.deepEqual(service.current().checkedModes, ['standard','deep']);
    assert.equal(service.current().checkedAudio, true);
    assert.equal(ai.usesRelaySearch(), true);
    for (const proto of ['chat', 'responses']) {
      calls.length = 0;
      const test = await service.test({ ...unified, protocol: proto, model: 'gpt-5' });
      assert.deepEqual(test.sections.map(s => s.ok), [true,true,true]);
      assert.equal(calls.length, 3);
      if (proto === 'chat') { assert.deepEqual(calls[1].web_search_options, {}); assert.equal(calls[2].reasoning_effort, 'medium'); }
      else { assert.equal(calls[1].tools[0].type, 'web_search'); assert.equal(calls[2].reasoning.effort, 'medium'); }
      assert.equal(service.current().model, 'gemini-4-hydrogen');
    }
    let count = 0;
    global.fetch = async () => ++count === 2 ? new Response('private-error', { status: 403 }) : Response.json({ candidates: [{ content: { parts: [{ text: '能力检测通过' }] } }] });
    const partial = await service.test(unified);
    assert.deepEqual(partial.sections.map(s => s.ok), [true,false,true]);
    assert(!JSON.stringify(partial).includes('private-error'));
    assert.equal(service.activeCapabilities().webSearchNative, false);
    count = 0;
    global.fetch = async () => { count++; return new Response('', {status:401}); };
    assert.deepEqual((await service.test(unified)).sections.map(s => s.ok), [false,null,null]);
    assert.equal(count, 1);
    console.log('PASS unified: Gemini / GPT Chat / GPT Responses, saved and draft, partial failure, billing guard');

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
