const assert = require('node:assert/strict');
const { LocalCapabilityService } = require('../dist/server/ai/local-capability.service');
const { validateStructuredOutput } = require('../dist/server/ai/local-ai-contracts');
const topic = { title: '如何选择产品', contentDirection: '选购知识', coreHook: '常见误区', recommendedFormat: 'image_carousel' };
const cases = [
  { id: 'new_media_plan_to_json_1', input: { operation_plan_text: '测试方案：每周3条' }, fields: ['goalBreakdown', 'audiencePlatform', 'contentSystem', 'executionReview'], output: { summary: '测试方案', goalBreakdown: { goal: '测试', period: '一周', kpi: '待补充' }, audiencePlatform: { wechatStrategy: '', douyinStrategy: '', targetAudience: '', platformAdaptation: '' }, contentSystem: { topicDirections: '选购知识', contentFormats: '口播', contentMix: '', publishRhythm: '每周3条', contentStrategy: '' }, executionReview: { accountPositioning: '', clientBusiness: '', trustEndorsement: '', competitionTrend: '', conversionPath: '', appearanceBoundary: '' } } },
  { id: 'client_profile_to_structured_knowledge_1', input: { client_profile_text: '测试客户：提供产品服务' }, fields: ['overview', 'targets', 'todoList'], output: { overview: '测试客户', business: '产品服务', targets: '', keyInfo: '', todoList: [{ item: '补充预算', priority: '高' }] } },
  { id: 'new_media_topic_generator_1', input: { account_profile: '测试账号', operation_plan: '产品知识', topic_count: '1' }, fields: ['topics', 'contentDirection', 'recommendedFormat'], output: { topics: [topic] } },
  { id: 'content_review_analysis_1', input: { publish_data: '总播放量1000；仅一条内容' }, fields: ['summary', 'insights', 'suggestions'], output: { summary: '数据不足，暂不能判断规律', insights: ['仅一条内容'], suggestions: ['收集更多真实数据后比较'] } },
];
(async () => {
  const realFetch = global.fetch;
  let calls = 0;
  const ai = new LocalCapabilityService({ current: () => ({ apiKey: 'mock-key-not-real', baseUrl: 'https://fixture.invalid', model: 'fixture-model' }) });
  try {
    for (const test of cases) {
      global.fetch = async (url, options) => {
        calls++;
        assert.equal(url, 'https://fixture.invalid/chat/completions');
        const request = JSON.parse(options.body);
        assert.deepEqual(request.response_format, { type: 'json_object' });
        for (const field of test.fields) assert(request.messages[0].content.includes(field));
        for (const value of Object.values(test.input)) assert(request.messages[1].content.includes(value));
        return new Response(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(test.output) + '\n```' } }] }));
      };
      const output = await ai.load(test.id).call('textToJson', test.input);
      assert.deepEqual(output, test.output);
      for (const invalid of [null, [], 'not-object', {}, { data: test.output }]) {
        assert.throws(() => validateStructuredOutput(test.id, invalid, test.input), /返回格式/);
      }
    }
    const change = value => JSON.parse(JSON.stringify(value));
    let bad = change(cases[0].output); bad.executionReview.accountPositioning = 3;
    assert.throws(() => validateStructuredOutput(cases[0].id, bad, cases[0].input), /executionReview\.accountPositioning/);
    bad = change(cases[0].output); delete bad.contentSystem.contentStrategy;
    assert.throws(() => validateStructuredOutput(cases[0].id, bad, cases[0].input), /contentSystem\.contentStrategy/);
    bad = change(cases[0].output); bad.goalBreakdown = null;
    assert.throws(() => validateStructuredOutput(cases[0].id, bad, cases[0].input), /goalBreakdown/);
    bad = change(cases[1].output); bad.todoList[0].priority = 'critical';
    assert.throws(() => validateStructuredOutput(cases[1].id, bad, cases[1].input), /priority/);
    assert.throws(() => validateStructuredOutput(cases[2].id, { topics: [] }, cases[2].input), /数量/);
    assert.throws(() => validateStructuredOutput(cases[2].id, { topics: [{ ...topic, recommendedFormat: 'unsupported' }] }, cases[2].input), /内容形式/);
    assert.throws(() => validateStructuredOutput(cases[3].id, { summary: '', insights: [{}], suggestions: [] }, cases[3].input), /insights/);
    global.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'sensitive-invalid-json' } }] }));
    await assert.rejects(ai.load(cases[0].id).call('textToJson', cases[0].input), error => !error.message.includes('sensitive-invalid-json') && error.message.includes('不是合法 JSON'));
    let requested = false;
    global.fetch = async () => { requested = true; throw new Error('must not request'); };
    assert.equal(
      await ai.load('new_media_web_search_assistant_1').call('searchSummary', {}),
      '未执行联网搜索：搜索词为空。',
    );
    assert.equal(requested, false);
    console.log(`PASS: ${calls} mocked structured calls; 4 task-specific prompts; nested schema/types/count/enum rejection; invalid response redaction; disabled search. No network or database writes.`);
  } finally { global.fetch = realFetch; }
})().catch(error => { console.error(error); process.exitCode = 1; });
