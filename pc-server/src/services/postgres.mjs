// 外の機能 postgres（本物の Postgres か、PC の中の PGlite）。小アプリごとに別のスキーマ（app_<id>）とロール（brood_app_<id>）に閉じ込める。
// 1 回の呼び出しは 1 つのトランザクションで、先に search_path を決めてから利用者の SQL を流す。
// 守りは 2 重: (1) 字面の守り（guard）で、スキーマの外の名前・ロールや設定を変える書き方・文字列の SQL を動かす関数を断る。
//   (2) ロール。本物の Postgres（BROOD_PG_URL）では、小アプリごとにログインできるロールを作り、その名前で別々につなぐ。
//       つないだ人が小アプリのロールそのものなので、SET ROLE や set_config で他のロールに移れない。
//       PGlite（PC の中の組み込み）は 1 人でしかつなげないので、SET LOCAL ROLE で絞り、(1) が主な守りになる。
import path from 'node:path';
import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { UserError, need } from '../util.mjs';

const REVOKES = `DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'pg_catalog' AND (p.proname IN ('set_config', 'current_setting', 'ts_stat', 'ts_rewrite', 'query_to_xml', 'query_to_xmlschema', 'query_to_xml_and_xmlschema', 'cursor_to_xml', 'cursor_to_xmlschema', 'lo_import', 'lo_export', 'lo_get', 'lo_put', 'lo_from_bytea')
      OR p.proname LIKE 'table\\_to\\_xml%' OR p.proname LIKE 'schema\\_to\\_xml%' OR p.proname LIKE 'database\\_to\\_xml%')
  LOOP EXECUTE 'REVOKE EXECUTE ON FUNCTION ' || f.sig || ' FROM PUBLIC'; END LOOP;
END $$;`;

