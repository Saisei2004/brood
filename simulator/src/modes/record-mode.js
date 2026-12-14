// 録画モード（§6.6）: 赤い記録の帯・記録している物の記号・話した言葉の文字起こし（＝正解ラベル）・終了のシート。
// 書き出しは dodai-rec/1（pc-server/README.md・pc-server/src/recordings.mjs と同じ形）。保存は serve.mjs の /api/recordings へ。
import { h, icon, pressable } from '../ui/dom.js';
import { button } from '../ui/kit.js';
import { openSheet, showToast } from '../ui/overlays.js';
import { REC_FORMAT } from '../sim/recording.js';

const SENSORS = [['camera', 'camera', 'カメラ'], ['audio', 'mic', 'マイク'], ['imu', 'gyroscope', '動き'], ['touch', 'hand.tap', 'タッチ']];

export class RecordMode {
  constructor({ phone, stage }) { this.phone = phone; this.stage = stage; this.active = false; }

  enter(app) {
    const view = this.stage.view;
    this.app = app; this.active = true;
    this.phone.phone.classList.add('mode-record');   // 帯と文字起こしの分だけ小アプリを縮める（主操作を隠さない）
    this.t0 = view ? view.rt.t : 0; this.wall0 = Date.now();
    this.on = { camera: true, audio: true, imu: true, touch: true };
    this.streams = { camera: { kind: 'camera', samples: [] }, pose: { kind: 'pose', samples: [] }, touch: { kind: 'touch', samples: [] } };
    this.labels = [];
    const timeEl = h('span', { class: 'num' }, '00:00');
    const stop = h('button', { class: 'rb-stop', 'aria-label': '録画を終える' }, h('i'));
    pressable(stop, () => this.finish());
    const sensors = h('div', { class: 'rec-sensors' }, SENSORS.map(([k, ic, name]) => {
      const b = h('button', { 'aria-label': `${name}を記録`, 'aria-pressed': 'true' }, icon(ic));
      pressable(b, () => { this.on[k] = !this.on[k]; b.classList.toggle('off', !this.on[k]); b.setAttribute('aria-pressed', String(this.on[k])); });
      return b;
    }));
    this.band = h('div', { class: 'rec-band', role: 'status' }, h('span', { class: 'rb-l' }, h('i'), '録画中', timeEl), sensors, stop);
    this.phone.layers.mode.append(this.band);
    // 状態バーは隠さない（時刻・電池は見せる。録画中の印は下の帯の赤い点と文字だけ。CRITIQUE-r2 V-23）
    this.timeEl = timeEl;
    this.touchFn = (e) => { if (this.on.touch) this.streams.touch.samples.push({ t: this.now(), kind: e.type === 'pointerdown' ? 'down' : 'up', x: Math.round(e.offsetX), y: Math.round(e.offsetY) }); };
    this.phone.layers.app.addEventListener('pointerdown', this.touchFn, true);
    this.phone.layers.app.addEventListener('pointerup', this.touchFn, true);
    if (!this.warned) { this.warned = true; showToast(this.phone.layers.overlay, { text: 'ほかの人の顔や声が入らないよう気を付けてください', iconName: 'info.circle', ms: 3500 }); }
  }

  now() { const v = this.stage.view; return v ? Math.round(v.rt.t - this.t0) : Date.now() - this.wall0; }

  /** 毎フレーム: 入力部品の今の値を 10Hz で控える */
  frame() {
    if (!this.active) return;
    const t = this.now();
    const s = Math.floor(t / 1000);
    this.timeEl.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    const rt = this.stage.view?.rt;
    if (!rt) return;
    const last = this.streams.camera.samples.at(-1);
    if (last && t - last.t < 100) return;
    const cam = [...rt.nodes.values()].find((n) => n.cfg.type === 'input.camera')?.out.frame;
    if (cam && this.on.camera) {
      this.streams.camera.samples.push({ t, brightness: round(cam.brightness, 3), scene: cam.scene });
      this.streams.pose.samples.push({ t, people: (cam.people || []).map((p) => ({ id: p.id ?? 0, kp: Object.fromEntries(Object.entries(p.kp || {}).map(([k, v]) => [k, { x: round(v.x, 4), y: round(v.y, 4), c: round(v.c, 2) }])) })) });
    }
  }

