// 聞き取り: 録音しながら文字にし、決めた言葉に印を付ける
const $ = (id) => document.getElementById(id);
const counts = new Map();
let recording = false, t0 = 0;
const words = () => $('words').value.split(/[,、\s]+/).map((w) => w.trim()).filter(Boolean);
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function markUp(text) {
  let html = esc(text);
  for (const w of words()) html = html.split(esc(w)).join(`<mark>${esc(w)}</mark>`);
  return html;
}
const clock = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

brood.on('level', ({ rms }) => { $('bar').style.width = `${Math.min(100, rms * 400)}%`; });
brood.on('transcript', ({ text, error }) => {
  if (error) { $('state').textContent = `文字にできません: ${error}`; return; }
  if (!text) return;
  const li = document.createElement('li');
  li.innerHTML = `<small>${clock(Date.now() - t0)}</small>${markUp(text)}`;
  $('lines').append(li);
  li.scrollIntoView({ block: 'end', behavior: 'smooth' });
});
brood.on('keyword', ({ word }) => {
  counts.set(word, (counts.get(word) || 0) + 1);
  $('hits').hidden = false;
  $('hitlist').innerHTML = [...counts].map(([w, n]) => `<li>${esc(w)} ×${n}</li>`).join('');
  brood.ui.haptic('light');
});

$('go').addEventListener('click', async () => {
  const b = $('go');
  b.disabled = true;
  try {
    if (!recording) {
      counts.clear(); $('lines').innerHTML = ''; $('hits').hidden = true;
      await brood.mic.start({ live: true, keywords: words() });
      recording = true; t0 = Date.now();
      $('state').textContent = '録っています'; b.textContent = '止める'; b.classList.add('stop');
    } else {
      const rec = await brood.mic.stop();
      recording = false;
      b.textContent = '録り始める'; b.classList.remove('stop');
      $('state').textContent = `${clock(rec.ms)} 録りました`;
      await brood.db.exec('create table if not exists take (id integer primary key, at text, ms int, text text)');
      await brood.db.exec('insert into take (at, ms, text) values (?, ?, ?)', [new Date().toISOString(), rec.ms, rec.text]);
      brood.ui.toast('全文を残しました');
    }
  } catch (e) {
    $('state').textContent = e.message;
  } finally { b.disabled = false; }
});
