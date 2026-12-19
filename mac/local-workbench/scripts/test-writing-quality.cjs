#!/usr/bin/env node
'use strict';

/**
 * 脚本写作质量单测（纯本地，不发起真实 AI 请求、不连数据库、不写业务数据）。
 * 覆盖：
 *  - extractScriptBody 只取【正文】段
 *  - big_text_poster / image_carousel 跳过句长方差（置 0，按其余权重归一化）
 *  - 「而是」不再单独误报；「不是…而是…」句式正确命中
 *  - 破折号/提示语冒号扣分；广告法绝对化词提醒 & 账号合规禁忌拆词匹配
 *  - 五维评分结构与修补择优保留逻辑（shouldAdoptRepairResult）
 *  - 选题批量质检（黑话 / 同批前 4 字撞开头）
 *  - buildWritingRules 行数 ≤22、完整词表、按内容形式分流
 *  - buildScriptSummary ≤120 字且优先【标题】+【正文】
 */

const assert = require('node:assert/strict');
const {
  BANNED_PHRASES,
  buildWritingRules,
  checkBanned,
  isVisualShortCopyType,
  scanCompliance,
} = require('../dist/server/modules/scripts/writing-rules');
const {
  analyzeScriptQuality,
  analyzeTopicBatchQuality,
  buildScriptSummary,
  extractScriptBody,
  shouldAdoptRepairResult,
} = require('../dist/server/modules/scripts/quality-checker');

function makeScript(body, extra = '') {
  return `【标题】为什么同样的货别人便宜三块\n【正文】\n${body}\n【标签】#物流 #外贸 ${extra}\n【剪映指令】\n素材处理：删掉口头禅\n字幕：字号加大`;
}

// 1) extractScriptBody 只取【正文】段
{
  const content = makeScript('第一句先说实话。\n说完就挂电话。');
  const body = extractScriptBody(content);
  assert.ok(body.includes('第一句先说实话'));
  assert.ok(!body.includes('【标题】'), 'body 不应包含【标题】');
  assert.ok(!body.includes('#物流'), 'body 不应包含【标签】');
  assert.ok(!body.includes('素材处理'), 'body 不应包含【剪映指令】');
  assert.equal(extractScriptBody('没有任何标记的一段口播。'), '没有任何标记的一段口播。');
}

// 2) 五维评分基础结构 + 句长方差：口播参差 vs 均匀
{
  const varied = makeScript('三块钱。\n你要算的不是单价，是每公里。\n今天这车货从石家庄发到义乌，司机报价差多少？我跑了四趟才弄明白。\n别急。');
  const uniform = makeScript('这是一句长度差不多的话。\n这也是一句长度差不多的话。\n这还是一句长度差不多的话。\n这又是一句长度差不多的话。');
  const qVaried = analyzeScriptQuality(varied, { scriptType: 'video_on_camera' });
  const qUniform = analyzeScriptQuality(uniform, { scriptType: 'video_on_camera' });
  assert.ok(qUniform.scores.burstiness > qVaried.scores.burstiness, '均匀句长应比参差句长 burstiness 分更高');
  assert.ok(qUniform.composite >= 0 && qUniform.composite <= 100);
  assert.equal(typeof qVaried.scores.perplexity, 'number');
  assert.equal(typeof qVaried.scores.vocab, 'number');
  assert.equal(typeof qVaried.scores.punct, 'number');
  assert.equal(typeof qVaried.scores.logic, 'number');
  assert.ok(Array.isArray(qVaried.suggestions));
}

