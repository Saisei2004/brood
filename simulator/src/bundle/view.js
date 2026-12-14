// コード小アプリ（brood-bundle/1）を土台の中で動かす。別の生まれ（sandbox・allow-same-origin なし）の枠に入れ、
// 中からの頼み（window.brood → postMessage）に土台が答える。ネットワークには出させない（CSP connect-src 'none'）。
// 橋の中身は sdk/brood-sdk.js、決まりは docs/advanced.md。
import { h } from '../ui/dom.js';
import { openDialog, showToast } from '../ui/overlays.js';
import { openPhotoPicker } from '../ui/photo-picker.js';
import { imageUrl } from '../core/image.js';
import { BLE_DEVICES, Nearby, bleChar, bleFind, nfcSheet, shareSheet } from './devices.js';
import { SimCamera } from './camera.js';
import * as voice_ from '../host/voice.js';
import { Mic, analyzeWav, transcribeAudio } from './mic.js';

const PERM_LABEL = { ai: 'AI（写真や言葉を PC の Gemini に送る）', local_network: 'ローカルネットワーク', camera: 'カメラ', microphone: 'マイク', speech: '音声認識', location: '位置情報', motion: '動きのセンサー', photos: '写真', notifications: '通知', health_read: 'ヘルスケア', health_write: 'ヘルスケア', bluetooth: 'Bluetooth', nfc: 'NFC', contacts: '連絡先', calendar: 'カレンダー' };
const USE_LABEL = { postgres: 'データベース（Postgres）', slack: 'Slack', gcp: 'Google Cloud', http: '外のサイト' };

export class BundleView {
  /**
   * @param o.app {id, name, version, permissions, services}  @param o.host 枠を置く要素  @param o.overlay シート・窓を出す層
   * @param o.SQL sql.js  @param o.theme 'light'|'dark'  @param o.stage 土台（通知・ホームへ・記録）
   */
  constructor(o) {
    Object.assign(this, { app: o.app, overlay: o.overlay, SQL: o.SQL, theme: o.theme, stage: o.stage, hostEl: o.host, params: o.params || null });
    this.errors = [];
    this.calls = [];
    this.asked = new Map();       // 権限: kind -> true|false（この起動の間）
    this.roomRev = -1;
    this.frame = h('iframe', {
      class: 'bundle-frame', title: o.app.name, src: `/bundles/${o.app.id}/`,
      sandbox: 'allow-scripts allow-forms allow-modals allow-pointer-lock',
      allow: 'fullscreen',
    });
    // 枠が読み込むのは最初の 1 回だけ。2 回目の load は、小アプリが自分で別のページ（外のサイトなど）へ移ったということなので、
    // 枠を捨てて橋を閉じる（移った先のページに db・service・lan を使わせない）
    this.loads = 0;
    this.frame.addEventListener('load', () => {
      if (++this.loads === 1) return;
      this.closed = true;
      this.frame.remove();
      this.errors.push('小アプリが別のページへ移ろうとしたので閉じました');
      this.stage.note?.(`${o.app.name}: 別のページへ移ろうとしたので閉じました`, 'warn');
      showToast(this.overlay, { text: '小アプリが別のページへ移ろうとしたので閉じました', iconName: 'exclamationmark.triangle' });
    });
    this.onMessage = (e) => { if (!this.closed && this.loads <= 1 && e.source === this.frame.contentWindow) this.receive(e.data); };
    addEventListener('message', this.onMessage);
    o.host.append(h('div', { class: 'bundle-wrap' }, this.frame));
  }

  dispose() {
    removeEventListener('message', this.onMessage);
    clearInterval(this.roomTimer);
    for (const t of this.bleTimers || []) clearInterval(t);
    this.nearby?.stop();
    this.camera?.dispose();
    voice_.hush();
    this.mic?.dispose();
    this.listening?.reject(err('Cancelled', '閉じました'));
    this.saveDb(true);
    this.frame.remove();
  }

