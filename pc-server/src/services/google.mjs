// 外の機能 google（カレンダーと Gmail）。鍵（OAuth の refresh token）は PC の store/google-token.json だけに置き、小アプリには渡さない。
// できること（目録の scopes に書いた物だけ）:
//   calendar.read  … calendar_list（予定を読む）
//   calendar.write … calendar_create（予定を足す。消す・変える道は作らない）
//   gmail.read     … gmail_search・gmail_read（件名・差出人・本文の文字だけ。添付は渡さない）
//   gmail.draft    … gmail_draft（下書きを作るだけ。送る道は作らない。送るのは利用者が Gmail で）
//   sheets         … sheets_read・sheets_append（目録の spreadsheets に書いた表だけ。行を足すだけで消さない）
//   drive.read     … drive_search・drive_text（ファイルを探す・文書を文字で読む）
// 最初に 1 回、利用者が `node pc-server/src/google-auth.mjs` で Google に同意する（google-auth.mjs の説明）。
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { UserError, need } from '../util.mjs';

export const GOOGLE_SCOPES = {
  'calendar.read': 'https://www.googleapis.com/auth/calendar.readonly',
  'calendar.write': 'https://www.googleapis.com/auth/calendar.events',
  'gmail.read': 'https://www.googleapis.com/auth/gmail.readonly',
  'gmail.draft': 'https://www.googleapis.com/auth/gmail.compose',
  'sheets': 'https://www.googleapis.com/auth/spreadsheets',
  'drive.read': 'https://www.googleapis.com/auth/drive.readonly',
};
const OP_SCOPE = { calendar_list: 'calendar.read', calendar_create: 'calendar.write', gmail_search: 'gmail.read', gmail_read: 'gmail.read', gmail_draft: 'gmail.draft', sheets_read: 'sheets', sheets_append: 'sheets', drive_search: 'drive.read', drive_text: 'drive.read' };

export const tokenFile = (cfg) => path.join(cfg.store, 'google-token.json');

