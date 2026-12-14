// 外の機能 notion。目録の databases に書いたデータベースだけ、読む（query）と 1 行足す（add）。消す・変える道は無い。鍵 NOTION_TOKEN は PC の中だけ
import { UserError, need } from '../util.mjs';

export function createNotion(cfg, { fetchImpl = fetch } = {}) {
  const api = async (p, body) => {
    need(cfg.notionToken, 'Notion の鍵がありません（NOTION_TOKEN を PC の環境変数に。Notion の内部インテグレーションを作り、使うデータベースに招く）', 503);
    const r = await fetchImpl(`https://api.notion.com/v1/${p}`, { method: 'POST', headers: { authorization: `Bearer ${cfg.notionToken}`, 'notion-version': '2022-06-28', 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })
      .catch((e) => { throw new UserError(`Notion につながりません: ${e.message}`, 502); });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new UserError(`Notion が断りました: ${d.message || r.status}`, 502);
    return d;
  };
  const db = (a, decl) => { const id = String(a.database || '').replace(/-/g, ''); need(/^[0-9a-f]{32}$/.test(id), 'database はデータベースの ID（32 桁）'); need((decl?.databases || []).map((x) => x.replace(/-/g, '')).includes(id), 'このデータベースは目録の databases にありません', 403); return id; };
  const plain = (v) => {
    if (!v) return null;
    switch (v.type) {
      case 'title': case 'rich_text': return v[v.type].map((t) => t.plain_text).join('');
      case 'number': return v.number; case 'checkbox': return v.checkbox; case 'date': return v.date?.start || null;
      case 'select': return v.select?.name || null; case 'multi_select': return v.multi_select.map((s) => s.name); case 'status': return v.status?.name || null;
      case 'url': case 'email': case 'phone_number': return v[v.type];
      default: return null;
    }
  };
  return {
    ops: {
      query: async (app, a = {}, decl) => {
        const d = await api(`databases/${db(a, decl)}/query`, { page_size: Math.min(Number(a.max) || 50, 100), ...(a.filter ? { filter: a.filter } : {}), ...(a.sorts ? { sorts: a.sorts } : {}) });
        return { rows: (d.results || []).map((p) => ({ id: p.id, url: p.url, ...Object.fromEntries(Object.entries(p.properties || {}).map(([k, v]) => [k, plain(v)])) })) };
      },
      add: async (app, a = {}, decl) => {
        need(a.properties && typeof a.properties === 'object', 'properties は Notion の形（{ 名前: { title: [{ text: { content: "…" } }] } }）');
        const d = await api('pages', { parent: { database_id: db(a, decl) }, properties: a.properties });
        return { id: d.id, url: d.url };
      },
    },
  };
}
