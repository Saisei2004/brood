// p10 家電操作: 場面（まとめて動かすボタン）の一覧と、作る・直すシート（設計書 C4・S-01）。
//   一覧: 場面ごとに記号・名前・中身の要約。押すと編集。家の画面の上のチップと同じ順。
//   編集: 名前（候補のチップか入力）・記号・手順（機器の操作か「待つ」）。手順は上へ動かす・外すができる。
//         「操作を追加」は同じシートの中で 部屋 → 機器 → 操作 を選ぶ（危険な操作は候補に出さない）。
//   保存は下端。既存の場面は一番下に「場面を削除」（削除の後に取り消せる）。
import { registerBlock } from '../../../../core/registry.js';
import { h, icon, pressable } from '../../../../ui/dom.js';
import { button, segment, chips, listRow, section, emptyState, textField } from '../../../../ui/kit.js';
import { openSheet, showToast } from '../../../../ui/overlays.js';
import { stepText, sceneOptions, kindOf, ROOMS } from '../../../ext/p10/model.js';

const ICONS = ['moon', 'sun.max', 'house', 'tv', 'lightbulb.slash'];
const NAME_HINTS = ['映画', '朝', '在宅勤務'];
const allDevices = (rt) => rt.db.all('SELECT * FROM "devices" ORDER BY pos', [], 'devices');
const summary = (sc, devs) => {
  const steps = (sc.actions || []).filter((a) => !a.wait).map((a) => stepText(a, devs));
  return steps.length ? `${steps.length}件: ${steps.slice(0, 2).join('・')}${steps.length > 2 ? '…' : ''}` : '操作がありません';
};

registerBlock('ui.p10_scenes', {
  render(item, c) {
    const rt = c.rt, nid = item.node || 'home';
    const box = h('div', { class: 'p10-scenes' });
    const draw = () => {
      const scenes = rt.db.all('SELECT * FROM "scenes" ORDER BY pos', [], 'scenes');
      const devs = allDevices(rt);
      const add = listRow({ title: '場面を追加', lead: { icon: 'plus' }, action: true, onTap: () => openScene(c, nid, null) });
      add.classList.add('p10-add');
      if (!scenes.length) {
        box.replaceChildren(emptyState({ iconName: 'play.circle', title: '場面がここに並びます', body: '照明・エアコン・カーテンなどの操作を1つのボタンにまとめられます' }), section(h('div', { class: 'inset', role: 'list' }, add)));
        return;
      }
      const rows = scenes.map((sc) => listRow({ title: sc.name, subtitle: summary(sc, devs), lead: { icon: sc.icon || 'play.circle' }, onTap: () => openScene(c, nid, sc), a11y: `${sc.name}。${summary(sc, devs)}。押して編集` }));
      box.replaceChildren(section(h('div', { class: 'inset', role: 'list' }, ...rows, add), { footer: '家の画面の上に、この順でボタンが並びます' }));
    };
    draw();
    c.onData((ch) => { if (!ch || ['scenes', 'devices'].includes(ch.table)) draw(); });
    rt._p10SceneNew = () => openScene(c, nid, null);
    if (!rt._p10SceneHooked) { rt._p10SceneHooked = true; rt.on('ev.p10_scene_new', () => rt._p10SceneNew?.()); }
    return box;
  },
});

