#!/usr/bin/env node
'use strict';

/**
 * 发布打包器：白名单 + 敏感信息扫描。
 *
 * 目的：不再用「整目录 tar」，避免把 .env.local、数据库文件、日志、上传素材、
 * git 历史一起发出去。
 *
 * 用法：
 *   node scripts/package-release.js                  # 打包当前仓库（不含 .git）
 *   node scripts/package-release.js --with-git       # 连 .git 一起打包（内部备份用）
 *   node scripts/package-release.js --source <dir> --out <file>
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/** 永不打包的目录（任意层级） */
const EXCLUDE_DIRS = new Set([
  'node_modules', 'venv', '.venv', '__pycache__', 'dist', 'build', '.next',
  'logs', 'log', 'data', 'uploads', 'backup', 'backups',
  'browser_profiles', 'browser_data', 'browser_data_sph', 'postgres', 'pg_wal', 'e2e', '.spark',
  '.run', '.git', '.vscode', '.idea', 'coverage', '.cache', '.tmp', '_sealed', '_backup',
]);

/** 永不打包的文件 */
const EXCLUDE_FILES = new Set([
  '.env', '.env.local', '.env.development', '.env.production',
  'tasks.db', 'postgres.log', '.DS_Store', 'Thumbs.db', '.spark_project',
]);

const EXCLUDE_EXT = new Set(['.log', '.dump', '.sqlite', '.db', '.tsbuildinfo', '.pyc']);

/** 敏感内容特征：命中即判定失败 */
const SECRET_PATTERNS = [
  { name: 'DeepSeek/OpenAI 风格密钥', re: /\bsk-[A-Za-z0-9]{16,}\b/ },
  { name: '飞书 app secret', re: /\b(?:app_secret|APP_SECRET)\s*[:=]\s*['"][A-Za-z0-9]{16,}['"]/ },
  { name: '私钥文件头', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'GitHub Token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
];

/** 明显是占位符或开发默认值的密码，不算泄露 */
const SAFE_PASSWORDS = new Set([
  'postgres', 'password', 'pass', 'root', 'admin', 'changeme', 'change_me',
  'dummy', 'test', 'example', 'your_password', 'yourpassword', 'secret',
]);

/** 数据库连接串单独判断：只有"看起来像真实口令"才报 */
function findDatabaseSecret(text) {
  const re = /postgres(?:ql)?:\/\/([^\s:@/]+):([^\s@/]*)@([^\s/]+)/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const password = m[2] || '';
    if (!password) continue;
    if (password.includes('$') || password.includes('{') || password.includes('<')) continue;
    if (/[\u4e00-\u9fa5]/.test(password)) continue;          // 中文占位如「请填写密码」
    if (SAFE_PASSWORDS.has(password.toLowerCase())) continue;
    if (password.length < 8) continue;                       // 过短多为占位
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) continue; // 需字母+数字
    return m[0].slice(0, 40);
  }
  return null;
}

const TEXT_EXT = new Set([
  '.ts', '.tsx', '.js', '.cjs', '.mjs', '.json', '.md', '.txt', '.yml', '.yaml',
  '.css', '.html', '.ps1', '.sh', '.py', '.cmd', '.vbs', '.example', '.gitignore',
  '.gitattributes', '.npmrc', '.prettierrc', '.stylelintrc', '.journal',
]);

function parseArgs(argv) {
  const args = { withGit: false, source: '', out: '' };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--with-git') args.withGit = true;
    else if (a === '--source') args.source = argv[++i];
    else if (a === '--out') args.out = argv[++i];
  }
  return args;
}

function readVersion(sourceRoot) {
  for (const rel of ['windows/local-workbench/VERSION', 'local-workbench/VERSION']) {
    const p = path.join(sourceRoot, rel);
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim();
  }
  return '0.0.0';
}

