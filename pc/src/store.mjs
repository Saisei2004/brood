// 行の控え（sync）・スマホへの依頼（inbox）・学習の依頼（models/jobs）
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { APP_ID, ensureDir, need, newId, readJson, writeJson } from './util.mjs';

const TABLE = /^[a-z][a-z0-9_]{0,63}(\.[a-z][a-z0-9_]{0,63})?$/;

export class Sync {
  constructor(cfg) { this.root = ensureDir(path.join(cfg.store, 'sync')); }

  // 本文: {rows: [...]} か 行の配列 か 1 行。各行に id（ULID など）を入れる。
  push(app, table, body) {
    need(APP_ID.test(String(app)), 'app の形が違います（例: journal）');
    need(TABLE.test(String(table)), 'table は英小文字・数字・_（例: entries、base.places）');
    const rows = Array.isArray(body) ? body : Array.isArray(body?.rows) ? body.rows : body && typeof body === 'object' ? [body] : null;
    need(rows && rows.length, 'rows が空です');
    need(rows.length <= 5000, '1 回 5000 行まで');
    need(rows.every(r => r && typeof r === 'object' && (typeof r.id === 'string' || typeof r.id === 'number')), 'どの行にも id が要ります');
    const file = path.join(ensureDir(path.join(this.root, app)), `${table}.jsonl`);
    const at = new Date().toISOString();
    appendFileSync(file, rows.map(r => JSON.stringify({ received_at: at, deleted: !!body?.deleted, row: r })).join('\n') + '\n');
    return { ok: true, accepted: rows.length, ids: rows.map(r => r.id), stored_at: at, delete_ok: true };
  }

  // 取り戻し: 行ごとの最新（since より後に届いたものだけ）
  pull(app, table, { since } = {}) {
    need(APP_ID.test(String(app)) && TABLE.test(String(table)), 'app か table の形が違います');
    let text = '';
    try { text = readFileSync(path.join(this.root, app, `${table}.jsonl`), 'utf8'); } catch { return { rows: [] }; }
    const latest = new Map();
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      const e = JSON.parse(line);
      if (since && e.received_at <= since) continue;
      latest.set(String(e.row.id), e);
    }
    return { rows: [...latest.values()].map(e => ({ ...e.row, _received_at: e.received_at, _deleted: e.deleted || undefined })) };
  }

  tables() {
    const out = {};
    try { for (const a of readdirSync(this.root)) out[a] = readdirSync(path.join(this.root, a)).filter(f => f.endsWith('.jsonl')).map(f => f.slice(0, -6)); } catch {}
    return out;
  }
}

export class Inbox {
  constructor(cfg) { this.root = ensureDir(path.join(cfg.store, 'inbox')); }

  add({ app, kind = 'capture', message, target, count, hint, expires_in_h = 72 }) {
    need(APP_ID.test(String(app ?? '')), 'app は小アプリの id');
    need(['capture', 'capture_now', 'measure_now', 'label', 'note'].includes(kind), 'kind は capture・capture_now・measure_now・label・note のどれか');
    need(typeof message === 'string' && message.trim() && message.length <= 300, 'message（スマホに出す文、300 字まで）が要ります');
    const id = newId('req-');
    const item = { id, app, kind, message: message.trim(), target, count, hint, status: 'pending',
      created_at: new Date().toISOString(), expires_at: new Date(Date.now() + expires_in_h * 3600e3).toISOString() };
    writeJson(path.join(this.root, `${id}.json`), item);
    return item;
  }

  list({ app, status = 'pending' } = {}) {
    const now = new Date().toISOString();
    let items = [];
    try { items = readdirSync(this.root).filter(f => f.endsWith('.json')).map(f => readJson(path.join(this.root, f))).filter(Boolean); } catch {}
    return items
      .map(i => (i.status === 'pending' && i.expires_at < now ? { ...i, status: 'expired' } : i))
      .filter(i => (!app || i.app === app) && (status === 'all' || i.status === status))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  ack(id, { status = 'done', recording_id, note } = {}) {
    need(/^req-[0-9]{14}-[0-9a-f]{8}$/.test(String(id)), 'id の形が違います');
    need(['done', 'declined', 'seen'].includes(status), 'status は done・declined・seen');
    const p = path.join(this.root, `${id}.json`);
    const item = readJson(p);
    need(item, `依頼 ${id} がありません`, 404);
    Object.assign(item, { status, recording_id, note, answered_at: new Date().toISOString() });
    writeJson(p, item);
    return item;
  }
}

export class Models {
  constructor(cfg) { this.jobs = ensureDir(path.join(cfg.store, 'models', 'jobs')); }

  train({ name, task, recordings = [], labels_from = 'speech', base, targets = ['coreml'], params = {} }) {
    need(/^[a-z][a-z0-9_-]{1,47}$/.test(String(name ?? '')), 'name はモデル名（英小文字・数字・_ -、例: plate_detector）');
    need(['image_classify', 'object_detect', 'sound_classify', 'pose_classify', 'embedding', 'tabular'].includes(task), 'task は image_classify・object_detect・sound_classify・pose_classify・embedding・tabular のどれか');
    need(Array.isArray(recordings) && recordings.length, 'recordings（学習に使う録画の id の配列）が要ります');
    need(targets.every(t => ['coreml', 'litert'].includes(t)), 'targets は coreml・litert');
    const id = newId('job-');
    const job = { id, name, task, recordings: recordings.map(r => String(r).replace(/^rec:\/\//, '')), labels_from, base, targets, params,
      status: 'queued', created_at: new Date().toISOString(),
      note: '雛形: まだ学習器は動いていません。README の「モデル学習」の手順で手動で回すか、学習器を足す' };
    writeJson(path.join(this.jobs, `${id}.json`), job);
    return job;
  }

  status(id) {
    if (id) {
      need(/^job-[0-9]{14}-[0-9a-f]{8}$/.test(String(id)), 'job_id の形が違います');
      const j = readJson(path.join(this.jobs, `${id}.json`));
      need(j, `学習の依頼 ${id} がありません`, 404);
      return j;
    }
    let jobs = [];
    try { jobs = readdirSync(this.jobs).filter(f => f.endsWith('.json')).map(f => readJson(path.join(this.jobs, f))).filter(Boolean); } catch {}
    return { jobs: jobs.sort((a, b) => b.created_at.localeCompare(a.created_at)).map(({ id, name, task, status, created_at }) => ({ id, name, task, status, created_at })) };
  }
}
