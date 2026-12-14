// Node 用の土台（試験の実行器が使う）。共有パックの読み込みとスクリプト部品の箱（vm）。
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

export async function loadSql() {
  const require = createRequire(import.meta.url);
  const initSqlJs = require('sql.js');
  return initSqlJs();
}

export function createNodePlatform({ mockRoot }) {
  const compiled = new Map();
  return {
    async loadPack(path) {
      const f = join(mockRoot, path.replace(/@.*$/, '') + '.json');
      if (!existsSync(f)) throw new Error(`共有パックがありません: ${path}`);
      return JSON.parse(readFileSync(f, 'utf8'));
    },
    script: {
      // 逃げ道のスクリプトは別の文脈で、時間の上限つきで動かす（DOM・ネット・ファイルは無い）
      run(name, code, input) {
        let ctx = compiled.get(name);
        if (!ctx) { ctx = vm.createContext({}); vm.runInContext(code, ctx, { timeout: 50 }); compiled.set(name, ctx); }
        ctx.__in = JSON.parse(JSON.stringify(input ?? {}));
        return JSON.parse(JSON.stringify(vm.runInContext('run(__in)', ctx, { timeout: 20 }) ?? null));
      },
    },
  };
}
