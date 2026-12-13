// 深いリンク（アプリ定義の画面と記録を指す）。通知・リマインダー・まとめて頼むが使う。
//
//   dodai://<アプリid>/<画面>[/<画面>…][?row=<表>:<id>|<表>:latest[:<並べる列>]]
//     画面は上から順に開く（タブ → その中の画面、のように）。row はその画面の scope.row になる。
//     例 dodai://journal/editor                       ひび帳の「書く」
//        dodai://activity/run_list/run_detail?row=activities:latest:started_at   運動記録の最新の記録
//   dodai://host/<inbox|reminders|settings|building>[/<id>]   土台の画面
//
// 定義の画面 id だけを使う（画面の中の位置や部品は指さない）。定義が変わって画面が無くなれば、
// 開ける所まで開いて解説パネルに出す（アプリの入口は必ず開く）。

export function parseLink(s) {
  const m = /^dodai:\/\/([\w-]+)((?:\/[\w.-]+)*)\/?(?:\?(.*))?$/.exec(String(s || ''));
  if (!m) return null;
  const params = Object.fromEntries(new URLSearchParams(m[3] || ''));
  return { app: m[1], path: m[2].split('/').filter(Boolean), params };
}

export function makeLink(app, path = [], params = {}) {
  const q = new URLSearchParams(params).toString();
  return `dodai://${app}/${[path].flat().filter(Boolean).join('/')}${q ? `?${q}` : ''}`;
}

/** 画面の人の名前（タブの名前 → 画面の title → 型の名前の候補） */
export function screenName(def, id) {
  if (!def || !id) return '';
  for (const sd of Object.values(def.screens || {})) for (const t of sd.tabs || []) if (t.screen === id) return t.label;
  const sd = def.screens?.[id];
  if (sd?.title) return sd.title;
  return SCREEN_WORDS[id] || '';
}
const SCREEN_WORDS = {
  editor: '書く', entry: '記録', run_detail: '記録の詳細', run_list: '履歴', run_start: '記録', lens: 'カメラ', teach: '教える', model: '判定の学習',
  today: '今日', adventure: '冒険', explore: '探す', saved: '保存した場所', ambient: '周りの音', listen: '聞く', log: '履歴', start: '始める', home: '最初の画面',
};

/** 人の言葉: 「ひび帳の『書く』」 */
export function describeLink(link, apps) {
  const p = typeof link === 'string' ? parseLink(link) : link;
  if (!p) return '';
  if (p.app === 'host') return { inbox: '通知', reminders: 'リマインダー', settings: '通知の設定', building: '作成中の小アプリ' }[p.path[0]] || '';
  const a = apps.find((x) => x.id === p.app);
  if (!a) return '';
  const last = p.path.at(-1);
  const name = screenName(a.def, last);
  return name ? `${a.name}の「${name}」` : a.name;
}

/** 開いた小アプリの中で、リンクの画面まで進む。row は表から引く */
export function followLink(rt, p, warn = () => {}) {
  let row = null;
  if (p.params.row) {
    const [table, id, col] = p.params.row.split(':');
    try {
      if (rt.db.has(table)) {
        row = id === 'latest'
          ? rt.db.all(`SELECT * FROM "${table}" ORDER BY ${col ? `"${col}"` : 'rowid'} DESC LIMIT 1`, [], table)[0] || null
          : rt.db.get(table, isNaN(Number(id)) ? id : Number(id)) || rt.db.get(table, id);
      }
    } catch (e) { warn(`リンクの記録を引けませんでした: ${p.params.row}`); }
    if (!row) warn(`リンクの記録がありません: ${p.params.row}（入口だけ開きます）`);
  }
  for (const [i, screen] of p.path.entries()) {
    if (!rt.screenDef(screen)) { warn(`リンクの画面がありません: ${screen}`); return false; }
    const last = i === p.path.length - 1;
    if (last && p.params.row && !row) return false;
    rt.navigate(screen, { scope: last && row ? { row } : {} });
  }
  return true;
}
