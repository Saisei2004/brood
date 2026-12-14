// 録画の受け取り（分割・再開・sha256 検証）と、AI に見せる概要づくり。
import { appendFileSync, copyFileSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { readMcap, isMcap } from './mcap.mjs';
import { APP_ID, NAME, SHA256, UserError, ensureDir, exists, need, newId, readJson, sha256Buf, sha256File, thin, writeJson } from './util.mjs';

const MAX_SIZE = 20 * 1024 ** 3;                 // 1 録画 20GB まで
const CHUNK_HINT = 4 * 1024 * 1024;
const VIDEO = /\.(mp4|mov|m4v)$/i;
const IMAGE = /\.(jpe?g|png|heic)$/i;

export class Recordings {
  constructor(cfg) {
    this.root = ensureDir(path.join(cfg.store, 'recordings'));
    this.uploads = ensureDir(path.join(this.root, '_uploads'));
    this.ffmpeg = process.env.DODAI_FFMPEG || 'ffmpeg';
  }

  // ---------- 受け取り ----------
  init(body) {
    need(body && typeof body === 'object', '本文は JSON の物にしてください');
    const { app, kind = 'mcap', size, sha256, meta = {}, recording_id, content_base64 } = body;
    let { name, filename } = body;
    need(SHA256.test(String(sha256 || '')), 'sha256 は 64 字の小文字 16 進で送ってください');
    need(['mcap', 'json', 'file'].includes(kind), 'kind は mcap・json・file のどれか');
    if (recording_id) {
      need(this.#dir(recording_id), `添付先の録画 ${recording_id} がありません`, 404);
      need(filename && NAME.test(filename), '添付には filename（英数字と _ . -）が要ります');
    } else {
      need(APP_ID.test(String(app || '')), 'app は小アプリの id（例: pose_fitness）');
      name = name || newId('rec-');
      need(NAME.test(name), 'name は英数字と _ . - で 80 字まで');
    }
    filename = filename || (kind === 'json' ? 'data.json' : kind === 'mcap' ? 'data.mcap' : 'data.bin');
    need(NAME.test(filename), 'filename は英数字と _ . - だけ');

    // 同じ中身を受け取り済みなら受領を返し直す（受領が届かず再送した場合）
    const done = this.#findBySha(sha256);
    if (done) return { done: true, receipt: this.#receipt(done, sha256) };

    if (content_base64 !== undefined) {
      const buf = Buffer.from(String(content_base64), 'base64');
      need(sha256Buf(buf) === sha256, 'sha256 が中身と合いません', 422);
      const up = this.#newUpload({ app, name, kind, filename, size: buf.length, sha256, meta, recording_id });
      writeFileSync(path.join(this.uploads, up.upload_id, 'part'), buf);
      return this.complete(up.upload_id);
    }

    const n = Number(size);
    need(Number.isInteger(n) && n > 0 && n <= MAX_SIZE, 'size はバイト数の整数（20GB まで）');
    // 同じ sha256 の途中の受け取りがあれば続きから
    for (const id of this.#listDirs(this.uploads)) {
      const st = readJson(path.join(this.uploads, id, 'init.json'));
      if (st && st.sha256 === sha256) return this.status(id);
    }
    const up = this.#newUpload({ app, name, kind, filename, size: n, sha256, meta, recording_id });
    return this.status(up.upload_id);
  }

  status(uploadId) {
    const st = this.#upload(uploadId);
    const received = this.#partSize(uploadId);
    return { upload_id: uploadId, size: st.size, received, done: false, chunk_size: CHUNK_HINT,
      next: received < st.size ? `PUT /v1/recordings/uploads/${uploadId}?offset=${received}` : `POST /v1/recordings/uploads/${uploadId}/complete` };
  }

  putChunk(uploadId, offset, buf) {
    const st = this.#upload(uploadId);
    const received = this.#partSize(uploadId);
    need(Number.isInteger(offset) && offset >= 0, 'offset はバイト位置の整数');
    need(offset === received, `offset が合いません。${received} から送ってください`, 409, { received });
    need(received + buf.length <= st.size, `size（${st.size}）を超えています`, 400, { received });
    appendFileSync(path.join(this.uploads, uploadId, 'part'), buf);
    return this.status(uploadId);
  }

  async complete(uploadId) {
    const st = this.#upload(uploadId);
    const part = path.join(this.uploads, uploadId, 'part');
    const received = this.#partSize(uploadId);
    need(received === st.size, `まだ ${received}/${st.size} バイトです`, 409, { received });
    const got = await sha256File(part);
    if (got !== st.sha256) {
      writeFileSync(part, '');                     // 壊れた分は捨てて最初から
      throw new UserError(`sha256 が合いません（受け取った中身 ${got}）。最初から送り直してください`, 422, { received: 0 });
    }
    let id = st.recording_id;
    if (!id) {
      let name = st.name, i = 2;
      while (exists(path.join(this.root, st.app, name))) name = `${st.name}-${i++}`;
      id = `${st.app}/${name}`;
    }
    const dir = ensureDir(path.join(this.root, ...id.split('/')));
    let filename = st.filename, i = 2;
    while (exists(path.join(dir, filename))) filename = filename.replace(/(\.[^.]*)?$/, m => `-${i++}${m}`);
    renameSync(part, path.join(dir, filename));
    rmSync(path.join(this.uploads, uploadId), { recursive: true, force: true });

    const meta = readJson(path.join(dir, 'meta.json'), null) || {
      id, app: id.split('/')[0], name: id.split('/')[1], received_at: new Date().toISOString(), meta: st.meta || {}, files: [],
    };
    meta.files.push({ name: filename, kind: st.kind, size: st.size, sha256: st.sha256, received_at: new Date().toISOString() });
    writeJson(path.join(dir, 'meta.json'), meta);
    try { this.#extractFrames(dir, filename, st.kind); } catch (e) { meta.note = `代表フレームの取り出しに失敗: ${e.message}`; writeJson(path.join(dir, 'meta.json'), meta); }
    return { done: true, receipt: this.#receipt(id, st.sha256) };
  }

  // ---------- 一覧と概要 ----------
  list({ app, limit = 50 } = {}) {
    const out = [];
    for (const a of this.#listDirs(this.root).filter(d => d !== '_uploads')) {
      if (app && a !== app) continue;
      for (const n of this.#listDirs(path.join(this.root, a))) {
        const m = readJson(path.join(this.root, a, n, 'meta.json'));
        if (!m) continue;
        out.push({ id: m.id, uri: `rec://${m.id}`, received_at: m.received_at,
          files: m.files.map(f => `${f.name} (${f.kind}, ${f.size}B)`), labels: m.meta?.labels ?? m.meta?.label ?? undefined,
          frames: this.#frames(path.join(this.root, a, n)).length });
      }
    }
    out.sort((x, y) => String(y.received_at).localeCompare(String(x.received_at)));
    return { count: out.length, recordings: out.slice(0, limit) };
  }

  get(idOrUri, { topics, from_ms, to_ms, max_points = 40, frames = 6 } = {}) {
    const id = String(idOrUri).replace(/^rec:\/\//, '');
    const dir = this.#dir(id);
    need(dir, `録画 ${id} がありません。recordings_list で id を確かめてください`, 404);
    const meta = readJson(path.join(dir, 'meta.json'));
    const win = { topics: topics?.length ? new Set(topics) : null, from: from_ms ?? -Infinity, to: to_ms ?? Infinity, max: Math.max(2, Math.min(500, max_points)) };
    const files = [];
    for (const f of meta.files) {
      const p = path.join(dir, f.name);
      if (f.kind === 'mcap' || /\.mcap$/i.test(f.name)) files.push({ file: f.name, ...summarizeMcap(readFileSync(p), win) });
      else if (f.kind === 'json' || /\.json$/i.test(f.name)) files.push({ file: f.name, ...summarizeJson(readFileSync(p, 'utf8'), win) });
      else files.push({ file: f.name, size: f.size, path: p });
    }
    let fr = this.#frames(dir);
    if (!fr.length) fr = this.#framesFromVideo(dir, meta);
    return { id, uri: `rec://${id}`, dir, received_at: meta.received_at, meta: meta.meta, note: meta.note,
      files, frames: (frames > 0 ? thin(fr, frames) : []).map(f => ({ t_ms: f.t, path: f.path })), frames_total: fr.length };
  }

  // ---------- 内部 ----------
  #newUpload(st) {
    const upload_id = newId('up-');
    ensureDir(path.join(this.uploads, upload_id));
    writeJson(path.join(this.uploads, upload_id, 'init.json'), { ...st, created_at: new Date().toISOString() });
    writeFileSync(path.join(this.uploads, upload_id, 'part'), '');
    return { upload_id };
  }
  #upload(id) {
    need(/^up-[0-9]{14}-[0-9a-f]{8}$/.test(String(id)), 'upload_id の形が違います');
    const st = readJson(path.join(this.uploads, id, 'init.json'));
    need(st, `受け取り ${id} がありません（完了済みか期限切れ）`, 404);
    return st;
  }
  #partSize(id) { try { return statSync(path.join(this.uploads, id, 'part')).size; } catch { return 0; } }
  #listDirs(d) { try { return readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); } catch { return []; } }
  #dir(id) {
    const [a, n, ...rest] = String(id).split('/');
    if (rest.length || !APP_ID.test(a || '') || !NAME.test(n || '')) return null;
    const d = path.join(this.root, a, n);
    return exists(path.join(d, 'meta.json')) ? d : null;
  }
  #findBySha(sha) {
    for (const a of this.#listDirs(this.root).filter(d => d !== '_uploads'))
      for (const n of this.#listDirs(path.join(this.root, a))) {
        const m = readJson(path.join(this.root, a, n, 'meta.json'));
        if (m?.files?.some(f => f.sha256 === sha)) return m.id;
      }
    return null;
  }
  #receipt(id, sha) {
    const m = readJson(path.join(this.#dir(id), 'meta.json'));
    const f = m.files.find(x => x.sha256 === sha);
    return { recording_id: id, uri: `rec://${id}`, file: f.name, sha256: sha, size: f.size, stored_at: f.received_at, delete_ok: true };
  }
  #frames(dir) {
    const fd = path.join(dir, 'frames');
    let names = [];
    try { names = readdirSync(fd).filter(n => IMAGE.test(n)).sort(); } catch {}
    return names.map(n => ({ t: Number((/^f_(\d+)/.exec(n) || [])[1] ?? NaN), path: path.join(fd, n) }))
      .map(f => ({ ...f, t: Number.isFinite(f.t) ? f.t : null }));
  }
  #extractFrames(dir, filename, kind) {
    const p = path.join(dir, filename);
    const fd = path.join(dir, 'frames');
    if (kind === 'json' || /\.json$/i.test(filename)) {
      const doc = JSON.parse(readFileSync(p, 'utf8'));
      for (const [i, f] of (doc.frames || []).entries()) {
        if (!f?.jpeg_base64) continue;
        ensureDir(fd);
        writeFileSync(path.join(fd, `f_${String(Math.round(f.t ?? i)).padStart(9, '0')}.jpg`), Buffer.from(f.jpeg_base64, 'base64'));
      }
    } else if (kind === 'mcap' || /\.mcap$/i.test(filename)) {
      const buf = readFileSync(p);
      if (!isMcap(buf)) return;
      const m = readMcap(buf);
      const t0 = firstTime(buf);
      for (const [i, a] of m.attachments.entries()) {
        if (!/^image\//.test(a.mediaType) && !IMAGE.test(a.name)) continue;
        ensureDir(fd);
        const t = t0 != null && a.logTime >= t0 ? Number((a.logTime - t0) / 1000000n) : 0;
        const ext = /png/.test(a.mediaType) || /\.png$/i.test(a.name) ? 'png' : 'jpg';
        writeFileSync(path.join(fd, `f_${String(t).padStart(9, '0')}_${String(i).padStart(3, '0')}.${ext}`), a.data);
      }
    } else if (IMAGE.test(filename)) {
      ensureDir(fd);
      copyFileSync(p, path.join(fd, filename));
    }
  }
  #framesFromVideo(dir, meta) {
    const v = meta.files.find(f => VIDEO.test(f.name));
    if (!v) return [];
    const fd = ensureDir(path.join(dir, 'frames'));
    const r = spawnSync(this.ffmpeg, ['-loglevel', 'error', '-i', path.join(dir, v.name), '-vf', 'fps=1,scale=640:-2', '-frames:v', '120', path.join(fd, 'v_%04d.jpg')], { timeout: 120000 });
    if (r.error || r.status !== 0) return [];
    return readdirSync(fd).filter(n => /^v_\d+\.jpg$/.test(n)).sort()
      .map(n => ({ t: (Number(/\d+/.exec(n)[0]) - 1) * 1000, path: path.join(fd, n) }));
  }
}

function firstTime(buf) {
  let t0 = null;
  readMcap(buf, { onMessage: m => { if (t0 === null || m.logTime < t0) t0 = m.logTime; } });
  return t0;
}

// 1 本の系列（{t, ...値}）を数え・範囲・数値の要約・間引いた点にする
function seriesSummary(samples, win) {
  const inWin = samples.filter(s => s.t >= win.from && s.t <= win.to);
  const num = {};
  for (const s of inWin) for (const [k, v] of Object.entries(s.v ?? {})) {
    if (typeof v !== 'number') continue;
    const n = (num[k] ||= { min: v, max: v, sum: 0, n: 0 });
    n.min = Math.min(n.min, v); n.max = Math.max(n.max, v); n.sum += v; n.n++;
  }
  const stats = Object.fromEntries(Object.entries(num).map(([k, n]) => [k, { min: n.min, max: n.max, mean: +(n.sum / n.n).toFixed(4) }]));
  return {
    count: samples.length, in_window: inWin.length,
    t_ms: samples.length ? [samples[0].t, samples.at(-1).t] : null,
    stats: Object.keys(stats).length ? stats : undefined,
    points: thin(inWin, win.max).map(s => ({ t: s.t, ...clip(s.v) })),
  };
}

// 大きな値（画像の base64・長い配列）は概要に出さない
function clip(v) {
  if (v === null || typeof v !== 'object') return { v };
  const o = {};
  for (const [k, x] of Object.entries(v)) {
    if (typeof x === 'string' && x.length > 200) o[k] = `<文字 ${x.length} 字>`;
    else if (Array.isArray(x) && JSON.stringify(x).length > 400) o[k] = `<配列 ${x.length} 個>`;
    else o[k] = x;
  }
  return o;
}

export function summarizeMcap(buf, win) {
  if (!isMcap(buf)) return { error: 'MCAP ではありません' };
  const series = {};
  let t0 = null;
  const raw = [];
  const m = readMcap(buf, { onMessage: msg => { raw.push(msg); if (t0 === null || msg.logTime < t0) t0 = msg.logTime; } });
  for (const msg of raw) {
    const ch = m.channels[msg.channelId];
    const topic = ch?.topic ?? `#${msg.channelId}`;
    if (win.topics && !win.topics.has(topic)) { (series[topic] ||= { skipped: 0 }).skipped++; continue; }
    let v;
    if (ch?.messageEncoding === 'json') { try { v = JSON.parse(msg.data.toString('utf8')); } catch { v = `<JSON でない ${msg.data.length}B>`; } }
    else v = `<${ch?.messageEncoding || '?'} ${msg.data.length}B>`;
    (series[topic] ||= []).push({ t: Number((msg.logTime - t0) / 1000000n), v });
  }
  const topics = {};
  for (const [topic, s] of Object.entries(series)) {
    const ch = Object.values(m.channels).find(c => c.topic === topic);
    const head = { encoding: ch?.messageEncoding, schema: ch ? m.schemas[ch.schemaId]?.name : undefined };
    topics[topic] = Array.isArray(s) ? { ...head, ...seriesSummary(s, win) } : { ...head, count: s.skipped, omitted: true };
  }
  return {
    format: 'mcap', messages: m.messages, topics,
    attachments: m.attachments.map(a => ({ name: a.name, media_type: a.mediaType, size: a.data.length })),
    unsupported: m.compressedChunks ? `圧縮チャンク ${m.compressedChunks} 個（${m.compressions.join(',')}）は未対応で読んでいません` : undefined,
  };
}

// JSON の束（dodai-rec/1）: { format, app, started_at, streams: {topic: {kind, samples: [{t, ...}]}}, labels: [{t, text}], frames: [{t, jpeg_base64}] }
// 平らな形 { events: [{t, topic, ...}] } も受ける。
export function summarizeJson(text, win) {
  let doc;
  try { doc = JSON.parse(text); } catch (e) { return { error: `JSON として読めません: ${e.message}` }; }
  const series = {};
  const kinds = {};
  for (const [topic, s] of Object.entries(doc.streams || {})) {
    kinds[topic] = s.kind;
    series[topic] = (s.samples || []).map(({ t, ...v }) => ({ t: Number(t), v }));
  }
  for (const e of doc.events || []) {
    const { t, topic = 'events', ...v } = e;
    (series[topic] ||= []).push({ t: Number(t), v });
  }
  if (doc.labels) series.labels = doc.labels.map(({ t, ...v }) => ({ t: Number(t), v }));
  const topics = {};
  for (const [topic, s] of Object.entries(series)) {
    if (win.topics && !win.topics.has(topic)) { topics[topic] = { kind: kinds[topic], count: s.length, omitted: true }; continue; }
    s.sort((a, b) => a.t - b.t);
    topics[topic] = { kind: kinds[topic], ...seriesSummary(s, win) };
  }
  return { format: doc.format || 'json', app: doc.app, started_at: doc.started_at, duration_ms: doc.duration_ms, topics, frames_in_file: (doc.frames || []).length };
}
