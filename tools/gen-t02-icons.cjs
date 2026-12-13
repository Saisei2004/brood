// 型 T02 の記号表 src/app/tpl/T02.icons.js を作る（node tools/gen-t02-icons.cjs）。土台の icons-data.js に無い Lucide の形だけを持つ。
const n=require(__dirname+'/../node_modules/lucide-static/icon-nodes.json');
const MAP={
 'location':'navigation','location.fill':'navigation','location.north.line':'compass','map':'map','map.fill':'map','square.2.layers.3d':'layers','layers':'layers',
 'car':'car-front','car.fill':'car-front','tram':'train-front','tram.fill':'train-front','figure.walk':'footprints',
 'arrow.turn.up.right':'corner-up-right','arrow.turn.up.left':'corner-up-left','arrow.up':'arrow-up','arrow.up.right':'arrow-up-right','arrow.up.left':'arrow-up-left','arrow.uturn.down':'undo-2',
 'flag':'flag','flag.checkered':'flag','phone':'phone','phone.fill':'phone','bookmark':'bookmark','bookmark.fill':'bookmark','star':'star','star.fill':'star',
 'house':'house','house.fill':'house','briefcase':'briefcase','briefcase.fill':'briefcase','cup.and.saucer':'coffee','fork.knife':'utensils','basket':'shopping-basket','cart':'shopping-basket',
 'storefront':'store','parkingsign':'square-parking','cross.case':'cross','pills':'pill','tree':'trees','leaf':'trees','building.columns':'landmark','graduationcap':'school','dumbbell':'dumbbell','book':'book-open',
 'clock':'clock','globe':'globe','mappin':'map-pin','mappin.and.ellipse':'map-pin','magnifyingglass':'search','xmark':'x','clock.arrow.circlepath':'history','square.and.arrow.up':'share','ellipsis':'ellipsis',
 'info.circle':'info','yensign':'japanese-yen','speaker.wave.2':'volume-2','speaker.slash':'volume-x','train.side.front.car':'train-front','signpost.right':'signpost','arrow.triangle.turn.up.right.diamond':'corner-up-right',
 'wifi.slash':'wifi-off','building.2':'building-2','birthday.cake':'croissant','takeoutbag.and.cup.and.straw':'sandwich','checkmark':'check','plus':'plus','chevron.right':'chevron-right','chevron.down':'chevron-down','trash':'trash','pencil':'pencil','mic':'mic','arrow.clockwise':'rotate-cw','circle':'circle','ticket':'ticket','torii':'landmark'};
const fs=require('fs');function fromSvg(v){const s=fs.readFileSync(__dirname+'/../node_modules/lucide-static/icons/'+v+'.svg','utf8').split('>').slice(1).join('>');const out=[];for(const m of s.matchAll(/<(path|rect|circle|line|polyline|polygon|ellipse)\s([^>]*?)\/>/g)){const a={};for(const q of m[2].matchAll(/([a-z-]+)="([^"]*)"/g))a[q[1]]=q[2];out.push([m[1],a]);}return out;}
for(const v of new Set(Object.values(MAP))) if(!n[v]) n[v]=fromSvg(v);
const out={};for(const [k,v] of Object.entries(MAP)){ if(!n[v]||!n[v].length) throw new Error(v); out[k]=n[v].map(([t,a])=>[t,Object.fromEntries(Object.entries(a).filter(([x])=>x!=='key'))]); }
// 同じ形をまとめる
const shapes={}, names={}; for(const [k,v] of Object.entries(MAP)){ shapes[v]=out[k]; names[k]=v; }
require('fs').writeFileSync(__dirname+'/../src/app/tpl/T02.icons.js',
`// 型 T02 と p02 の画面部品が使う記号。SF Symbols の名前 → Lucide Icons（ISC）https://lucide.dev の形。
// 土台の src/ui/icon-map.js に無い記号だけをここで持つ（REQUESTS.md に土台へ足す依頼あり）。手で直さない（作り方は README の T02 の節）。
export const NAMES = ${JSON.stringify(names)};
export const SHAPES = ${JSON.stringify(shapes)};
`);
console.log(Object.keys(shapes).length);
