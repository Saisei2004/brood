// Google（カレンダー・Gmail）に 1 回だけ同意する。利用者が自分で PC で動かす。
//   1. Google Cloud のコンソールで OAuth クライアント（種類: デスクトップ アプリ）を作り、ID と秘密を環境変数に入れる
//      GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET
//   2. node pc-server/src/google-auth.mjs [calendar.read,calendar.write,gmail.read,gmail.draft]
//   3. 出てきた URL をブラウザで開いて同意する（戻り先は 127.0.0.1 の一時的な口。PKCE つき）
// 結果の refresh token は store/google-token.json（この PC の中だけ。git には入らない）。取り消しは https://myaccount.google.com/permissions
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { GOOGLE_SCOPES, tokenFile } from './services/google.mjs';

const cfg = loadConfig();
const id = process.env.GOOGLE_OAUTH_CLIENT_ID, secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
if (!id || !secret) { console.error('GOOGLE_OAUTH_CLIENT_ID と GOOGLE_OAUTH_CLIENT_SECRET を環境変数に入れてください（OAuth クライアントの種類は「デスクトップ アプリ」）'); process.exit(1); }
const want = (process.argv[2] || 'calendar.read,gmail.read,gmail.draft').split(',').map((s) => s.trim());
for (const w of want) if (!GOOGLE_SCOPES[w]) { console.error(`知らない範囲: ${w}（${Object.keys(GOOGLE_SCOPES).join('・')}）`); process.exit(1); }

const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = randomBytes(16).toString('base64url');
const srv = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname !== '/cb') return res.writeHead(404).end();
  if (u.searchParams.get('state') !== state || !u.searchParams.get('code')) { res.writeHead(400).end('state が合いません'); return; }
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: u.searchParams.get('code'), client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }) });
  const d = await r.json();
  if (!d.refresh_token) { res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('refresh token が来ませんでした'); console.error('失敗:', d.error || r.status); srv.close(); return; }
  mkdirSync(cfg.store, { recursive: true });
  writeFileSync(tokenFile(cfg), JSON.stringify({ client_id: id, client_secret: secret, refresh_token: d.refresh_token, scopes: want, at: new Date().toISOString() }), { mode: 0o600 });
  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('つなぎました。この窓は閉じてかまいません');
  console.log(`つなぎました（${want.join('・')}）。${path.relative(process.cwd(), tokenFile(cfg))}`);
  srv.close();
});
let redirect;
srv.listen(0, '127.0.0.1', () => {
  redirect = `http://127.0.0.1:${srv.address().port}/cb`;
  const q = new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: 'code', access_type: 'offline', prompt: 'consent', state,
    code_challenge: challenge, code_challenge_method: 'S256', scope: want.map((w) => GOOGLE_SCOPES[w]).join(' ') });
  console.log(`この URL をブラウザで開いて同意してください:\nhttps://accounts.google.com/o/oauth2/v2/auth?${q}`);
});
setTimeout(() => { console.error('5 分たったので止めました'); srv.close(); process.exit(1); }, 5 * 60 * 1000).unref();
