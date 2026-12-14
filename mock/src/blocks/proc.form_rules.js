// 処理: フォームの規則。rules は種目の表から入る:
//   {id, kind: 'shank_tilt'|'angle_max'|'partial', angle?, max?, message, priority, joint}
// 底の近くで規則を破ったら violations（1 回につき 1 度）。joint_status は {関節名: 'good'|'fix'}（重ね描きの色）。
import { registerBlock } from '../core/registry.js';
import { joint, tiltFromVertical } from './_pose.js';

registerBlock('proc.form_rules', {
  primary: 'joint_status',
  create(api) {
    const firedThisRep = new Set();
    let fixUntil = {}, repIdx = 0;
    api.onFrom((p, ref) => {
      if (ref.endsWith('.rep')) { repIdx = p.idx; firedThisRep.clear(); }
    });
    api.on(`${counterId(api)}.partial`, (p) => {
      const rule = (api.get('rules') || []).find((r) => r.kind === 'partial');
      if (rule) violate(rule, p.min_angle, p.idx);
    });
    function violate(rule, value, idx) {
      if (firedThisRep.has(rule.id)) return;
      firedThisRep.add(rule.id);
      fixUntil[rule.joint || 'knee'] = api.now() + 1800;
      api.emit('violations', { rule: rule.id, value: Math.round(value * 10) / 10, rep_idx: idx ?? repIdx + 1, message: rule.message, priority: rule.priority || 'posture' });
    }
    return {
      update(t) {
        const rules = api.get('rules') || [];
        const anglesNode = String(api.fromRefs()[0]).split('.')[0];
        const side = api.runtime.ref(`${anglesNode}.side`) || 'left';
        const person = findPerson(api);
        const depth = api.runtime.ref(`${counterId(api)}.depth`) ?? 0;
        for (const r of rules) {
          if (r.kind === 'shank_tilt' && person && depth > 0.6) {
            const v = tiltFromVertical(joint(person, 'knee', side), joint(person, 'ankle', side));
            if (v != null && v > r.max) violate(r, v);
          } else if (r.kind === 'angle_max' && depth > 0.6) {
            const v = api.runtime.ref(`${anglesNode}.${r.angle}`);
            if (v != null && v > r.max) violate(r, v);
          }
        }
        const status = {};
        for (const j of ['shoulder', 'hip', 'knee', 'ankle']) status[j] = (fixUntil[j] || 0) > t ? 'fix' : 'good';
        api.set('joint_status', status);
      },
    };
  },
});
// from の中の rep の出どころ（counter.rep → counter）
function counterId(api) { const r = api.fromRefs().find((x) => String(x).endsWith('.rep')); return r ? String(r).split('.')[0] : 'counter'; }
// 関節の点: angles の部品の from の先（smooth）
function findPerson(api) {
  const rt = api.runtime;
  const anglesId = String(api.fromRefs()[0]).split('.')[0];
  const an = rt.nodes.get(anglesId);
  const f = an?.cfg.from; const first = Array.isArray(f) ? f[0] : f;
  return first ? rt.ref(first) : null;
}
