// 入力: 音声認識（模擬）。台本の say や解説パネルの入力（runtime.hear）を聞き、
// 出口は catalog のとおり text・partial・final。聞き終えると <id>.heard と <id>.final を出す。start/stop/toggle で listening を切り替える。
// commands なら words の語に当たった時に <id>.<語> の出来事を出す（例 voice.start）。dictation なら text を出す。
import { registerBlock } from '../core/registry.js';

registerBlock('input.speech', {
  primary: 'text',
  create(api) {
    api.on('sim.speech', ({ text }) => {
      if (!api.enabled()) return;
      const said = String(text || '').trim();
      api.set('partial', said); api.set('text', said); api.set('final', said);
      api.signal('heard', { text: said });
      api.signal('final', { text: said });
      if ((api.get('mode') || 'dictation') !== 'commands') return;
      const words = api.get('words') || {};
      for (const [cmd, list] of Object.entries(words)) {
        const arr = Array.isArray(list) ? list : [list];
        if (arr.some((w) => said.includes(String(w)))) { api.emit(cmd, { text: said, word: cmd }); break; }
      }
    });
    api.set('listening', false);
    return { actions: { start: () => api.set('listening', true), stop: () => api.set('listening', false), toggle: () => api.set('listening', !api.get('listening')) } };
  },
});
