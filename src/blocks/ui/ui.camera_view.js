// 画面部品: カメラ映像（§4.4）。映像は入力部品（input.camera）の今の絵を模擬の部屋に描き、
// overlays で骨格（処理後）・角度の弧・欠けた関節を重ねる。準備中は立つ場所の枠を出す（型が付ける）。
import { registerBlock } from '../../core/registry.js';
import { cameraView } from '../../ui/camera-view.js';

registerBlock('ui.camera_view', {
  render(item, c) {
    const rt = c.rt;
    const src = item.source || 'cam';
    const ov = item.overlays || [];
    const skel = ov.find((o) => o.kind === 'skeleton');
    const arc = ov.find((o) => o.kind === 'angle_arc');
    const sp = [...rt.nodes.values()].find((n) => n.cfg.type === 'recipe.set_progress');
    const frameNode = [...rt.nodes.values()].find((n) => n.cfg.type === 'proc.in_frame_check');
    const el = cameraView({
      mirror: !!item.mirror,
      a11y: 'カメラの映像と体の骨格',
      getFrame: () => rt.nodes.get(src)?.out.frame || {},
      getSkeleton: () => {
        if (!skel) return null;
        const v = rt.ref(skel.from);
        return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
      },
      getStatus: () => {
        const s = skel?.status_from ? rt.ref(skel.status_from) : null;
        // 処理の関節名（knee など）を重ね描きの関節名へ
        return s && typeof s === 'object' ? s : {};
      },
      guide: () => {
        if (!item._guide || !sp) return null;
        const st = sp.out.state;
        if (st !== 'ready') return null;
        return frameNode?.out.in_frame ? 'good' : 'wait';
      },
      angle: () => {
        if (!arc || (arc.when && !c.test(arc.when))) return null;
        const v = rt.ref(arc.from);
        return typeof v === 'number' ? { value: v } : null;
      },
    });
    let lastT = -1;
    c.live((now) => { if (rt.t !== lastT) { lastT = rt.t; el.draw(rt.t / 1000); } });
    return el;
  },
});
