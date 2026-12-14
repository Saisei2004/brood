// シミュレーターの「端末どうし」の機能。実機では土台（Swift / Kotlin）が本物につなぐ所を、ここでは近い動きで代わりにする。
//   Bluetooth … 模擬の機器 3 台（心拍ベルト・温湿度計・デスクライト）。値はバイト列で、本物の GATT と同じ形
//   NFC       … iOS と同じ「かざしてください」のシート。Suica（模擬。履歴は本物の 16 バイトの形）と NFC タグ（URL）
//   近くの端末 … 同じブラウザで開いたシミュレーターどうし（BroadcastChannel）＋ 模擬の 1 台
//   共有シート … AirDrop・コピー・ファイルに保存（保存は本当にダウンロードする）
//   LAN       … PC の server が本当に探す（mDNS）・本当に取りに行く（私的なアドレスだけ）
import { h } from '../ui/dom.js';
import { button } from '../ui/kit.js';
import { openSheet, showToast } from '../ui/overlays.js';

// ---------- Bluetooth ----------
const HR = '0000180d-0000-1000-8000-00805f9b34fb', HR_MEAS = '00002a37-0000-1000-8000-00805f9b34fb';
const ENV = '0000181a-0000-1000-8000-00805f9b34fb', TEMP = '00002a6e-0000-1000-8000-00805f9b34fb', HUM = '00002a6f-0000-1000-8000-00805f9b34fb';
const LAMP = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', LAMP_CTL = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
const le16 = (v) => [v & 255, (v >> 8) & 255];
export const BLE_DEVICES = [
  { id: 'sim-hr-01', name: '心拍ベルト（模擬）', rssi: -58, services: [{ uuid: HR, characteristics: [{ uuid: HR_MEAS, props: ['notify'] }] }],
    value: { [HR_MEAS]: (t) => [0x00, Math.round(72 + 8 * Math.sin(t / 4000) + Math.random() * 3)] } },
  { id: 'sim-env-01', name: '温湿度計（模擬）', rssi: -71, services: [{ uuid: ENV, characteristics: [{ uuid: TEMP, props: ['read', 'notify'] }, { uuid: HUM, props: ['read'] }] }],
    value: { [TEMP]: (t) => le16(2240 + Math.round(30 * Math.sin(t / 60000))), [HUM]: () => le16(4810) } },
  { id: 'sim-lamp-01', name: 'デスクライト（模擬）', rssi: -64, services: [{ uuid: LAMP, characteristics: [{ uuid: LAMP_CTL, props: ['write', 'read'] }] }],
    value: { [LAMP_CTL]: () => [1, 180] } },
];
export function bleFind(id) { const d = BLE_DEVICES.find((x) => x.id === id); if (!d) throw Object.assign(new Error(`機器 ${id} が見つかりません`), { code: 'NotFound' }); return d; }
export function bleChar(d, service, ch) {
  const c = d.services.find((s) => s.uuid === norm(service))?.characteristics.find((x) => x.uuid === norm(ch));
  if (!c) throw Object.assign(new Error(`${d.name} に ${ch} はありません`), { code: 'NotFound' });
  return c;
}
// 16 ビットの短い UUID（"180d"）を 128 ビットにそろえる
export function norm(u) { u = String(u).toLowerCase(); return /^[0-9a-f]{4}$/.test(u) ? `0000${u}-0000-1000-8000-00805f9b34fb` : u; }

// ---------- NFC ----------
// Suica の履歴（サービス 090f）の 1 ブロック = 16 バイト。0:機器 1:利用 2:支払 3:入出場 4-5:日付 6-7:入駅 8-9:出駅 10-11:残高（リトル） 12-14:通番 15:地域
function suicaBlock({ kind, date, inSt = [0, 0], outSt = [0, 0], balance, seq }) {
  const y = date.getFullYear() - 2000, m = date.getMonth() + 1, d = date.getDate();
  const dv = (y << 9) | (m << 5) | d;
  const head = { train: [0x16, 0x01, 0x00, 0x03], charge: [0x08, 0x02, 0x00, 0x00], shop: [0xc7, 0x46, 0x00, 0x00], bus: [0x05, 0x0f, 0x00, 0x00] }[kind];
  return [...head, dv >> 8, dv & 255, ...inSt, ...outSt, balance & 255, balance >> 8, (seq >> 16) & 255, (seq >> 8) & 255, seq & 255, 0];
}
const hex = (bytes) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
export function fakeSuica(now = Date.now()) {
  const day = (n) => new Date(now - n * 86400000);
  // 新しい順（本物も 0 番が最新）
  const rows = [
    { kind: 'train', date: day(0), inSt: [0x01, 0x23], outSt: [0x01, 0x35], balance: 1834 },
    { kind: 'shop', date: day(0), balance: 2042 },
    { kind: 'train', date: day(1), inSt: [0x01, 0x35], outSt: [0x01, 0x23], balance: 2240 },
    { kind: 'charge', date: day(1), balance: 2448 },
    { kind: 'bus', date: day(3), balance: 448 },
    { kind: 'train', date: day(4), inSt: [0x02, 0x11], outSt: [0x01, 0x23], balance: 658 },
  ];
  return {
    type: 'felica', idm: '01120312a4b5c6d7', system: '0003',
    services: { '090f': rows.map((r, i) => hex(suicaBlock({ ...r, seq: 0x0412 - i }))) },
  };
}
export const FAKE_TAG = { type: 'ndef', id: '04a224b2c35e80', records: [{ tnf: 'well_known', type: 'U', uri: 'https://example.com/brood' }, { tnf: 'well_known', type: 'T', text: '玄関の鍵', lang: 'ja' }] };

