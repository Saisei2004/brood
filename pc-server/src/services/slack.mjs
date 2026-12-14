// 外の機能 slack。投稿（post）と読む（history）。鍵 SLACK_BOT_TOKEN は PC の中だけ。
// 受け取り（Slack → Brood）は ../slack-socket.mjs（Socket Mode。外に URL を開けない）。
import { UserError, need } from '../util.mjs';

export async function slackApi(cfg, method, body, { token = cfg.slackBotToken, fetchImpl = fetch } = {}) {
  need(token, 'Slack の鍵がありません（SLACK_BOT_TOKEN を PC の環境変数に）', 503);
  const r = await fetchImpl(`${cfg.slackApi}/${method}`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(10000),
  }).catch(e => { throw new UserError(`Slack につながりません: ${e.message}`, 502); });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) throw new UserError(`Slack が断りました: ${d.error || r.status}`, 502);
  return d;
}

export function createSlack(cfg, { fetchImpl } = {}) {
  const allowed = (decl, channel) => !decl?.channels || decl.channels.includes(channel);
  return {
    ops: {
      post: async (app, a = {}, decl) => {
        need(typeof a.channel === 'string' && a.channel, 'channel（"#名前" か C…）を書いてください');
        need(allowed(decl, a.channel), `${a.channel} は目録の channels にありません（${decl?.channels?.join('・')}）`, 403);
        need(typeof a.text === 'string' && a.text.trim() && a.text.length <= 3000, 'text は 1〜3000 字');
        const d = await slackApi(cfg, 'chat.postMessage', { channel: a.channel.replace(/^#/, ''), text: a.text, ...(a.thread_ts ? { thread_ts: String(a.thread_ts) } : {}), unfurl_links: false }, { fetchImpl });
        return { ok: true, channel: d.channel, ts: d.ts };
      },
      history: async (app, a = {}, decl) => {
        need(/^[CDG][A-Z0-9]{6,}$/.test(String(a.channel || '')), 'history の channel はチャンネル ID（C…）にしてください');
        need(allowed(decl, a.channel), `${a.channel} は目録の channels にありません`, 403);
        const d = await slackApi(cfg, 'conversations.history', { channel: a.channel, limit: Math.min(Number(a.limit) || 20, 100) }, { fetchImpl });
        return { messages: (d.messages || []).map(m => ({ ts: m.ts, user: m.user, text: m.text })) };
      },
    },
  };
}
