// 家の買い物（brood-bundle/1 の見本）
//   リスト … room（共有で開いた家族と同じ値）。足す・済みにする・消すは誰でもできる
//   買い終わった … 持ち主だけ。済みの物を PC の Postgres に残し、Slack の #home に知らせ、リストから外す
//   記録・よく買う … 持ち主だけ。Postgres から引く
(async () => {
  const $ = (s) => document.querySelector(s);
  const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); } e.append(...kids.filter((x) => x != null)); return e; };
  const toastEl = el('div', { class: 'toast', role: 'status' });
  document.body.append(toastEl);
  let toastT;
  const toast = (t) => { toastEl.textContent = t; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 2200); };

  const info = await brood.ready();
  const guest = !!info.guest;
  const setTheme = (t) => { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; };
  setTheme(info.theme);
  brood.on('theme', setTheme);
  if (guest) { $('#who').hidden = false; $('#who').textContent = '共有で参加中'; $('#tab-history').hidden = true; }

  // ---------- リスト（room） ----------
  let items = [];
  let qty = 1;
  const me = guest ? 'お客' : '持ち主';
  const HEX = 'M12.5 1.6a3 3 0 0 1 3 0l9 5.2a3 3 0 0 1 1.5 2.6v10.4a3 3 0 0 1-1.5 2.6l-9 5.2a3 3 0 0 1-3 0l-9-5.2a3 3 0 0 1-1.5-2.6V9.4a3 3 0 0 1 1.5-2.6z';

  async function update(fn) {
    const cur = (await brood.room.get()).items || [];
    const next = fn(cur);
    await brood.room.set('items', next);
    render(next);
  }

  function render(list) {
    items = list || [];
    const ul = $('#items');
    const prev = new Set([...ul.children].map((li) => li.dataset.id));
    ul.replaceChildren(...items.map((it) => {
      const li = el('li', { class: `item${it.done ? ' done' : ''}`, 'data-id': it.id },
        el('button', { class: 'check', 'aria-label': it.done ? `${it.name}、済み。戻す` : `${it.name}を済みにする`, onclick: () => update((c) => c.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x))) }),
        el('div', { class: 'name' }, it.name, it.by && it.by !== me ? el('div', { class: 'by' }, `${it.by}が足した`) : null),
        it.qty > 1 ? el('span', { class: 'n' }, `×${it.qty}`) : null,
        el('button', { class: 'del', 'aria-label': `${it.name}を消す`, onclick: () => update((c) => c.filter((x) => x.id !== it.id)) }, '×'));
      li.querySelector('.check').innerHTML = `<svg viewBox="0 0 28 30" aria-hidden="true"><path class="hex" d="${HEX}"/><path class="tick" d="M9 15.5l3.4 3.4L19.5 11"/></svg>`;
      if (prev.has(it.id)) li.style.animation = 'none';
      return li;
    }));
    const open = items.filter((x) => !x.done).length, done = items.length - open;
    $('#empty').hidden = items.length > 0;
    $('#sub').textContent = items.length ? `残り ${open} 個${done ? `・済み ${done} 個` : ''}` : '家族と同じリストを見ています';
    $('#bar').hidden = guest || !done;
    $('#done').disabled = !done;
  }

  $('.qty').addEventListener('click', (e) => {
    const d = Number(e.target.dataset.d || 0);
    if (!d) return;
    qty = Math.min(99, Math.max(1, qty + d));
    $('#qty').textContent = qty;
  });
  $('#add').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#name').value.trim();
    if (!name) return;
    $('#name').value = '';
    const n = qty; qty = 1; $('#qty').textContent = '1';
    await update((c) => {
      const same = c.find((x) => x.name === name && !x.done);
      if (same) return c.map((x) => (x === same ? { ...x, qty: x.qty + n } : x));
      return [...c, { id: Math.random().toString(36).slice(2, 10), name, qty: n, by: me, done: false, at: Date.now() }];
    });
    brood.ui.haptic('light');
  });

  brood.room.watch((s) => render(s?.items || []));

  // ---------- 持ち主だけ: 記録（Postgres）・Slack ----------
  if (guest) return;
  const pg = (op, args) => brood.service.call('postgres', op, args);
  let dbReady = null;
  const ensure = () => (dbReady ||= pg('exec', { sql: 'create table if not exists purchase (id serial primary key, name text not null, qty int not null default 1, bought_at timestamptz not null default now())' }));

  async function loadOften() {
    try {
      await ensure();
      const r = await pg('query', { sql: 'select name, count(*)::int as c from purchase group by name order by c desc, max(bought_at) desc limit 8' });
      $('#often').hidden = !r.rows.length;
      $('#chips').replaceChildren(...r.rows.map((x) => el('button', { onclick: () => { $('#name').value = x.name; $('#add').requestSubmit(); } }, x.name)));
    } catch { $('#often').hidden = true; }
  }

  async function loadHistory() {
    const box = $('#days');
    try {
      await ensure();
      const r = await pg('query', { sql: "select to_char(bought_at at time zone 'Asia/Tokyo', 'YYYY-MM-DD') as d, name, sum(qty)::int as q from purchase group by 1, 2 order by 1 desc, 2 limit 300" });
      if (!r.rows.length) { box.replaceChildren(el('li', { class: 'note' }, '買い終えた物がここに残ります')); return; }
      const byDay = new Map();
      for (const x of r.rows) { if (!byDay.has(x.d)) byDay.set(x.d, []); byDay.get(x.d).push(x); }
      const label = (d) => { const [y, m, dd] = d.split('-').map(Number); const w = '日月火水木金土'[new Date(y, m - 1, dd).getDay()]; return `${m}月${dd}日（${w}）`; };
      box.replaceChildren(...[...byDay].map(([d, xs]) => el('li', { class: 'day' }, el('h3', {}, label(d)), el('ul', {}, ...xs.map((x) => el('li', {}, x.name, el('span', {}, `×${x.q}`)))))));
    } catch (e) {
      box.replaceChildren(el('li', { class: 'note' }, `記録は PC の Postgres に残します。${e.code === 'NotGranted' ? '使うのを許すと見られます。' : e.message}`));
    }
  }

  $('#done').addEventListener('click', async () => {
    const bought = items.filter((x) => x.done);
    if (!bought.length) return;
    $('#done').disabled = true;
    try {
      await ensure();
      const values = bought.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ');
      await pg('exec', { sql: `insert into purchase (name, qty) values ${values}`, params: bought.flatMap((x) => [x.name, x.qty]) });
      await update((c) => c.filter((x) => !x.done));
      toast(`${bought.length} 個を記録しました`);
      loadOften();
      brood.service.call('slack', 'post', { channel: '#home', text: `買い物が済みました: ${bought.map((x) => (x.qty > 1 ? `${x.name}×${x.qty}` : x.name)).join('、')}` })
        .catch((e) => { if (e.code !== 'NotGranted') console.info('Slack に送れませんでした:', e.message); });
    } catch (e) {
      toast(e.code === 'NotGranted' ? '記録するには Postgres を許可してください' : `記録できません: ${e.message}`);
      $('#done').disabled = false;
    }
  });

  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    const tab = b.dataset.tab;
    $('#list').hidden = tab !== 'list';
    $('#history').hidden = tab !== 'history';
    $('#bar').hidden = tab !== 'list' || !items.some((x) => x.done);
    if (tab === 'history') loadHistory();
  }));
  loadOften();
})();
