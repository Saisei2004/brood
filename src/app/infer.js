// 画面の型（DESIGN-SYSTEM §3）を画面定義から推す。DOM 非依存（試験の実行器・道具からも使える）。
//
// 型の決まり方（上から順に最初に当たった物）:
//   1. 画面の「型の手がかり」の鍵: template（T01〜T12）と variant（変種の名前）。
//      アプリ定義（YAML）にはスキーマが書かせないので、レシピが作る画面（screens()）と、下の 2 の規則が使う。
//   2. アプリが登録した規則 defineLayoutRule(fn, { app })。fn(sd, id, rt) が {template, variant} を返せば、それを使う。
//      定義の中身（スキーマで書ける物）からは決まらない、そのアプリだけの選び分けに使う。
//   3. 画面の種類と部品（スキーマで書ける物）から推す土台の規則（inferFromContent）。
const rules = [];   // { app, fn }

/** アプリ（meta.id）ごとの型の規則を足す。app を省くと全アプリに効く */
export function defineLayoutRule(fn, { app = null } = {}) { rules.push({ app, fn }); }

/**
 * @param sd 画面定義
 * @param rt 実行系（無くてもよい。アプリの規則を引くのに使う）
 * @param id 画面の名前（規則に渡す）
 * @returns {{template: string, variant: string|null}}
 */
export function inferLayout(sd, rt = null, id = null) {
  if (!sd) return { template: 'T01', variant: null };
  if (sd.template) return { template: sd.template, variant: sd.variant ?? null };
  const app = rt?.def?.meta?.id ?? null;
  for (const r of rules) {
    if (r.app && r.app !== app) continue;
    const got = r.fn(sd, id, rt);
    if (got?.template) return { template: got.template, variant: got.variant ?? null };
  }
  return inferFromContent(sd);
}

const EDITORS = new Set(['ui.image_editor', 'ui.free_screen']);

/** 画面の種類と部品から推す（スキーマで書ける物だけを見る） */
export function inferFromContent(sd) {
  const body = sd.body || [];
  const types = body.map((b) => b.type);
  const has = (t) => types.includes(t);
  const L = (template, variant = null) => ({ template, variant });
  if (sd.type === 'camera') return L('T03');
  if (sd.type === 'map') {
    // 自分中心（進む向きが上）の地図は T02 の変種 heading（位置ゲームの冒険など）
    const m = body.find((b) => b.type === 'ui.map');
    return L('T02', m?.follow === 'heading' ? 'heading' : null);
  }
  if (sd.type === 'settings') return L('T09');
  if (sd.type === 'sheet') return L('T07');
  // 写真・絵を直す部品があればエディタ
  if (types.some((t) => EDITORS.has(t))) return L('T05');
  // 長い文章を書く部品があればフォームの変種「長文」（§3.7 の P06）
  if (has('ui.text_editor')) return L('T07', 'long');
  if (has('ui.timer') || body.find((b) => b.type === 'ui.card')?.kind === 'numbers') return L('T11');
  // 画面の半分を占める主ボタン → 1 ボタン待受
  if (body.some((b) => b.type === 'ui.button' && b.prominence === 'half_screen')) return L('T10');
  // 機器のタイル、または「主数字（hero）＋目盛り」の今日のまとめ → ダッシュボード
  if (has('ui.device_card')) return L('T06');
  if (body.some((b) => b.type === 'ui.metric' && b.prominence === 'hero') && has('ui.gauge')) return L('T06');
  if (has('ui.form')) return L('T07');
  return L('T01');
}
