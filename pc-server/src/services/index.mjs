// 外の機能の窓口。小アプリ × 外の機能 の組ごとに、(1) 目録に書いてある (2) 利用者が許した、の 2 つを確かめてから呼ぶ。
// 呼んだ記録は store/logs/services-<日付>.jsonl に残す（引数は形だけ。値・鍵は書かない）。
import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { Bundles, SERVICES } from '../bundles.mjs';
import { APP_ID, UserError, ensureDir, need, readJson, writeJson } from '../util.mjs';
import { createGcp } from './gcp.mjs';
import { createHttp } from './http.mjs';
import { createPostgres } from './postgres.mjs';
import { createSlack } from './slack.mjs';
import { createGoogle } from './google.mjs';
import { createWeather } from './weather.mjs';
import { createMaps } from './maps.mjs';
import { createNotion } from './notion.mjs';
import { createGithub } from './github.mjs';
import { createDiscord } from './discord.mjs';
import { createHome } from './home.mjs';

/** 許可（store/grants.json）。出すのも消すのも利用者（土台の画面）だけ。MCP からは読むだけ */
// 許可は「許した時の目録の宣言」と組にする。あとで目録が相手（channels・hosts・scopes など）を広げたら、許可は効かなくなり、聞き直す
const declHash = (decl) => createHash('sha256').update(JSON.stringify(decl || null)).digest('hex').slice(0, 16);
export class Grants {
  constructor(cfg) { this.file = path.join(cfg.store, 'grants.json'); this.bundles = new Bundles(cfg); }
  all() { return readJson(this.file, {}); }
  #decl(app, use) { return (this.bundles.deployed(app)?.manifest?.services || []).find(s => s.use === use) || null; }
  has(app, use) {
    const g = this.all()[app]?.[use];
    return !!g?.allowed && (!g.decl || g.decl === declHash(this.#decl(app, use)));
  }
  set(app, use, allowed) {
    need(APP_ID.test(String(app)), 'app の形が違います');
    need(SERVICES.includes(use), `知らない外の機能: ${use}`);
    const g = this.all();
    g[app] = { ...(g[app] || {}), [use]: { allowed: !!allowed, at: new Date().toISOString(), decl: declHash(this.#decl(app, use)) } };
    writeJson(this.file, g);
    return { app, use, allowed: !!allowed };
  }
}

export function createServices(cfg, deps = {}) {
  const bundles = new Bundles(cfg), grants = new Grants(cfg);
  const impl = { postgres: createPostgres(cfg), slack: createSlack(cfg, deps), http: createHttp(cfg, deps), gcp: createGcp(cfg), google: createGoogle(cfg, deps),
    weather: createWeather(cfg, deps), maps: createMaps(cfg, deps), notion: createNotion(cfg, deps), github: createGithub(cfg, deps), discord: createDiscord(cfg, deps), home: createHome(cfg, deps) };
  const logDir = ensureDir(path.join(cfg.store, 'logs'));
  const log = (rec) => { try { appendFileSync(path.join(logDir, `services-${new Date().toISOString().slice(0, 10)}.jsonl`), JSON.stringify(rec) + '\n'); } catch {} };

  /** 目録の services のうち、use の宣言（無ければ null） */
  const declared = (app, use) => (bundles.deployed(app)?.manifest?.services || []).find(s => s.use === use) || null;

  async function call({ app, use, op, args }) {
    const t0 = Date.now();
    let ok = false, denied = null;
    try {
      return await callInner({ app, use, op, args }).then((r) => { ok = true; return r; });
    } catch (e) { denied = e.status === 403 || e.status === 404 ? e.message.slice(0, 120) : null; throw e; } finally {
      // 断った呼び出しも残す
      log({ at: new Date().toISOString(), app: String(app).slice(0, 40), use: String(use).slice(0, 20), op: String(op).slice(0, 30), ok, ms: Date.now() - t0, args: shape(args), ...(denied ? { denied } : {}) });
    }
  }
  async function callInner({ app, use, op, args }) {
    need(APP_ID.test(String(app)), 'app の形が違います');
    need(SERVICES.includes(use), `知らない外の機能: ${use}（使える物: ${SERVICES.join('・')}）`, 404);
    const svc = impl[use];
    need(Object.hasOwn(svc.ops, op), `${use} に ${op} はありません（ある物: ${Object.keys(svc.ops).join('・')}）`, 404);
    const decl = declared(app, use);
    need(decl, `${app} の目録（brood.json の services）に ${use} がありません`, 403);
    need(grants.has(app, use), `${app} が ${use} を使うことを、まだ許していません（土台の「外の機能」で許す）`, 403, { need_grant: { app, use } });
    // 作る流れの検査（BROOD_CHECK）では、PC の中で済む物（PGlite・天気・地図）だけ本当に呼ぶ。外へ書く物は呼ばない
    if (cfg.check && !['postgres', 'weather', 'maps'].includes(use)) return { dry_run: true, note: `検査中なので ${use}.${op} は呼んでいません` };
    // 誰でも開ける形で外に出すのは、小アプリからはできない（利用者が MCP や画面から明示した時だけ）
    if (use === 'gcp' && args?.public) throw new UserError('小アプリからは public で載せられません（公開は利用者が決める）', 403);
    // Slack は宛先（channels）を目録に書いた物だけ。書いていない目録では投稿させない
    if (use === 'slack' && op === 'post' && !(decl.channels || []).length) throw new UserError('slack を使う目録には channels（投稿してよいチャンネル）を書いてください', 403);
    return svc.ops[op](app, args || {}, decl);
  }
  return { call, grants, impl, declared };
}

// 引数の形だけ（鍵の名前と型）。値は書かない
function shape(a) {
  if (!a || typeof a !== 'object') return typeof a;
  return Object.fromEntries(Object.entries(a).slice(0, 12).map(([k, v]) => [k, Array.isArray(v) ? `array(${v.length})` : typeof v]));
}
export { UserError };
