// 式 `${...}` の評価器。eval / Function は使わない。小さな字句解析＋構文解析（Pratt）＋木の評価。
// 言葉: 数・文字列・真偽・null、名前の参照（a.b.c、a[0]）、四則と %、比較、&& || and or not !、??、三項 ?:、
//        関数呼び出し（許可した関数だけ）、時間の書き方（300ms・1.5s・2min・1h → ミリ秒の数）。
// DOM に依存しない（Node でも動く）。

const DUR = { ms: 1, s: 1000, min: 60000, h: 3600000, d: 86400000 };
const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);

function tokenize(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    // 数（時間の単位つきも）
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i;
      while (j < n && /[0-9_]/.test(src[j])) j++;
      if (src[j] === '.' && /[0-9]/.test(src[j + 1] || '')) { j++; while (j < n && /[0-9]/.test(src[j])) j++; }
      let num = Number(src.slice(i, j).replace(/_/g, ''));
      const m = /^(ms|min|s|h|d)(?![A-Za-z0-9_])/.exec(src.slice(j));
      if (m) { num *= DUR[m[1]]; j += m[1].length; }
      out.push({ t: 'num', v: num });
      i = j; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1, s = '';
      while (j < n && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < n) { const e = src[j + 1]; s += e === 'n' ? '\n' : e === 't' ? '\t' : e; j += 2; }
        else s += src[j++];
      }
      if (j >= n) throw new ExprError('文字列が閉じていません', src);
      out.push({ t: 'str', v: s });
      i = j + 1; continue;
    }
    if (/[A-Za-z_぀-ヿ一-鿿]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_぀-ヿ一-鿿]/.test(src[j])) j++;
      const w = src.slice(i, j);
      if (w === 'true' || w === 'false') out.push({ t: 'lit', v: w === 'true' });
      else if (w === 'null') out.push({ t: 'lit', v: null });
      else if (w === 'and') out.push({ t: 'op', v: '&&' });
      else if (w === 'or') out.push({ t: 'op', v: '||' });
      else if (w === 'not') out.push({ t: 'op', v: '!' });
      else out.push({ t: 'id', v: w });
      i = j; continue;
    }
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    if (['===', '!=='].includes(three)) { out.push({ t: 'op', v: three.slice(0, 2) }); i += 3; continue; }
    if (['==', '!=', '<=', '>=', '&&', '||', '??', '?.'].includes(two)) { out.push({ t: 'op', v: two === '?.' ? '.' : two }); i += 2; continue; }
    if ('+-*/%<>!?:.,()[]'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new ExprError(`使えない文字「${c}」`, src);
  }
  out.push({ t: 'eof' });
  return out;
}

export class ExprError extends Error {
  constructor(msg, src) { super(`${msg}（式: ${src}）`); this.name = 'ExprError'; }
}

const BP = { '?': 1, '??': 2, '||': 3, '&&': 4, '==': 5, '!=': 5, '<': 6, '>': 6, '<=': 6, '>=': 6, '+': 7, '-': 7, '*': 8, '/': 8, '%': 8 };

function parse(src) {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (v) => { const t = next(); if (t.t !== 'op' || t.v !== v) throw new ExprError(`「${v}」が要ります`, src); return t; };

  function nud(t) {
    if (t.t === 'num' || t.t === 'str' || t.t === 'lit') return { k: 'lit', v: t.v };
    if (t.t === 'id') return { k: 'id', name: t.v };
    if (t.t === 'op') {
      if (t.v === '(') { const e = expr(0); expect(')'); return e; }
      if (t.v === '!') return { k: 'not', a: expr(9) };
      if (t.v === '-') return { k: 'neg', a: expr(9) };
      if (t.v === '+') return expr(9);
      if (t.v === '[') {
        const items = [];
        if (!(peek().t === 'op' && peek().v === ']')) { do { items.push(expr(0)); } while (peek().v === ',' && next()); }
        expect(']');
        return { k: 'arr', items };
      }
    }
    throw new ExprError('式の形が正しくありません', src);
  }

  function postfix(left) {
    for (;;) {
      const t = peek();
      if (t.t === 'op' && t.v === '.') {
        next(); const name = next();
        if (name.t !== 'id' && name.t !== 'num') throw new ExprError('「.」の後に名前が要ります', src);
        left = { k: 'get', o: left, key: { k: 'lit', v: String(name.v) } };
      } else if (t.t === 'op' && t.v === '[') {
        next(); const key = expr(0); expect(']');
        left = { k: 'get', o: left, key };
      } else if (t.t === 'op' && t.v === '(') {
        next();
        const args = [];
        if (!(peek().t === 'op' && peek().v === ')')) { do { args.push(expr(0)); } while (peek().v === ',' && next()); }
        expect(')');
        left = { k: 'call', f: left, args };
      } else return left;
    }
  }

  function expr(rbp) {
    let left = postfix(nud(next()));
    for (;;) {
      const t = peek();
      if (t.t !== 'op') break;
      const bp = BP[t.v];
      if (bp === undefined || bp <= rbp) break;
      next();
      if (t.v === '?') {
        const a = expr(0); expect(':'); const b = expr(0);
        left = { k: 'cond', c: left, a, b };
      } else {
        const right = expr(bp);
        left = { k: 'bin', op: t.v, l: left, r: right };
      }
    }
    return left;
  }
  const tree = expr(0);
  if (peek().t !== 'eof') throw new ExprError('式の後ろに余分な物があります', src);
  return tree;
}

