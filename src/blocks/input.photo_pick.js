// 入力: 写真を選ぶ（共有の実装）。動作 run で写真を選ぶシートを開く（権限は要らない）。
//   実機は PHPicker / Android の Photo Picker。模擬はカメラロールの 12 枚（src/ui/photo-picker.js）。
//   出口: image（主。選んだ 1 枚 {kind:'image', src, taken_at}）・images（multiple の時の並び）・taken_at
//   選んだら出来事 image が出る（規則の when: <id>.image で、保存やシートへつなぐ）。
import { registerBlock } from '../core/registry.js';

registerBlock('input.photo_pick', {
  primary: 'image',
  create(api) {
    const multiple = !!api.get('multiple');
    const max = Number(api.get('max') || (multiple ? 10 : 1));
    const take = (list) => {
      api.set('images', list);
      api.set('taken_at', list[0]?.taken_at ?? null);
      api.emit('image', list[0]);
    };
    return {
      actions: {
        run(scope = {}) {
          // 試しの道具などから直接選ぶ（scope.pick: 何枚目か）
          if (scope.pick != null) { take([{ kind: 'image', src: `/fixtures/img/p06/${['park', 'river0', 'sky0', 'cafe1'][Number(scope.pick) % 4]}.jpg`, taken_at: api.now() }]); return; }
          api.effect({ type: 'photo_pick', multiple, max, now: api.wall(), onPick: take });
        },
      },
    };
  },
});
