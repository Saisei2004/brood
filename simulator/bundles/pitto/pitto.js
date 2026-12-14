// ピッと（brood-bundle/1 の見本・NFC）
// 交通系 IC（FeliCa、システム 0003）の履歴サービス 090f を読み、残高と最近の使い方を出す。暗号の要らない所だけを読む。
// 1 ブロック 16 バイト: 0 機器 / 1 利用 / 4-5 日付 / 6-7 入場駅 / 8-9 出場駅 / 10-11 残高（リトルエンディアン）/ 12-14 通番
// NFC タグなら NDEF の中身（URL・文）を出す。読んだ結果は共有シート（AirDrop など）や近くの端末に送れる。
(async () => {
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((x) => x != null)); return e; };
  const info = await brood.ready();
  const theme = (t) => { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; };
  theme(info.theme); brood.on('theme', theme);

  const bytes = (hex) => hex.match(/../g).map((x) => parseInt(x, 16));
  const KIND = { 0x01: '乗車', 0x02: 'チャージ', 0x0d: 'バス', 0x0f: 'バス', 0x46: '買い物', 0x4b: '買い物', 0x14: '乗車（オート）' };
  function parseHistory(blocks) {
    const rows = blocks.map(bytes).filter((b) => b.length === 16 && b[0] !== 0).map((b) => {
      const dv = (b[4] << 8) | b[5];
      return { kind: KIND[b[1]] || `種別 ${b[1].toString(16)}`, y: 2000 + (dv >> 9), m: (dv >> 5) & 15, d: dv & 31, balance: b[10] | (b[11] << 8), seq: (b[12] << 16) | (b[13] << 8) | b[14] };
    });
    // 金額は 1 つ前（古い方）の残高との差
    rows.forEach((r, i) => { r.amount = rows[i + 1] ? r.balance - rows[i + 1].balance : null; });
    return rows;
  }
  const yen = (n) => n.toLocaleString('ja-JP');

  let last = null;
  async function read() {
    try {
      const card = await brood.nfc.read({ felica: { system: '0003', services: ['090f'] }, ndef: true, alert: 'カードかタグを iPhone の上の方にかざしてください' });
      brood.ui.haptic('success');
      const face = $('#face');
      face.classList.remove('read'); void face.offsetWidth; face.classList.add('read');
      if (card.type === 'felica') showCard(card); else showTag(card);
      $('#send').hidden = false;
      const prev = await brood.kv.get(`last:${card.idm || card.id}`);
      if (card.type === 'felica' && last && prev != null && prev !== last.balance) $('#sub').textContent = `前に読んだ時から ${last.balance - prev > 0 ? '+' : ''}${yen(last.balance - prev)} 円`;
      if (last) await brood.kv.set(`last:${card.idm || card.id}`, last.balance ?? null);
    } catch (e) {
      if (e.code !== 'Cancelled') brood.ui.toast(e.code === 'PermissionDenied' ? 'NFC を許可すると読めます' : e.message);
    }
  }

  function showCard(card) {
    const rows = parseHistory(card.services['090f'] || []);
    last = { kind: 'card', balance: rows[0]?.balance ?? 0, idm: card.idm, rows };
    $('#face').classList.remove('tag');
    $('#kind').textContent = '交通系 IC';
    $('#yen').classList.remove('none');
    $('#yen').textContent = yen(last.balance);
    $('#meta').textContent = `IDm ${card.idm.slice(0, 4)} •••• ${card.idm.slice(-4)}`;
    $('#sub').textContent = `${rows[0] ? `${rows[0].m}月${rows[0].d}日` : ''}に使ったのが最後です`;
    $('#tag').hidden = true; $('#hist').hidden = false;
    $('#rows').replaceChildren(...rows.map((r) => el('li', '',
      el('span', 'd', `${r.m}/${r.d}`),
      el('span', 'k', r.kind),
      el('span', `amt ${r.amount > 0 ? 'pos' : 'neg'}`, r.amount == null ? '' : `${r.amount > 0 ? '+' : '−'}${yen(Math.abs(r.amount))}`, el('span', 'bal', `残 ${yen(r.balance)}`)))));
  }

  function showTag(tag) {
    last = { kind: 'tag', id: tag.id, records: tag.records || [] };
    $('#face').classList.add('tag');
    $('#kind').textContent = 'NFC タグ';
    $('#yen').classList.add('none');
    $('#yen').textContent = `${last.records.length} 件`;
    $('#meta').textContent = `ID ${tag.id}`;
    $('#sub').textContent = 'タグの中身を読みました';
    $('#hist').hidden = true; $('#tag').hidden = false;
    $('#records').replaceChildren(...last.records.map((r) => {
      if (r.uri) { const a = el('a', '', r.uri); a.href = r.uri; a.target = '_blank'; a.rel = 'noopener'; return el('li', '', el('span', 'd', 'URL'), a); }
      return el('li', '', el('span', 'd', '文'), el('span', 'k', r.text ?? `(${r.type})`));
    }));
  }

  const summary = () => (last?.kind === 'card'
    ? `交通系 IC の残高は ${yen(last.balance)} 円（${new Date().toLocaleDateString('ja-JP')} に読みました）`
    : `NFC タグ ${last?.id}: ${(last?.records || []).map((r) => r.uri || r.text).join(' / ')}`);

  $('#tap').addEventListener('click', read);
  $('#share').addEventListener('click', () => brood.share.sheet({ title: 'ピッと', text: summary() }).catch((e) => brood.ui.toast(e.message)));
  $('#near').addEventListener('click', async () => {
    try {
      const { peers } = await brood.nearby.start({ name: 'ピッと' });
      if (!peers.length) { brood.ui.toast('近くに Brood の端末が見つかりません'); return; }
      await brood.nearby.send(peers[0].id, { kind: 'pitto', text: summary() });
      brood.ui.toast(`${peers[0].name}に送りました`);
    } catch (e) { brood.ui.toast(e.message); }
  });
  brood.on('nearby', (m) => { $('#got').hidden = false; $('#got').textContent = `${m.from.name}から: ${m.data?.text ?? JSON.stringify(m.data)}`; });
})();
