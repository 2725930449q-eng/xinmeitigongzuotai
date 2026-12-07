const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');

function loadLocalEnv(target = process.env, directory = root) {
  // Real credentials are read only; never rewrite the user's files or print values.
  const dotenv = require('dotenv');
  for (const name of ['.env.local', '.env']) {
    const file = path.join(directory, name);
    if (!fs.existsSync(file)) continue;
    const values = dotenv.parse(fs.readFileSync(file));
    for (const [key, value] of Object.entries(values)) if (!(key in target)) target[key] = value;
  }
  return target;
}
function localDatabaseUrl(value) {
  if (!value) throw new Error('DATABASE_URL is missing. Configure .env.local first.');
  let url;
  try { url = new URL(value); } catch { throw new Error('DATABASE_URL is not a valid connection URL.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.search || url.hash) {
    throw new Error('Local-only startup requires a loopback PostgreSQL address.');
  }
  return url;
}
async function checkDatabase(value, options = {}) {
  const url = localDatabaseUrl(value);
  const postgres = require('postgres');
  const connect = () => postgres(value, { max: 1, prepare: false, connect_timeout: 3, idle_timeout: 1, onnotice: () => {} });
  let client = connect();
  try {
    try { await client`SELECT 1`; }
    catch (error) {
      await client.end({ timeout: 1 });
      if (error.code === '3D000') throw new Error('Local database does not exist. Create it before starting; existing data will not be changed.');
      if (!options.start || !['ECONNREFUSED', 'CONNECT_TIMEOUT'].includes(error.code)) throw new Error('Cannot connect to local PostgreSQL. Check its status and the local credentials.');
      // macOS 不使用随包分发的 Windows 本地集群，直接提示启动 brew 服务
      if (process.platform !== 'win32') {
        throw new Error(
          'PostgreSQL 未启动。请执行：brew services start postgresql@17，然后重试。' +
            '（这是 macOS 版本，不依赖随包分发的 Windows 数据库集群）',
        );
      }
      const data = path.join(root, 'data', 'postgres');
      const bin = process.env.LOCAL_PG_BIN || path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL', '17', 'bin');
      if (!fs.existsSync(path.join(data, 'PG_VERSION')) || !fs.existsSync(path.join(bin, 'pg_ctl.exe'))) {
        throw new Error('No prepared local PostgreSQL cluster found. Run initial database setup first; no existing data was changed.');
      }
      console.log('[local] Starting the existing local PostgreSQL cluster...');
      const started = spawnSync(path.join(bin, 'pg_ctl.exe'), ['-D', data, '-l', path.join(root, 'data', 'postgres.log'), '-o', `-h 127.0.0.1 -p ${url.port || '5432'}`, '-w', '-t', '20', 'start'], { stdio: 'inherit', windowsHide: true });
      if (started.error || started.status !== 0) throw new Error('PostgreSQL did not start. Check data/postgres.log. No cluster was reinitialized.');
      client = connect();
      try { await client`SELECT 1`; } catch { throw new Error('PostgreSQL started but target database is unavailable. Check .env.local.'); }
    }
    const required = ['account_login_status', 'publish_task_queue', 'planning_doc_conversation_messages', 'planning_documents', 'account_documents', 'client_documents', 'plan_conversation_messages', 'reviews', 'publish_items', 'editing_tasks', 'materials', 'scripts', 'topics', 'content_plans', 'plans', 'clients', 'accounts', 'feishu_config'];
    const tables = await client`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'`;
    const names = new Set(tables.map(r => r.table_name));
    const missing = required.filter(name => !names.has(name));
    if (missing.length) throw new Error(`Schema is not ready (${missing.length} required tables missing). Run database setup; normal startup never pushes or drops schema.`);
    console.log(`[local] PostgreSQL connected; all ${required.length} required tables are present.`);
    return { tableCount: required.length };
  } finally { await client.end({ timeout: 1 }); }
}
module.exports = { loadLocalEnv, localDatabaseUrl, checkDatabase };
if (require.main === module) {
  loadLocalEnv();
  checkDatabase(process.env.DATABASE_URL, { start: process.argv.includes('--start') }).catch(error => {
    // Do not print raw database exceptions, connection strings or credentials.
    const safe = ['DATABASE_URL', 'Local-only', 'Local database', 'Cannot connect', 'No prepared', 'PostgreSQL', 'Schema'].some(prefix => error.message.startsWith(prefix));
    console.error('[local] ' + (safe ? error.message : 'Local database preflight failed. Check local configuration.'));
    process.exitCode = 1;
  });
}
