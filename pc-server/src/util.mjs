import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const APP_ID = /^[a-z][a-z0-9_-]{0,31}$/;          // スキーマの meta.id とそろえる（1 字から許す）
export const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;  // 録画名・表名・試験 id など
export const SHA256 = /^[0-9a-f]{64}$/;

export class UserError extends Error {
  constructor(message, status = 400, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

export function need(cond, msg, status = 400, extra) { if (!cond) throw new UserError(msg, status, extra); }

export function newId(prefix = '') {
  const t = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);  // 20261213093000
  return `${prefix}${t}-${randomBytes(4).toString('hex')}`;
}

export function ensureDir(d) { mkdirSync(d, { recursive: true }); return d; }

export function readJson(p, fallback) {
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fallback; }
}

export function writeJson(p, v) {
  ensureDir(path.dirname(p));
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 2) + '\n', 'utf8');
  renameSync(tmp, p);
}

export function sha256Buf(b) { return createHash('sha256').update(b).digest('hex'); }

export function sha256File(p) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    createReadStream(p).on('data', d => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

// 均等に間引いて最大 n 個にする（先頭と末尾は残す）
export function thin(arr, n) {
  if (arr.length <= n) return arr;
  if (n <= 1) return [arr[0]];
  const out = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.round(i * (arr.length - 1) / (n - 1))]);
  return out;
}

export function exists(p) { return existsSync(p); }