// 3) big_text_poster / image_carousel 跳过句长方差：burstiness=0，权重归一化
{
  const text = makeScript('一句短话。\n一句差不多长的话。\n又是一句差不多长的话。', '');
  const oral = analyzeScriptQuality(text, { scriptType: 'video_on_camera' });
  const poster = analyzeScriptQuality(text, { scriptType: 'big_text_poster' });
  const carousel = analyzeScriptQuality(text, { scriptType: 'image_carousel' });
  assert.ok(isVisualShortCopyType('big_text_poster'));
  assert.ok(isVisualShortCopyType('image_carousel'));
  assert.equal(poster.scores.burstiness, 0);
  assert.equal(carousel.scores.burstiness, 0);
  // 大字报不应因句长均匀被扣分（总分不高于口播，或至少按其余维度归一化更合理）
  const normalized =
    (poster.scores.perplexity * 0.24 +
      poster.scores.vocab * 0.22 +
      poster.scores.punct * 0.13 +
      poster.scores.logic * 0.13) /
    (0.24 + 0.22 + 0.13 + 0.13);
  assert.equal(poster.composite, Math.round(normalized));
  assert.ok(oral.composite !== undefined);
}

// 4) 「而是」不再单独误报；「不是…而是…」句式正确命中
{
  assert.deepEqual(checkBanned('他其实是想省钱，而是方式不对。'), [], '「而是」单独出现不应再命中');
  assert.ok(checkBanned('这不是价格问题，而是账没算清楚。').includes('不是…而是…'));
  assert.ok(checkBanned('与其天天降价，不如把服务做透。').includes('与其…不如…'));
  assert.ok(!BANNED_PHRASES.includes('而是'), '词表不应再保留单独禁用词「而是」');
  // 三段式形容词堆叠
  assert.ok(checkBanned('我们需要专业的、丰富的、严谨的执行能力。').includes('三段式形容词堆叠'));
}

// 5) 破折号 / 提示语冒号 / 英文直引号 扣分
{
  const clean = makeScript('石家庄到义乌，报价差三块。你自己算算油钱。');
  const dash = makeScript('这单货的秘密——就在报价单第二行。');
  const colon = makeScript('核心是：别只看单价。原因在于：运费结构不一样。');
  const quote = makeScript('司机说"这个价没法跑"。');
  const qClean = analyzeScriptQuality(clean, { scriptType: 'video_on_camera' });
  const qDash = analyzeScriptQuality(dash, { scriptType: 'video_on_camera' });
  const qColon = analyzeScriptQuality(colon, { scriptType: 'video_on_camera' });
  const qQuote = analyzeScriptQuality(quote, { scriptType: 'video_on_camera' });
  assert.ok(qDash.scores.punct > qClean.scores.punct);
  assert.ok(qColon.scores.punct > qClean.scores.punct);
  assert.ok(qQuote.scores.punct > qClean.scores.punct);
  assert.ok(qDash.suggestions.some((text) => text.includes('破折号')));
  assert.ok(qColon.suggestions.some((text) => text.includes('提示语冒号')));
}

// 6) 广告法合规词提醒（只提示不改写）+ 账号禁忌拆词匹配
{
  const hits = scanCompliance('这款产品能根治失眠、替代化疗，效果最好，100%有效。', '化疗、根治');
  assert.ok(hits.includes('根治'));
  assert.ok(hits.includes('最好'));
  assert.ok(hits.includes('100%有效'));
  assert.ok(hits.includes('化疗'));
  const fine = scanCompliance('第一步先算成本，第一次跑线别贪便宜。');
  assert.ok(!fine.includes('第一'), '“第一步/第一次”属于序数词，不应命中广告法');
  const riskyFirst = scanCompliance('我们是行业第一，销量第一。');
  assert.ok(riskyFirst.includes('第一'));
  const quality = analyzeScriptQuality(makeScript('这是最好的方案。'), { scriptType: 'video_on_camera' });
  assert.ok(quality.complianceHits.includes('最好'));
}

