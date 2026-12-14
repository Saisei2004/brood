// 端末内のデータ（SQLite＝sql.js）。アプリ定義の data.tables から表を作り、
// ui.list などの `source:` の簡易クエリ（"表 where ... order by ... limit n"）を SQL に変換する。
// DOM 非依存。sql.js の初期化済みモジュール（SQL）を外から渡す。

import { evaluate } from './expr.js';

const TYPE_SQL = { id: 'TEXT', text: 'TEXT', int: 'INTEGER', real: 'REAL', bool: 'INTEGER', json: 'TEXT', blob: 'BLOB', file: 'TEXT', ts: 'INTEGER', date: 'TEXT' };

export function parseColumn(spec) {
  const m = /^(id|text|int|real|bool|json|blob|file|ts|date|enum\(([^)]*)\))(\?)?( pk)?( unique)?( fk\(([a-z][a-z0-9_.]*)\)( cascade)?)?( =(\S.*))?$/.exec(String(spec).trim());
  if (!m) throw new Error(`列の型が読めません: ${spec}`);
  const base = m[1].startsWith('enum') ? 'enum' : m[1];
  let def = m[10];
  return {
    type: base, sql: base === 'enum' ? 'TEXT' : TYPE_SQL[base], options: m[2] ? m[2].split('|') : null,
    nullable: !!m[3], pk: !!m[4], unique: !!m[5], fk: m[7] || null, cascade: !!m[8], default: def,
  };
}

// ULID（時刻＋決まった乱数列。モックなので決定的に）
let ulidSeq = 0;
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function ulid(now = Date.now()) {
  let t = Math.floor(now), s = "";
  for (let i = 0; i < 10; i++) { s = B32[t % 32] + s; t = Math.floor(t / 32); }
  let r = (++ulidSeq) * 2654435761 >>> 0, tail = '';
  for (let i = 0; i < 16; i++) { tail += B32[(r >>> ((i % 6) * 5)) & 31]; if (i % 6 === 5) r = (r * 1103515245 + 12345) >>> 0; }
  return s + tail;
}

export class AppDB {
  /** @param SQL sql.js の初期化済みモジュール  @param def アプリ定義  @param opts {crudTables:Set, now:()=>ms} */
  constructor(SQL, def, opts = {}) {
    this.db = new SQL.Database();
    this.now = opts.now || (() => Date.now());
    this.tables = {};
    this.versions = {};
    this.listeners = new Set();
    const tables = def?.data?.tables || {};
    const crud = opts.crudTables || new Set();
    for (const [name, cols] of Object.entries(tables)) this.#create(name, cols, crud.has(name));
  }