// 許可した関数。ctx.fns で足せる（試験の count・recall など）。
export const BUILTINS = {
  length: (x) => BUILTINS.len(x),
  len: (x) => (x == null ? 0 : Array.isArray(x) || typeof x === 'string' ? x.length : typeof x === 'object' ? Object.keys(x).length : 0),
  abs: Math.abs, min: Math.min, max: Math.max, round: (x, d = 0) => { const f = 10 ** d; return Math.round(x * f) / f; },
  floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt,
  str: (x) => (x == null ? '' : String(x)), num: (x) => Number(x),
  year: (d) => new Date(d).getFullYear(), month: (d) => new Date(d).getMonth() + 1, day: (d) => new Date(d).getDate(),
  date: (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; },
  hm: (d) => { const x = new Date(d); return `${x.getHours()}:${String(x.getMinutes()).padStart(2, '0')}`; },
  mmss: (sec) => { sec = Math.max(0, Math.round(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; },
  contains: (a, b) => (Array.isArray(a) ? a.includes(b) : String(a ?? '').includes(b)),
  coalesce: (...xs) => xs.find((x) => x != null) ?? null,
  // 月末・残り日数（「月末の夜に知らせる」など）
  days_in_month: (d) => { const x = new Date(d); return new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); },
  is_month_end: (d) => { const x = new Date(d); return x.getDate() === new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); },
  days_until: (d, from) => { const a = new Date(from ?? Date.now()); a.setHours(0, 0, 0, 0); const b = new Date(d); b.setHours(0, 0, 0, 0); return Math.round((b - a) / 86400000); },
  weekday: (d) => new Date(d).getDay(),
};

function getProp(o, key) {
  if (o == null) return undefined;
  if (typeof key !== 'string' && typeof key !== 'number') return undefined;
  if (FORBIDDEN.has(String(key))) return undefined;
  if (typeof o === 'string' && key === 'length') return o.length;
  if (typeof o !== 'object' && typeof o !== 'function') return undefined;
  if (Array.isArray(o) && key === 'length') return o.length;
  return Object.prototype.hasOwnProperty.call(o, key) ? o[key] : (o instanceof Map ? o.get(key) : undefined);
}

