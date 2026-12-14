// p06 ひび帳: 書き出し（output.export の画面の中身）。期間・形式・写真と声を含めるか → 見積もり → 進み具合 → できたファイル。
// 主ボタン（書き出す・ファイルに保存）は画面の下端（土台の bottom-bar）。ここは選ぶ所と、進み具合・できた物だけを描く。
import { registerBlock } from '../../../../core/registry.js';
import { h, icon, pressable, rc, ensureLock, J } from './common.js';
import { section, segment, toggle, emptyState } from '../../../../ui/kit.js';
import { exportPlan, fmtBytes, jDate, hm, entryTitle, WEATHER } from '../../../ext/p06/journal.js';

const FORMATS = {
  pdf: { label: 'PDF', sub: '1列の簡単な組み方。印刷や保管に', ic: 'doc.text' },
  markdown: { label: 'Markdown', sub: '本文は文字のまま。写真と声は別のフォルダに', ic: 'file-text' },
  json_zip: { label: 'JSON', sub: 'すべての項目をそのまま。別のアプリへ移す時に', ic: 'layout-grid' },
};

registerBlock('ui._p06_export', {
  render(item, c) {
    ensureLock(c);
    const rt = c.rt, node = rt.nodes.get(item.node), o = node.out;
    const box = h('div', { class: 'p06-exp' });
    const set = (k, v) => rt.exec(`call:${node.id}.set`, { [k]: v });
    let last = '';
    const draw = () => {
      const key = `${o.state}|${o.period}|${o.format}|${o.files}|${o.done_n}|${o.saved}`;
      if (key === last) return; last = key;
      const y = new Date(rt.now()).getFullYear(), m = new Date(rt.now()).getMonth() + 1;
      if (o.state === 'working') {
        const pct = o.total ? o.done_n / o.total : 0;
        rc(box, h('section', { class: 'section' }, h('div', { class: 'p06-exp-run', role: 'status' },
          h('div', { class: 'p06-exp-run-t' }, o.format === 'pdf' ? 'ページを組んでいます' : '記録を書き出しています'),
          h('div', { class: 'p06-exp-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.round(pct * 100)}%` } })),
          h('div', { class: 'p06-exp-run-n num' }, `${o.done_n} / ${o.total}件`),
          pressable(h('button', { class: 'p06-link' }, 'やめる'), () => rt.exec(`call:${node.id}.cancel`)))),
        h('p', { class: 'section-f' }, '端末の中で作ります。どこにも送りません。'));
        return;
      }
      if (o.state === 'done' && o.file) { rc(box, ...doneView(rt, o), h('div', { class: 'p06-center' }, pressable(h('button', { class: 'p06-link' }, '期間や形式を変える'), () => rt.exec(`call:${node.id}.reset`)))); return; }
      const p = exportPlan(rt, o);
      const per = segment([`${y}年${m}月`, `${y}年`, 'すべて'], { value: ['month', 'year', 'all'].indexOf(o.period), a11y: '期間', onChange: (_, i) => set('period', ['month', 'year', 'all'][i]) });
      const fmt = h('div', { class: 'inset', role: 'radiogroup', 'aria-label': '形式' }, (item.formats || Object.keys(FORMATS)).filter((f) => FORMATS[f]).map((f) => {
        const on = o.format === f, F = FORMATS[f];
        return pressable(h('button', { class: 'row', role: 'radio', 'aria-checked': String(on) },
          h('span', { class: 'lead sym' }, icon(F.ic)),
          h('span', { class: 'main' }, h('span', { class: 'title' }, F.label), h('span', { class: 'subtitle' }, F.sub)),
          on ? h('span', { class: 'p06-check' }, icon('checkmark')) : null), () => set('format', f));
      }));
      const files = h('div', { class: 'inset' }, h('div', { class: 'row' }, h('span', { class: 'lead sym' }, icon('photo')),
        h('span', { class: 'main' }, h('span', { class: 'title' }, '写真と声を含める'), h('span', { class: 'subtitle' }, `写真${p.photos}枚・声${p.audio}件`)),
        toggle({ checked: !!o.files, label: '写真と声を含める', onChange: (on) => set('files', on) })));
      rc(box,
        h('section', { class: 'section p06-exp-per' }, h('h2', { class: 'section-h p06-exp-h' }, '期間'), per),
        section(fmt, { header: '形式' }),
        section(files),
        p.rows.length
          ? h('div', { class: 'p06-exp-sum', role: 'status' }, h('span', { class: 'n num' }, `${p.rows.length}件`), h('span', { class: 's' }, `${jDate(p.rows[0].occurred_at, { year: true, week: false })}〜${jDate(p.rows[p.rows.length - 1].occurred_at, { week: false })}・約${fmtBytes(p.bytes)}`))
          : emptyState({ iconName: 'calendar', title: 'この期間の記録はありません', body: '期間を広げると書き出せます' }),
        h('p', { class: 'section-f' }, 'ファイルは端末の中で作ります。書き出した後の置き場所は、次の画面で選べます。'));
    };
    draw();
    c.live(draw);
    c.onData(() => { last = ''; draw(); });
    return box;
  },
});

/** できたファイル: ファイルの札と、最初のページ（PDF）か最初の行（Markdown・JSON）の見本 */
function doneView(rt, o) {
  // 書き出しは古い順。最初のページには最初の 2 件が載る
  const p = o.plan, e = p.rows[0];
  const metaOf = (x) => [x.place?.name, x.weather?.c ? `${WEATHER[x.weather.c]?.label ?? ''} ${x.weather.t}℃` : ''].filter(Boolean).join('・');
  const meta = metaOf(e);
  const pgEntry = (x) => [
    h('div', { class: 'pg-d' }, `${jDate(x.occurred_at, { year: true })} ${hm(x.occurred_at)}`),
    metaOf(x) ? h('div', { class: 'pg-m' }, metaOf(x)) : null,
    x.title ? h('div', { class: 'pg-t' }, x.title) : null,
    h('div', { class: 'pg-b' }, String(x.body || '').replace(/^#+\s*/gm, '').slice(0, 120))];
  const page = o.format === 'pdf'
    ? h('div', { class: 'p06-exp-page', 'aria-label': '最初のページの見本' },
      h('div', { class: 'pg-h' }, `ひび帳　${p.label}`),
      ...pgEntry(e), ...(p.rows[1] ? pgEntry(p.rows[1]) : []),
      h('div', { class: 'pg-f num' }, `1 / ${Math.max(1, Math.ceil(p.rows.length / 2))}`))
    : h('pre', { class: 'p06-exp-code', 'aria-label': '最初の行の見本' }, o.format === 'markdown'
      ? `# ひび帳　${p.label}\n\n## ${jDate(e.occurred_at, { year: true })} ${hm(e.occurred_at)}\n${meta}\n\n${String(e.body || '').slice(0, 90)}…`
      : `{\n  "app": "journal",\n  "entries": [\n    {\n      "local_date": "${e.local_date}",\n      "place": "${e.place?.name ?? ''}",\n      "body": "${String(e.body || '').replace(/\n/g, '\\n').slice(0, 40)}…"`);
  return [
    h('section', { class: 'section' }, h('div', { class: 'inset' }, h('div', { class: 'row p06-exp-file' },
      h('span', { class: 'lead sym' }, icon(FORMATS[o.format]?.ic || 'doc.text')),
      h('span', { class: 'main' }, h('span', { class: 'title' }, o.file.name), h('span', { class: 'subtitle num' }, `${p.rows.length}件・${fmtBytes(o.file.bytes)}`)),
      o.saved ? h('span', { class: 'p06-check' }, icon('checkmark')) : null))),
    h('section', { class: 'section' }, h('h2', { class: 'section-h' }, o.format === 'pdf' ? '最初のページ' : '最初の行'), page),
    o.saved ? null : h('p', { class: 'section-f' }, '「ファイル」アプリの好きな場所に保存できます。'),
  ];
}
