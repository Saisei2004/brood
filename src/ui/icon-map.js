// 意味アイコン名（SF Symbols の名前で書く）→ Lucide（MIT）の記号の対応表。DESIGN-SYSTEM §6.2。
// 実機の iOS は SF Symbols、Android は Material Symbols を使う。モックは Lucide で近い形を当てる。
// 表に無い名前は先頭の語（figure.* → person-standing など）で探し、それも無ければ circle。
// 記号を足したら: この表に 1 行足して `node tools/gen-icons.mjs`（src/ui/icons-data.js を作り直す）。
export const ICON_MAP = {
  // 運動・体
  'figure.strengthtraining.traditional': 'dumbbell', 'figure.strengthtraining.functional': 'dumbbell',
  'figure.cross.training': 'person-arms-spread', 'figure.walk': 'footprints', 'figure.run': 'footprints',
  'figure.step.training': 'footprints', 'figure.core.training': 'activity', 'figure.stand': 'person-arms-spread',
  // 操作
  'play.circle': 'circle-play', 'play': 'play', 'play.fill': 'play', 'pause': 'pause', 'pause.fill': 'pause', 'stop.fill': 'square',
  'plus': 'plus', 'minus': 'minus', 'xmark': 'x', 'checkmark': 'check', 'checkmark.circle': 'circle-check', 'chevron.left': 'chevron-left',
  'chevron.right': 'chevron-right', 'chevron.down': 'chevron-down', 'chevron.up': 'chevron-up', 'ellipsis': 'ellipsis', 'ellipsis.circle': 'ellipsis',
  'trash': 'trash', 'pencil': 'pencil', 'square.and.pencil': 'square-pen', 'square.and.arrow.up': 'share', 'arrow.uturn.backward': 'undo-2',
  'arrow.clockwise': 'rotate-cw', 'magnifyingglass': 'search', 'line.3.horizontal.decrease': 'list-filter', 'slider.horizontal.3': 'sliders-horizontal',
  'lock': 'lock', 'lock.open': 'lock-open', 'info.circle': 'info', 'questionmark.circle': 'circle-question-mark', 'exclamationmark.triangle': 'triangle-exclamation-point',
  'exclamationmark': 'circle-exclamation-point', 'xmark.circle': 'circle-x', 'hand.tap': 'pointer', 'hand.raised': 'hand', 'arrow.up.arrow.down': 'arrow-up-down',
  // 一覧・画面
  'list.bullet': 'list', 'chart.bar': 'chart-column', 'chart.line.uptrend.xyaxis': 'chart-line', 'gearshape': 'settings', 'house': 'house',
  'calendar': 'calendar', 'clock': 'clock', 'timer': 'timer', 'doc.text': 'file-text', 'book': 'book-open', 'photo': 'image', 'photo.on.rectangle': 'images',
  'map': 'map', 'mappin': 'map-pin', 'location': 'navigation', 'location.fill': 'navigation', 'star': 'star', 'tag': 'tag', 'bell': 'bell',
  'person': 'user', 'square.grid.2x2': 'layout-grid', 'tray': 'inbox', 'archivebox': 'archive',
  // 入力機器
  'camera': 'camera', 'camera.food': 'utensils', 'video': 'video', 'video.badge.plus': 'video', 'record.circle': 'circle-dot', 'mic': 'mic', 'mic.fill': 'mic',
  'waveform': 'audio-waveform', 'speaker.wave.2': 'volume-2', 'iphone': 'smartphone', 'desktopcomputer': 'monitor', 'hand.point.up': 'pointer',
  'gyroscope': 'move-3d', 'move.3d': 'move-3d', 'flashlight.on.fill': 'flashlight', 'sun.max': 'sun', 'moon': 'moon', 'wifi': 'wifi', 'antenna': 'radio-tower',
  // 分野
  'fork.knife': 'utensils', 'leaf': 'leaf', 'flame': 'flame', 'heart': 'heart', 'heart.text.square': 'heart-pulse', 'music.note': 'eighth-note', 'ear': 'ear',
  'lightbulb': 'lightbulb', 'light.bulb': 'lightbulb', 'thermometer': 'thermometer', 'fan': 'fan', 'powerplug': 'plug', 'house.lodge': 'house',
  'book.closed': 'book', 'pencil.and.scribble': 'pen-line', 'text.viewfinder': 'scan-text', 'viewfinder': 'scan', 'globe': 'globe', 'paintbrush': 'paintbrush',
  'wand.and.rays': 'wand', 'crop': 'crop', 'camera.filters': 'aperture', 'run': 'footprints', 'run.route': 'route', 'leaf.circle': 'leaf', 'pawprint': 'paw-print',
  'sparkle.magnifyingglass': 'search', 'wrench': 'wrench', 'ruler': 'ruler', 'iphone.radiowaves.left.and.right': 'vibrate', 'square.dashed': 'square-dashed', 'record': 'circle-dot', 'stop.circle': 'circle-stop', 'hammer': 'hammer', 'dot.radiowaves.left.and.right': 'radio', 'figure.walk.motion': 'footprints', 'hand.raised': 'hand', 'square.grid.2x2': 'layout-grid', 'arrow.up.right': 'arrow-up-right', 'dumbbell': 'dumbbell',
};
// 先頭の語での代わり（表に無いとき）
export const ICON_PREFIX = { figure: 'person-arms-spread', chart: 'chart-column', camera: 'camera', mic: 'mic', photo: 'image', map: 'map', person: 'user', doc: 'file-text', heart: 'heart', bell: 'bell', calendar: 'calendar' };
// ステータスバーなど土台の UI が使う記号
export const BASE_ICONS = ['circle', 'circle-dot', 'square', 'x', 'check', 'chevron-left', 'chevron-right', 'chevron-down', 'search', 'mic', 'camera', 'video', 'hand', 'pointer', 'move-3d', 'lock', 'lock-open', 'pause', 'play', 'plus', 'trash', 'info', 'pencil', 'triangle-exclamation-point', 'circle-exclamation-point', 'circle-check', 'circle-x', 'monitor', 'undo-2', 'rotate-cw', 'ellipsis', 'flashlight', 'sun', 'wifi-off', 'cloud-upload', 'eye', 'smartphone', 'refresh-cw', 'arrow-left-right', 'sparkle'];
