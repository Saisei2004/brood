// 意味アイコン名（SF Symbols の名前で書く）→ Lucide（MIT）の記号の対応表。DESIGN-SYSTEM §6.2。
// 実機の iOS は SF Symbols、Android は Material Symbols を使う。モックは Lucide で近い形を当てる。
// 表に無い名前は先頭の語（figure.* → person-standing など）で探し、それも無ければ circle。
// 記号を足したら: この表（Lucide の名前で直接使うなら EXTRA_ICONS）に足して `node tools/gen-icons.mjs`（src/ui/icons-data.js を作り直す）。
export const ICON_MAP = {
  // コード小アプリの見本
  'cart': 'shopping-cart', 'hexagon': 'hexagon', 'wave.3.right': 'nfc', 'dot.radiowaves.left.and.right': 'bluetooth-searching', 'gamecontroller': 'gamepad-2', 'square.stack.3d.up': 'layers',
  // 運動・体
  'figure.strengthtraining.traditional': 'dumbbell', 'figure.strengthtraining.functional': 'dumbbell',
  'figure.cross.training': 'person-arms-spread', 'figure.walk': 'footprints', 'figure.run': 'person-running',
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
  // 地図・乗り物・店（p02 の T02 から）、家電（p10 から）、食事・カメラ・日記（p09・p07・p06 から）
  "location.north.line": 'compass', "map.fill": 'map', "square.2.layers.3d": 'layers', layers: 'layers', car: 'car-front', "car.fill": 'car-front',
  tram: 'train-front', "tram.fill": 'train-front', "arrow.turn.up.right": 'corner-up-right', "arrow.turn.up.left": 'corner-up-left', "arrow.up": 'arrow-up', "arrow.up.left": 'arrow-up-left',
  "arrow.uturn.down": 'undo-2', flag: 'flag', "flag.checkered": 'flag', phone: 'phone', "phone.fill": 'phone', bookmark: 'bookmark',
  "bookmark.fill": 'bookmark', "star.fill": 'star', "house.fill": 'house', briefcase: 'briefcase', "briefcase.fill": 'briefcase', "cup.and.saucer": 'coffee',
  basket: 'shopping-basket', cart: 'shopping-basket', storefront: 'store', parkingsign: 'square-parking', "cross.case": 'cross', pills: 'pill',
  tree: 'trees', "building.columns": 'landmark', graduationcap: 'school', "mappin.and.ellipse": 'map-pin', "clock.arrow.circlepath": 'history', yensign: 'japanese-yen',
  "speaker.slash": 'volume-x', "train.side.front.car": 'train-front', "signpost.right": 'signpost', "arrow.triangle.turn.up.right.diamond": 'corner-up-right', "wifi.slash": 'wifi-off', "building.2": 'building-2',
  "birthday.cake": 'croissant', "takeoutbag.and.cup.and.straw": 'sandwich', circle: 'circle', ticket: 'ticket', torii: 'landmark', "lightbulb.slash": 'lightbulb-off',
  "air.conditioner": 'air-vent', "air.conditioner.horizontal": 'air-vent', blinds: 'blinds', tv: 'tv', hifispeaker: 'speaker', heater: 'heater',
  "heater.vertical": 'heater', "desktopcomputer.slash": 'monitor-off', "door.left.hand.open": 'door-open', "moon.zzz": 'moon', power: 'power', snowflake: 'snowflake',
  "sun.max.trianglebadge": 'sun-snow', humidity: 'droplets', "drop.degreesign": 'droplets', wind: 'wind', "wifi.router": 'router', "arrow.clockwise.circle": 'refresh-cw',
  "location.circle": 'map-pin', "thermometer.low": 'thermometer-snowflake', checklist: 'list-checks', remote: 'scan', "speaker.minus": 'volume-1', bolt: 'zap',
  cpu: 'cpu', "battery.25": 'battery-low', "lock.shield": 'shield-check', flowchart: 'workflow', "calendar.badge.clock": 'calendar-clock', "house.and.flag": 'house-plug',
  sunrise: 'sunrise', "link.slash": 'link-off', "barcode.viewfinder": 'scan-barcode', barcode: 'scan-barcode', scalemass: 'weight', questionmark: 'circle-question-mark',
  "arrow.counterclockwise": 'rotate-ccw', "viewfinder.circle": 'scan', "doc.on.doc": 'copy', "character.bubble": 'languages', translate: 'languages', "text.quote": 'text-quote',
  "mic.slash": 'mic-off', cloud: 'cloud', "cloud.sun": 'cloud-sun', "cloud.rain": 'cloud-rain', "cloud.snow": 'cloud-snow', "face.smiling": 'face-slightly-smiling',
  faceid: 'scan-face', "photo.badge.plus": 'image-plus', "graduationcap.fill": 'school', "square.on.square": 'copy', "arrow.right": 'arrow-right', paperplane: 'send',
  "flashlight.off.fill": 'flashlight-off',
  // 生成した小アプリ向けの汎用の記号（暮らしの記録）
  'drop': 'droplet', 'drop.fill': 'droplet', 'person.2': 'users', 'person.text.rectangle': 'contact', 'person.crop.rectangle': 'id-card',
  'shippingbox': 'package', 'textformat.abc': 'a-large-small', 'bed.double': 'bed-double', 'banknote': 'banknote', 'creditcard': 'wallet',
  'receipt': 'receipt', 'arrow.3.trianglepath': 'recycle', 'figure.child': 'baby', 'plusminus': 'calculator', 'leaf.arrow.circlepath': 'sprout',
  'list.clipboard': 'clipboard-list', 'books.vertical': 'library', 'trash.circle': 'trash-2', 'calendar.day.timeline.left': 'calendar-days', 'hourglass': 'hourglass', 'film': 'film', 'popcorn': 'popcorn',
};
// 先頭の語での代わり（表に無いとき）
export const ICON_PREFIX = { figure: 'person-arms-spread', chart: 'chart-column', camera: 'camera', mic: 'mic', photo: 'image', map: 'map', person: 'user', doc: 'file-text', heart: 'heart', bell: 'bell', calendar: 'calendar' };
// 部品が Lucide の名前で直接使う記号（SF の名前の対応が無い物。日記の天気・気分、カメラの道具、家電など）
export const EXTRA_ICONS = ["message-circle","mail","sticky-note","copy","map-pin-off","paw-print","air-vent","arrow-left","arrow-right","arrow-up-down","battery-low","bell","blinds","bluetooth","calendar-arrow-up","calendar-clock","calendar-days","camera","check","check-check","chevron-down","chevron-left","chevron-right","chevron-up","chevrons-up-down","circle-check","circle-dot","circle-pause","circle-question-mark","circle-x","clock","cloud","cloud-rain","cloud-snow","cloud-sun","copy","cpu","door-open","droplets","ellipsis","external-link","eye","face-expressionless","face-grinning","face-neutral","face-slightly-frowning","face-slightly-smiling","fan","flame","flashlight-off","focus","graduation-cap","hand","heater","house","house-plug","image","image-plus","info","languages","lasso-select","layout-grid","lightbulb","lightbulb-off","link-off","list","list-checks","locate-fixed","lock","lock-open","log-in","map-pin","map-pin-off","message-circle-question-mark","mic-off","minus","monitor","monitor-off","monitor-speaker","moon","plug","plus","pointer","power","radio-tower","refresh-cw","rotate-3d","rotate-ccw","rotate-ccw-clock","router","scan","scan-barcode","scan-face","scan-search","send","shield-check","smartphone","snowflake","speaker","sprout","square-dashed-mouse-pointer","star","sun","sun-snow","sunrise","text-cursor-input","text-quote","thermometer","thermometer-snowflake","thermometer-sun","timer","triangle-exclamation-point","tv","undo-2","volume-1","volume-2","volume-x","wifi-off","wind","workflow","x","zap"];
// ステータスバーなど土台の UI が使う記号
export const BASE_ICONS = ['circle', 'circle-dot', 'square', 'x', 'check', 'chevron-left', 'chevron-right', 'chevron-down', 'search', 'mic', 'camera', 'video', 'hand', 'pointer', 'move-3d', 'lock', 'lock-open', 'pause', 'play', 'plus', 'trash', 'info', 'pencil', 'triangle-exclamation-point', 'circle-exclamation-point', 'circle-check', 'circle-x', 'monitor', 'undo-2', 'rotate-cw', 'ellipsis', 'flashlight', 'sun', 'wifi-off', 'cloud-upload', 'eye', 'smartphone', 'refresh-cw', 'arrow-left-right', 'sparkle', 'camera-off', 'mic-off', 'map-pin-off', 'bell-off', 'settings', 'wifi-off', 'cloud-off', 'person-running', 'footprints', 'heart-off', 'bluetooth-off', 'eye-off', 'image-off', 'clock-arrow-up', 'columns-2'];