  post(m) { if (!this.closed && this.loads <= 1) this.frame.contentWindow?.postMessage({ brood: 1, ...m }, '*'); }
  setTheme(t) { this.theme = t; this.post({ event: 'theme', value: t }); }
  /** AirDrop・共有シートから受け取った物を小アプリに渡す（実機は共有の拡張と「このアプリで開く」） */
  incoming(files) { this.post({ event: 'incoming', value: { files } }); }
  /** 聞こえた言葉（実機は音声認識。シミュレーターは右の板か、ブラウザの Web Speech） */
  hear(text) {
    text = String(text || '').trim(); if (!text) return;
    this.stage.note?.(`聞こえた: 「${text}」`);
    if (/チーズ|笑って|わらって|はい撮/.test(text)) this.camera?.cue();
    this.post({ event: 'heard', value: { text } });
    const l = this.listening;
    if (l && (!l.phrases.length || l.phrases.some((p) => text.includes(p)))) { this.listening = null; l.resolve({ text, matched: l.phrases.find((p) => text.includes(p)) || null }); }
  }

  async receive(m) {
    if (!m || m.brood !== 1) return;
    if (m.report === 'error') { this.errors.push(m.message); this.stage.note?.(`${this.app.name}: ${m.message}`, 'warn'); return; }
    if (typeof m.method !== 'string' || typeof m.id !== 'number') return;
    this.calls.push(m.method);
    try {
      const fn = this.methods[m.method];
      if (!fn) throw err('Unknown', `橋に ${m.method} はありません`);
      this.post({ id: m.id, result: await fn.call(this, m.args || {}) });
    } catch (e) {
      this.post({ id: m.id, error: { code: e.code || 'Error', message: e.message } });
    }
  }