export function createGoogle(cfg, { fetchImpl = fetch } = {}) {
  let cached = null;   // { access_token, exp }
  async function accessToken() {
    if (cached && cached.exp > Date.now() + 60000) return cached.access_token;
    const f = tokenFile(cfg);
    need(existsSync(f), 'Google につないでいません。PC で `node pc-server/src/google-auth.mjs` を 1 回実行して同意してください', 503);
    const t = JSON.parse(readFileSync(f, 'utf8'));
    const r = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({ client_id: t.client_id, client_secret: t.client_secret, refresh_token: t.refresh_token, grant_type: 'refresh_token' }),
    }).catch((e) => { throw new UserError(`Google につながりません: ${e.message}`, 502); });
    const d = await r.json().catch(() => ({}));
    need(r.ok && d.access_token, `Google の同意が切れています（${d.error || r.status}）。google-auth.mjs をもう一度`, 503);
    cached = { access_token: d.access_token, exp: Date.now() + (d.expires_in || 3600) * 1000 };
    return cached.access_token;
  }
  async function api(url, { method = 'GET', body } = {}) {
    const r = await fetchImpl(url, {
      method, headers: { authorization: `Bearer ${await accessToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
    }).catch((e) => { throw new UserError(`Google につながりません: ${e.message}`, 502); });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new UserError(`Google が断りました: ${d?.error?.message || r.status}`, r.status === 403 ? 403 : 502);
    return d;
  }
  const sheet = (a, decl) => { const id = String(a.spreadsheet || ''); need(/^[\w-]{20,80}$/.test(id), 'spreadsheet は表の ID（URL の /d/ と /edit の間）'); need((decl?.spreadsheets || []).includes(id), 'この表は目録の spreadsheets にありません', 403); return id; };
  const allowed = (decl, op) => (decl?.scopes || []).includes(OP_SCOPE[op]);
  const guard = (op, fn) => async (app, a = {}, decl) => {
    need(allowed(decl, op), `${op} には目録の scopes に "${OP_SCOPE[op]}" が要ります`, 403);
    return fn(a, decl);
  };
  const iso = (v, name) => { const d = new Date(v); need(v && !Number.isNaN(d.getTime()), `${name} は日時（2026-12-15T09:00:00+09:00 の形）`); return d.toISOString(); };
  const header = (m, n) => (m.payload?.headers || []).find((h) => h.name.toLowerCase() === n)?.value || '';
  const b64url = (s) => Buffer.from(s, 'utf8').toString('base64url');
  const text = (part) => {
    if (!part) return '';
    if (part.mimeType === 'text/plain' && part.body?.data) return Buffer.from(part.body.data, 'base64url').toString('utf8');
    for (const p of part.parts || []) { const t = text(p); if (t) return t; }
    if (part.mimeType === 'text/html' && part.body?.data) return Buffer.from(part.body.data, 'base64url').toString('utf8').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    return '';
  };
  const oneLine = (s, n) => String(s || '').replace(/[\r\n]+/g, ' ').slice(0, n);

  return {
    ops: {
      calendar_list: guard('calendar_list', async (a) => {
        const from = iso(a.from || new Date().toISOString(), 'from');
        const to = iso(a.to || new Date(Date.now() + 7 * 864e5).toISOString(), 'to');
        const q = new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: 'true', orderBy: 'startTime', maxResults: String(Math.min(Number(a.max) || 50, 250)) });
        const d = await api(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`);
        return { events: (d.items || []).map((e) => ({ id: e.id, title: e.summary || '', start: e.start?.dateTime || e.start?.date, end: e.end?.dateTime || e.end?.date, all_day: !!e.start?.date, location: e.location || '' })) };
      }),
      calendar_create: guard('calendar_create', async (a) => {
        need(typeof a.title === 'string' && a.title.trim() && a.title.length <= 200, 'title は 1〜200 字');
        const body = { summary: a.title, start: { dateTime: iso(a.start, 'start') }, end: { dateTime: iso(a.end || new Date(new Date(a.start).getTime() + 3600e3).toISOString(), 'end') },
          ...(a.location ? { location: String(a.location).slice(0, 300) } : {}), description: `${String(a.description || '').slice(0, 2000)}\n\n（Brood の小アプリから足しました）`.trim() };
        const d = await api('https://www.googleapis.com/calendar/v3/calendars/primary/events', { method: 'POST', body });
        return { id: d.id, link: d.htmlLink };
      }),
      gmail_search: guard('gmail_search', async (a) => {
        need(typeof a.q === 'string' && a.q.length <= 300, 'q は Gmail の検索の言葉（300 字まで）');
        const q = new URLSearchParams({ q: a.q, maxResults: String(Math.min(Number(a.max) || 10, 30)) });
        const list = await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages?${q}`);
        const out = [];
        for (const m of list.messages || []) {
          const d = await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`);
          out.push({ id: d.id, from: header(d, 'from'), subject: header(d, 'subject'), date: header(d, 'date'), snippet: d.snippet || '' });
        }
        return { messages: out };
      }),
      gmail_read: guard('gmail_read', async (a) => {
        need(/^[0-9a-f]{8,32}$/i.test(String(a.id || '')), 'id は gmail_search で返った id');
        const d = await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${a.id}?format=full`);
        return { id: d.id, from: header(d, 'from'), to: header(d, 'to'), subject: header(d, 'subject'), date: header(d, 'date'), text: text(d.payload).slice(0, 20000) };
      }),
      sheets_read: guard('sheets_read', async (a, decl) => {
        const id = sheet(a, decl);
        need(typeof a.range === 'string' && a.range.length <= 100, 'range は "シート1!A1:D50" の形');
        const d = await api(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(a.range)}`);
        return { range: d.range, values: d.values || [] };
      }),
      sheets_append: guard('sheets_append', async (a, decl) => {
        const id = sheet(a, decl);
        need(typeof a.range === 'string' && a.range.length <= 100, 'range は足す先のシート（"シート1!A:D"）');
        need(Array.isArray(a.rows) && a.rows.length && a.rows.length <= 500 && a.rows.every((r) => Array.isArray(r) && r.length <= 50), 'rows は行の配列（500 行・50 列まで）');
        // 先頭が = + - @ の値は式として動かないように文字として入れる（RAW）
        const d = await api(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(a.range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', body: { values: a.rows.map((r) => r.map((v) => (v === null || typeof v === 'number' || typeof v === 'boolean' ? v : String(v).slice(0, 5000)))) } });
        return { updated: d.updates?.updatedRange, rows: d.updates?.updatedRows };
      }),
      drive_search: guard('drive_search', async (a) => {
        need(typeof a.q === 'string' && a.q.trim() && a.q.length <= 100, 'q は探す言葉');
        const q = new URLSearchParams({ q: `fullText contains '${a.q.replace(/['\\]/g, '')}' and trashed = false`, pageSize: String(Math.min(Number(a.max) || 10, 30)), fields: 'files(id,name,mimeType,modifiedTime,webViewLink)' });
        const d = await api(`https://www.googleapis.com/drive/v3/files?${q}`);
        return { files: (d.files || []).map((f) => ({ id: f.id, name: f.name, type: f.mimeType, modified: f.modifiedTime, url: f.webViewLink })) };
      }),
      drive_text: guard('drive_text', async (a) => {
        need(/^[\w-]{10,80}$/.test(String(a.id || '')), 'id は drive_search で返った id');
        const r = await fetchImpl(`https://www.googleapis.com/drive/v3/files/${a.id}/export?mimeType=text/plain`, { headers: { authorization: `Bearer ${await accessToken()}` }, signal: AbortSignal.timeout(15000) });
        need(r.ok, `読めません（Google ドキュメントだけ文字で読めます）: ${r.status}`, 502);
        return { text: (await r.text()).slice(0, 50000) };
      }),
      gmail_draft: guard('gmail_draft', async (a, decl) => {
        const to = String(a.to || '');
        need(/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to), 'to はメールアドレス 1 つ');
        if (decl?.to) need(decl.to.includes(to), `${to} は目録の to にありません`, 403);
        need(typeof a.body === 'string' && a.body.length <= 20000, 'body は 2 万字まで');
        const subject = oneLine(a.subject, 200);
        const mime = [`To: ${to}`, `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', Buffer.from(a.body, 'utf8').toString('base64')].join('\r\n');
        const d = await api('https://gmail.googleapis.com/gmail/v1/users/me/drafts', { method: 'POST', body: { message: { raw: b64url(mime) } } });
        return { draft_id: d.id, note: '下書きを作りました。送るのは Gmail で確かめてから' };
      }),
    },
  };
}
