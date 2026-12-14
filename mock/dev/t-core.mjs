import fs from 'node:fs';
import * as yaml from 'js-yaml';
import { createValidator } from '../src/core/schema.js';
import { interpolate, evaluate } from '../src/core/expr.js';
const s = JSON.parse(fs.readFileSync('D:/claude-chat/app-factory/spec/app-definition.schema.json','utf8'));
const val = createValidator(s);
for (const f of ['04-pose-fitness','06-journal']) {
  const d = yaml.load(fs.readFileSync(`D:/claude-chat/app-factory/spec/examples/${f}.yaml`,'utf8'));
  const t=performance.now(); const r = val(d); console.log(f, r.ok, r.errors.slice(0,5), (performance.now()-t).toFixed(1)+'ms');
  d.meta.accent='#fff'; d.screens.start ??= {}; console.log(val(d).errors.slice(0,3));
}
const ctx = { resolve: (n) => ({sets:{ex:{kind:'reps'},active:true,target:12}, counter:{count:3}, perm:{microphone:false}, item:{reps:null,hold_s:30}})[n] };
console.log(interpolate('${counter.count} / ${sets.target}', ctx), interpolate("${sets.ex.kind == 'reps' && sets.active}",ctx), interpolate('${item.reps ?? item.hold_s}',ctx), evaluate('!perm.microphone',ctx), evaluate('1.5s + 300ms',ctx), evaluate("sets.active ? 30 : 5",ctx), evaluate('abs(3-5) <= 1',ctx));