  // ---------- 端末の中のデータ（小アプリ専用の SQLite。localStorage に控える） ----------
  get db() {
    if (!this._db) {
      const saved = localStorage.getItem(`brood.bundle.db.${this.app.id}`);
      this._db = saved ? new this.SQL.Database(Uint8Array.from(atob(saved), (c) => c.charCodeAt(0))) : new this.SQL.Database();
    }
    return this._db;
  }
  saveDb(now = false) {
    if (!this._db) return;
    clearTimeout(this.dbTimer);
    const save = () => { const b = this._db.export(); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); localStorage.setItem(`brood.bundle.db.${this.app.id}`, btoa(s)); };
    if (now) save(); else this.dbTimer = setTimeout(save, 400);
  }
  kvAll() { try { return JSON.parse(localStorage.getItem(`brood.bundle.kv.${this.app.id}`) || '{}'); } catch { return {}; } }

  // ---------- 権限・許可 ----------
  async permit(kind) {
    const decl = (this.app.permissions || []).map((p) => (typeof p === 'string' ? { kind: p } : p)).find((p) => p.kind === kind);
    if (!decl) throw err('PermissionDenied', `${PERM_LABEL[kind] || kind}は目録（brood.json の permissions）にありません`);
    if (this.asked.has(kind)) { if (!this.asked.get(kind)) throw err('PermissionDenied', `${PERM_LABEL[kind]}は許可されていません`); return; }
    const ok = await ask(this.overlay, `「${this.app.name}」が${PERM_LABEL[kind] || kind}を使います`, decl.reason || '', '許可');
    this.asked.set(kind, ok);
    if (!ok) throw err('PermissionDenied', `${PERM_LABEL[kind]}は許可されていません`);
  }

  async service(use, op, args, retry = true) {
    const r = await fetch('/api/service', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: this.app.id, use, op, args }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    if (r.status === 403 && d.need_grant && retry) {
      const decl = (this.app.services || []).find((s) => s.use === use) || {};
      const ok = await ask(this.overlay, `「${this.app.name}」が${USE_LABEL[use] || use}を使います`, `${decl.reason ? `${decl.reason}。` : ''}PC が代わりにつなぎます。鍵はこの小アプリに渡しません。`, '許可');
      if (!ok) throw err('NotGranted', `${USE_LABEL[use] || use}は許可されていません`);
      await fetch('/api/grants', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: this.app.id, use, allowed: true }) });
      return this.service(use, op, args, false);
    }
    throw err(r.status === 403 ? 'Forbidden' : 'ServiceError', d.error || `外の機能が失敗しました（${r.status}）`);
  }

  async room(method, body) {
    const r = await fetch(`/api/room/${this.app.id}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json();
    if (!r.ok) throw err('Room', d.error || 'room が使えません');
    this.roomRev = d.rev;
    this.watchRoom();
    return d.state;
  }
  watchRoom() {
    if (this.roomTimer) return;
    // 共有で開いた人が書いた値を、持ち主の画面にも届ける
    this.roomTimer = setInterval(async () => {
      const d = await fetch(`/api/room/${this.app.id}`).then((r) => r.json()).catch(() => null);
      if (d && d.rev !== this.roomRev) { this.roomRev = d.rev; this.post({ event: 'room', value: d.state }); }
    }, 1500);
  }

  methods = {
    ready() { return { app: this.app.id, version: this.app.version, theme: this.theme, locale: 'ja-JP', guest: false, params: this.params, permissions: (this.app.permissions || []).map((p) => p.kind || p) }; },
    'db.exec'({ sql, params }) {
      if (params?.length) this.db.run(String(sql), params); else this.db.exec(String(sql));
      const changes = this.db.getRowsModified();
      this.saveDb();
      return { changes };
    },
    'db.all'({ sql, params }) {
      const st = this.db.prepare(String(sql));
      try { st.bind(params || []); const rows = []; while (st.step()) rows.push(st.getAsObject()); return rows; } finally { st.free(); }
    },
    'kv.get'({ key }) { return this.kvAll()[key] ?? null; },
    'kv.set'({ key, value }) { const all = this.kvAll(); all[key] = value; localStorage.setItem(`brood.bundle.kv.${this.app.id}`, JSON.stringify(all)); return true; },
    'room.get'() { return this.room('GET'); },
    async 'room.set'({ key, value }) { const s = await this.room('POST', { key, value }); this.post({ event: 'room', value: s }); return s; },
    async 'sensor.location'() { await this.permit('location'); return { lat: 35.6812, lon: 139.7671, accuracy_m: 12, at: Date.now() }; },
    async 'sensor.motion'() { await this.permit('motion'); return { x: 0.01, y: -0.98, z: 0.05, at: Date.now() }; },
    async 'camera.photo'(o) {
      await this.permit((o?.source || 'camera') === 'library' ? 'photos' : 'camera');
      return new Promise((resolve, reject) => {
        openPhotoPicker(this.overlay, { onPick: (v) => resolve({ src: new URL(imageUrl(v[0]), location.href).pathname, taken_at: v[0].taken_at }) });
        setTimeout(() => reject(err('Cancelled', '選ばれませんでした')), 120000);
      });
    },
    async notify(o) {
      await this.permit('notifications');
      this.stage.host?.push({ app: this.app.id, text: String(o?.title || o?.body || '').slice(0, 120) });
      return true;
    },
    'service.call'({ use, op, args }) { return this.service(use, op, args); },
    async 'share.lan.start'(o) {
      // 同じネットワークに公開するのは、毎回利用者が決める
      const minutes = Math.min(Math.max(Number(o?.minutes) || 120, 5), 24 * 60);
      if (!(await ask(this.overlay, `「${this.app.name}」を同じネットワークの人に公開します`, `合言葉つきの URL を知っている人が、${minutes >= 60 ? `${Math.round(minutes / 60)} 時間` : `${minutes} 分`}のあいだ開けます。あなたの記録や外の機能は見せません。`, '公開する'))) throw err('Cancelled', '公開しませんでした');
      o = { ...o, minutes };
      const r = await fetch('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: this.app.id, minutes: o?.minutes }) }); const d = await r.json(); if (!r.ok) throw err('Share', d.error); return { url: d.url, local: d.local, expires_at: d.expires_at }; },
    async 'share.lan.stop'() { await fetch('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: this.app.id, stop: true }) }); return true; },
    'share.sheet'(o) { return shareSheet(this.overlay, o || {}); },
    // ---------- 声 ----------
    async 'voice.prepare'({ texts, voice }) {
      const list = (Array.isArray(texts) ? texts : [texts]).map(String).filter(Boolean).slice(0, 40);
      const t0 = performance.now();
      const engines = await voice_.prepare(list, { voice });
      return { ready: engines.filter((g) => g !== 'device').length, engines, ms: Math.round(performance.now() - t0) };
    },
    async 'voice.say'({ text, voice, wait = true }) {
      text = String(text || '').slice(0, 300);
      if (/チーズ|笑って/.test(text) || (this.params?.cue && text.includes(this.params.cue))) this.camera?.cue();
      const r = await voice_.speak(text, { voice, wait, onEngine: (e) => this.stage.log?.('voice', `声（${e}）　「${text}」`, 0) });
      return r;
    },
    // ---------- 録音・文字起こし ----------
    async 'mic.start'(o = {}) {
      await this.permit('microphone');
      if (o.live) await this.permit('speech');
      this.mic ||= new Mic({ emit: (event, value) => this.post({ event, value }), log: (k, t) => this.stage.log?.(k, t, 0) });
      const r = await this.mic.start({ live: !!o.live, keywords: o.keywords, lang: o.lang });
      this.stage.note?.(r.live ? '録音して、その場で文字にしています' : '録音しています');
      return r;
    },
    async 'mic.stop'(o = {}) {
      if (!this.mic) return { wav_base64: '', ms: 0, text: '' };
      if (o.transcribe) await this.permit('speech');
      return this.mic.stop({ transcribe: !!o.transcribe, keywords: o.keywords });
    },
    async 'speech.transcribe'({ audio_base64, type, lang, keywords = [] } = {}) {
      await this.permit('speech');
      const r = await transcribeAudio({ audio_base64, type, lang, hint: keywords.join('、') });
      const norm = (x) => String(x).normalize('NFKC').toLowerCase();
      const found = keywords.filter((k) => norm(r.text).includes(norm(k)));
      return { text: r.text, keywords: found, ms: r.ms };
    },
    'audio.analyze'({ wav_base64 } = {}) { return analyzeWav(wav_base64); },
    async 'voice.listen'(o) {
      await this.permit('microphone');
      this.listening?.reject(err('Cancelled', '新しく聞き始めました'));
      const phrases = (o?.phrases || []).map(String);
      const seconds = Math.min(60, Number(o?.seconds) || 20);
      this.stage.note?.(`聞いています${phrases.length ? `（${phrases.join('・')}）` : ''}。右の板の「声の代わり」に書けます`);
      this.renderHear?.(phrases);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { if (this.listening?.resolve === resolve) { this.listening = null; resolve({ text: '', matched: null, timeout: true }); } }, seconds * 1000);
        this.listening = { phrases, resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } };
      });
    },
    'voice.stop'() { voice_.hush(); this.listening?.resolve({ text: '', matched: null }); this.listening = null; return true; },
    // ---------- カメラと顔の判定 ----------
    async 'cam.open'() { await this.permit('camera'); this.camera ||= new SimCamera(this.hostEl); this.hostEl.classList.add('cam-on'); return { width: 1080, height: 1440, facing: 'back' }; },
    async 'cam.capture'(o) {
      if (!this.camera) throw err('NotOpen', '先に brood.cam.open() を呼んでください');
      const n = Math.max(1, Math.min(10, Number(o?.count) || 1)), gap = Math.max(80, Number(o?.interval_ms) || 250);
      const shots = [];
      for (let i = 0; i < n; i++) { if (i) await new Promise((r) => setTimeout(r, gap)); shots.push(this.camera.capture()); }
      this.stage.log?.('camera', `カメラ　${n} 枚撮りました`, 0);
      return shots.map(({ src, faces }) => ({ src, faces, taken_at: Date.now() }));
    },
    'cam.close'() { this.camera?.dispose(); this.camera = null; this.hostEl.classList.remove('cam-on'); return true; },
    'vision.faces'({ src }) { const f = this.camera?.facesOf(String(src || '')); if (!f) throw err('NotFound', 'この絵は判定できません（シミュレーターでは cam.capture で撮った絵だけ）'); return f; },
    // ---------- AI（必要な所だけ） ----------
    async 'ai.ask'({ prompt, image, schema, fast = true }) {
      await this.permit('ai');
      const r = await fetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app: this.app.id, prompt, image, schema, fast }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw err('AI', d.error || `AI が答えませんでした（${r.status}）`);
      return d;
    },
    // ---------- Bluetooth（模擬の機器。src/bundle/devices.js） ----------
    async 'ble.scan'(o) {
      await this.permit('bluetooth');
      const want = (o?.services || []).map((u) => String(u).toLowerCase());
      await new Promise((r) => setTimeout(r, Math.min(3, o?.seconds ?? 1.2) * 1000));
      return BLE_DEVICES.filter((d) => !want.length || d.services.some((sv) => want.some((w) => sv.uuid.includes(w)))).map((d) => ({ id: d.id, name: d.name, rssi: d.rssi + Math.round(Math.random() * 6 - 3), services: d.services.map((x) => x.uuid) }));
    },
    async 'ble.connect'({ id }) { await this.permit('bluetooth'); const d = bleFind(id); (this.bleOn ||= new Set()).add(id); return { id, name: d.name, services: d.services }; },
    'ble.read'({ id, service, characteristic }) {
      const d = bleFind(id); if (!this.bleOn?.has(id)) throw err('NotConnected', `${d.name} につないでいません`);
      const c = bleChar(d, service, characteristic); if (!c.props.includes('read')) throw err('NotSupported', 'この値は読めません');
      return { bytes: d.state?.[c.uuid] ?? d.value[c.uuid](Date.now()) };
    },
    'ble.write'({ id, service, characteristic, bytes }) {
      const d = bleFind(id); if (!this.bleOn?.has(id)) throw err('NotConnected', `${d.name} につないでいません`);
      const c = bleChar(d, service, characteristic); if (!c.props.includes('write')) throw err('NotSupported', 'この値は書けません');
      (d.state ||= {})[c.uuid] = (bytes || []).slice(0, 512).map((b) => b & 255);
      this.stage.log?.('ble', `Bluetooth　${d.name} に書きました: ${d.state[c.uuid].join(' ')}`, 0);
      return true;
    },
    'ble.subscribe'({ id, service, characteristic }) {
      const d = bleFind(id); if (!this.bleOn?.has(id)) throw err('NotConnected', `${d.name} につないでいません`);
      const c = bleChar(d, service, characteristic); if (!c.props.includes('notify')) throw err('NotSupported', 'この値は知らせを出しません');
      (this.bleTimers ||= []).push(setInterval(() => this.post({ event: 'ble', value: { id, service, characteristic: c.uuid, bytes: d.value[c.uuid](Date.now()) } }), 1000));
      return true;
    },
    'ble.disconnect'({ id }) { this.bleOn?.delete(id); return true; },
    // ---------- NFC ----------
    async 'nfc.read'(o) { await this.permit('nfc'); return nfcSheet(this.overlay, { alert: o?.alert || 'iPhone の上の方にかざしてください' }); },
    async 'nfc.write'(o) {
      await this.permit('nfc');
      if (!Array.isArray(o?.records) || !o.records.length) throw err('BadInput', 'records（書く NDEF の中身）がありません');
      const tag = await nfcSheet(this.overlay, { alert: o.alert || '書き込むタグをかざしてください', mode: 'write' });
      this.stage.log?.('nfc', `NFC　タグ ${tag.id} に ${o.records.length} 件を書きました`, 0);
      return { written: o.records.length, id: tag.id };
    },
    // ---------- ローカルネットワーク（PC の server が本当に探す・取りに行く） ----------
    async 'lan.status'() { const d = await fetch('/api/lan/status').then((r) => r.json()).catch(() => ({})); return { online: navigator.onLine, wifi: true, addresses: d.addresses || [] }; },
    async 'lan.discover'({ type, seconds }) {
      await this.permit('local_network');
      const r = await fetch(`/api/lan/discover?type=${encodeURIComponent(type || '_http._tcp')}&seconds=${Math.min(10, Number(seconds) || 3)}`);
      const d = await r.json(); if (!r.ok) throw err('Lan', d.error); return d.services;
    },
    async 'lan.fetch'({ url, method, json }) {
      await this.permit('local_network');
      const r = await fetch('/api/lan/fetch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, method, json }) });
      const d = await r.json(); if (!r.ok) throw err('Lan', d.error); return d;
    },
    // ---------- 近くの Brood どうし ----------
    async 'nearby.start'(o) {
      await this.permit('local_network');
      this.nearby ||= new Nearby(this.app.id, (event, value) => this.post({ event, value }));
      return this.nearby.start(o?.name);
    },
    'nearby.peers'() { if (!this.nearby) throw err('NotStarted', '先に brood.nearby.start() を呼んでください'); return this.nearby.list(); },
    'nearby.send'({ peer, data }) { if (!this.nearby) throw err('NotStarted', '先に brood.nearby.start() を呼んでください'); return this.nearby.send(peer, data); },
    'nearby.stop'() { this.nearby?.stop(); this.nearby = null; return true; },
    'ui.toast'({ text }) { showToast(this.overlay, { text: String(text).slice(0, 80) }); return true; },
    'ui.close'() { setTimeout(() => this.stage.goHome?.(), 0); return true; },
    'ui.haptic'({ kind }) { this.stage.log?.('haptic', `触感　${kind}`, 0); return true; },
  };
}

function err(code, message) { return Object.assign(new Error(message), { code }); }
function ask(overlay, title, message, yes) {
  return new Promise((resolve) => openDialog(overlay, { title, message, buttons: [{ label: '許可しない', role: 'cancel', onTap: () => resolve(false) }, { label: yes, role: 'primary', onTap: () => resolve(true) }] }));
}
