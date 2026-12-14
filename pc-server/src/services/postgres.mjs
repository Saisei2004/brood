// 外の機能 postgres（本物の Postgres か、PC の中の PGlite）。小アプリごとに別のスキーマ（app_<id>）とロール（brood_app_<id>）に閉じ込める。
// 1 回の呼び出しは 1 つのトランザクションで、先に SET LOCAL ROLE と search_path を決めてから利用者の SQL を流す。
// ロールには自分のスキーマの権利しかないので、ほかの小アプリの表は読めない。
import path from 'node:path';
import pg from 'pg';
import { UserError, need } from '../util.mjs';

// 接続先は 2 通り。BROOD_PG_URL（postgres://… 本物の Postgres・Cloud SQL）か、無ければ PC の中の PGlite（WASM の Postgres。store/pglite に残る）
const engines = new Map();
async function engine(cfg) {
  const key = cfg.pgUrl || `pglite:${path.join(cfg.store, 'pglite')}`;
  if (engines.has(key)) return engines.get(key);
  let e;
  if (key.startsWith('pglite:')) {
    const { PGlite } = await import('@electric-sql/pglite');
    const db = await PGlite.create(key.slice(7) === 'memory' ? undefined : key.slice(7));
    e = {
      kind: 'pglite',
      raw: (text) => db.exec(text),
      tx: (fn) => db.transaction(async (t) => fn(async (text, values) => { const r = await t.query(text, values); return { rows: r.rows, fields: r.fields, rowCount: r.affectedRows ?? r.rows.length, command: /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase() }; })),
      close: () => db.close(),
    };
  } else {
    const pool = new pg.Pool({ connectionString: key, max: 4, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
    e = {
      kind: 'pg',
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
      close: () => pool.end(),
    };
  }
  engines.set(key, e);
  return e;
}
export async function closePools() { await Promise.all([...engines.values()].map(e => e.close())); engines.clear(); }

// 文字列・識別子・コメントを消してから、危ない書き方を探す
function strip(sql) {
  return sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "''").replace(/'(?:[^']|'')*'/g, "''").replace(/"(?:[^"]|"")*"/g, 'x');
}
const DENY = [
  [/;\s*\S/, '1 回に 1 つの文だけにしてください（; で続けない）'],
  [/\b(public|pg_catalog|information_schema|pg_toast)\s*\./i, '自分のスキーマの外の名前は使えません'],
  [/\bpg_[a-z_]+\s*\(/i, 'pg_ で始まる関数は使えません'],
  [/\b(set|reset)\s+(session\s+|local\s+)?(role|session_authorization|search_path)\b|\bset\s+role\b|\breset\s+all\b/i, 'ロールと search_path は変えられません'],
  [/\b(create|drop|alter)\s+(schema|role|user|database|extension|tablespace|system|server|foreign|publication|subscription|event\s+trigger)\b/i, 'スキーマ・ロール・拡張などは作れません'],
  [/\b(grant|revoke|copy|vacuum|checkpoint|listen|notify|load|security\s+label|cluster|reindex\s+(system|database))\b/i, 'この命令は使えません'],
  [/\bdo\s*\$|\bdo\s*''|\blanguage\s+\w+/i, 'DO とストアド言語は使えません'],
  [/\bcreate\s+(or\s+replace\s+)?(function|procedure|trigger|rule|aggregate|operator|cast)\b/i, '関数・トリガーは作れません'],
  [/\bdblink|\blo_(import|export)\b/i, 'この関数は使えません'],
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
  const names = (app) => ({ schema: `app_${app.replace(/-/g, '_')}`, role: `brood_app_${app.replace(/-/g, '_')}` });
  async function ensure(e, app) {
    if (ready.has(app)) return;
    const { schema, role } = names(app);
    // 初回だけ: ロール（ログインできない）とスキーマを作り、スキーマの持ち主をロールにする
    await e.raw(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$;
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
      const r = await e.tx(async (q) => {
        await q(`SET LOCAL ROLE ${role}`);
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
      tables: async (app) => ({ tables: (await run(app, 'select tablename as name from pg_tables where schemaname = current_schema() order by 1', [], { trusted: true })).rows.map(r => r.name) }),
    },
    names,
  };
}