// 接続先は 2 通り。BROOD_PG_URL（postgres://… 本物の Postgres・Cloud SQL）か、無ければ PC の中の PGlite（WASM の Postgres。store/pglite に残る）
const engines = new Map();
async function engine(cfg) {
  const key = cfg.pgUrl || `pglite:${path.join(cfg.store, 'pglite')}`;
  if (engines.has(key)) return engines.get(key);
  let e;
  if (key.startsWith('pglite:')) {
    const { PGlite } = await import('@electric-sql/pglite');
    const db = await PGlite.create(key.slice(7) === 'memory' ? undefined : key.slice(7));
    // 字面の守りに加えて、権限でも止める: 設定を変える・文字列の SQL を動かす関数を、小アプリのロール（PUBLIC）から使えなくする
    await db.exec(REVOKES);
    e = {
      kind: 'pglite',
      raw: (text) => db.exec(text),
      tx: (fn) => db.transaction(async (t) => fn(async (text, values) => { const r = await t.query(text, values); return { rows: r.rows, fields: r.fields, rowCount: r.affectedRows ?? r.rows.length, command: /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase() }; })),
      close: () => db.close(),
    };
  } else {
    const pool = new pg.Pool({ connectionString: key, max: 4, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
    const appPools = new Map();
    const txOn = (p) => async (fn) => {
        const c = await p.connect().catch(err => { throw new UserError(`Postgres につながりません: ${err.message}`, 503); });
        try {
          await c.query('BEGIN');
          const out = await fn(async (text, values) => { const r = await c.query({ text, values }); return { rows: r.rows, fields: r.fields, rowCount: r.rowCount, command: r.command }; });
          await c.query('COMMIT');
          return out;
        } catch (err) { await c.query('ROLLBACK').catch(() => {}); throw err; } finally { c.release(); }
    };
    e = {
      kind: 'pg',
      // 小アプリのロールの名前でつなぐ（ログインできるロール。合言葉は store/pg-roles.json）
      forApp: (role, password) => {
        if (!appPools.has(role)) { const u = new URL(key); u.username = role; u.password = password; appPools.set(role, new pg.Pool({ connectionString: u.href, max: 2, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 })); }
        return txOn(appPools.get(role));
      },
      raw: async (text) => { const c = await pool.connect(); try { await c.query(text); } finally { c.release(); } },
      tx: async (fn) => {
        const c = await pool.connect().catch(err => { throw new UserError(`Postgres につながりません: ${err.message}`, 503); });
        try {
          await c.query('BEGIN');
          const out = await fn(async (text, values) => { const r = await c.query({ text, values }); return { rows: r.rows, fields: r.fields, rowCount: r.rowCount, command: r.command }; });
          await c.query('COMMIT');
          return out;
        } catch (err) { await c.query('ROLLBACK').catch(() => {}); throw err; } finally { c.release(); }
      },
      close: () => Promise.all([pool.end(), ...[...appPools.values()].map((p) => p.end())]),
    };
  }
  engines.set(key, e);
  return e;
}
export async function closePools() { await Promise.all([...engines.values()].map(e => e.close())); engines.clear(); }

// 文字列・識別子・コメントを消してから、危ない書き方を探す
function strip(sql) {
  return sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "''").replace(/'(?:[^']|'')*'/g, "''")
    // 引用符付きの名前は中身で比べる（"set_config"(…) を通さない）。U&"…" はそもそも断る
    .replace(/"((?:[^"]|"")*)"/g, (_, n) => n.replace(/""/g, '"').toLowerCase());
}
const DENY = [
  [/\bu&/i, 'U& の書き方は使えません'],
  [/;\s*\S/, '1 回に 1 つの文だけにしてください（; で続けない）'],
  [/\b(public|pg_catalog|information_schema|pg_toast)\s*\./i, '自分のスキーマの外の名前は使えません'],
  [/\bpg_[a-z_]+\s*\(/i, 'pg_ で始まる関数は使えません'],
  [/\b(set|reset)\s+(session\s+|local\s+)?(role|session_authorization|search_path)\b|\bset\s+role\b|\breset\s+all\b/i, 'ロールと search_path は変えられません'],
  [/\b(create|drop|alter)\s+(schema|role|user|database|extension|tablespace|system|server|foreign|publication|subscription|event\s+trigger)\b/i, 'スキーマ・ロール・拡張などは作れません'],
  [/\b(grant|revoke|copy|vacuum|checkpoint|listen|notify|load|security\s+label|cluster|reindex\s+(system|database))\b/i, 'この命令は使えません'],
  [/\bdo\s*\$|\bdo\s*''|\blanguage\s+\w+/i, 'DO とストアド言語は使えません'],
  [/\bcreate\s+(or\s+replace\s+)?(function|procedure|trigger|rule|aggregate|operator|cast)\b/i, '関数・トリガーは作れません'],
  [/\bdblink|\blo_[a-z_]+\s*\(/i, 'この関数は使えません'],
  // 文字列の SQL を中で動かす関数・設定を書き換える関数（ロールを戻して外の表を読めてしまう。2026-12-14 のレビューで見つけた穴）
  [/\b(set_config|[a-z_]*_to_xml(_and_xmlschema)?|[a-z_]*_to_xmlschema|ts_stat|ts_rewrite|current_setting|xpath_table|query_to_\w+)\s*\(/i, 'この関数は使えません'],
  [/\b(session[_\s]+authorization|session_user\s*=)/i, 'この書き方は使えません'],
];
export function guard(sql) {
  need(typeof sql === 'string' && sql.trim(), 'sql が空です');
  need(sql.length <= 20000, 'sql が長すぎます（2 万字まで）');
  const s = strip(sql).replace(/;\s*$/, '');
  for (const [re, msg] of DENY) need(!re.test(s), `${msg}: ${sql.slice(0, 80)}`, 403);
  return sql.replace(/;\s*$/, '');
}

export function createPostgres(cfg) {
  const ready = new Set();
  // 小アプリのロールの合言葉（本物の Postgres だけ）。PC の中の store に残し、外には出さない
  const pwFile = path.join(cfg.store, 'pg-roles.json');
  let pws = null;
  function rolePassword(role) {
    pws ||= existsSync(pwFile) ? JSON.parse(readFileSync(pwFile, 'utf8')) : {};
    if (!pws[role]) { pws[role] = randomBytes(24).toString('base64url'); mkdirSync(path.dirname(pwFile), { recursive: true }); writeFileSync(pwFile, JSON.stringify(pws), { mode: 0o600 }); }
    return pws[role];
  }
  const names = (app) => ({ schema: `app_${app.replace(/-/g, '_')}`, role: `brood_app_${app.replace(/-/g, '_')}` });
  async function ensure(e, app) {
    if (ready.has(app)) return;
    const { schema, role } = names(app);
    // 初回だけ: ロールとスキーマを作り、スキーマの持ち主をロールにする。本物の Postgres ではログインできるロールにして合言葉を決める
    const login = e.kind === 'pg';
    const pw = login ? rolePassword(role) : null;
    await e.raw(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} ${login ? 'LOGIN' : 'NOLOGIN'} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT; END IF; END $$;
      ${login ? `ALTER ROLE ${role} LOGIN PASSWORD '${pw}';` : ''}
      CREATE SCHEMA IF NOT EXISTS ${schema} AUTHORIZATION ${role};
      REVOKE ALL ON SCHEMA public FROM ${role};`);
    ready.add(app);
  }
  async function run(app, sql, params, { limit = 1000, trusted = false } = {}) {
    need(params === undefined || Array.isArray(params), 'params は配列にしてください');
    const text = trusted ? sql : guard(sql);   // trusted は土台が自分で書いた SQL だけ
    const { schema, role } = names(app);
    const e = await engine(cfg);
    try {
      await ensure(e, app);
      const tx = e.kind === 'pg' ? e.forApp(role, rolePassword(role)) : e.tx;
      const r = await tx(async (q) => {
        if (e.kind !== 'pg') await q(`SET LOCAL ROLE ${role}`);
        await q(`SET LOCAL search_path TO ${schema}`);
        await q('SET LOCAL statement_timeout = 10000');
        return q(text, params || []);
      });
      const rows = r.rows || [];
      return { command: r.command, row_count: r.rowCount, rows: rows.slice(0, limit), truncated: rows.length > limit || undefined, fields: (r.fields || []).map(f => f.name) };
    } catch (err) {
      if (err instanceof UserError) throw err;
      throw new UserError(`SQL が失敗しました: ${err.message}`, 400);
    }
  }
  return {
    ops: {
      query: (app, a = {}) => run(app, a.sql, a.params),
      exec: async (app, a = {}) => { const r = await run(app, a.sql, a.params, { limit: 0 }); return { command: r.command, row_count: r.row_count }; },
      tables: async (app) => ({ tables: (await run(app, "select table_name as name from information_schema.tables where table_schema = current_schema() and table_type = 'BASE TABLE' order by 1", [], { trusted: true })).rows.map(r => r.name) }),
    },
    names,
  };
}