/** iOS の「スキャンの準備ができました」に似たシート。かざす物を選ぶと、その中身で解決する */
export function nfcSheet(overlay, { alert = 'iPhone の上の方にかざしてください', mode = 'read' } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    const pick = (v) => { done = true; sheet.close(); resolve(v); };
    const ring = h('div', { class: 'nfc-ring', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
    const opts = mode === 'read'
      ? [['Suica をかざす（模擬）', () => pick(fakeSuica())], ['NFC タグをかざす（模擬）', () => pick(FAKE_TAG)]]
      : [['NFC タグをかざす（模擬）', () => pick({ type: 'ndef', id: FAKE_TAG.id })]];
    const body = h('div', { class: 'nfc' }, h('div', { class: 'nfc-title' }, 'スキャンの準備ができました'), ring, h('p', { class: 'nfc-msg' }, alert),
      h('div', { class: 'nfc-opts' }, ...opts.map(([label, fn]) => button({ label, variant: 'secondary', block: true, onTap: fn }))));
    const sheet = openSheet(overlay, { title: '', content: body, detents: ['mid'], detent: 'mid', closeButton: false, cancel: true, onClose: () => { if (!done) reject(Object.assign(new Error('かざすのをやめました'), { code: 'Cancelled' })); } });
  });
}

// ---------- 近くの端末 ----------
const me = { id: Math.random().toString(36).slice(2, 8), name: `シミュレーター ${new Date().toTimeString().slice(3, 8).replace(':', '')}` };
export class Nearby {
  constructor(app, emit) {
    this.app = app; this.emit = emit; this.peers = new Map();
    this.ch = new BroadcastChannel('brood-nearby');
    this.ch.onmessage = (e) => this.receive(e.data);
    // 模擬の 1 台（同じ小アプリが入っている近くの iPhone。届いた物に返事をする）
    this.peers.set('sim-peer', { id: 'sim-peer', name: '近くの iPhone（模擬）', sim: true });
  }
  start(name) { if (name) me.name = String(name).slice(0, 30); this.say({ type: 'hello', reply: true }); this.emit('peers', this.list()); return { me: { id: me.id, name: me.name }, peers: this.list() }; }
  list() { return [...this.peers.values()].map(({ id, name }) => ({ id, name })); }
  say(m) { this.ch.postMessage({ ...m, app: this.app, from: me.id, name: me.name }); }
  receive(m) {
    if (!m || m.app !== this.app || m.from === me.id) return;
    if (m.type === 'hello') { this.peers.set(m.from, { id: m.from, name: m.name }); this.emit('peers', this.list()); if (m.reply) this.say({ type: 'hello' }); }
    if (m.type === 'bye') { this.peers.delete(m.from); this.emit('peers', this.list()); }
    if (m.type === 'msg' && (m.to === me.id || m.to === '*')) this.emit('nearby', { from: { id: m.from, name: m.name }, data: m.data });
  }
  send(peer, data) {
    if (JSON.stringify(data ?? null).length > 64 * 1024) throw Object.assign(new Error('送る物が大きすぎます（64 KB まで）'), { code: 'TooLarge' });
    if (peer === 'sim-peer' || peer === '*') setTimeout(() => this.emit('nearby', { from: { id: 'sim-peer', name: '近くの iPhone（模擬）' }, data: { echo: data, text: '受け取りました' } }), 400);
    if (peer !== 'sim-peer') this.say({ type: 'msg', to: peer, data });
    return true;
  }
  stop() { this.say({ type: 'bye' }); this.ch.close(); }
}

// ---------- 共有シート（AirDrop など） ----------
export function shareSheet(overlay, o = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (via) => { done = true; sheet.close(); resolve({ done: true, via }); };
    const what = o.file?.name || o.title || (o.url ? o.url : (o.text || '').slice(0, 30));
    const target = (name, glyph) => h('button', { class: 'ss-target', onclick: () => { finish('airdrop'); showToast(overlay, { text: `${name}に AirDrop で送りました`, iconName: 'checkmark.circle' }); } }, h('span', { class: 'ss-av' }, glyph), h('span', {}, name));
    const action = (label, fn) => h('button', { class: 'ss-act', onclick: fn }, label);
    const save = () => {
      const blob = o.file?.base64 ? new Blob([Uint8Array.from(atob(o.file.base64), (c) => c.charCodeAt(0))], { type: o.file.type || 'application/octet-stream' })
        : new Blob([o.file?.text ?? o.text ?? o.url ?? ''], { type: o.file?.type || 'text/plain;charset=utf-8' });
      const a = h('a', { href: URL.createObjectURL(blob), download: o.file?.name || 'brood.txt' });
      document.body.append(a); a.click(); a.remove();
      finish('files');
    };
    const body = h('div', { class: 'ss' },
      h('div', { class: 'ss-what' }, what),
      h('div', { class: 'ss-row', 'aria-label': 'AirDrop' }, target('近くの iPad', 'iPad'), target('近くの Mac', 'Mac')),
      h('div', { class: 'ss-acts' },
        action('コピー', () => { navigator.clipboard?.writeText(o.file?.text ?? o.text ?? o.url ?? '').catch(() => {}); finish('copy'); showToast(overlay, { text: 'コピーしました', iconName: 'copy' }); }),
        action('ファイルに保存', save)));
    const sheet = openSheet(overlay, { title: '共有', titleCenter: true, content: body, detents: ['mid'], detent: 'mid', onClose: () => { if (!done) resolve({ done: false }); } });
  });
}