// 7) 硬禁命中 → needsRepair；口播长稿 composite≥45 且 ≥80 字 → needsRepair；大字报不受综合阈值影响
{
  const bannedText = makeScript('在这个时代，我们要赋能品牌，抓住风口。');
  const qBanned = analyzeScriptQuality(bannedText, { scriptType: 'video_on_camera' });
  assert.ok(qBanned.bannedHits.length > 0);
  assert.equal(qBanned.needsRepair, true);

  // 构造长且高 AI 味的口播稿（句长均匀、重复、套话、破折号、逻辑词）
  const aiBody = Array.from({ length: 6 }).map(() => '核心是：我们要通过闭环的方法论赋能品牌，因此这一句话的长度完全一样，而且至关重要——未来可期。').join('\n');
  const qAi = analyzeScriptQuality(makeScript(aiBody), { scriptType: 'video_on_camera' });
  assert.ok(qAi.composite >= 45, `高 AI 味稿件 composite 应 ≥45，实际 ${qAi.composite}`);
  assert.equal(qAi.needsRepair, true);

  const qPoster = analyzeScriptQuality(makeScript(aiBody), { scriptType: 'big_text_poster' });
  // 大字报只受硬禁命中与其它维度影响，不因 burstiness/综合阈值单独触发
  assert.equal(qPoster.scores.burstiness, 0);

  // 短稿（<80 字）即使分数高也不仅因 composite 触发
  const shortAi = makeScript('赋能闭环方法论，因此至关重要。');
  const qShort = analyzeScriptQuality(shortAi, { scriptType: 'video_on_camera' });
  assert.ok(qShort.bannedHits.length > 0);
}

// 8) 修补择优逻辑（shouldAdoptRepairResult）
{
  const base = { composite: 60, scores: {}, bannedHits: ['赋能'], complianceHits: [], suggestions: [], needsRepair: true };
  assert.equal(shouldAdoptRepairResult(base, { ...base, composite: 59, bannedHits: ['赋能'] }), true, '分数更低应采纳');
  assert.equal(shouldAdoptRepairResult(base, { ...base, composite: 60, bannedHits: [] }), true, '硬禁减少且未恶化应采纳');
  assert.equal(shouldAdoptRepairResult(base, { ...base, composite: 69, bannedHits: [] }), true, '硬禁减少且恶化≤10 仍采纳（硬禁减少未大幅恶化）');
  assert.equal(shouldAdoptRepairResult(base, { ...base, composite: 71, bannedHits: [] }), false, '硬禁减少但恶化>10 不采纳');
  assert.equal(shouldAdoptRepairResult(base, { ...base, composite: 65, bannedHits: ['赋能'] }), false, '分数变高且硬禁未减少不采纳');
  assert.equal(shouldAdoptRepairResult(base, { ...base, composite: 50, bannedHits: ['赋能'] }), true, '互补：分数更低即采纳');
}

// 9) 选题批量质检：黑话命中 & 前 4 字撞开头
{
  const clean = analyzeTopicBatchQuality([
    { title: '石家庄到义乌运费怎么算', coreHook: '三块钱差价在哪' },
    { title: '货车司机最怕的三个坑', coreHook: '签合同前先看这一条' },
    { title: '淡季为什么反而要加车', coreHook: '车队老板的账本' },
  ]);
  assert.equal(clean.needsRewrite, false);
  assert.equal(clean.issues.length, 0);

  const black = analyzeTopicBatchQuality([
    { title: '赋能物流企业的闭环思维', coreHook: '用抓手破圈' },
    { title: '震惊全网的低价套路', coreHook: '破解底层逻辑' },
    { title: '没问题的正常标题', coreHook: '正常看点' },
  ]);
  assert.equal(black.needsRewrite, true);
  assert.ok(black.blackWordHits.some((hit) => hit.word === '赋能'));
  assert.ok(black.blackWordHits.some((hit) => hit.word === '震惊'));

  const sameOpening = analyzeTopicBatchQuality([
    { title: '为什么你运费总是高', coreHook: 'a' },
    { title: '为什么你司机不愿接单', coreHook: 'b' },
    { title: '为什么你淡季还要涨价', coreHook: 'c' },
  ]);
  assert.equal(sameOpening.similarOpenings.length, 1);
  assert.equal(sameOpening.similarOpenings[0].prefix, '为什么你');
  assert.equal(sameOpening.similarOpenings[0].count, 3);
  assert.equal(sameOpening.needsRewrite, true);
}

