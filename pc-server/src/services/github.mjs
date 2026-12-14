// 外の機能 github。目録の repos に書いたリポジトリだけ、Issue を読む・立てる・コメントする。コード・設定・削除には触れない。鍵 BROOD_GITHUB_TOKEN は PC の中だけ（gh のトークンと混ざらないよう専用の名前）
import { UserError, need } from '../util.mjs';

export function createGithub(cfg, { fetchImpl = fetch } = {}) {
  const api = async (p, { method = 'GET', body } = {}) => {
    need(cfg.githubToken, 'GitHub の鍵がありません（BROOD_GITHUB_TOKEN。Issues だけに絞った fine-grained token を勧めます）', 503);
    const r = await fetchImpl(`https://api.github.com/${p}`, { method, headers: { authorization: `Bearer ${cfg.githubToken}`, accept: 'application/vnd.github+json', 'user-agent': 'brood-pc', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) })
      .catch((e) => { throw new UserError(`GitHub につながりません: ${e.message}`, 502); });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new UserError(`GitHub が断りました: ${d.message || r.status}`, 502);
    return d;
  };
  const repo = (a, decl) => { const r = String(a.repo || ''); need(/^[\w.-]+\/[\w.-]+$/.test(r), 'repo は "持ち主/名前"'); need((decl?.repos || []).includes(r), `${r} は目録の repos にありません`, 403); return r; };
  const issue = (i) => ({ number: i.number, title: i.title, state: i.state, url: i.html_url, labels: (i.labels || []).map((l) => l.name), created_at: i.created_at });
  return {
    ops: {
      issues: async (app, a = {}, decl) => {
        const q = new URLSearchParams({ state: ['open', 'closed', 'all'].includes(a.state) ? a.state : 'open', per_page: String(Math.min(Number(a.max) || 30, 100)) });
        return { issues: (await api(`repos/${repo(a, decl)}/issues?${q}`)).filter((i) => !i.pull_request).map(issue) };
      },
      issue_create: async (app, a = {}, decl) => {
        need(typeof a.title === 'string' && a.title.trim() && a.title.length <= 200, 'title は 1〜200 字');
        const body = `${String(a.body || '').slice(0, 20000)}\n\n<sub>Brood の小アプリから</sub>`.trim();
        return issue(await api(`repos/${repo(a, decl)}/issues`, { method: 'POST', body: { title: a.title, body } }));
      },
      comment: async (app, a = {}, decl) => {
        need(Number.isInteger(Number(a.number)) && Number(a.number) > 0, 'number は Issue の番号');
        need(typeof a.body === 'string' && a.body.trim() && a.body.length <= 20000, 'body は 1〜2 万字');
        const d = await api(`repos/${repo(a, decl)}/issues/${Number(a.number)}/comments`, { method: 'POST', body: { body: a.body } });
        return { id: d.id, url: d.html_url };
      },
    },
  };
}
