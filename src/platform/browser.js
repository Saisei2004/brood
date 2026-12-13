// ブラウザ用の土台: sql.js の読み込み、共有パックの取得、スクリプト部品の箱（Worker）。
// Node 側は src/platform/node.js。実行系（src/core）はどちらでも同じに動く。

let sqlPromise = null;
export function loadSql() {
  if (sqlPromise) return sqlPromise;
  sqlPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/node_modules/sql.js/dist/sql-wasm-browser.js';
    s.onload = () => globalThis.initSqlJs({ locateFile: (f) => `/node_modules/sql.js/dist/${f.replace('sql-wasm.wasm', 'sql-wasm-browser.wasm')}` }).then(resolve, reject);
    s.onerror = () => reject(new Error('sql.js を読めません'));
    document.head.append(s);
  });
  return sqlPromise;
}

const packCache = new Map();
export function createBrowserPlatform() {
  return {
    async loadPack(path) {
      const url = `/${path.replace(/@.*$/, '')}.json`;
      if (!packCache.has(url)) packCache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`共有パックがありません: ${path}`); return r.json(); }));
      return packCache.get(url);
    },
    script: workerScriptHost(),
  };
}

/** 逃げ道のスクリプトを Worker で動かす。DOM・ネットは使えない（fetch 等は消してから実行）。初回 1.5 秒・以降 200ms で打ち切り */
function workerScriptHost() {
  const src = `
    self.fetch = undefined; self.XMLHttpRequest = undefined; self.WebSocket = undefined; self.importScripts = undefined;
    const fns = {};
    self.onmessage = (e) => {
      const { id, name, code, input } = e.data;
      try {
        if (!fns[name]) fns[name] = (new Function(code + '; return run;'))();
        self.postMessage({ id, out: fns[name](input) });
      } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
    };`;
  let worker = null, seq = 0;
  const waiting = new Map();
  const boot = () => {
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (!w) return; waiting.delete(e.data.id); clearTimeout(w.timer); e.data.error ? w.reject(new Error(e.data.error)) : w.resolve(e.data.out); };
  };
  return {
    run(name, code, input) {
      if (!worker) boot();
      const id = ++seq;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waiting.delete(id); worker.terminate(); worker = null; reject(new Error(`スクリプト ${name} が時間の上限を超えました`)); }, seq === 1 ? 1500 : 200);
        waiting.set(id, { resolve, reject, timer });
        worker.postMessage({ id, name, code, input: JSON.parse(JSON.stringify(input ?? {})) });
      });
    },
  };
}