function walk(dir, base, out, options) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).split(path.sep).join('/');

    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) {
        if (entry.name === '.git' && options.withGit) {
          // 允许，但下面仍按文件白名单过滤
        } else {
          continue;
        }
      }
      walk(full, base, out, options);
      continue;
    }

    if (!entry.isFile()) continue;
    if (EXCLUDE_FILES.has(entry.name)) continue;
    if (EXCLUDE_EXT.has(path.extname(entry.name).toLowerCase())) continue;
    if (/^\.env\..*/.test(entry.name) && entry.name !== '.env.example') continue;

    out.push({ rel, full, size: fs.statSync(full).size });
  }
}

function scanSecrets(files) {
  const hits = [];
  for (const file of files) {
    if (file.rel.startsWith('.git/')) continue;
    const ext = path.extname(file.rel).toLowerCase();
    if (!TEXT_EXT.has(ext) && !file.rel.endsWith('.env.example')) continue;
    if (file.size > 2 * 1024 * 1024) continue;

    let text;
    try {
      text = fs.readFileSync(file.full, 'utf8');
    } catch {
      continue;
    }
    for (const rule of SECRET_PATTERNS) {
      const m = text.match(rule.re);
      if (m) {
        hits.push({ rel: file.rel, rule: rule.name, sample: String(m[0]).slice(0, 40) });
      }
    }
    const dbSecret = findDatabaseSecret(text);
    if (dbSecret) {
      hits.push({ rel: file.rel, rule: '数据库连接串（含真实口令）', sample: dbSecret });
    }
  }
  return hits;
}

function main() {
  const args = parseArgs(process.argv);
  const sourceRoot = path.resolve(args.source || path.join(__dirname, '..', '..'));
  if (!fs.existsSync(sourceRoot)) {
    console.error(`源目录不存在：${sourceRoot}`);
    process.exit(1);
  }

  const version = readVersion(sourceRoot);
  const outFile = path.resolve(
    args.out || path.join(path.dirname(sourceRoot), `良策新媒体工作台-源代码-v${version}.zip`),
  );

  const files = [];
  walk(sourceRoot, sourceRoot, files, { withGit: args.withGit });

  console.log(`源目录：${sourceRoot}`);
  console.log(`版本号：${version}`);
  console.log(`待打包文件：${files.length} 个，合计 ${(files.reduce((s, f) => s + f.size, 0) / 1024 / 1024).toFixed(1)} MB`);

  const hits = scanSecrets(files);
  if (hits.length > 0) {
    console.error('\n[敏感信息扫描失败] 以下位置疑似含凭据，已中止打包：');
    for (const hit of hits) {
      console.error(`  - ${hit.rel}  ← ${hit.rule}（${hit.sample}…）`);
    }
    console.error('\n请移除这些内容后重试；不要用 --skip-scan 绕过。');
    process.exit(2);
  }
  console.log('敏感信息扫描：通过（未发现连接串密钥、API Key、私钥）');

  const staging = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'lc-release-'));
  try {
    for (const file of files) {
      const target = path.join(staging, file.rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(file.full, target);
    }

    if (fs.existsSync(outFile)) fs.rmSync(outFile, { force: true });
    const tar = spawnSync('tar', ['-a', '-c', '-f', outFile, '-C', staging, '.'], {
      stdio: 'inherit',
      windowsHide: true,
    });
    if (tar.status !== 0) {
      console.error('打包失败：tar 返回非零');
      process.exit(3);
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }

  const sizeMb = (fs.statSync(outFile).size / 1024 / 1024).toFixed(1);
  console.log(`\n打包完成：${outFile}（${sizeMb} MB）`);

  // 打包后复核：确认压缩包内没有敏感文件
  const list = spawnSync('tar', ['-t', '-f', outFile], { encoding: 'utf8' });
  const names = (list.stdout || '').split('\n');
  const banned = names.filter((n) => /\.env\.(?!example)|\/logs\/|\/data\/postgres|\.dump$|browser_profiles/.test(n));
  if (banned.length > 0) {
    console.error('\n[复核失败] 压缩包内仍存在敏感条目：');
    banned.slice(0, 20).forEach((n) => console.error('  -', n));
    process.exit(4);
  }
  console.log('压缩包复核：通过（无 .env.local / 日志 / 数据库 / 登录态）');
}

main();