  #create(name, cols, withDeleted) {
    const plain = cols._plain === true;
    const schema = {};
    const parts = [];
    if (!plain) {
      schema.id = { type: 'id', sql: 'TEXT' };
      schema.created_at = { type: 'ts', sql: 'INTEGER' };
      schema.updated_at = { type: 'ts', sql: 'INTEGER' };
      if (withDeleted) schema.deleted_at = { type: 'ts', sql: 'INTEGER', nullable: true };
    }
    for (const [c, spec] of Object.entries(cols)) {
      if (c.startsWith('_')) continue;
      schema[c] = parseColumn(spec);
    }
    for (const [c, s] of Object.entries(schema)) {
      let d = `"${c}" ${s.sql}`;
      if (c === 'id' && !plain) d += ' PRIMARY KEY';
      if (s.unique) d += ' UNIQUE';
      parts.push(d);
    }
    if (cols._pk) parts.push(`PRIMARY KEY (${cols._pk.map((k) => `"${k}"`).join(',')})`);
    this.db.run(`CREATE TABLE "${name}" (${parts.join(', ')})`);
    this.tables[name] = { schema, plain, withDeleted };
    this.versions[name] = 0;
  }

  has(table) { return !!this.tables[table]; }
  columns(table) { return Object.keys(this.tables[table]?.schema || {}); }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #changed(table, op, row) { this.versions[table] = (this.versions[table] || 0) + 1; for (const fn of this.listeners) fn({ table, op, row }); }

  #toSql(table, col, v) {
    const s = this.tables[table].schema[col];
    if (v === undefined) return null;
    if (v === null) return null;
    if (!s) return v;
    if (s.type === 'json') return typeof v === 'string' ? v : JSON.stringify(v);
    if (s.type === 'bool') return v ? 1 : 0;
    if (s.type === 'ts' && typeof v === 'string') return Date.parse(v);
    if (typeof v === 'object') return JSON.stringify(v);   // 撮った絵などを文字の列へ入れる時（そのままでは入らない）
    return v;
  }
  #fromRow(table, row) {
    const t = this.tables[table];
    if (!t) return row;
    for (const [c, s] of Object.entries(t.schema)) {
      if (!(c in row) || row[c] == null) continue;
      if (s.type === 'json' || (s.type === 'file' && typeof row[c] === 'string' && row[c][0] === '{')) { try { row[c] = JSON.parse(row[c]); } catch { /* 文字のまま */ } }
      else if (s.type === 'bool') row[c] = !!row[c];
    }
    return row;
  }

  insert(table, values) {
    const t = this.tables[table];
    if (!t) throw new Error(`表がありません: ${table}`);
    const now = this.now();
    const row = {};
    for (const [c, s] of Object.entries(t.schema)) {
      if (c in values) row[c] = values[c];
      else if (s.default !== undefined && s.default !== null) row[c] = coerceDefault(s);
    }
    if (!t.plain) { row.id ??= ulid(now); row.created_at ??= now; row.updated_at ??= now; }
    const keys = Object.keys(row).filter((k) => t.schema[k]);
    this.db.run(`INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
      keys.map((k) => this.#toSql(table, k, row[k])));
    this.#changed(table, 'insert', row);
    return row;
  }

  update(table, id, values) {
    const t = this.tables[table];
    const keys = Object.keys(values).filter((k) => t.schema[k] && k !== 'id');
    if (!t.plain) { keys.push('updated_at'); values = { ...values, updated_at: this.now() }; }
    this.db.run(`UPDATE "${table}" SET ${keys.map((k) => `"${k}" = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => this.#toSql(table, k, values[k])), id]);
    const row = this.get(table, id);
    this.#changed(table, 'update', row);
    return row;
  }

  remove(table, id, { soft = true } = {}) {
    const t = this.tables[table];
    if (soft && t.withDeleted) return this.update(table, id, { deleted_at: this.now() });
    this.db.run(`DELETE FROM "${table}" WHERE id = ?`, [id]);
    this.#changed(table, 'delete', { id });
  }

  get(table, id) { return this.all(`SELECT * FROM "${table}" WHERE id = ?`, [id], table)[0] || null; }

  all(sql, params = [], table = null) {
    const st = this.db.prepare(sql);
    try {
      st.bind(params.map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p ?? null)));
      const rows = [];
      while (st.step()) rows.push(this.#fromRow(table, st.getAsObject()));
      return rows;
    } finally { st.free(); }
  }

  count(table, where = '') { return this.all(`SELECT COUNT(*) AS n FROM "${table}" ${where}`)[0].n; }

  /** 簡易クエリを実行する。query は "表 where a = ${x} order by b desc limit 5" の形。ctx は式の評価用 */
  select(query, ctx) {
    const { sql, params, table } = compileQuery(query, this, ctx);
    return this.all(sql, params, table);
  }

  load(table, rows) { for (const r of rows) this.insert(table, r); }
  export() { return this.db.export(); }
}

function coerceDefault(s) {
  const d = s.default;
  if (s.type === 'int' || s.type === 'real') return Number(d);
  if (s.type === 'bool') return d === 'true';
  if (s.type === 'ts' && d === 'now') return Date.now();
  return d;
}

// ---- 簡易クエリ → SQL ----
const KW = new Set(['where', 'order', 'by', 'asc', 'desc', 'limit', 'and', 'or', 'not', 'is', 'null', 'like', 'in', 'join', 'true', 'false']);

export function compileQuery(query, db, ctx = {}) {
  const params = [];
  // ${...} を ? に置き換え、値を集める
  const text = String(query).replace(/\$\{((?:[^{}'"]|'[^']*'|"[^"]*")*)\}/g, (_, e) => { params.push(evaluate(e, ctx)); return ' \u0000 '; });
  const toks = text.match(/\u0000|'(?:[^']|'')*'|"[^"]*"|[A-Za-z_][A-Za-z0-9_.]*|-?\d+(?:\.\d+)?|<=|>=|!=|<>|==|[=<>(),*]/g) || [];
  let i = 0;
  const peek = () => toks[i];
  const next = () => toks[i++];
  const table = next();
  if (!table || !db.has(table)) throw new Error(`表がありません: ${table}（クエリ: ${query}）`);
  const cols = new Set(db.columns(table));
  let sql = `SELECT * FROM "${table}"`;
  const orderedParams = [];
  let pi = 0;
  const where = [];
  if (db.tables[table].withDeleted) where.push('"deleted_at" IS NULL');
  if (peek() === 'join') { next(); next(); /* 結合はモックでは無視（土台の共通表が無いため）*/ }
  if (peek() === 'where') {
    next();
    const parts = [];
    while (i < toks.length && peek() !== 'order' && peek() !== 'limit') {
      const t = next();
      const lw = t.toLowerCase();
      if (t === '\u0000') { parts.push('?'); orderedParams.push(params[pi++]); }
      else if (/^'/.test(t)) { parts.push('?'); orderedParams.push(t.slice(1, -1).replace(/''/g, "'")); }
      else if (/^"/.test(t)) { parts.push('?'); orderedParams.push(t.slice(1, -1)); }
      else if (/^-?\d/.test(t)) { parts.push('?'); orderedParams.push(Number(t)); }
      else if (lw === 'true' || lw === 'false') { parts.push('?'); orderedParams.push(lw === 'true' ? 1 : 0); }
      else if (KW.has(lw)) parts.push(lw.toUpperCase());
      else if (['=', '==', '!=', '<>', '<', '>', '<=', '>=', '(', ')', ','].includes(t)) parts.push(t === '==' ? '=' : t);
      else if (cols.has(t)) parts.push(`"${t}"`);
      else throw new Error(`列がありません: ${table}.${t}（クエリ: ${query}）`);
    }
    // 「列 = ?」で値が null なら IS NULL に直す
    let w = parts.join(' ').replace(/(!=|<>) NULL\b/g, 'IS NOT NULL').replace(/= NULL\b/g, 'IS NULL');
    where.push(`(${w})`);
  }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  if (peek() === 'order') {
    next(); if (next() !== 'by') throw new Error(`order の後は by（クエリ: ${query}）`);
    const ords = [];
    while (i < toks.length && peek() !== 'limit') {
      const c = next();
      if (c === ',') continue;
      if (!cols.has(c)) throw new Error(`列がありません: ${table}.${c}（クエリ: ${query}）`);
      // 「列 = 値」で並べる（例 order by status = 'draft' desc: 下書きを先に）
      if (['=', '==', '!='].includes(peek())) {
        const op = next() === '!=' ? '!=' : '=';
        const lit = next();
        const val = lit === '\u0000' ? params[pi++] : /^'/.test(lit) ? lit.slice(1, -1).replace(/''/g, "'") : /^-?\d/.test(lit) ? Number(lit) : lit;
        orderedParams.push(val);
        let dir = 'ASC';
        if (peek() && /^(asc|desc)$/i.test(peek())) dir = next().toUpperCase();
        ords.push(`("${c}" ${op} ?) ${dir}`);
        continue;
      }
      let dir = 'ASC';
      if (peek() && /^(asc|desc)$/i.test(peek())) dir = next().toUpperCase();
      ords.push(`"${c}" ${dir}${dir === 'DESC' ? ' NULLS LAST' : ''}`);
    }
    sql += ' ORDER BY ' + ords.join(', ');
  }
  if (peek() === 'limit') { next(); const n = next(); sql += ` LIMIT ${n === '\u0000' ? Number(params[pi++]) | 0 : Number(n) | 0}`; }
  return { sql, params: orderedParams, table };
}

/** クエリの元の表の名前（変化の購読に使う） */
export function queryTable(query) { const m = /^\s*([a-z][a-z0-9_]*)/.exec(String(query)); return m ? m[1] : null; }
