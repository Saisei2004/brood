// 入力: カメラ（模擬）。録画の話題 camera（明るさ）と pose（映像に描く人物）から「映像の枠」を作る。
// 出口: frame {t, brightness, person, scene}、fps
// 録画の t は、最後にカメラの画面（type: camera）を開いた時を 0 とする（runtime.cameraT0）。
import { registerBlock } from '../core/registry.js';
import { sampleStream } from '../sim/recording.js';

registerBlock('input.camera', {
  primary: 'frame',
  create(api) {
    return {
      update(t) {
        const cam = api.replay('camera'), pose = api.replay('pose');
        // 録画の時計は「カメラの画面が開いた時」から進む（本物もカメラは画面を開いて点く）
        const t0 = api.runtime.cameraT0 ?? 0;
        const tt = Math.max(0, t - t0);
        const c = sampleStream(cam, tt), p = sampleStream(pose, tt);
        api.set('frame', { t, brightness: c?.brightness ?? 0.55, scene: c?.scene ?? 'room', person: p?.people?.[0]?.kp ?? null, people: p?.people ?? [] });
        // 静止画（撮った絵）: 模擬では今の映像の枠。AI に聞く部品の input: {image: "${cam.still}"} に入る
        api.set('still', { kind: 'image', t, scene: c?.scene ?? 'room' });
        api.set('fps', Number(api.get('fps')) || 30);
        api.set('facing', api.get('facing') || 'back');
      },
    };
  },
});
