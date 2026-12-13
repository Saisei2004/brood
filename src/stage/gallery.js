// 部品の一覧（§4 と §4.0 の状態）。gallery.html?theme=dark で暗い見た目。撮影は tools/shoot-gallery.mjs。
import { h, icon } from '../ui/dom.js';
import * as k from '../ui/kit.js';
import { chart } from '../ui/chart.js';
import { cityOf } from '../blocks/ui/ui.map.js';
import { drawFoodScene } from '../render/scene.js';

const theme = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light';
document.body.classList.toggle('stage-dark', theme === 'dark');
const col = (title, ...kids) => h('div', { class: 'phone grouped-bg', 'data-theme': theme, 'data-accent': 'teal', style: { background: 'var(--bg-grouped)' } }, h('div', { class: 'large-title', style: { padding: '8px var(--gutter) 4px' } }, title), ...kids);
const H = (t) => h('div', { class: 'g-h' }, t);
const row = (...kids) => h('div', { class: 'g-row' }, ...kids);
const noop = () => {};
const pressed = (el) => { el.classList.add('is-pressed'); return el; };

const days = ['月', '火', '水', '木', '金', '土', '日'];
const food = () => { const c = h('canvas', { width: 640, height: 400 }); const x = c.getContext('2d'); x.scale(640 / 402, 640 / 402); drawFoodScene(x, { width: 402, height: 402 * 400 / 640 * 1.0, t: 1 }); return c; };

const c1 = col('一覧と状態',
  H('一覧（通常）'),
  k.list([{ title: '脚の基本', subtitle: 'スクワット・ランジ', value: '約6分', onTap: noop, lead: { icon: 'figure.strengthtraining.traditional' } }, { title: '朝の10分', subtitle: 'スクワット・プランク', value: '約3分', onTap: noop, lead: { icon: 'figure.walk' } }]),
  H('読み込み中'), k.listSkeleton(2),
  H('空'), k.emptyState({ iconName: 'tray', title: 'メニューはまだありません', body: '右上の＋からメニューを追加できます', action: { label: 'メニューを追加', onTap: noop } }),
  H('エラー'), k.errorState({ onRetry: noop }),
  H('オフライン'), row(k.offlineStrip('7:12')),
);

const c2 = col('ボタン・選択',
  H('役割と状態（通常・押下・無効・読み込み中）'),
  row(k.button({ label: '保存', variant: 'primary' }), pressed(k.button({ label: '保存', variant: 'primary' })), k.button({ label: '保存', variant: 'primary', state: 'disabled', disabledReason: '名前を入れてください' }), k.button({ label: '保存', variant: 'primary', state: 'loading' })),
  row(k.button({ label: '直す', variant: 'secondary' }), k.button({ label: '詳しく', variant: 'tertiary' }), k.button({ label: '削除', variant: 'destructive' })),
  H('長押しで確定・記録・シャッター'),
  h('div', { style: { padding: '0 var(--gutter)' } }, k.holdToConfirm({})),
  h('div', { class: 'g-dark' }, k.recordButton({}), k.recordButton({ on: true }), k.shutterButton({})),
  H('切り替え'), k.segment(['週', '月', '年'], { value: '月' }),
  H('絞り込み'), k.chips(['すべて', '下書き', '写真つき', '声つき'], { selected: ['下書き'] }),
  H('入力'), k.list([{ title: '振動', trailing: k.toggle({ checked: true }) }, { title: '角度を表示', trailing: k.toggle({ checked: false }) }, { title: '回数', trailing: k.stepper({ value: 12 }) }]),
  h('div', { style: { padding: 'var(--space-4) var(--gutter) 0', display: 'flex' } }, k.slider({ value: 0.62 })),
  H('検索'), k.searchField({ placeholder: '記事を検索', voice: true }),
);

const c3 = col('数字・グラフ',
  H('大きな数字'),
  h('div', { style: { padding: '0 var(--gutter)' } }, k.metric({ label: '歩いた距離', value: 4.82, unit: 'km', format: 'km', size: 'l', delta: '先週の同じ日より 0.6 km 多い', goal: { value: 4.82, of: 6 } })),
  H('棒（最新だけ濃い・目標の破線）'),
  h('div', { class: 'chart-card' }, chart({ kind: 'bar', title: 'この 7 日の回数', summary: { value: '186', unit: '回' }, goal: 30, data: days.map((d, i) => ({ label: d, y: [24, 31, 0, 28, 36, 22, 25][i] })), unit: '回' })),
  H('線（2 系列は色＋線の種類）'),
  h('div', { class: 'chart-card' }, chart({ kind: 'line', series: [{ name: '下ろす' }, { name: '上げる' }], data: Array.from({ length: 10 }, (_, i) => ({ label: i + 1, ys: [1.1 + Math.sin(i) * 0.2, 0.7 + Math.cos(i * 1.3) * 0.12] })), unit: '秒', format: 'num1', highlight: 'none', yMin: 0 })),
  H('積み上げ・範囲・輪・小さな線'),
  h('div', { class: 'chart-card' }, chart({ kind: 'stacked_bar', series: [{ name: '朝' }, { name: '昼' }, { name: '夜' }], data: days.map((d, i) => ({ label: d, ys: [420 + i * 10, 610 - i * 8, 700 + (i % 3) * 40] })), unit: 'kcal', height: 140 })),
  h('div', { class: 'chart-card', style: { marginTop: 'var(--space-3)' } }, chart({ kind: 'range', data: days.map((d, i) => ({ label: d, lo: 58 + i, hi: 112 + (i % 3) * 9 })), unit: '拍', height: 120 })),
  row(k.progressRing({ rings: [{ value: 0.72 }, { value: 0.45, color: 'var(--series-2)' }], size: 96, stroke: 10 }), h('div', { style: { width: '160px' } }, chart({ kind: 'sparkline', data: [3, 5, 4, 7, 6, 8, 7, 9].map((y, i) => ({ label: i, y })), width: 160, height: 40 }))),
);

