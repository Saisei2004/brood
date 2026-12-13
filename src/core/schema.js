// JSON Schema（draft 2020-12）の小さな検査器。spec/app-definition.schema.json が使う語だけを実装する:
// $ref(#/$defs/..) type enum const pattern required properties additionalProperties patternProperties
// propertyNames anyOf allOf not if/then items minItems maxItems minLength maxLength minimum minProperties maxProperties
// DOM 非依存。

export function createValidator(schema) {
  const reCache = new Map();
  const re = (p) => { let r = reCache.get(p); if (!r) { r = new RegExp(p, 'u'); reCache.set(p, r); } return r; };
  const deref = (ref) => {
    if (!ref.startsWith('#/')) throw new Error('外部の $ref は扱えません: ' + ref);
    return ref.slice(2).split('/').reduce((o, k) => o[k.replace(/~1/g, '/').replace(/~0/g, '~')], schema);
  };
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
  const isType = (v, t) => {
    const a = typeOf(v);
    if (t === 'number') return a === 'number' || a === 'integer';
    return a === t;
  };

  function v(s, x, path, errs) {
    if (s === true || s === undefined) return true;
    if (s === false) { errs.push({ path, msg: 'ここには何も書けません' }); return false; }
    let ok = true;
    const fail = (msg) => { errs.push({ path, msg }); ok = false; };
    if (s.$ref) { if (!v(deref(s.$ref), x, path, errs)) ok = false; }
    if (s.type !== undefined) {
      const ts = Array.isArray(s.type) ? s.type : [s.type];
      if (!ts.some((t) => isType(x, t))) fail(`型が違います（${ts.join('|')} が要ります）`);
    }
    if (s.const !== undefined && JSON.stringify(s.const) !== JSON.stringify(x)) fail(`値は ${JSON.stringify(s.const)} だけです`);
    if (s.enum && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(x))) fail(`使えない値「${x}」（${s.enum.slice(0, 12).join(' / ')}${s.enum.length > 12 ? ' …' : ''}）`);
    if (typeof x === 'string') {
      if (s.pattern && !re(s.pattern).test(x)) fail(`形が違います「${x.length > 40 ? x.slice(0, 40) + '…' : x}」`);
      if (s.minLength !== undefined && [...x].length < s.minLength) fail(`${s.minLength} 字以上にしてください`);
      if (s.maxLength !== undefined && [...x].length > s.maxLength) fail(`${s.maxLength} 字以内にしてください`);
    }
    if (typeof x === 'number' && s.minimum !== undefined && x < s.minimum) fail(`${s.minimum} 以上にしてください`);
    if (Array.isArray(x)) {
      if (s.minItems !== undefined && x.length < s.minItems) fail(`${s.minItems} 個以上要ります`);
      if (s.maxItems !== undefined && x.length > s.maxItems) fail(`${s.maxItems} 個までです`);
      if (s.items) x.forEach((it, i) => { if (!v(s.items, it, `${path}[${i}]`, errs)) ok = false; });
    }
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      const keys = Object.keys(x);
      if (s.minProperties !== undefined && keys.length < s.minProperties) fail(`${s.minProperties} 個以上の鍵が要ります`);
      if (s.maxProperties !== undefined && keys.length > s.maxProperties) fail(`鍵は ${s.maxProperties} 個までです`);
      if (s.required) for (const r of s.required) if (!(r in x)) fail(`「${r}」が要ります`);
      for (const k of keys) {
        const sub = `${path}.${k}`;
        if (s.propertyNames && !v(s.propertyNames, k, sub, errs)) ok = false;
        let matched = false;
        if (s.properties && Object.prototype.hasOwnProperty.call(s.properties, k)) { matched = true; if (!v(s.properties[k], x[k], sub, errs)) ok = false; }
        if (s.patternProperties) for (const [p, ps] of Object.entries(s.patternProperties)) if (re(p).test(k)) { matched = true; if (!v(ps, x[k], sub, errs)) ok = false; }
        if (!matched && s.additionalProperties !== undefined) {
          if (s.additionalProperties === false) { errs.push({ path: sub, msg: `知らない鍵「${k}」` }); ok = false; }
          else if (!v(s.additionalProperties, x[k], sub, errs)) ok = false;
        }
      }
    }
    if (s.allOf) for (const a of s.allOf) if (!v(a, x, path, errs)) ok = false;
    if (s.anyOf) {
      const trials = s.anyOf.map((a) => { const e = []; return { ok: v(a, x, path, e), e }; });
      if (!trials.some((t) => t.ok)) {
        // 一番深くまで合った枝の誤りを出す（読みやすさのため）
        const best = trials.sort((a, b) => depth(b.e) - depth(a.e) || a.e.length - b.e.length)[0];
        errs.push(...best.e); ok = false;
      }
    }
    if (s.not) { const e = []; if (v(s.not, x, path, e)) fail('この形は使えません'); }
    if (s.if) {
      const e = [];
      if (v(s.if, x, path, e)) { if (s.then && !v(s.then, x, path, errs)) ok = false; }
      else if (s.else && !v(s.else, x, path, errs)) ok = false;
    }
    return ok;
  }
  const depth = (e) => Math.max(0, ...e.map((x) => x.path.split(/[.[]/).length));

  return function validate(doc) {
    const errors = [];
    v(schema, doc, '$', errors);
    // 同じ場所・同じ文の重複を除く
    const seen = new Set();
    return { ok: errors.length === 0, errors: errors.filter((e) => { const k = e.path + e.msg; if (seen.has(k)) return false; seen.add(k); return true; }) };
  };
}
