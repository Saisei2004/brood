// Brood の橋（window.brood）。コード小アプリ（brood-bundle/1）の中に、土台か共有の口が差し込む。
// 2 つの形で動く:
//   host  … 土台の中。postMessage で土台に頼む（db・センサー・通知・外の機能・Bluetooth・NFC・LAN・近くの端末・共有シート）
//           土台からの知らせは brood.on(名前, fn): theme・room・ble（通知の値）・nearby（届いた物）・peers・incoming（AirDrop などで受け取った物）・heard（聞こえた言葉）・params（相棒から渡された値）
//   guest … 共有の口（LAN・Cloud Run）で開いた人。持ち主の物には触れず、kv（その端末だけ）と room（皆で同じ値）だけ
// 形は window.__BROOD__ = { mode, app, room } で決まる（差し込む側が先に書く）。
(function () {
  'use strict';
  const cfg = window.__BROOD__ || { mode: 'guest' };
  // 上下の余白（ステータスバー・ホームの横棒）。小アプリの CSS は max(env(safe-area-inset-top), var(--brood-safe-top, 0px)) で使う
  const root = document.documentElement.style;
  root.setProperty('--brood-safe-top', `${cfg.safe?.top ?? 0}px`);
  root.setProperty('--brood-safe-bottom', `${cfg.safe?.bottom ?? 0}px`);
  const listeners = new Map();
  const on = (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return () => listeners.get(name).delete(fn); };
  const fire = (name, v) => { for (const fn of listeners.get(name) || []) { try { fn(v); } catch (e) { console.error(e); } } };

  class BroodError extends Error { constructor(code, message) { super(message); this.name = 'BroodError'; this.code = code; } }

  // ---------- host: 土台に頼む ----------
  let seq = 0;
  const waiting = new Map();
  function ask(method, args) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      waiting.set(id, { resolve, reject });
      window.parent.postMessage({ brood: 1, id, method, args: args ?? null }, '*');
    });
  }
  if (cfg.mode === 'host') {
    window.addEventListener('message', (e) => {
      if (e.source !== window.parent) return;
      const m = e.data;
      if (!m || m.brood !== 1) return;
      if (m.event) { fire(m.event, m.value); return; }
      const w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if (m.error) w.reject(new BroodError(m.error.code || 'Error', m.error.message)); else w.resolve(m.result);
    });
    // 例外は土台に知らせる（検査と、作る役への指摘に使う）
    window.addEventListener('error', (e) => window.parent.postMessage({ brood: 1, report: 'error', message: String(e.message), at: `${e.filename || ''}:${e.lineno || 0}` }, '*'));
    window.addEventListener('unhandledrejection', (e) => window.parent.postMessage({ brood: 1, report: 'error', message: String(e.reason?.message || e.reason) }, '*'));
  }

  // ---------- guest: 共有の口 ----------
  const store = (() => { try { return window.localStorage; } catch { return null; } })();
  const mem = new Map();
  const kvKey = (k) => `brood:${cfg.app || 'app'}:${k}`;
  const roomUrl = cfg.room || './room';
  let roomRev = 0, roomState = {}, roomPolling = false;
  async function roomPoll() {
    if (roomPolling) return;
    roomPolling = true;
    while (listeners.get('room')?.size) {
      try {
        const r = await fetch(`${roomUrl}?since=${roomRev}`, { cache: 'no-store' });
        if (r.ok) { const d = await r.json(); if (d.rev !== roomRev) { roomRev = d.rev; roomState = d.state; fire('room', roomState); } }
        else await new Promise((res) => setTimeout(res, 2000));
      } catch { await new Promise((res) => setTimeout(res, 2000)); }
    }
    roomPolling = false;
  }
  const guestOnly = (what) => () => Promise.reject(new BroodError('GuestMode', `${what}は持ち主の端末でだけ使えます（共有で開いた画面では使えません）`));

  const host = cfg.mode === 'host';
  const brood = {
    version: 1,
    mode: cfg.mode,
    BroodError,
    ready: () => (host ? ask('ready') : Promise.resolve({ app: cfg.app || null, guest: true, theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', permissions: [] })),
    on,
    db: host ? {
      exec: (sql, params) => ask('db.exec', { sql, params }),
      all: (sql, params) => ask('db.all', { sql, params }),
      get: (sql, params) => ask('db.all', { sql, params }).then((r) => r[0] ?? null),
    } : { exec: guestOnly('端末のデータ'), all: guestOnly('端末のデータ'), get: guestOnly('端末のデータ') },
    kv: host ? {
      get: (key) => ask('kv.get', { key }),
      set: (key, value) => ask('kv.set', { key, value }),
    } : {
      get: async (key) => { const s = store ? store.getItem(kvKey(key)) : mem.get(key); return s == null ? null : JSON.parse(s); },
      set: async (key, value) => { const s = JSON.stringify(value); if (store) store.setItem(kvKey(key), s); else mem.set(key, s); return true; },
    },
    room: host ? {
      get: () => ask('room.get'),
      set: (key, value) => ask('room.set', { key, value }),
      watch: (fn) => { const off = on('room', fn); ask('room.get').then(fn, () => {}); return off; },
    } : {
      get: async () => { const r = await fetch(`${roomUrl}?since=-1`, { cache: 'no-store' }); const d = await r.json(); roomRev = d.rev; roomState = d.state; return roomState; },
      set: async (key, value) => { const r = await fetch(roomUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, value }) }); if (!r.ok) throw new BroodError('Room', await r.text()); return r.json(); },
      watch: (fn) => { const off = on('room', fn); brood.room.get().then(fn, () => {}); roomPoll(); return off; },
    },
    sensor: {
      location: host ? () => ask('sensor.location') : guestOnly('位置'),
      motion: host ? () => ask('sensor.motion') : guestOnly('動きのセンサー'),
    },
    camera: { photo: host ? (o) => ask('camera.photo', o) : guestOnly('カメラ') },
    notify: host ? (o) => ask('notify', o) : guestOnly('通知'),
    service: { call: host ? (use, op, args) => ask('service.call', { use, op, args }) : guestOnly('外の機能') },
    // 共有: sheet は共有シート（AirDrop・メッセージ・ファイルに保存など）、lan は同じネットワークの人にこの小アプリを開いてもらう
    share: {
      sheet: host ? (o) => ask('share.sheet', o) : (o) => (navigator.share ? navigator.share({ title: o?.title, text: o?.text, url: o?.url }).then(() => ({ done: true })) : guestOnly('共有シート')()),
      lan: { start: host ? (o) => ask('share.lan.start', o) : guestOnly('共有'), stop: host ? () => ask('share.lan.stop') : guestOnly('共有') },
      start: host ? (o) => ask('share.lan.start', o) : guestOnly('共有'), stop: host ? () => ask('share.lan.stop') : guestOnly('共有'),   // 旧い名前
    },
    // 声（権限 なし。listen は microphone と speech）。say は先に prepare した言葉なら待ち 0 で話す
    voice: {
      say: host ? (text, o) => ask('voice.say', { text, ...(o || {}) }) : (text) => { try { speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: 'ja-JP' })); } catch {} return Promise.resolve({ engine: 'device' }); },
      prepare: host ? (texts, o) => ask('voice.prepare', { texts, ...(o || {}) }) : () => Promise.resolve({ ready: 0 }),
      listen: host ? (o) => ask('voice.listen', o) : guestOnly('声で聞く'),
      stop: host ? () => ask('voice.stop') : () => Promise.resolve(true),
    },
    // 録音（権限 microphone。live・transcribe は speech も）。start({ live, keywords }) で録り始め、知らせ level（音量）・transcript（文）・keyword（単語が出た）が来る。
    // stop({ transcribe }) は { wav_base64, ms, text, keywords }。live の文字起こしは PC の Gemini Live、録った後の文字起こしは Flash-Lite
    mic: {
      start: host ? (o) => ask('mic.start', o) : guestOnly('録音'),
      stop: host ? (o) => ask('mic.stop', o) : guestOnly('録音'),
    },
    // 文字起こし（権限 speech）。録った音（base64）を文字にし、keywords のうち出てきた物も返す
    speech: { transcribe: host ? (audio_base64, o) => ask('speech.transcribe', { audio_base64, ...(o || {}) }) : guestOnly('文字起こし') },
    // 音の分析（端末の中で決まりで。AI なし）: 長さ・音量・声の割合・高さ（Hz）・音量の推移
    audio: { analyze: host ? (wav_base64) => ask('audio.analyze', { wav_base64 }) : guestOnly('音の分析') },
    // カメラ（権限 camera）。open は小アプリの「後ろ」に映像を出す（body を透明にすると見える）。capture は撮った絵と、端末の中での顔の判定を返す
    cam: {
      open: host ? (o) => ask('cam.open', o) : guestOnly('カメラ'),
      capture: host ? (o) => ask('cam.capture', o) : guestOnly('カメラ'),
      close: host ? () => ask('cam.close') : () => Promise.resolve(true),
    },
    // 端末の中の画像の判定（iPhone は Vision / Core Image、Android は ML Kit）。ネットに出さないので速い
    vision: {
      faces: host ? (src) => ask('vision.faces', { src }) : guestOnly('顔の判定'),
    },
    // 必要な所だけ AI に聞く（権限 ai。PC の Gemini Flash。鍵は PC の中だけ）。schema を渡すと JSON で返る
    ai: {
      ask: host ? (prompt, o) => ask('ai.ask', { prompt, ...(o || {}) }) : guestOnly('AI'),
    },
    // Bluetooth Low Energy（権限 bluetooth）。値はバイトの配列で受け渡す
    ble: {
      scan: host ? (o) => ask('ble.scan', o) : guestOnly('Bluetooth'),
      connect: host ? (id) => ask('ble.connect', { id }) : guestOnly('Bluetooth'),
      read: host ? (id, service, characteristic) => ask('ble.read', { id, service, characteristic }) : guestOnly('Bluetooth'),
      write: host ? (id, service, characteristic, bytes) => ask('ble.write', { id, service, characteristic, bytes: Array.from(bytes) }) : guestOnly('Bluetooth'),
      subscribe: host ? (id, service, characteristic) => ask('ble.subscribe', { id, service, characteristic }) : guestOnly('Bluetooth'),
      disconnect: host ? (id) => ask('ble.disconnect', { id }) : guestOnly('Bluetooth'),
    },
    // NFC（権限 nfc）。かざす。FeliCa（交通系 IC など）の読み取りと、NDEF タグの読み書き
    nfc: {
      read: host ? (o) => ask('nfc.read', o) : guestOnly('NFC'),
      write: host ? (o) => ask('nfc.write', o) : guestOnly('NFC'),
    },
    // ローカルネットワーク（権限 local_network）。同じ LAN の機器を探す・話す。インターネットには出ない
    lan: {
      status: host ? () => ask('lan.status') : () => Promise.resolve({ online: navigator.onLine }),
      discover: host ? (type, o) => ask('lan.discover', { type, ...(o || {}) }) : guestOnly('ローカルネットワーク'),
      fetch: host ? (url, o) => ask('lan.fetch', { url, ...(o || {}) }) : guestOnly('ローカルネットワーク'),
    },
    // 近くの Brood どうし（iPhone は Multipeer Connectivity、Android は Nearby Connections。権限 local_network と bluetooth）
    nearby: {
      start: host ? (o) => ask('nearby.start', o) : guestOnly('近くの端末'),
      peers: host ? () => ask('nearby.peers') : guestOnly('近くの端末'),
      send: host ? (peer, data) => ask('nearby.send', { peer, data }) : guestOnly('近くの端末'),
      stop: host ? () => ask('nearby.stop') : guestOnly('近くの端末'),
    },
    ui: {
      toast: (text) => (host ? ask('ui.toast', { text }) : Promise.resolve(console.info(text))),
      close: () => (host ? ask('ui.close') : Promise.resolve(window.close())),
      haptic: (kind = 'light') => (host ? ask('ui.haptic', { kind }) : Promise.resolve()),
    },
  };
  for (const k of ['ui', 'sensor', 'service', 'ble', 'nfc', 'lan', 'nearby', 'share', 'voice', 'cam', 'vision', 'ai']) Object.freeze(brood[k]);
  window.brood = Object.freeze(brood);
})();
