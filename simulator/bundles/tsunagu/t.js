// つなぐ（brood-bundle/1 の見本・端末どうし）
//   Bluetooth … 探す → つなぐ。心拍（Heart Rate 0x180D の 0x2A37 を通知で）・温湿度（0x181A の 0x2A6E・0x2A6F を読む）・ライト（書く）
//   ネットワーク … Bonjour（_http._tcp）で同じ LAN の機器を探し、押すとその機器に取りに行く
//   近くの端末 … 近くの Brood と一言をやりとりする
//   届いた物 … AirDrop・共有シートでこの小アプリに送られたファイル
(async () => {
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((x) => x != null)); return e; };
  const info = await brood.ready();
  const theme = (t) => { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; };
  theme(info.theme); brood.on('theme', theme);
  const busy = (b, on, label) => { b.classList.toggle('busy', on); b.textContent = on ? '探しています…' : label; };
  const fail = (e) => brood.ui.toast(e.code === 'PermissionDenied' ? '許可すると使えます' : e.message);

  document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    for (const p of ['ble', 'lan', 'near']) $(`#${p}`).hidden = p !== b.dataset.p;
  }));

  // ---------- Bluetooth ----------
  const HR = '180d', HR_MEAS = '2a37', ENV = '181a', TEMP = '2a6e', HUM = '2a6f';
  const LAMP = '6e400001-b5a3-f393-e0a9-e50e24dcca9e', LAMP_CTL = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
  const bars = (rssi) => { const n = rssi > -60 ? 4 : rssi > -70 ? 3 : rssi > -80 ? 2 : 1; return el('span', 'bars', ...[5, 8, 11, 14].map((h, i) => { const b = el('i', i < n ? 'on' : ''); b.style.height = `${h}px`; return b; })); };
  let connected = null, hrSeries = [];

  $('#scan').addEventListener('click', async () => {
    const b = $('#scan'); busy(b, true, '探す');
    try {
      const list = await brood.ble.scan({ seconds: 1.5 });
      $('#devices').replaceChildren(...(list.length ? list : [{ none: true }]).map((d) => d.none ? el('li', 'hint', '見つかりませんでした') :
        el('li', '', bars(d.rssi), el('div', 'main', el('div', 'name', d.name), el('div', 'sub', `${d.rssi} dBm・${d.services.length} 個のサービス`)), (() => {
          const g = el('button', 'go', connected === d.id ? 'つないだ' : 'つなぐ');
          if (connected === d.id) g.classList.add('on');
          g.addEventListener('click', () => connect(d, g));
          return g;
        })())));
    } catch (e) { fail(e); } finally { busy(b, false, '探す'); }
  });

  async function connect(d, btn) {
    try {
      if (connected) await brood.ble.disconnect(connected);
      const dev = await brood.ble.connect(d.id);
      connected = d.id;
      document.querySelectorAll('#devices .go').forEach((x) => { x.classList.remove('on'); x.textContent = 'つなぐ'; });
      btn.classList.add('on'); btn.textContent = 'つないだ';
      brood.ui.haptic('light');
      const has = (s) => dev.services.some((x) => x.uuid.includes(s));
      const live = $('#live'); live.hidden = false;
      if (has(HR)) {
        hrSeries = [];
        live.replaceChildren(el('div', 'what', `${dev.name}・心拍`), el('div', '', el('span', 'big', '—'), el('span', 'unit', '回/分')), el('canvas'));
        await brood.ble.subscribe(d.id, HR, HR_MEAS);
      } else if (has(ENV)) {
        const t = await brood.ble.read(d.id, ENV, TEMP), h = await brood.ble.read(d.id, ENV, HUM);
        const v = (b) => ((b[0] | (b[1] << 8)) << 16 >> 16) / 100;   // 0.01 単位・符号つき
        live.replaceChildren(el('div', 'what', `${dev.name}`), el('div', '', el('span', 'big', v(t.bytes).toFixed(1)), el('span', 'unit', '℃')), el('div', 'what', `湿度 ${v(h.bytes).toFixed(0)}%`));
      } else if (dev.services.some((x) => x.uuid === LAMP)) {
        const cur = (await brood.ble.read(d.id, LAMP, LAMP_CTL)).bytes;
        const on = el('button', `go ${cur[0] ? 'on' : ''}`, cur[0] ? 'つけている' : '消している');
        const r = el('input'); r.type = 'range'; r.min = 0; r.max = 255; r.value = cur[1]; r.setAttribute('aria-label', '明るさ');
        const send = () => brood.ble.write(d.id, LAMP, LAMP_CTL, [on.classList.contains('on') ? 1 : 0, Number(r.value)]).catch(fail);
        on.addEventListener('click', () => { const v = !on.classList.contains('on'); on.classList.toggle('on', v); on.textContent = v ? 'つけている' : '消している'; send(); });
        r.addEventListener('change', send);
        live.replaceChildren(el('div', 'what', dev.name), el('div', 'row', on, r));
      }
    } catch (e) { fail(e); }
  }
  brood.on('ble', (m) => {
    if (!m.characteristic.includes(HR_MEAS)) return;
    const b = m.bytes, bpm = b[0] & 1 ? b[1] | (b[2] << 8) : b[1];   // 先頭のビットで 8 か 16 ビット
    hrSeries.push(bpm); if (hrSeries.length > 40) hrSeries.shift();
    const live = $('#live'); live.querySelector('.big').textContent = bpm;
    const c = live.querySelector('canvas'); if (!c) return;
    const w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1; c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext('2d'); g.scale(dpr, dpr);
    const lo = Math.min(...hrSeries) - 3, hi = Math.max(...hrSeries) + 3;
    g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--acc'); g.lineWidth = 2; g.lineJoin = 'round'; g.beginPath();
    hrSeries.forEach((v, i) => { const x = (i / 39) * w, y = h - ((v - lo) / (hi - lo)) * h; i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  });

  // ---------- 同じネットワーク ----------
  brood.lan.status().then((s) => { $('#lanstat').textContent = s.addresses?.length ? `この端末のアドレス: ${s.addresses.join('・')}` : ''; }).catch(() => {});
  $('#discover').addEventListener('click', async () => {
    const b = $('#discover'); busy(b, true, '探す');
    try {
      const found = await brood.lan.discover('_http._tcp', { seconds: 3 });
      $('#services').replaceChildren(...(found.length ? found : [{ none: true }]).map((s) => s.none ? el('li', 'hint', '見つかりませんでした（Web の画面を名乗る機器が無いか、ルーターが止めています）') : (() => {
        const addr = s.addresses?.[0] || s.host;
        const li = el('li', '', el('div', 'main', el('div', 'name', s.name), el('div', 'sub', `${addr}:${s.port}`)));
        const g = el('button', 'go', '開く');
        g.addEventListener('click', async () => {
          try {
            const r = await brood.lan.fetch(`http://${addr}:${s.port}/`);
            const title = (r.text || '').match(/<title>([^<]{0,80})/i)?.[1];
            li.querySelector('.sub').textContent = `${addr}:${s.port}・${r.status}${title ? `・${title.trim()}` : ''}`;
          } catch (e) { fail(e); }
        });
        li.append(g);
        return li;
      })()));
    } catch (e) { fail(e); } finally { busy(b, false, '探す'); }
  });

  // ---------- 近くの端末 ----------
  let peers = [];
  const showPeers = (list) => {
    peers = list;
    $('#peers').replaceChildren(...(list.length ? list.map((p) => el('li', '', el('div', 'main', el('div', 'name', p.name), el('div', 'sub', p.id)))) : [el('li', 'hint', 'まだ見つかりません')]));
    $('#say').hidden = !list.length;
  };
  const log = (who, text, me = false) => { const li = el('li', me ? 'me' : '', el('b', '', who), text); $('#log').prepend(li); };
  $('#hello').addEventListener('click', async () => { try { const r = await brood.nearby.start({ name: 'つなぐ' }); showPeers(r.peers); } catch (e) { fail(e); } });
  brood.on('peers', showPeers);
  brood.on('nearby', (m) => log(m.from.name, m.data?.text ?? JSON.stringify(m.data)));
  $('#say').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('#msg').value.trim(); if (!text) return;
    $('#msg').value = '';
    log('自分', text, true);
    await brood.nearby.send('*', { text }).catch(fail);
  });

  // ---------- 届いた物（AirDrop など） ----------
  brood.on('incoming', ({ files }) => {
    $('#inbox').hidden = false;
    for (const f of files) $('#files').prepend(el('li', '', el('div', 'main', el('div', 'name', f.name), el('div', 'sub', f.type), f.text ? el('pre', '', f.text.slice(0, 400)) : null)));
    brood.ui.haptic('success');
  });
})();
