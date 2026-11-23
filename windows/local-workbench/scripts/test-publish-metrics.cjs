const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const postgres = require('postgres');
const { drizzle } = require('drizzle-orm/postgres-js');
const { sql, eq } = require('drizzle-orm');
const { PublishService } = require('../dist/server/modules/publish/publish.service');
const { ReviewsService } = require('../dist/server/modules/reviews/reviews.service');
const { isCompletePublishData } = require('../dist/server/modules/publish/publish-metrics');
const { publishItems } = require('../dist/server/database/schema');
const env = require('dotenv').parse(fs.readFileSync('.env.local'));
const url = process.env.DATABASE_URL || env.DATABASE_URL;
assert(['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname));
const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
const rollback = new Error('fixture rollback');
(async () => {
  const zero = { views: 0, likes: 0, comments: 0, shares: 0, followersGained: 0, completionRate: 0 };
  assert(isCompletePublishData(zero));
  for (const invalid of [null, {}, { ...zero, views: '0' }, { ...zero, likes: -1 }, { ...zero, completionRate: 101 }, { ...zero, views: Infinity }]) assert(!isCompletePublishData(invalid));
  try {
    const before = await client`SELECT count(*)::int AS count FROM public.publish_items`;
    try {
      await drizzle(client).transaction(async tx => {
        for (const name of ['accounts', 'scripts', 'publish_items', 'reviews']) await tx.execute(sql.raw(`CREATE TEMP TABLE ${name} (LIKE public.${name} INCLUDING ALL) ON COMMIT DROP`));
        await tx.execute(sql.raw('SET LOCAL search_path=pg_temp,public'));
        const ns = await tx.execute(sql`SELECT n.nspname AS ns FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=to_regclass('publish_items')`);
        assert(ns[0].ns.startsWith('pg_temp_'));
        const publish = new PublishService(tx);
        let aiCalls = 0, aiInput;
        const reviews = new ReviewsService(tx, { load: () => ({ call: async (action, input) => {
          aiCalls++; aiInput = input; return { summary: 'fixture', insights: ['fixture'], suggestions: ['fixture'] };
        } }) });
        const accountId = randomUUID();
        const request = { accountId, period: 'fixture', startDate: '2026-11-10', endDate: '2026-11-10' };
        await assert.rejects(reviews.generate(request), /暂无已发布/);
        await assert.rejects(reviews.generate({ ...request, startDate: '2026-02-31' }), /有效/);
        await assert.rejects(publish.create({ accountId, publishData: { views: 10 } }), /效果数据须完整/);
        let item = await publish.create({ accountId });
        item = await publish.markPublished(item.id);
        assert.equal(item.publishData, undefined, 'marking must not create random metrics');
        await tx.update(publishItems).set({ publishedTime: new Date('2026-11-10T23:59:59.999Z') }).where(eq(publishItems.id, item.id));
        await assert.rejects(reviews.generate(request), /完整有效/);
        assert.equal(aiCalls, 0, 'no model call with missing metrics');
        await assert.rejects(publish.update(item.id, { publishData: { ...zero, views: '10' } }), /效果数据须完整/);
        await publish.update(item.id, { publishData: zero });
        item = await publish.markPublished(item.id);
        assert.deepEqual(item.publishData, zero, 'existing zero observations must be preserved');
        await tx.update(publishItems).set({ publishedTime: new Date('2026-11-10T23:59:59.999Z') }).where(eq(publishItems.id, item.id));
        const result = await reviews.generate(request);
        assert.equal(aiCalls, 1);
        assert.equal(result.review.dataAnalysis.contentCount, 1, 'end-date last millisecond must be included');
        assert.equal(result.review.dataAnalysis.totalViews, 0);
        assert.match(aiInput.publish_data, /总播放量：0/);
        assert.equal(result.review.summary, 'fixture');
        throw rollback;
      });
    } catch (error) { if (error !== rollback) throw error; }
    const after = await client`SELECT count(*)::int AS count FROM public.publish_items`;
    assert.equal(after[0].count, before[0].count);
    console.log('PASS: no random metrics; valid zero data preserved; incomplete/invalid metrics blocked before AI; date validation + inclusive end date; mocked review persisted only in rollback temp tables. Public publish data unchanged.');
  } finally { await client.end(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
