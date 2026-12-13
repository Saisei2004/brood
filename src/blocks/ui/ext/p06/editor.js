// p06 ひび帳: 書く画面（T07 の変種「長文」）。上に日付・場所・天気・気分、全画面の本文、下に道具（写真・場所・気分・声・問い）。
// 手を止めて 1 秒で自動保存。完了で保存済みにし、空なら捨てる。声は recipe.voice_note が本文へ流し込む。
import { claim } from '../../../ext/p06/claim.js';
import { h, icon, pressable, rc, photoImg, sheet, fmtDur, ensureLock, attachmentsOf, T, A, J } from './common.js';
import { button } from '../../../../ui/kit.js';
import { showToast } from '../../../../ui/overlays.js';
import { ensureDraft, finalize, getEntry, jDate, hm, dayKey, keyToMs, timeFields, WEATHER, MOODS, moodOf, nearbyPlaces, HOME, geocode, isEmptyEntry, extractTags, entryTitle, aiTitle, tagCandidates, placeWords } from '../../../ext/p06/journal.js';

claim('ui.text_editor', {
  render(item, c) {
    ensureLock(c);
    const rt = c.rt, s = J(rt);
    const id = ensureDraft(rt, { row: c.scope.row?.id ? getEntry(rt, c.scope.row.id) : null, at: c.scope.at ?? null });
    const isNew = !c.scope.row?.id;
    const voice = [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.voice_note' && (!n.cfg.insert_into || n.cfg.insert_into === item.id));
    const photosNode = [...rt.nodes.values()].find((n) => n.cfg.type === 'input.photo_pick');
    const askNode = [...rt.nodes.values()].find((n) => n.cfg.type === 'proc.ask_ai' && n.cfg.output?.question);
    const gpsNode = [...rt.nodes.values()].find((n) => n.cfg.type === 'input.location');
    const wNode = [...rt.nodes.values()].find((n) => n.cfg.type === 'input.weather');
    const box = h('div', { class: 'p06-ed' });
    const offs = [];
    const geoNode = [...rt.nodes.values()].find((n) => n.cfg.type === 'proc.geocode');
    // この書く画面がまだ積まれているか（戻った後の出来事には反応しない）
    const alive = () => !box._mounted || rt.nav.stack.some((e) => e.screen === box._screen);
    const on = (evt, fn) => { const off = rt.on(evt, fn); offs.push(off); };
    let st = { weather: null, place: null, banner: null, sugOff: false };
    if (isNew) {
      const prev = rt.nav.stack[rt.nav.stack.length - 2]?.screen;
      const link = c.scope.link || (prev === 'on_this_day' ? rt.nodes.get('on_this_day')?.out.rows?.[0]?.id : null);
      const e = getEntry(rt, id);
      if (link && getEntry(rt, link) && !(e.links || []).includes(link)) rt.db.update(T, id, { links: [...(e.links || []), link] });
    }

    // ---- 本文 ----
    const ta = h('textarea', { class: 'p06-ed-text', placeholder: '今日のことを書く', 'aria-label': '本文', rows: 2 });
    const ti = h('input', { class: 'p06-ed-title', 'aria-label': '見出し', placeholder: '見出し', enterkeyhint: 'next' });
    let tiTmr = null;
    ti.addEventListener('input', () => { clearTimeout(tiTmr); tiTmr = setTimeout(() => rt.db.update(T, id, { title: ti.value.trim() || null }), 600); });
    ti.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ta.focus(); } });
    const drawTitle = () => { const e = getEntry(rt, id); if (document.activeElement !== ti) ti.value = e?.title || ''; ti.style.display = e?.title || document.activeElement === ti ? '' : 'none'; };
    let written = getEntry(rt, id)?.body ?? '';
    ta.value = written;
    const grow = () => { ta.style.height = 'auto'; ta.style.height = `${Math.max(140, ta.scrollHeight)}px`; };
    // 保存の状態はいつも見せる（「<」は無く、完了だけ。手を止めると自動で保存する。06-4）
    const saved = h('span', { class: 'p06-ed-saved show', role: 'status', 'aria-live': 'polite' }, isNew && !written ? '自動で保存します' : '保存済み');
    let tmr = null;
    const flush = () => {
      clearTimeout(tmr); tmr = null;
      const e = getEntry(rt, id); if (!e || ta.value === e.body) return;
      written = ta.value;
      rt.db.update(T, id, { body: ta.value });
      saved.textContent = '保存済み';
      drawSug();
    };
    ta.addEventListener('input', () => { grow(); clearTimeout(tmr); tmr = setTimeout(flush, 1000); drawTags(); saved.textContent = '保存中'; });

    // ---- 上: 日付・場所・天気・気分 ----
    const head = h('div', { class: 'p06-ed-head' });
    const chips = h('div', { class: 'p06-ed-chips' });
    const tags = h('div', { class: 'p06-ed-tags' });
    const media = h('div', { class: 'p06-ed-media' });
    const drawTags = () => {
      const fromBody = new Set(extractTags(ta.value)), e = getEntry(rt, id);
      const t = [...new Set([...fromBody, ...(e?.tags || [])])];
      // 本文の #タグ は本文を直して外す。候補から付けたタグは × で外せる
      rc(tags, ...t.map((x) => fromBody.has(x) ? h('span', { class: 'p06-tag' }, `#${x}`)
        : h('span', { class: 'p06-tag rm' }, `#${x}`, pressable(h('button', { class: 'p06-tag-x', 'aria-label': `タグ「${x}」を外す` }, icon('xmark')), () => { const e2 = getEntry(rt, id); rt.db.update(T, id, { tags: (e2.tags || []).filter((y) => y !== x) }); }))));
      tags.style.display = t.length ? '' : 'none';
    };
    // 見出しとタグの候補（personas/06 E1・A13・S3-9）。手を止めた後に、本文の文と今までのタグからだけ作る。勝手には付けない
    const sugBox = h('div', { class: 'p06-sug-w' });
    const tagWords = () => [...new Set(rt.db.all(`SELECT tags FROM "${T}" WHERE deleted_at IS NULL AND status = 'saved' AND tags IS NOT NULL`).flatMap((r) => { try { return JSON.parse(r.tags) || []; } catch { return []; } }))];
    const drawSug = () => {
      const e = getEntry(rt, id);
      if (!e || st.sugOff || rt.settings.ai_on_device === false || tmr) { if (!tmr) rc(sugBox); return; }
      const title = !e.title && [...String(e.body || '').replace(/\s/g, '')].length >= 40 ? aiTitle(e.body, [...tagWords(), ...placeWords()]) : '';
      const tg = tagCandidates(rt, e).filter((x) => !(st.sugNo || []).includes(x));
      if (!title && !tg.length) { rc(sugBox); return; }
      const rows = [];
      if (title) rows.push(h('div', { class: 'p06-sug-r' }, h('span', { class: 'k' }, '見出し'), h('span', { class: 'v' }, title),
        button({ label: '付ける', variant: 'secondary', size: 'small', onTap: () => { rt.db.update(T, id, { title }); } })));
      if (tg.length) rows.push(h('div', { class: 'p06-sug-r' }, h('span', { class: 'k' }, 'タグ'), h('span', { class: 'v chips' }, tg.map((x) =>
        pressable(h('button', { class: 'p06-chip add', 'aria-label': `タグ「${x}」を付ける` }, icon('plus'), h('span', {}, `#${x}`)), () => { const e2 = getEntry(rt, id); rt.db.update(T, id, { tags: [...new Set([...(e2.tags || []), x])] }); })))));
      rc(sugBox, h('div', { class: 'p06-sug', role: 'group', 'aria-label': '見出しとタグの候補' },
        h('div', { class: 'p06-sug-h' }, h('span', {}, '候補'), h('span', { class: 'p06-ai-src' }, icon('smartphone'), '端末内で推定'), h('span', { class: 'sp' }),
          pressable(h('button', { class: 'p06-iconbtn sm', 'aria-label': '候補を閉じる' }, icon('xmark')), () => { st.sugOff = true; drawSug(); })),
        ...rows));
    };
    function drawHead() {
      const e = getEntry(rt, id); if (!e) return;
      const dateBtn = pressable(h('button', { class: 'p06-ed-date', 'aria-label': `日付と時刻、${jDate(e.occurred_at)} ${hm(e.occurred_at)}。変える` },
        h('span', { class: 'd' }, jDate(e.occurred_at, { year: new Date(e.occurred_at).getFullYear() !== new Date(rt.now()).getFullYear() })), h('span', { class: 't num' }, hm(e.occurred_at)), icon('chevron.down')), () => dateSheet());
      rc(head, h('div', { class: 'p06-ed-row' }, dateBtn, saved));
      const ch = [];
      const chip = (ic, text, onTap, cls = '', a11y) => { const b = h('button', { class: `p06-chip ${cls}`, 'aria-label': a11y || text }, ic ? icon(ic) : null, h('span', {}, text)); pressable(b, onTap); return b; };
      if (e.place?.name) ch.push(chip('mappin', e.place.name, placeSheet, '', `場所、${e.place.name}。変える`));
      else if (st.place === 'locating') ch.push(chip('mappin', '場所を確かめています', placeSheet, 'wait'));
      else if (st.place === 'denied') ch.push(chip('map-pin-off', '場所なし', placeSheet, 'off', '場所なし。位置情報へのアクセスがオフです'));
      else ch.push(chip('mappin', '場所を追加', placeSheet, 'add'));
      if (st.weather === 'loading') ch.push(chip('cloud', e.weather ? '天気を取り直しています' : '天気を取得中', null, 'wait'));
      else if (e.weather?.c) ch.push(chip(WEATHER[e.weather.c]?.icon, `${WEATHER[e.weather.c]?.label} ${e.weather.t}℃`, null, 'static', `天気、${WEATHER[e.weather.c]?.label} ${e.weather.t}度`));
      const m = moodOf(e.mood);
      if (m) ch.push(chip(m.icon, m.label, moodSheet, '', `気分、${m.label}。変える`));
      if (!String(ta.value).trim()) ch.push(chip('doc.text', 'テンプレート', templateSheet, 'add'));
      rc(chips, ...ch);
    }
    function drawMedia() {
      const ph = attachmentsOf(rt, id, 'photo'), au = attachmentsOf(rt, id, 'audio');
      const out = [];
      if (st.banner) out.push(st.banner);
      for (const lid of getEntry(rt, id)?.links || []) {
        const x = getEntry(rt, lid); if (!x) continue;
        const y = new Date(rt.now()).getFullYear() - new Date(x.occurred_at).getFullYear();
        out.push(h('div', { class: 'p06-ed-au p06-ed-link' }, h('span', { class: 'p06-ed-au-ic' }, icon('arrow.uturn.backward')),
          h('span', { class: 'p06-ed-au-m' }, h('span', { class: 't' }, entryTitle(x) || '（本文なし）'), h('span', { class: 's' }, `${y > 0 ? `${y}年前・` : ''}${jDate(x.occurred_at, { year: y > 0 })}の記録の続き`)),
          pressable(h('button', { class: 'p06-iconbtn sm', 'aria-label': 'つながりを外す' }, icon('xmark')), () => { const e2 = getEntry(rt, id); rt.db.update(T, id, { links: (e2.links || []).filter((z) => z !== lid) }); })));
      }
      if (ph.length) {
        out.push(h('div', { class: 'p06-ed-strip', role: 'list', 'aria-label': `写真${ph.length}枚` }, ph.map((p, i) => {
          const cell = h('div', { class: 'p06-ed-ph', role: 'listitem' }, photoImg(p.file, { size: 200, alt: `写真${i + 1}` }),
            pressable(h('button', { class: 'p06-ed-x', 'aria-label': `写真${i + 1}を外す` }, icon('xmark')), () => { rt.db.remove(A, p.id, { soft: false }); }));
          return cell;
        })));
      }
      for (const a of au) {
        const text = (a.transcript || []).map((x) => x.text).join('');
        out.push(h('div', { class: 'p06-ed-au' }, h('span', { class: 'p06-ed-au-ic' }, icon('waveform')),
          h('span', { class: 'p06-ed-au-m' }, h('span', { class: 't' }, `声 ${fmtDur(a.duration_ms)}`), h('span', { class: 's' }, text ? '文字にして本文に入れました' : '声が聞き取れませんでした。音声は残しています')),
          pressable(h('button', { class: 'p06-iconbtn sm', 'aria-label': '声の録音を外す' }, icon('xmark')), () => rt.db.remove(A, a.id, { soft: false }))));
      }
      rc(media, ...out);
    }

    // ---- 下: 道具（写真・場所・気分・声・問い）と録音中の帯 ----
    const tool = (ic, label, onTap, extra = '') => { const b = h('button', { class: `p06-tool ${extra}`, 'aria-label': label }, icon(ic), h('span', { class: 'l' }, label)); pressable(b, onTap); return b; };
    const micBtn = tool('mic', '声', () => { if (rt.perm.microphone === false) { showToast(c.view.overlay, { text: 'マイクへのアクセスがオフです', iconName: 'mic-off' }); return; } rt.exec(`start:${voice.id}`, { row: getEntry(rt, id) }); }, 'mic');
    const askBtn = askNode && rt.settings.ai_on_device !== false ? tool('message-circle-question-mark', '問いかけ', () => { flush(); rt.exec(`run:${askNode.id}`); setTimeout(() => box.closest('.scroll')?.scrollTo({ top: 1e5, behavior: 'smooth' }), 60); }) : null;
    const tools = h('div', { class: 'p06-tools' }, tool('photo', '写真', pickSheet), tool('mappin', '場所', placeSheet), tool('face-slightly-smiling', '気分', moodSheet), voice ? micBtn : null, askBtn);
    const recTime = h('span', { class: 'p06-rec-t num' }, '0:00');
    const bars = h('span', { class: 'p06-rec-w', 'aria-hidden': 'true' }, Array.from({ length: 12 }, () => h('i')));
    const live = h('span', { class: 'p06-rec-live' });
    const rec = h('div', { class: 'p06-rec', role: 'status', 'aria-label': '録音中' }, h('span', { class: 'dot' }), h('span', { class: 'p06-rec-m' }, h('span', { class: 'p06-rec-k' }, '録音中', recTime), live), bars,
      button({ label: '止める', iconName: 'stop.fill', variant: 'primary', onTap: () => rt.exec(`stop:${voice.id}`) }));
    const bar = h('div', { class: 'p06-ed-bar glass' }, tools, rec);
    c.t07?.tools.append(bar);   // 道具の帯は型（T07 の変種 長文）の下の段に置く
    const lv = [];
    c.live(() => {
      if (!box._mounted && box.isConnected) { box._mounted = true; box._screen = box.closest('.screen')?.dataset.screen; grow(); requestAnimationFrame(grow); }
      const o = voice?.out; const recording = o?.state === 'recording' && o.entry_id === id;
      bar.classList.toggle('recording', !!recording);
      if (recording) {
        recTime.textContent = fmtDur(o.elapsed_ms);
        if (live._t !== o.live) { live._t = o.live; live.textContent = o.live || '話してください'; }
        lv.push(o.level || 0); if (lv.length > 12) lv.shift();
        [...bars.children].forEach((b, i) => { b.style.transform = `scaleY(${Math.max(0.12, lv[i] ?? 0.1)})`; });
      }
    });
    on(`${voice?.id}.done`, (p) => { if (p.entry_id === id && voice.out.notice === 'silent') showToast(c.view.overlay, { text: '声が聞き取れませんでした。音声は残しています', iconName: 'waveform' }); });

    // ---- 場所と天気（新しい記録だけ自動で 1 回） ----
    const e0 = getEntry(rt, id);
    if (isNew && !e0.place && gpsNode && rt.settings.attach_place !== false && !s[`gps:${id}`]) {
      s[`gps:${id}`] = true;
      if (rt.perm.location_when_in_use === false) st.place = 'denied';
      else { st.place = 'locating'; rt.exec(`run:${gpsNode.id}`); if (wNode && rt.settings.attach_weather !== false) st.weather = 'loading'; }
    }
    on(`${gpsNode?.id}.denied`, () => { st.place = 'denied'; st.weather = null; drawHead(); });
    on(`${geoNode?.id}.place`, (p) => { if (st.place !== 'locating') return; st.place = null; if (p) rt.db.update(T, id, { place: p }); drawHead(); });
    on(`${wNode?.id}.now`, (w) => { if (st.weather !== 'loading') return; st.weather = null; if (w) rt.db.update(T, id, { weather: { c: w.c, t: w.t } }); drawHead(); });

    // ---- 完了: 保存済みにする（空なら捨てる） ----
    on('ev.entry_done', () => {
      if (!alive()) return;
      flush();
      const r = finalize(rt, id);
      // 写真の上の操作（戻る・編集）の間に挟まらないよう、下に出す（J4）
      if (r && isNew) showToast(c.view.overlay, { text: '記録しました', iconName: 'checkmark.circle' }).el.classList.add('p06-toast-low');
    });
    on('nav', () => {
      if (tmr) flush();
      // 何も書かずに戻ったら、空の下書きは残さない
      if (alive()) return;
      const e = getEntry(rt, id);
      if (e && e.status === 'draft' && isEmptyEntry(rt, e)) { rt.db.remove(T, id, { soft: false }); if (s.draftId === id) s.draftId = null; }
      offs.forEach((f) => f());
    });
    c.onData((ch) => {
      if (ch.table === T && ch.row?.id === id) {
        const e = getEntry(rt, id);
        if (e && e.body !== written && e.body !== ta.value) { written = e.body; ta.value = e.body; grow(); drawTags(); }
        if (e && !tmr && !isEmptyEntry(rt, e)) saved.textContent = '保存済み';
        drawHead(); drawTitle(); drawTags(); drawSug(); drawMedia();
      }
      if (ch.table === A) drawMedia();
    });

    // ---- シート ----
    function dateSheet() {
      const e = getEntry(rt, id), now = rt.now();
      const t = new Date(e.occurred_at);
      const list = h('div', { class: 'inset', role: 'list' });
      for (let i = 0; i < 7; i++) {
        const d = new Date(keyToMs(dayKey(now)) - i * 86400000); d.setHours(t.getHours(), t.getMinutes());
        const ms = Math.min(d.getTime(), now);
        const sel = dayKey(ms) === e.local_date;
        const row = h('button', { class: 'row', role: 'listitem', 'aria-pressed': String(sel) }, h('span', { class: 'main' }, h('span', { class: 'title' }, i === 0 ? '今日' : i === 1 ? '昨日' : jDate(ms)), i < 2 ? h('span', { class: 'subtitle' }, jDate(ms)) : null), sel ? h('span', { class: 'p06-check' }, icon('checkmark')) : null);
        pressable(row, () => { setWhen(ms); sh.close(); });
        list.append(row);
      }
      const times = h('div', { class: 'p06-times' }, ['7:30', '12:30', '18:30', '21:30'].map((x) => pressable(h('button', { class: 'p06-chip' }, x), () => { const [hh, mm] = x.split(':').map(Number); const d = new Date(getEntry(rt, id).occurred_at); d.setHours(hh, mm, 0, 0); setWhen(Math.min(d.getTime(), rt.now())); sh.close(); })));
      const sh = sheet(c, { title: '日付と時刻', content: h('div', {}, h('section', { class: 'section' }, list), h('section', { class: 'section' }, h('h2', { class: 'section-h' }, '時刻'), times), h('p', { class: 'section-f' }, '日付を変えると、その日時の天気に取り直します。')) });
    }
    function setWhen(ms) {
      rt.db.update(T, id, timeFields(ms));
      if (wNode && rt.settings.attach_weather !== false) { st.weather = 'loading'; rt.exec(`run:${wNode.id}`, { at: ms }); }
      drawHead();
    }
    function placeSheet() {
      const e = getEntry(rt, id);
      const here = geocode({ x: HOME.x + 18, y: HOME.y - 12 }, 'place');
      const near = nearbyPlaces(e.place || HOME, 7).filter((p) => p.name !== here.name);
      const pick = (p) => { rt.db.update(T, id, { place: p ? { name: p.name, x: p.x, y: p.y } : null }); st.place = p ? null : 'none'; sh.close(); drawHead(); };
      const row = (title, sub, p, ic = 'mappin') => { const sel = (e.place?.name ?? null) === (p?.name ?? null); return pressable(h('button', { class: 'row', role: 'listitem' }, h('span', { class: 'lead sym' }, icon(ic)), h('span', { class: 'main' }, h('span', { class: 'title' }, title), sub ? h('span', { class: 'subtitle' }, sub) : null), sel ? h('span', { class: 'p06-check' }, icon('checkmark')) : null), () => pick(p)); };
      const content = h('div', {},
        h('section', { class: 'section' }, h('div', { class: 'inset', role: 'list' }, row(here.name, '今いる所', here, 'location'))),
        h('section', { class: 'section' }, h('h2', { class: 'section-h' }, '近くの場所'), h('div', { class: 'inset', role: 'list' }, near.map((p) => row(p.name, `${Math.round(p.d / 10) * 10}m`, p)))),
        h('section', { class: 'section' }, h('div', { class: 'inset' }, pressable(h('button', { class: 'row destructive' }, h('span', { class: 'lead sym' }, icon('map-pin-off')), h('span', { class: 'main' }, h('span', { class: 'title' }, '場所を残さない'))), () => pick(null)))));
      const sh = sheet(c, { title: '場所', content, detent: 'high' });
    }
    function moodSheet() {
      const e = getEntry(rt, id);
      const grid = h('div', { class: 'p06-moods', role: 'radiogroup', 'aria-label': '気分' }, MOODS.map((m) => {
        const b = h('button', { class: `p06-mood ${e.mood === m.v ? 'on' : ''}`, role: 'radio', 'aria-checked': String(e.mood === m.v) }, icon(m.icon), h('span', {}, m.label));
        pressable(b, () => { rt.db.update(T, id, { mood: m.v }); sh.close(); });
        return b;
      }));
      const clear = e.mood ? pressable(h('button', { class: 'p06-link center' }, '気分を外す'), () => { rt.db.update(T, id, { mood: null }); sh.close(); }) : null;
      const sh = sheet(c, { title: '今の気分', content: h('div', { class: 'p06-mood-sheet' }, grid, clear, h('p', { class: 'section-f' }, '気分はこの記録だけに残ります。グラフや点数にはしません。')) });
    }
    function templateSheet() {
      const rows = rt.db.all('SELECT * FROM "templates" ORDER BY name', [], 'templates');
      const list = h('div', { class: 'inset', role: 'list' }, rows.map((t) => pressable(h('button', { class: 'row', role: 'listitem' }, h('span', { class: 'main' }, h('span', { class: 'title' }, t.name), h('span', { class: 'subtitle' }, t.body.split('\n').filter(Boolean).map((l) => l.replace(/^#+\s*/, '')).join('・')))), () => {
        const e = getEntry(rt, id);
        rt.db.update(T, id, { body: (e.body ? e.body + '\n\n' : '') + t.body, tags: [...new Set([...(e.tags || []), ...(t.default_tags || [])])] });
        sh.close(); setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.indexOf('\n') + 1, ta.value.indexOf('\n') + 1); }, 50);
      })));
      const sh = sheet(c, { title: 'テンプレート', content: h('section', { class: 'section' }, list) });
    }
    function pickSheet() {
      const roll = photosNode?.out.roll || [];
      const sel = [];
      const add = button({ label: '追加', variant: 'primary', block: true, state: 'disabled', disabledReason: '写真を選んでください' });
      const grid = h('div', { class: 'p06-roll', role: 'list' }, roll.slice().reverse().map((p) => {
        const n = h('span', { class: 'p06-roll-n', 'aria-hidden': 'true' });
        const b = h('button', { class: 'p06-roll-c', role: 'listitem', 'aria-pressed': 'false', 'aria-label': `${jDate(p.taken_at)} ${hm(p.taken_at)}の写真` }, photoImg(`sim://photo/${p.scene}/${p.seed}`, { size: 220, alt: '' }), n);
        pressable(b, () => {
          const i = sel.indexOf(p.id); if (i >= 0) sel.splice(i, 1); else sel.push(p.id);
          [...grid.children].forEach((x) => { const k = sel.indexOf(x._pid); x.setAttribute('aria-pressed', String(k >= 0)); x.querySelector('.p06-roll-n').textContent = k >= 0 ? String(k + 1) : ''; });
          const nb = button({ label: sel.length ? `${sel.length}枚を追加` : '追加', variant: 'primary', block: true, state: sel.length ? 'normal' : 'disabled', disabledReason: '写真を選んでください', onTap: doAdd });
          rc(addWrap, nb);
        });
        b._pid = p.id;
        return b;
      }));
      const addWrap = h('div', { class: 'p06-roll-add' }, add);
      function doAdd() {
        const ids = sel.slice();
        rt.exec(`run:${photosNode.id}`, { ids, entryId: id });
        sh.close();
        // 撮った日が記録の日と違えば、合わせるか聞く（personas/06 A6）
        const e = getEntry(rt, id);
        const p = roll.find((x) => x.id === ids[0]);
        if (p && dayKey(p.taken_at) !== e.local_date) {
          const keep = () => { st.banner = null; drawMedia(); };
          st.banner = h('div', { class: 'p06-ed-ban', role: 'status' }, h('span', { class: 't' }, `この写真は${jDate(p.taken_at)}に撮られています。記録の日付を合わせますか？`),
            h('span', { class: 'a' }, button({ label: '合わせる', variant: 'secondary', onTap: () => { setWhen(p.taken_at); keep(); } }), button({ label: 'このまま', variant: 'tertiary', onTap: keep })));
          drawMedia();
        }
      }
      // OS の写真の選び（模擬）。写真なおしと同じ形: 注記・「最近の項目」・隙間 2pt の 3 列（06-5）
      const sh = sheet(c, { title: '写真', content: h('div', { class: 'p06-pick' }, h('p', { class: 'p06-pick-note' }, '選んだ写真だけをこのアプリに渡します。'), h('div', { class: 'p06-pick-h' }, '最近の項目'), grid, addWrap), detent: 'high' });
    }

    box.append(head, chips, ti, ta, tags, sugBox, media);
    drawHead(); drawMedia(); drawTags(); drawTitle(); drawSug();
    return box;
  },
});