  /** 話した言葉 = 正解ラベル（「1」「2」…「今のは浅い」） */
  hear(text) {
    const t = this.now();
    const label = { t, text };
    const n = toNumber(text);
    if (n != null) { label.kind = 'rep_end'; label.value = n; }
    else if (/^今のは/.test(text)) { label.kind = 'bad_form'; label.rule = text.replace(/^今のは/, ''); }
    this.labels.push(label);
    if (!this.tx) { this.tx = h('div', { class: 'transcript rec-listen' }, h('span', { class: 'wave' }, h('i'), h('i'), h('i'), h('i')), h('span', { class: 'tx' })); this.phone.layers.mode.append(this.tx); }
    this.tx.querySelector('.tx').textContent = text;
    clearTimeout(this._txT); this._txT = setTimeout(() => { this.tx?.remove(); this.tx = null; }, 2500);
  }

  toRec() {
    const streams = {};
    for (const [k, s] of Object.entries(this.streams)) if (s.samples.length) streams[k] = s;
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
    return { format: REC_FORMAT, app: this.app?.id || 'unknown', name: `rec_${stamp}`, started_at: new Date(this.wall0).toISOString(), duration_ms: this.now(), streams, labels: this.labels };
  }

  finish() {
    const rec = this.toRec();
    this.stop();
    const json = JSON.stringify(rec);
    const mb = (json.length / 1048576).toFixed(json.length > 1048576 ? 1 : 2);
    const counts = rec.labels.filter((l) => l.kind === 'rep_end').length;
    const body = h('div', { class: 'about' },
      h('p', { class: 'para', style: { padding: '0' } }, `${fmt(rec.duration_ms)}の録画です。数えた声${counts}回、指摘${rec.labels.filter((l) => l.kind === 'bad_form').length}回を答えとして残しました。`),
      h('div', { class: 'kv-line' }, h('span', {}, 'PCに送る量'), h('b', { class: 'num' }, `${mb} MB`)),
      h('div', { class: 'btn-stack', style: { marginTop: 'var(--space-6)' } },
        button({ label: '保存してPCに送る', variant: 'primary', block: true, onTap: async () => { sheet.close(); await this.save(rec); } }),
        button({ label: '破棄', variant: 'destructive', block: true, onTap: () => sheet.close() })));
    const sheet = openSheet(this.phone.layers.overlay, { title: '録画を終えました', titleCenter: true, content: body, detents: ['mid'] });
    this.last = rec;
    return rec;
  }

  async save(rec) {
    try {
      const r = await fetch('/api/recordings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rec) });
      const j = await r.json();
      showToast(this.phone.layers.overlay, { text: `PCに送りました（${j.path}）`, iconName: 'checkmark.circle' });
    } catch {
      showToast(this.phone.layers.overlay, { text: '送れませんでした。電波の良い所で再送します', iconName: 'exclamationmark.triangle' });
    }
  }

  stop() {
    this.active = false;
    this.phone.phone.classList.remove('mode-record');
    this.phone.layers.app.removeEventListener('pointerdown', this.touchFn, true);
    this.phone.layers.app.removeEventListener('pointerup', this.touchFn, true);
    this.phone.layers.mode.replaceChildren();
    this.phone.statusbar.style.visibility = '';
    this.tx = null;
  }
}
function round(v, d) { return v == null ? v : Math.round(v * 10 ** d) / 10 ** d; }
function fmt(ms) { const s = Math.round(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)}分${s % 60}秒` : `${s}秒`; }
const KANJI = { いち: 1, に: 2, さん: 3, し: 4, よん: 4, ご: 5, ろく: 6, なな: 7, しち: 7, はち: 8, きゅう: 9, く: 9, じゅう: 10 };
function toNumber(t) { const s = String(t).trim(); if (/^\d+$/.test(s)) return Number(s); return KANJI[s] ?? null; }
