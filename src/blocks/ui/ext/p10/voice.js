// p10 家電操作: 声で操作するシート（家の画面の右上のマイクから。§設計書 C10・V-01/V-03/V-04）。
//   聞く → 文字起こしの帯 → 意図のカード（何を・どう変えるか）→ 1.5 秒の輪が一周したら送る（「直す」で止めて聞き直す）
//   曖昧（「照明つけて」）→ 「どの照明ですか？」で機器を選ぶ。状態を聞く（「寝室は何度？」）→ 値と、いつ届いた値か。
//   確かめの要る操作（解錠・暖房器具を入れる・シャットダウン）は声では送らない。わからない時は例を添えてもう一度。
// 意図の読み取りは model.parseVoice（模擬。本物は端末内の音声認識＋端末内の言語モデル）。送るのは output.device_control.voice。
import { h, icon, pressable, hm } from '../../../../ui/dom.js';
import { button } from '../../../../ui/kit.js';
import { openSheet, showToast } from '../../../../ui/overlays.js';
import { parseVoice, kindOf, fullName, freshness, KIND } from '../../../ext/p10/model.js';
import { nodeOf } from './tiles.js';

const AUTO_MS = 1500;
const EXAMPLES = ['寝室のエアコンを25度に', 'リビングは何度？', 'おやすみ'];

// 送った直後のトーストの文（届いたかはタイルの「送信中」と、失敗のトーストが知らせる）
//   「暖房25℃で入れる」→「寝室のエアコンを暖房25℃で入れます」、「設定 25℃」→「寝室のエアコンを設定25℃にします」
function willDo(dev, what) {
  const name = fullName(dev);
  if (/る$/.test(what)) return `${name}を${what.replace(/る$/, 'ます')}`;
  if (/す$/.test(what)) return `${name}を${what.replace(/す$/, 'します')}`;
  if (/^(設定|明るさ|色|音量) /.test(what)) return `${name}を${what.replace(' ', '')}にします`;
  return `${name}を${what}します`;
}