// 10) buildWritingRules：≤22 行、完整词表、按内容形式分流、优先级与防误杀白名单
{
  const oralRules = buildWritingRules('video_on_camera');
  const posterRules = buildWritingRules('big_text_poster');
  assert.ok(oralRules.split('\n').length <= 22, `口播规则行数应 ≤22，实际 ${oralRules.split('\n').length}`);
  assert.ok(posterRules.split('\n').length <= 22, `大字报规则行数应 ≤22，实际 ${posterRules.split('\n').length}`);
  for (const phrase of ['风口', '红利', '矩阵', '打法', '方法论', '至关重要', '里程碑', '作为AI', '未来可期']) {
    assert.ok(BANNED_PHRASES.includes(phrase), `词表应包含「${phrase}」`);
    assert.ok(oralRules.includes(phrase), `口播规则应输出完整词表包含「${phrase}」`);
  }
  assert.ok(oralRules.includes('前 3 秒'), '口播规则应强调前 3 秒钩子');
  assert.ok(oralRules.includes('每 5-8 秒'), '口播规则应强调 5-8 秒推进');
  assert.ok(oralRules.includes('你/你的/其实/说白了'), '口播规则应允许自然对话词');
  assert.ok(oralRules.includes('大抵/姑且'), '口播规则应禁用书面词（大抵/姑且）');
  assert.ok(posterRules.includes('大字报/图集'), '大字报/图集规则应有独立分流文案');
  assert.ok(posterRules.includes('一屏一个信息点'), '大字报/图集规则应为短平快并列屏');
  assert.ok(!posterRules.includes('每 5-8 秒'), '大字报/图集不应强调口播节奏');
  assert.ok(oralRules.includes('优先级'), '规则应写明上下文优先级');
  assert.ok(oralRules.includes('人物设定'), '规则应写明人物设定与事实优先');
  assert.ok(oralRules.includes('白名单'), '规则应写明防误杀白名单');
  assert.ok(oralRules.includes('——'), '规则应禁止揭晓式破折号');
  assert.ok(oralRules.includes('核心是：'), '规则应禁止提示语冒号');
  assert.ok(oralRules.includes('编造'), '规则应禁止编造数字/案例/因果');
}

// 11) buildScriptSummary：≤120 字，优先【标题】+【正文】前 80 字
{
  const longBody = '第一句先算账，石家庄到义乌每公里多少钱。'.repeat(10);
  const summary = buildScriptSummary(makeScript(longBody), '备用标题');
  assert.ok(summary.length <= 120, `摘要应 ≤120 字，实际 ${summary.length}`);
  assert.ok(summary.includes('为什么同样的货别人便宜三块'), '应优先取【标题】');
  assert.ok(summary.includes('第一句先算账'), '应包含正文开头');
  const noTitle = buildScriptSummary('只有正文没有标题标记的脚本内容。', '选题原标题');
  assert.equal(noTitle, '选题原标题｜只有正文没有标题标记的脚本内容。');
}

// 12) 结构校验：大字报跳过 burstiness 后权重合计 0.72（0.24+0.22+0.13+0.13）
{
  const { QUALITY_WEIGHTS } = require('../dist/server/modules/scripts/quality-checker');
  const sum = QUALITY_WEIGHTS.perplexity + QUALITY_WEIGHTS.vocab + QUALITY_WEIGHTS.punct + QUALITY_WEIGHTS.logic;
  assert.ok(Math.abs(sum - 0.72) < 1e-9, `其余权重合计应为 0.72，实际 ${sum}`);
  assert.ok(Math.abs(QUALITY_WEIGHTS.burstiness - 0.28) < 1e-9);
}

console.log('PASS: test-writing-quality（12 组断言全部通过；无外部 AI 请求、无数据库写入）');
