'use strict';
// 一次性数据整形：把旧分镜脚本转成「标题 / 正文 / 标签」三段式。
// 铁律：正文（【口播逐字稿】之后的内容）一个字都不改，只删除前面的分镜段落。
const fs = require('node:fs');
const path = require('node:path');
const postgres = require('postgres');

const DRY = process.argv.includes('--dry');

const TAGS = {
  '5a0dd07c-e73c-45e7-b41f-525a4452bc6a': ['海外仓', '工厂出海', '跨境物流', '履约能力', '跨境电商'],
  '88097096-5ccd-4f09-bd0e-9b17c2c765c7': ['跨境物流', '合规经营', '近岸外包', '多渠道布局', '2026趋势'],
  '44e72d66-e242-4874-af53-d879abdb1706': ['跨境物流', '服务商选择', '老板视角', '物流能力', '避坑指南'],
  'f09b0a11-711b-409b-b715-b4fb89dec1bf': ['跨境物流', '价格战', '行业竞争', '成本结构', '趋势判断'],
};

function buildContent(title, oldContent, tags) {
  // 正文 = 【口播逐字稿】标记之后的所有内容，原样保留
  const marker = oldContent.indexOf('【口播逐字稿】');
  if (marker < 0) throw new Error('缺少【口播逐字稿】段');
  let body = oldContent.slice(marker + '【口播逐字稿】'.length);
  body = body.replace(/^\s*\n/, '').replace(/\s+$/, '');

  // 标题：内容里已有【标题】就沿用原值，否则用记录标题
  const titleMatch = oldContent.match(/【标题】\s*([^\n]+)/);
  const finalTitle = (titleMatch ? titleMatch[1] : title).trim();

  const tagLine = tags.map((t) => `#${t}`).join(' ');
  return `【标题】${finalTitle}\n\n【正文】\n${body}\n\n【标签】\n${tagLine}\n`;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('请先设置 DATABASE_URL 环境变量（例如从 .env.local 读取），脚本不会内置任何连接凭据。');
    process.exit(1);
  }
  const sql = postgres(url, { prepare: false });

  const ids = Object.keys(TAGS);
  const rows = await sql`select id, title, content from scripts where id = any(${ids}::uuid[])`;

  const backupDir = path.join(process.cwd(), 'data');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `scripts-backup-${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(rows, null, 2), 'utf8');
  console.log(`备份已写入: ${backupFile}`);

  for (const row of rows) {
    const tags = TAGS[row.id];
    const next = buildContent(row.title, row.content, tags);
    console.log('\n=== ' + row.id.slice(0, 8) + ' ' + row.title + ' ===');
    console.log('原长度=' + row.content.length + ' 新长度=' + next.length);
    console.log('--- 新内容开头 ---');
    console.log(next.slice(0, 120));
    console.log('--- 新内容结尾 ---');
    console.log(next.slice(-80));

    // 正文完整性校验：新正文必须能在旧内容里原样找到
    const bodyStart = next.indexOf('【正文】\n') + '【正文】\n'.length;
    const bodyEnd = next.indexOf('\n\n【标签】');
    const newBody = next.slice(bodyStart, bodyEnd);
    if (!row.content.includes(newBody)) {
      throw new Error(`正文校验失败，已中止：${row.id}`);
    }

    if (!DRY) {
      await sql`update scripts set content = ${next}, _updated_at = now() where id = ${row.id}`;
      console.log('✅ 已更新');
    }
  }

  await sql.end();
  console.log(DRY ? '\n（演练模式，未写库）' : '\n全部完成');
}

main().catch((e) => {
  console.error('失败:', e.message);
  process.exit(1);
});