/** 作る（sc が null）・直すシート */
function openScene(c, nid, sc) {
  const rt = c.rt;
  const devs = allDevices(rt);
  const st = { name: sc?.name || '', icon: sc?.icon || ICONS[0], actions: JSON.parse(JSON.stringify(sc?.actions || [])), mode: 'edit', room: ROOMS[0], dev: null };
  const body = h('div', { class: 'p10-new p10-sceneed' });
  const save = button({ label: '保存', variant: 'primary', block: true, onTap: () => {
    if (!canSave()) return;
    c.exec(`call:${nid}.scene_save`, { draft: { id: sc?.id, name: st.name, icon: st.icon, actions: st.actions } });
    sheet.close();
    showToast(c.view.overlay, { text: sc ? `「${st.name}」を保存しました` : `「${st.name}」を家の画面に追加しました`, iconName: 'checkmark.circle' });
  } });
  const hint = h('p', { class: 'p10-preview', role: 'status' });
  const canSave = () => !!st.name && st.actions.some((a) => !a.wait);
  const refresh = () => {
    const ok = canSave();
    save.toggleAttribute('aria-disabled', !ok); save.classList.toggle('disabled', !ok);
    hint.textContent = ok ? `${st.actions.filter((a) => !a.wait).length}件の操作を0.3秒ずつずらして送ります` : !st.name ? '名前を付けると保存できます' : '操作を1つ以上足すと保存できます';
  };

  function drawEdit() {
    st.mode = 'edit';
    const nameInput = textField({ label: '名前', value: st.name, placeholder: '例: 映画', onChange: (v) => { st.name = v.trim(); refresh(); } });
    const hintsRow = sc ? null : chips(NAME_HINTS, { kind: 'suggestion', selected: NAME_HINTS.includes(st.name) ? [st.name] : [], onChange: (sel) => { st.name = sel[0] || ''; nameInput.querySelector('input').value = st.name; refresh(); } });
    const iconRow = h('div', { class: 'p10-icons', role: 'radiogroup', 'aria-label': '記号' }, ICONS.map((ic) => {
      const b = h('button', { class: `p10-icon ${st.icon === ic ? 'on' : ''}`, role: 'radio', 'aria-checked': String(st.icon === ic), 'aria-label': { moon: '月', 'sun.max': '太陽', house: '家', tv: 'テレビ', 'lightbulb.slash': '消灯' }[ic] }, icon(ic));
      pressable(b, () => { st.icon = ic; [...iconRow.children].forEach((x, i) => { const on = ICONS[i] === ic; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); }); });
      return b;
    }));
    const steps = st.actions.map((a, i) => {
      const d = devs.find((x) => x.slug === a.dev);
      const up = i > 0 ? h('button', { class: 'p10-mini', 'aria-label': `${stepText(a, devs)}を上へ` }, icon('chevron.up')) : h('span', { class: 'p10-mini ghost' });
      const del = h('button', { class: 'p10-mini del', 'aria-label': `${stepText(a, devs)}を外す` }, icon('minus'));
      if (i > 0) pressable(up, () => { [st.actions[i - 1], st.actions[i]] = [st.actions[i], st.actions[i - 1]]; drawEdit(); });
      pressable(del, () => { st.actions.splice(i, 1); drawEdit(); });
      return h('div', { class: `row p10-step ${a.wait ? 'wait' : ''}`, role: 'listitem', style: { '--sep-left': '58px' } },
        h('span', { class: 'lead sym' }, icon(a.wait ? 'timer' : a.dev === '*light' ? 'lightbulb.slash' : a.dev === '*all' ? 'power' : kindOf(d).icon)),
        h('span', { class: 'main' }, h('span', { class: 'title' }, a.wait ? `${a.wait}秒待つ` : stepText(a, devs).replace(/を[^を]*$/, '')), a.wait ? null : h('span', { class: 'subtitle' }, stepText(a, devs).replace(/^.*を/, ''))),
        up, del);
    });
    const addRow = listRow({ title: '操作を追加', lead: { icon: 'plus' }, action: true, onTap: drawPick });
    addRow.classList.add('p10-add');
    const waitRow = listRow({ title: '10秒待つ', lead: { icon: 'timer' }, action: true, onTap: () => { st.actions.push({ wait: 10 }); drawEdit(); } });
    waitRow.classList.add('p10-add');
    body.replaceChildren(
      h('div', { class: 'p10-field' }, nameInput, hintsRow),
      h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, '記号'), iconRow),
      h('div', { class: 'p10-field' }, h('div', { class: 'p10-label' }, `手順（${st.actions.length}）`), h('div', { class: 'inset', role: 'list' }, ...steps, addRow, waitRow)),
      ...(sc ? [h('div', { class: 'p10-field' }, h('div', { class: 'inset p10-delete', role: 'list' }, listRow({ title: '場面を削除', destructive: true, action: true, onTap: () => { sheet.close(); c.exec('delete:scenes', { row: sc }); } })))] : []));
    sheet?.foot && (sheet.foot.style.display = '');
    refresh();
  }

  // 操作を追加: 部屋 → 機器 → 操作（同じシートの中で切り替える）
  function drawPick() {
    st.mode = 'pick';
    const inRoom = devs.filter((d) => d.room === st.room && sceneOptions(d).length);
    const back = h('button', { class: 'nav-btn text p10-back' }, icon('chevron.left'), '手順に戻る');
    pressable(back, drawEdit);
    const roomSeg = segment(ROOMS, { value: st.room, a11y: '部屋', onChange: (v) => { st.room = v; st.dev = null; drawPick(); } });
    const list = h('div', { class: 'inset', role: 'list' }, inRoom.map((d) => {
      const open = st.dev === d.slug;
      const row = listRow({ title: d.name, subtitle: d.reach === 'unreachable' ? '応答なし（場面では飛ばして続けます）' : kindOf(d).text(d.state || {}), lead: { icon: kindOf(d).icon }, chevron: false, dataset: { dev: d.slug }, onTap: () => { st.dev = open ? null : d.slug; drawPick(); } });
      row.setAttribute('aria-expanded', String(open));
      if (!open) return row;
      const opts = h('div', { class: 'p10-opts' }, sceneOptions(d).map((o) => {
        const b = h('button', { class: 'chip' }, o.label);
        pressable(b, () => { st.actions.push({ dev: d.slug, set: o.set }); st.dev = null; drawEdit(); });
        return b;
      }));
      return h('div', { class: 'p10-pickwrap' }, row, opts);
    }));
    body.replaceChildren(back, h('div', { class: 'p10-field' }, roomSeg), inRoom.length ? h('div', { class: 'p10-field' }, list) : h('p', { class: 'p10-sub' }, 'この部屋には場面に入れられる機器がありません'),
      h('p', { class: 'p10-note' }, icon('info.circle'), '鍵を開ける・暖房器具を入れる・PCを切る操作は場面に入れられません'));
    sheet.foot.style.display = 'none';
  }

  const sheet = openSheet(c.view.overlay, { title: sc ? '場面を編集' : '場面を追加', titleCenter: true, content: body, detents: ['high'], detent: 'high', footer: [hint, save], cancel: true });
  drawEdit();
}