export function openVoice(c) {
  const rt = c.rt;
  const nid = nodeOf(rt)?.id || 'home';
  const body = h('div', { class: 'p10-voice' });
  const foot = h('div', { class: 'btn-row p10-voice-foot' });
  let timer = null, off = null, closed = false;
  const sheet = openSheet(c.view.overlay, { title: '声で操作', titleCenter: true, content: body, footer: foot, detents: ['mid'], detent: 'mid', onClose: () => { closed = true; clearTimeout(timer); off?.(); } });
  const devices = () => rt.db.all('SELECT * FROM "devices" ORDER BY pos', [], 'devices');
  const scenes = () => rt.db.all('SELECT * FROM "scenes" ORDER BY pos', [], 'scenes');
  const heardLine = (text) => h('div', { class: 'p10-heard' }, icon('mic'), h('span', {}, text));
  const setFoot = (...els) => { foot.replaceChildren(...els.filter(Boolean)); foot.style.display = els.some(Boolean) ? '' : 'none'; };

  function listen() {
    clearTimeout(timer);
    if (rt.perm?.microphone === false) {
      body.replaceChildren(h('div', { class: 'p10-vstate' }, h('span', { class: 'p10-mic off' }, icon('mic-off')), h('div', { class: 'p10-vtitle' }, 'マイクへのアクセスがオフです'),
        h('p', { class: 'p10-sub' }, '家の画面のボタンと、機器の画面からは今までどおり操作できます')));
      setFoot(button({ label: '設定を開く', variant: 'secondary', onTap: () => c.exec('go:settings') }));
      return;
    }
    body.replaceChildren(h('div', { class: 'p10-vstate', role: 'status' },
      h('span', { class: 'p10-mic on', 'aria-hidden': 'true' }, h('i'), h('i'), icon('mic')),
      h('div', { class: 'p10-vtitle' }, '聞いています'),
      h('p', { class: 'p10-sub' }, `例: ${EXAMPLES.map((e) => `「${e}」`).join('')}`)));
    setFoot(null);
  }

  function heard(text) {
    if (closed) return;
    clearTimeout(timer);
    const r = parseVoice(text, devices(), scenes());
    const top = heardLine(text);
    if (r.type === 'set' || r.type === 'scene') return confirm(text, r, top);
    if (r.type === 'ask') return answer(r, top);
    if (r.type === 'ambiguous') return askWhich(text, r, top);
    if (r.type === 'danger') {
      body.replaceChildren(top, h('div', { class: 'p10-vcard' }, h('span', { class: 'p10-vico warn' }, icon(kindOf(r.dev).iconOff || kindOf(r.dev).icon)),
        h('div', {}, h('div', { class: 'p10-vtitle' }, `${fullName(r.dev)}の${r.what}は声では送りません`), h('p', { class: 'p10-sub' }, '誤って動くと危ないため、機器の画面で長押しして操作してください'))));
      return setFoot(null);
    }
    body.replaceChildren(top, h('div', { class: 'p10-vstate' }, h('div', { class: 'p10-vtitle' }, 'わかりませんでした'),
      h('p', { class: 'p10-sub' }, '「寝室のエアコンを25度に」のように、部屋と機器の名前を入れてもう一度お試しください')));
    setFoot(button({ label: 'もう一度', variant: 'primary', onTap: listen }));
  }

  // 意図のカード。輪が一周したら送る。「直す」で止めて聞き直す
  function confirm(text, r, top) {
    const isScene = r.type === 'scene';
    const title = isScene ? `「${r.scene.name}」を実行` : fullName(r.dev);
    const what = isScene ? `${(r.scene.actions || []).filter((a) => !a.wait).length}件の操作をまとめて送ります` : r.what;
    const ico = isScene ? (r.scene.icon || 'play.circle') : kindOf(r.dev).icon;
    body.replaceChildren(top, h('div', { class: 'p10-vcard' }, h('span', { class: 'p10-vico' }, icon(ico)),
      h('div', {}, h('div', { class: 'p10-vtitle' }, title), h('div', { class: 'p10-vwhat' }, what), r.keep ? h('p', { class: 'p10-sub' }, `ほかはそのまま（${r.keep}）`) : null)));
    const go = () => {
      clearTimeout(timer);
      if (closed) return;
      c.exec(`call:${nid}.voice`, { text });
      sheet.close();
      showToast(c.view.overlay, { text: isScene ? `「${r.scene.name}」を実行します` : willDo(r.dev, r.what), iconName: 'mic' });
    };
    const send = button({ label: '送る', variant: 'primary', onTap: go });
    const ring = h('span', { class: 'p10-autoring', 'aria-hidden': 'true' }, h('i'));
    send.prepend(ring);
    send.setAttribute('aria-label', '送る。1.5秒後に自動で送ります');
    setFoot(button({ label: '直す', variant: 'secondary', onTap: listen }), send);
    timer = setTimeout(go, AUTO_MS);
  }

  // 状態を聞かれた: 値と、いつ届いた値か（読み上げは設定でオンの時。模擬では字幕だけ）
  function answer(r, top) {
    const seen = nodeOf(rt, 'input.device_event')?.out.seen || {};
    const rows = r.sensors.map((d) => {
      const s = d.state || {};
      const fr = freshness(seen[d.slug], rt.now());
      return h('div', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, d.room), h('span', { class: 'subtitle num' }, seen[d.slug] ? `${hm(seen[d.slug])}の値（${fr.text === '今' ? 'たった今' : fr.text}）` : '値が届いていません')),
        h('span', { class: 'p10-vnum num' }, (s.temp ?? 0).toFixed(1), h('small', {}, '℃'), h('span', { class: 'p10-vhum' }, `湿度${Math.round(s.hum ?? 0)}%`)));
    });
    body.replaceChildren(top, h('div', { class: 'inset', role: 'list' }, rows));
    setFoot(null);
  }

  // 曖昧: 候補の機器を選ぶ（応答の無い機器は選べない）
  function askWhich(text, r, top) {
    const name = { light: '照明', aircon: 'エアコン', curtain: 'カーテン', tv: 'テレビ', audio: 'オーディオ', heater: 'ヒーター', lock: '鍵', pc: 'PC' }[r.kind] || '機器';
    const rows = r.candidates.map((d) => {
      const dead = d.reach === 'unreachable';
      const el = h('button', { class: `row p10-pick ${dead ? 'dead' : ''}`, role: 'listitem', 'aria-disabled': dead ? 'true' : null },
        h('span', { class: 'lead sym' }, icon(KIND[d.kind]?.icon || 'lightbulb')),
        h('span', { class: 'main' }, h('span', { class: 'title' }, fullName(d)), h('span', { class: 'subtitle' }, dead ? '応答なし' : kindOf(d).text(d.state || {}))));
      el.style.setProperty('--sep-left', '58px');
      if (!dead) pressable(el, () => {
        c.exec(`call:${nid}.voice`, { text, slug: d.slug });
        sheet.close();
        const rr = parseVoice(text, [d]);
        showToast(c.view.overlay, { text: rr.type === 'set' ? willDo(d, rr.what) : `${fullName(d)}に送りました`, iconName: 'mic' });
      });
      return el;
    });
    body.replaceChildren(top, h('div', { class: 'p10-vtitle p10-vq' }, `どの${name}ですか？`), h('div', { class: 'inset', role: 'list' }, rows));
    setFoot(button({ label: '話し直す', variant: 'secondary', onTap: listen }));
  }

  off = rt.on('sim.speech', (p) => heard(String(p?.text || '')));
  listen();
  return sheet;
}
