// 外の機能 http。目録の hosts に書いた相手にだけ、GET か POST で取りに行く。返す本文は 1 MB まで。
import { UserError, need } from '../util.mjs';

export function createHttp(cfg, { fetchImpl = fetch } = {}) {
  return {
    ops: {
      fetch: async (app, a = {}, decl) => {
        let u;
        try { u = new URL(String(a.url)); } catch { throw new UserError('url が読めません'); }
        need(u.protocol === 'https:', 'https の URL だけです');
        need((decl?.hosts || []).includes(u.hostname), `${u.hostname} は目録の hosts にありません（${(decl?.hosts || []).join('・') || 'なし'}）`, 403);
        const method = (a.method || 'GET').toUpperCase();
        need(['GET', 'POST'].includes(method), 'method は GET か POST');
        const r = await fetchImpl(u, { method, headers: a.json !== undefined ? { 'content-type': 'application/json' } : undefined, body: a.json !== undefined ? JSON.stringify(a.json) : undefined, redirect: 'error', signal: AbortSignal.timeout(10000) })
          .catch(e => { throw new UserError(`${u.hostname} につながりません: ${e.message}`, 502); });
        const buf = Buffer.from(await r.arrayBuffer());
        need(buf.length <= 1024 * 1024, '返事が大きすぎます（1 MB まで）', 502);
        const type = r.headers.get('content-type') || '';
        const text = buf.toString('utf8');
        let json;
        if (/json/.test(type)) { try { json = JSON.parse(text); } catch {} }
        return { status: r.status, type, ...(json !== undefined ? { json } : { text }) };
      },
    },
  };
}
