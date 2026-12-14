import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';

// 本物の spec/ を使い、保存先とログだけ一時フォルダにする
export function tempConfig(over = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'brood-pc-test-'));
  const cfg = { ...loadConfig({ BROOD_STORE: path.join(dir, 'store'), BROOD_LOG_DIR: path.join(dir, 'logs'), BROOD_SECRET_FILE: path.join(dir, 'secret.local') }), ...over };
  cfg.runTest = over.runTest ?? path.join(dir, 'no-runner', 'run-test.mjs');
  return { cfg, dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
export const KEY = 'test-key-0123456789abcdef';
