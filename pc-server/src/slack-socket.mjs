// Slack からの言葉を受け取る（Socket Mode）。PC から Slack へつなぎに行くので、外に URL を開けなくてよい。
// 鍵: SLACK_APP_TOKEN（xapp-…、connections:write）と SLACK_BOT_TOKEN（xoxb-…）。
// 届いた言葉は store/slack/messages.jsonl に残す。「〜を作って」は作る頼み（store/requests/）に積み、スレッドで受け付けを返す。
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { slackApi } from './services/slack.mjs';
import { ensureDir, newId, writeJson } from './util.mjs';

export const MAKE = /(作って|つくって|作りたい|ほしい|欲しい)\s*[。!！]?\s*$|^\s*(make|build)\s*[:：]/i;

export function handleSlackEvent(cfg, ev, { reply } = {}) {
  if (!ev || ev.bot_id || ev.subtype || !['app_mention', 'message'].includes(ev.type) || typeof ev.text !== 'string') return null;
  const text = ev.text.replace(/<@[A-Z0-9]+>/g, '').trim();
  if (!text) return null;
  const dir = ensureDir(path.join(cfg.store, 'slack'));
  appendFileSync(path.join(dir, 'messages.jsonl'), JSON.stringify({ at: new Date().toISOString(), channel: ev.channel, user: ev.user, ts: ev.ts, text }) + '\n');
  if (!MAKE.test(text)) return { kind: 'message', text };
  const id = newId('rq-');
  const req = { id, source: 'slack', text: text.replace(/^\s*(make|build)\s*[:：]\s*/i, ''), channel: ev.channel, thread_ts: ev.thread_ts || ev.ts, user: ev.user, status: 'pending', created_at: new Date().toISOString() };
  writeJson(path.join(ensureDir(path.join(cfg.store, 'requests')), `${id}.json`), req);
  reply?.(ev.channel, req.thread_ts, `受け付けました。できたら Brood のホーム画面に並びます（${id}）`);
  return { kind: 'request', request: req };
}

export function startSlackSocket(cfg, log = () => {}) {
  if (!cfg.slackAppToken || !cfg.slackBotToken) return null;
  let ws = null, stopped = false, wait = 1000;
  const reply = (channel, thread_ts, text) => slackApi(cfg, 'chat.postMessage', { channel, thread_ts, text }).catch(e => log('Slack 返信に失敗', e.message));
  const connect = async () => {
    if (stopped) return;
    try {
      const { url } = await slackApi(cfg, 'apps.connections.open', {}, { token: cfg.slackAppToken });
      ws = new WebSocket(url);
      ws.onopen = () => { wait = 1000; log('Slack（Socket Mode）につながりました'); };
      ws.onmessage = (m) => {
        let env; try { env = JSON.parse(String(m.data)); } catch { return; }
        if (env.envelope_id) ws.send(JSON.stringify({ envelope_id: env.envelope_id }));
        if (env.type === 'disconnect') { ws.close(); return; }
        if (env.type === 'events_api') {
          const r = handleSlackEvent(cfg, env.payload?.event, { reply });
          if (r?.kind === 'request') log(`Slack から作る頼み ${r.request.id}`);
        }
      };
      ws.onclose = () => { if (!stopped) { setTimeout(connect, wait); wait = Math.min(wait * 2, 60000); } };
      ws.onerror = () => {};
    } catch (e) {
      log('Slack につながりません', e.message);
      setTimeout(connect, wait); wait = Math.min(wait * 2, 60000);
    }
  };
  connect();
  return { close: () => { stopped = true; ws?.close(); } };
}