function evalNode(n, ctx) {
  switch (n.k) {
    case 'lit': return n.v;
    case 'arr': return n.items.map((x) => evalNode(x, ctx));
    case 'id': return ctx.resolve(n.name);
    case 'get': {
      // 名前の連鎖は ctx.resolvePath にまとめて渡す（実行系が出口の値を引く）
      const path = pathOf(n);
      if (path && ctx.resolvePath) return ctx.resolvePath(path);
      return getProp(evalNode(n.o, ctx), evalNode(n.key, ctx));
    }
    case 'call': {
      const name = n.f.k === 'id' ? n.f.name : pathOf(n.f)?.join('.');
      const fn = (ctx.fns && Object.prototype.hasOwnProperty.call(ctx.fns, name) && ctx.fns[name]) ||
        (Object.prototype.hasOwnProperty.call(BUILTINS, name) && BUILTINS[name]);
      if (typeof fn !== 'function') throw new ExprError(`使えない関数「${name}」`, ctx.src);
      if (fn.lazy) return fn(n.args, ctx, evalNode);
      return fn(...n.args.map((a) => evalNode(a, ctx)));
    }
    case 'not': return !truthy(evalNode(n.a, ctx));
    case 'neg': return -num(evalNode(n.a, ctx));
    case 'cond': return truthy(evalNode(n.c, ctx)) ? evalNode(n.a, ctx) : evalNode(n.b, ctx);
    case 'bin': {
      if (n.op === '&&') { const l = evalNode(n.l, ctx); return truthy(l) ? evalNode(n.r, ctx) : l; }
      if (n.op === '||') { const l = evalNode(n.l, ctx); return truthy(l) ? l : evalNode(n.r, ctx); }
      if (n.op === '??') { const l = evalNode(n.l, ctx); return l ?? evalNode(n.r, ctx); }
      const l = evalNode(n.l, ctx), r = evalNode(n.r, ctx);
      if (ctx.binHook) { const h = ctx.binHook(n.op, l, r); if (h !== undefined) return h; }
      switch (n.op) {
        case '+': return (typeof l === 'string' || typeof r === 'string') ? `${l ?? ''}${r ?? ''}` : num(l) + num(r);
        case '-': return num(l) - num(r);
        case '*': return num(l) * num(r);
        case '/': return num(r) === 0 ? null : num(l) / num(r);
        case '%': return num(r) === 0 ? null : num(l) % num(r);
        case '==': return looseEq(l, r);
        case '!=': return !looseEq(l, r);
        case '<': return l < r; case '>': return l > r; case '<=': return l <= r; case '>=': return l >= r;
      }
    }
  }
  throw new ExprError('評価できません', ctx.src);
}

function pathOf(n) {
  if (n.k === 'id') return [n.name];
  if (n.k === 'get' && n.key.k === 'lit') { const p = pathOf(n.o); return p ? [...p, String(n.key.v)] : null; }
  return null;
}
const num = (x) => (x == null || x === '' ? 0 : typeof x === 'boolean' ? +x : Number(x));
const looseEq = (a, b) => (a == null && b == null) || (a != null && b != null && (a === b || String(a) === String(b)));
export const truthy = (x) => !(x === false || x == null || x === 0 || x === '' || Number.isNaN(x) || (Array.isArray(x) && x.length === 0));

const cache = new Map();
export function compile(src) {
  let t = cache.get(src);
  if (!t) { t = parse(src); if (cache.size > 2000) cache.clear(); cache.set(src, t); }
  return t;
}

// 式 1 つを評価（${} なしの中身）
export function evaluate(src, ctx) {
  const tree = compile(String(src));
  return evalNode(tree, { ...ctx, src });
}

const TPL = /\$\{((?:[^{}'"]|'[^']*'|"[^"]*")*)\}/g;

// 文字列の中の ${...} を評価する。全体が 1 つの ${} なら値の型をそのまま返す。
export function interpolate(value, ctx) {
  if (typeof value !== 'string' || !value.includes('${')) return value;
  const whole = /^\$\{((?:[^{}'"]|'[^']*'|"[^"]*")*)\}$/.exec(value);
  if (whole) return evaluate(whole[1], ctx);
  return value.replace(TPL, (_, e) => { const v = evaluate(e, ctx); return v == null ? '' : typeof v === 'number' ? fmtNum(v) : String(v); });
}

function fmtNum(v) { return Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100); }

// 設定値の木を丸ごと解決（オブジェクト・配列の中の ${} も）
export function resolveDeep(v, ctx) {
  if (typeof v === 'string') return interpolate(v, ctx);
  if (Array.isArray(v)) return v.map((x) => resolveDeep(x, ctx));
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = resolveDeep(v[k], ctx); return o; }
  return v;
}

// 式の中で参照している名前（先頭）を集める（依存の計算・検査用）
export function referencedRoots(src) {
  const out = new Set();
  const walk = (n) => {
    if (!n) return;
    if (n.k === 'id') out.add(n.name);
    for (const k of ['a', 'b', 'c', 'l', 'r', 'o', 'key', 'f']) if (n[k]) walk(n[k]);
    if (n.items) n.items.forEach(walk);
    if (n.args) n.args.forEach(walk);
  };
  try { walk(compile(src)); } catch { /* 検査は別 */ }
  return [...out];
}
