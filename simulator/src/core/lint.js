// 文言と作法の検査（DESIGN-SYSTEM §13・§6.2・§4.14.3）。アプリ定義の中の、利用者に見える文字を調べる。
// 返り値: [{ level: 'error'|'warn', rule, text, at }]。舞台の解説パネルと tools/lint.mjs が使う。
// 土台が既定で直せる物（空白・空の状態・確信度の数字）は土台で直し、AI が書いた文言はここで落とす。

/** 作り手の言葉 → 利用者の言葉（§13.4・CRITIQUE 土台-10） */
export const REWORDS = [
  [/モデル(?!ル)/, '判定'], [/配置/, '入れ替え'], [/しきい値|閾値/, '感度'], [/タイル/, 'この画面'], [/命令/, '操作'],
  [/本学習/, 'PCで覚えさせる'], [/根拠/, '元の記録'], [/ドラッグ/, 'なぞる'], [/Wake on LAN/i, '（書かない。「電源を入れる」）'],
  [/(?<![\w])ID(?![\w])/, '（書かない）'], [/エラー/, '（何が起きたかを書く）'],
  [/ユーザー/, '（あなた・書かない）'], [/データ(?!を書き出す)/, '記録'],
];
/** 同じ意味は同じ言葉で（§13.2 に追加・CRITIQUE 土台-11） */
export const SAME_WORDS = {
  history_tab: { want: '履歴', avoid: ['振り返り'] },
  end_measure: { want: '終了', avoid: ['終わる', 'おわり', 'おわる'] },
  stop_record: { want: '停止', avoid: ['止める'] },
  search_tab: { want: '検索', avoid: ['探す'] },
};
/** 表記の揃え（§13.4・CRITIQUE 土台-16）: 語末の長音、OS に合わせた漢字 */
export const SPELLING = [[/フィルタ(?!ー)/, 'フィルター'], [/聴/, '聞'], [/コンピュータ(?!ー)/, 'コンピューター'], [/メモリ(?!ー)/, 'メモリー']];
const J = '[\\u3040-\\u30ff\\u4e00-\\u9fff]';
const SPACE = new RegExp(`${J} [0-9A-Za-z]|[0-9A-Za-z%] ${J}`);

/** 定義の中の、利用者に見える文字列を集める（label・title・text・empty・subtitle・body・reason・name） */
function visibleStrings(def) {
  const out = [];
  const keys = new Set(['label', 'title', 'text', 'empty', 'subtitle', 'caption', 'placeholder', 'hint', 'reason', 'name', 'confirm', 'message', 'unit_label', 'description']);
  const walk = (x, at) => {
    if (Array.isArray(x)) { x.forEach((v, i) => walk(v, `${at}[${i}]`)); return; }
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) {
      if (k === 'code' || k === 'tests' || k === 'data') continue;
      const p = at ? `${at}.${k}` : k;
      if (typeof v === 'string' && keys.has(k)) out.push({ text: v.replace(/\$\{[^}]*\}/g, '〇'), at: p });
      else if (v && typeof v === 'object') walk(v, p);
    }
  };
  walk({ meta: def.meta, screens: def.screens, settings: def.settings }, '');
  return out;
}

