// 処理: 使うときに絵を作る（共有の実装）。動作 run で prompt の絵を作る。
//   実機は端末の画像生成（iOS Image Playground）。無理な時と模擬では PC（serve.mjs の POST /api/image → Gemini の画像模型）。
//   PC が使えない時（オフライン・試しの道具）は、模擬の写真で代わりにする（state は done、out.mock=true）。
//   出口: image（主。{kind:'image', src, prompt}）・state（idle|thinking|done|failed）・error
import { registerBlock } from '../core/registry.js';

const FALLBACK = ['park', 'river0', 'sky0', 'leaves0', 'cafe1', 'desk', 'book', 'snow'];

registerBlock('proc.image_generate', {
  primary: 'image',
  create(api) {
    let seq = 0;
    api.set('state', 'idle');
    const run = async (scope = {}) => {
      const prompt = String(scope.prompt ?? api.get('prompt') ?? '').trim();
      if (!prompt) { api.warn('絵の頼み（prompt）が空です'); return; }
      const my = ++seq;
      api.set('state', 'thinking'); api.set('error', null);
      const style = api.get('style') || 'illustration', aspect = api.get('aspect') || '1:1';
      let img = null;
      try {
        const r = await fetch('/api/image', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, style, aspect }) });
        if (r.ok) { const j = await r.json(); img = { kind: 'image', src: j.src, prompt }; }
      } catch { /* PC に届かない */ }
      if (my !== seq) return;
      if (!img) {
        let hsh = 0; for (const ch of prompt) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
        img = { kind: 'image', src: `/fixtures/img/p06/${FALLBACK[hsh % FALLBACK.length]}.jpg`, prompt, mock: true };
      }
      api.set('state', 'done');
      api.emit('image', img);
    };
    return { actions: { run, generate: run } };
  },
});
