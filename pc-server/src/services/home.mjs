// 外の機能 home（Home Assistant。家の照明・エアコン・センサー）。HA_URL と HA_TOKEN は PC の中だけ。
// 目録の entities に書いた機器だけ読む・動かす。鍵（lock）・警報（alarm_control_panel）・ガレージ（cover.garage*）は動かせない
import { UserError, need } from '../util.mjs';

const DENY = /^(lock|alarm_control_panel)\.|^cover\.garage/;
export function createHome(cfg, { fetchImpl = fetch } = {}) {
  const api = async (p, body) => {
    need(cfg.haUrl && cfg.haToken, 'Home Assistant がありません（HA_URL と HA_TOKEN を PC の環境変数に。トークンはプロフィールの「長期アクセス トークン」）', 503);
    const r = await fetchImpl(`${cfg.haUrl.replace(/\/$/, '')}/api/${p}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${cfg.haToken}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) })
      .catch((e) => { throw new UserError(`Home Assistant につながりません: ${e.message}`, 502); });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new UserError(`Home Assistant が断りました: ${d.message || r.status}`, 502);
    return d;
  };
  const entity = (id, decl) => { need(/^[a-z_]+\.[a-z0-9_]+$/.test(String(id || '')), 'entity は "light.living" の形'); need((decl?.entities || []).includes(id), `${id} は目録の entities にありません`, 403); return id; };
  return {
    ops: {
      states: async (app, a = {}, decl) => {
        const out = [];
        for (const id of decl?.entities || []) { const s = await api(`states/${id}`).catch(() => null); if (s) out.push({ entity: id, state: s.state, name: s.attributes?.friendly_name, unit: s.attributes?.unit_of_measurement, changed: s.last_changed }); }
        return { states: out };
      },
      call: async (app, a = {}, decl) => {
        const id = entity(a.entity, decl);
        need(!DENY.test(id), `${id} は動かせません（鍵・警報・ガレージは Home Assistant の画面で）`, 403);
        const [domain] = id.split('.');
        need(/^(turn_on|turn_off|toggle|set_temperature|set_hvac_mode|set_percentage|open_cover|close_cover|select_option|press)$/.test(String(a.service || '')), 'service は turn_on・turn_off・toggle・set_temperature など');
        const data = { entity_id: id, ...Object.fromEntries(Object.entries(a.data || {}).filter(([k]) => /^(brightness_pct|color_temp_kelvin|rgb_color|temperature|hvac_mode|percentage|option)$/.test(k))) };
        await api(`services/${domain}/${a.service}`, data);
        return { ok: true, entity: id, service: a.service };
      },
    },
  };
}
