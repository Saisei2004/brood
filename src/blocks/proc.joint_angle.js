// 処理: 関節の角度。angles は {名前: [a, b, c]}（b での角度）か {名前: [a, b, 'vertical']}（a-b の鉛直からの傾き）。
// 種目の表（exercises.spec.angles）から入る。primary は回数を数える角度。
import { registerBlock } from '../core/registry.js';
import { joint, angle3, tiltFromVertical } from './_pose.js';

registerBlock('proc.joint_angle', {
  primary: 'primary',
  create(api) {
    return {
      update() {
        const [person, side] = api.input() || [];
        const spec = api.get('angles') || { primary: ['hip', 'knee', 'ankle'] };
        if (!person) { for (const k of Object.keys(spec)) api.set(k, null); return; }
        const sd = side || 'left';
        for (const [name, js] of Object.entries(spec)) {
          const [a, b, c] = js;
          const v = c === 'vertical' ? tiltFromVertical(joint(person, a, sd), joint(person, b, sd)) : angle3(joint(person, a, sd), joint(person, b, sd), joint(person, c, sd));
          api.set(name, v == null ? null : Math.round(v * 10) / 10);
        }
        api.set('side', sd);
      },
    };
  },
});
