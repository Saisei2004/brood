// 外の機能 discord。Webhook で投稿するだけ。Webhook の URL（鍵と同じ）は PC の環境変数 DISCORD_WEBHOOKS（{"名前": "https://discord.com/api/webhooks/…"}）にあり、
// 小アプリは目録の webhooks に書いた名前で選ぶ。@everyone などの呼び出しは効かないようにする
import { UserError, need } from '../util.mjs';

export function createDiscord(cfg, { fetchImpl = fetch } = {}) {
  return {
    ops: {
      post: async (app, a = {}, decl) => {
        const hooks = cfg.discordWebhooks || {};
        const name = String(a.webhook || '');
        need((decl?.webhooks || []).includes(name), `${name} は目録の webhooks にありません`, 403);
        need(hooks[name] && /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(hooks[name]), `Webhook「${name}」が PC にありません（DISCORD_WEBHOOKS）`, 503);
        need(typeof a.text === 'string' && a.text.trim() && a.text.length <= 2000, 'text は 1〜2000 字');
        const r = await fetchImpl(`${hooks[name]}?wait=true`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
          body: JSON.stringify({ content: a.text, username: String(a.name || 'Brood').slice(0, 80), allowed_mentions: { parse: [] } }) })
          .catch((e) => { throw new UserError(`Discord につながりません: ${e.message}`, 502); });
        const d = await r.json().catch(() => ({}));
        need(r.ok, `Discord が断りました: ${d.message || r.status}`, 502);
        return { ok: true, id: d.id };
      },
    },
  };
}
