// 外の機能の窓口。小アプリ × 外の機能 の組ごとに、(1) 目録に書いてある (2) 利用者が許した、の 2 つを確かめてから呼ぶ。
// 呼んだ記録は store/logs/services-<日付>.jsonl に残す（引数は形だけ。値・鍵は書かない）。
import { appendFileSync } from 'node:fs';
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
export class Grants {
  constructor(cfg) { this.file = path.join(cfg.store, 'grants.json'); }
  all() { return readJson(this.file, {}); }
  has(app, use) { return !!this.all()[app]?.[use]?.allowed; }
  set(app, use, allowed) {
    need(APP_ID.test(String(app)), 'app の形が違います');
    need(SERVICES.includes(use), `知らない外の機能: ${use}`);
    const g = this.all();
    g[app] = { ...(g[app] || {}), [use]: { allowed: !!allowed, at: new Date().toISOString() } };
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
    need(APP_ID.test(String(app)), 'app の形が違います');
    need(SERVICES.includes(use), `知らない外の機能: ${use}（使える物: ${SERVICES.join('・')}）`, 404);
    const svc = impl[use];
    need(Object.hasOwn(svc.ops, op), `${use} に ${op} はありません（ある物: ${Object.keys(svc.ops).join('・')}）`, 404);
    const decl = declared(app, use);
    need(decl, `${app} の目録（brood.json の services）に ${use} がありません`, 403);
    need(grants.has(app, use), `${app} が ${use} を使うことを、まだ許していません（土台の「外の機能」で許す）`, 403, { need_grant: { app, use } });
    let ok = false;
    try {
      const r = await svc.ops[op](app, args || {}, decl);
      ok = true;
      return r;
    } finally {
      log({ at: new Date().toISOString(), app, use, op, ok, ms: Date.now() - t0, args: shape(args) });
    }
  }
  return { call, grants, impl, declared };
}

// 引数の形だけ（鍵の名前と型）。値は書かない
function shape(a) {
  if (!a || typeof a !== 'object') return typeof a;
  return Object.fromEntries(Object.entries(a).slice(0, 12).map(([k, v]) => [k, Array.isArray(v) ? `array(${v.length})` : typeof v]));
}
export { UserError };