export function lintDefinition(def) {
  const out = [];
  const add = (level, rule, text, at) => out.push({ level, rule, text, at });
  const name = def?.meta?.name || '';
  // 名前は 6 字以内（ランチャーで切れない。§6.2・§13.3）
  if ([...name].length > 6) add('error', 'name', `アプリ名「${name}」は${[...name].length}字です。6字以内にしてください（ランチャーで切れます）`, 'meta.name');
  // 権限の理由は「何のために・何を」の具体的な 1 文。無いと土台が「〇〇を使うためです」で埋めて同語反復になる（§5.1-2・§13.3、CRITIQUE-r2 U-11）
  (def?.meta?.permissions || []).forEach((p, i) => {
    const r = String(p?.reason || '').trim();
    if (!r) add('error', 'permission-reason', `権限 ${p?.kind} に理由（reason）がありません。「〜するためです」の具体的な 1 文を書いてください`, `meta.permissions[${i}]`);
    else if ([...r].length > 50) add('warn', 'permission-reason', `権限 ${p?.kind} の理由が${[...r].length}字です。50字以内に`, `meta.permissions[${i}]`);
  });
  for (const { text, at } of visibleStrings(def)) {
    if (/^(on|off|true|false|[\w.:-]+)$/.test(text)) continue;   // 部品の名前・式
    for (const [re, to] of REWORDS) if (re.test(text)) { add('warn', 'words', `「${text}」に作り手の言葉「${text.match(re)[0]}」があります → ${to}`, at); break; }
    for (const [re, to] of SPELLING) if (re.test(text)) { add('warn', 'spelling', `「${text}」: 「${text.match(re)[0]}」→「${to}」`, at); break; }
    if (SPACE.test(text)) add('warn', 'space', `「${text}」: 和文と英数字の間に空白を入れない（§13.4）`, at);
    if (/\d+(\.\d+)?\s?%/.test(text) && /確信|自信|正解|当たり|一致/.test(text)) add('warn', 'confidence', `「${text}」: 確信度・正解率を % で出さない（§5.14-2）。言葉か件数で`, at);
    if (/はありません$|がありません$|はまだありません$/.test(text) && /empty/.test(at)) add('warn', 'empty', `「${text}」: 空の状態は「〇〇がここに並びます」＋次の操作（§13.5）`, at);
    if (/(しきい値|閾値)/.test(text)) add('warn', 'confidence', `「${text}」: しきい値は「感度」と言い、数字で出さない`, at);
  }
  // タブと終わる言葉（同じ意味は同じ言葉で）
  for (const sd of Object.values(def.screens || {})) {
    for (const t of sd.tabs || []) {
      if (SAME_WORDS.search_tab.avoid.includes(t.label)) add('warn', 'same', `タブ「${t.label}」→「検索」`, 'tabs');
      if (SAME_WORDS.history_tab.avoid.includes(t.label)) add('warn', 'same', `過去の一覧のタブ「${t.label}」→「履歴」`, 'tabs');
    }
  }
  for (const [sid, sd] of Object.entries(def.screens || {})) {
    const items = sd.body || [];
    const labels = items.map((b) => (typeof b.label === 'string' ? b.label : '')).filter(Boolean);
    for (const l of labels) {
      for (const w of SAME_WORDS.end_measure.avoid) if (l === w || l.startsWith(`${w}`) && l.length <= w.length + 1) add('warn', 'same', `${sid}: 「${l}」→ 計測を終えるのは「終了」（長押し）`, `screens.${sid}`);
      if ([...l].length > 8 && items.find((b) => b.label === l)?.type === 'ui.button') add('warn', 'length', `${sid}: ボタン「${l}」は8字を超えています（§13.3）`, `screens.${sid}`);
    }
    // 閉じるボタンは 1 画面に 1 つ（§4.14.3）
    const closes = items.filter((b) => b.icon === 'xmark' || /^(閉じる|キャンセル)$/.test(String(b.label || ''))).length;
    if (closes > 1) add('warn', 'close', `${sid}: 閉じるボタンが${closes}つあります。1画面に1つまで`, `screens.${sid}`);
  }
  // 通知・外部への書き込みを既定でオンにしない（§5.8・§5.1）
  for (const [k, v] of Object.entries(def.settings || {})) {
    const dflt = typeof v === 'object' ? v.default : /=true$/.test(String(v));
    if (dflt === true && /notif|notify|remind|health_write/.test(k)) add('warn', 'default_on', `設定「${k}」は既定でオン。権限が許可されるまでは土台がオフで出します（定義も false に）`, `settings.${k}`);
  }
  return out;
}
