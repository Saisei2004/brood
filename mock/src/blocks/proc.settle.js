// 処理: 精算（割り勘）。立替の表から「一人あたり」「各人の差し引き」「誰が誰にいくら払えば終わるか」を出す（CRITIQUE-r2 U-03）。
//   source: 立替の表（簡易クエリ。"payments"）
//   payer: 払った人の列（既定 payer）。amount: 金額の列（既定 amount）
//   members: 参加者。名前の並び（式で設定のリストを渡してよい。"${settings.members}"、"A・B・C" の文字も可）。
//            無ければ立替に出てきた人。members_count（人数）だけ分かる時は、足りない分を「ほかの人1」… で埋める
//   round: 端数の単位（円。既定 1）
// 出口: per_person（一人あたり）・total（合計）・count（人数）・balances（[{name, paid, share, diff}]、diff>0 は受け取る側）・
//       transfers（[{from, to, amount, text}]。最小の回数で済む組み合わせ。text は「A → B 1,250円」）・remainder（端数の説明文 or null）
import { registerBlock } from '../core/registry.js';

const comma = (n) => Math.round(n).toLocaleString('ja-JP');
const splitNames = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? x?.name : x)) : String(v ?? '').split(/[、,・\s]+/))
  .map((s) => String(s ?? '').trim()).filter(Boolean);

registerBlock('proc.settle', {
  primary: 'transfers',
  create(api) {
    const rt = api.runtime;
    let dirty = true;
    function compute() {
      const src = api.raw('source') || 'payments';
      let rows = [];
      try { rows = rt.db.select(String(src), rt.ctx({})) || []; } catch (e) { api.warn(e.message); }
      const pc = api.raw('payer') || 'payer', ac = api.raw('amount') || 'amount';
      const unit = Math.max(1, Number(api.get('round') ?? 1) || 1);
      const paid = new Map();
      const add = (n) => { if (!paid.has(n)) paid.set(n, 0); };
      let names = splitNames(api.get('members'));
      names.forEach(add);
      for (const r of rows) { const n = String(r[pc] ?? '').trim() || '不明'; add(n); paid.set(n, paid.get(n) + (Number(r[ac]) || 0)); }
      const want = Number(api.get('members_count') ?? 0) || 0;
      for (let i = 1; paid.size < want; i++) add(`ほかの人${i}`);
      names = [...paid.keys()];
      const total = [...paid.values()].reduce((a, b) => a + b, 0);
      const n = names.length || 1;
      // 一人あたりは単位で切り捨て、端数は多く払った人の受け取りから引く（払う側は切りのよい額）
      const per = Math.floor(total / n / unit) * unit;
      const rest = total - per * n;
      const balances = names.map((name) => ({ name, paid: paid.get(name), share: per, diff: paid.get(name) - per }));
      // 端数は一番多く払った人が持つ
      if (rest > 0 && balances.length) { const top = balances.reduce((a, b) => (b.paid > a.paid ? b : a)); top.share += rest; top.diff -= rest; }
      // 払う側と受け取る側を大きい順に組み合わせる（回数が最小に近い）
      const give = balances.filter((b) => b.diff < 0).map((b) => ({ name: b.name, v: -b.diff })).sort((a, b) => b.v - a.v);
      const take = balances.filter((b) => b.diff > 0).map((b) => ({ name: b.name, v: b.diff })).sort((a, b) => b.v - a.v);
      const transfers = [];
      let i = 0, j = 0;
      while (i < give.length && j < take.length) {
        const m = Math.min(give[i].v, take[j].v);
        if (m > 0) transfers.push({ from: give[i].name, to: take[j].name, amount: m, text: `${give[i].name} → ${take[j].name}　${comma(m)}円` });
        give[i].v -= m; take[j].v -= m;
        if (give[i].v <= 0) i++;
        if (take[j].v <= 0) j++;
      }
      api.set('per_person', total ? per : 0);
      api.set('total', total);
      api.set('count', names.length);
      api.set('balances', balances);
      api.set('transfers', transfers);
      api.set('remainder', rest > 0 ? `端数の${comma(rest)}円は、${balances.reduce((a, b) => (b.paid > a.paid ? b : a)).name}さんの負担にしています` : null);
    }
    rt.on('data', () => { dirty = true; });
    rt.on('settings', () => { dirty = true; });
    return {
      update() { if (dirty) { dirty = false; compute(); } },
      actions: { run: () => compute() },
    };
  },
});