const c4 = col('結果・待ち・状態',
  H('結果カード（確信度が中くらい）'),
  h('div', { style: { padding: '0 var(--gutter)' } }, k.resultCard({ media: food(), title: '鮭の塩焼き定食', confidence: 0.74, text: '約 640 kcal・たんぱく質 38 g', actions: { save: noop, fix: noop }, candidates: [{ title: '鯖の塩焼き定食', value: '約 690 kcal' }] })),
  H('AI を待つ（段階とやめる）'),
  k.aiWaiting({ text: '料理を判定しています', stages: ['写真を送信', '料理を判定', '栄養を計算'], current: 1, eta: 'あと 5 秒ほど', onCancel: noop, onBackground: noop }),
  H('状態の帯'),
  h('div', { class: 'g-dark' }, k.statusPill({ kind: 'recording', text: '記録中 12:04', onMedia: true }), k.statusPill({ kind: 'paused', text: '一時停止中', onMedia: true }), k.statusPill({ kind: 'listening', text: '聴いています', onMedia: true }), k.statusPill({ kind: 'demo', text: '録画で試験中', onMedia: true })),
  H('帯（情報・注意・重大）'),
  k.banner({ text: '暗くて体が見えにくいです', tone: 'warning', action: { label: '明るくする', onTap: noop } }),
  h('div', { style: { height: '8px' } }),
  k.banner({ text: '同期できなかった記録が 3 件あります', tone: 'critical', action: { label: '再送', onTap: noop } }),
);

const c5 = col('家電・時間・場所',
  H('機器のタイル（オン・送信中・応答なし）'),
  h('div', { class: 'tiles' }, k.deviceTile({ name: '居間の明かり', iconName: 'lightbulb', state: '80%', on: true }), k.deviceTile({ name: 'エアコン', iconName: 'fan', state: '', status: 'sending' }), k.deviceTile({ name: '寝室の明かり', iconName: 'lightbulb', status: 'unreachable' }), k.deviceTile({ name: '玄関の鍵', iconName: 'lock', state: '閉まっています' })),
  H('時系列'),
  k.timelineItem({ time: '7:41', title: 'スクワット 12回', subtitle: '脚の基本・1セット目' }), k.timelineItem({ time: '7:44', title: 'ランジ 10回', subtitle: '脚の基本・2セット目' }),
  H('暦（記録のある日に点）'),
  k.calendar({ month: new Date(2026, 11, 1), today: new Date(2026, 11, 13).getTime(), marks: new Set(['2026-12-2', '2026-12-5', '2026-12-8', '2026-12-11', '2026-12-13']), selected: '2026-12-11' }),
  H('地図（手続きの街・外部の地図なし）'),
  (() => { const d = h('div', { class: 'map-inline' }); const city = cityOf(7); d.innerHTML = city.renderSVG({ width: 362, height: 220, center: city.places[3], zoom: 0.8, theme, pins: city.places.slice(2, 6).map((p, i) => ({ x: p.x, y: p.y, id: p.id, selected: i === 1 })) }); return d; })(),
);

const c6 = col('聴く・手順・権限',
  H('聴く（待受・聴いている）'),
  row(h('div', { style: { transform: 'scale(.6)', margin: '-30px' } }, k.listenButton({})), h('div', { style: { transform: 'scale(.6)', margin: '-30px' } }, k.listenButton({ state: 'listening', level: 0.5 }))),
  H('手順'), k.stepsList([{ label: '端末を床に置く' }, { label: '体の横を映す' }, { label: '声で数えながら 10 回' }, { label: '保存して PC に送る' }], 2),
  H('進み具合'), h('div', { style: { padding: '0 var(--gutter)', display: 'grid', gap: '12px' } }, k.linearProgress(0.4), k.linearProgress(null)),
  H('権限の前置き（T08）'),
  k.permissionPrompt({ iconName: 'camera', title: 'カメラを使います', body: '体の動きから回数とフォームを判定します。映像は保存せず、端末の外にも送りません。', note: 'あとから設定で変えられます。' }),
);

document.body.append(h('div', { class: 'gallery' }, c1, c2, c3, c4, c5, c6));
window.__ready = true;
