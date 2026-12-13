// p10 で使う家電の記号を、土台の記号表に足す（土台の表に入ったら消す。REQUESTS.md）。
// 名前は SF Symbols の形（定義の icon: に書ける形）→ Lucide の記号。
import { ICONS } from '../../../../ui/icons-data.js';
import { ICON_MAP } from '../../../../ui/icon-map.js';
import { P10_ICONS } from './icons-data.js';

for (const [k, v] of Object.entries(P10_ICONS)) if (!ICONS[k]) ICONS[k] = v;
Object.assign(ICON_MAP, {
  'lightbulb.slash': 'lightbulb-off', 'air.conditioner': 'air-vent', 'air.conditioner.horizontal': 'air-vent', blinds: 'blinds',
  tv: 'tv', hifispeaker: 'speaker', heater: 'heater', 'heater.vertical': 'heater', 'desktopcomputer.slash': 'monitor-off',
  'door.left.hand.open': 'door-open', 'moon.zzz': 'moon', power: 'power', snowflake: 'snowflake', 'sun.max.trianglebadge': 'sun-snow',
  humidity: 'droplets', 'drop.degreesign': 'droplets', wind: 'wind', 'clock.arrow.circlepath': 'rotate-ccw-clock', 'wifi.slash': 'wifi-off',
  'wifi.router': 'router', 'arrow.clockwise.circle': 'refresh-cw', 'location.circle': 'map-pin', 'thermometer.low': 'thermometer-snowflake',
  'checklist': 'list-checks', 'remote': 'scan', 'speaker.minus': 'volume-1', 'speaker.slash': 'volume-x', 'bolt': 'zap', 'cpu': 'cpu',
  'battery.25': 'battery-low', 'lock.shield': 'shield-check', 'flowchart': 'workflow', 'calendar.badge.clock': 'calendar-clock',
  'house.and.flag': 'house-plug', 'sunrise': 'sunrise', 'link.slash': 'link-off',
});
