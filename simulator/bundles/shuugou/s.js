// 集合写真（brood-bundle/1・その場で使う物）
// 速さの作り: 判定は全部端末の中（顔の位置・目・笑顔）。言うことは先に声にしておく（prepare）ので、合図から掛け声まで待ちが無い。
// AI に聞くのは何も無い。相棒から { people, cue, shots } を受け取ることがある。
(async () => {
  const $ = (s) => document.querySelector(s);
  const info = await brood.ready();
  const P = { cue: 'はい、チーズ！', shots: 6, people: 0, ...(info.params || {}) };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const status = (t) => { $('#status').textContent = t; };
  const ORD = ['一', '二', '三', '四', '五', '六', '七', '八'];
  const who = (i) => `左から${ORD[i] || i + 1}番目の方`;

  // 言うことを先に声にしておく（クラウドの声でも 2 回目からは待ち 0）
  const LINES = {
    ready: '全員入りました。準備ができたら「いいよ」と言ってください。',
    go: '撮ります。', n3: '3', n2: '2', n1: '1', cue: P.cue,
    ok: 'いい写真が撮れました！',
    ...Object.fromEntries(ORD.slice(0, 6).flatMap((_, i) => [[`eye${i}`, `${who(i)}、目を閉じていました。もう一枚撮ります。`], [`smile${i}`, `${who(i)}、もう少し笑ってください。もう一枚撮ります。`], [`look${i}`, `${who(i)}、カメラを見てください。もう一枚撮ります。`]])),
  };
  const prep = brood.voice.prepare(Object.values(LINES)).catch(() => null);

  try { await brood.cam.open({ facing: 'back' }); } catch (e) { status(e.code === 'PermissionDenied' ? 'カメラを許可すると使えます' : e.message); return; }
  status('全員が入るのを待っています');

  // 何人入ったかを見る（端末の中の顔の判定なので軽い）
  let seen = 0, stable = 0;
  while (true) {
    const [shot] = await brood.cam.capture({ count: 1 });
    const n = shot.faces.length;
    stable = n === seen && n > 0 ? stable + 1 : 0; seen = n;
    status(n ? `${n} 人が入っています` : '全員が入るのを待っています');
    // 言われた人数がそろったら。そろわなくても、同じ人数のまま 4 回続けば（約 3 秒）始める
    if ((P.people && n >= P.people) || (!P.people && stable >= 2) || stable >= 4) break;
    await wait(700);
  }
  await prep;
  $('#hint').textContent = '「いいよ」と言うか、ボタンで撮ります';
  if (P.people && seen < P.people) { status(`${seen} 人しか見えません`); await brood.voice.say(`${P.people}人のはずですが、${seen}人しか見えません。このままでよければ「いいよ」と言ってください。`); }
  else await brood.voice.say(LINES.ready);

  let tries = 0, running = false;
  const listen = () => brood.voice.listen({ phrases: ['いいよ', '撮って', 'オッケー', 'OK', 'お願い'], seconds: 60 }).then((r) => { if (r.matched && !running) shoot(); }).catch(() => {});
  $('#shoot').addEventListener('click', () => { if (!running) shoot(); });
  listen();

  function score(faces) {
    let worst = null;
    faces.forEach((f, i) => {
      const eye = Math.min(f.leftEyeOpen, f.rightEyeOpen);
      const issue = eye < 0.5 ? 'eye' : !f.lookingAtCamera ? 'look' : f.smile < 0.55 ? 'smile' : null;
      const bad = issue ? { eye: 3, look: 2, smile: 1 }[issue] : 0;
      if (issue && (!worst || bad > worst.bad)) worst = { i, issue, bad };
    });
    const smile = faces.reduce((s, f) => s + f.smile, 0) / Math.max(1, faces.length);
    const okCount = faces.filter((f) => Math.min(f.leftEyeOpen, f.rightEyeOpen) >= 0.5 && f.lookingAtCamera && f.smile >= 0.55).length;
    return { value: okCount * 10 + smile + (faces.length >= seen ? 5 : 0), worst, okCount, smile };
  }

  async function count(t) { const c = $('#count'); c.textContent = t; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }

  async function shoot() {
    running = true; brood.voice.stop().catch(() => {});
    $('#shoot').classList.add('busy');
    status('撮ります');
    await brood.voice.say(LINES.go);
    for (const k of ['n3', 'n2', 'n1']) { count(LINES[k]); brood.ui.haptic('light'); await Promise.all([brood.voice.say(LINES[k]), wait(800)]); }
    $('#count').textContent = '';
    brood.voice.say(LINES.cue, { wait: false });
    await wait(450);
    $('#flash').classList.remove('on'); void $('#flash').offsetWidth; $('#flash').classList.add('on');
    const shots = await brood.cam.capture({ count: P.shots, interval_ms: 220 });
    const ranked = shots.map((s) => ({ ...s, sc: score(s.faces) })).sort((a, b) => b.sc.value - a.sc.value);
    const best = ranked[0];
    tries++;
    if (best.sc.worst && tries < 3) {
      const w = best.sc.worst;
      status(`${who(w.i)}: ${{ eye: '目を閉じていた', look: '横を向いていた', smile: '笑顔が足りない' }[w.issue]}`);
      await brood.voice.say(LINES[`${w.issue}${w.i}`]);
      await wait(600);
      return shoot();
    }
    await brood.voice.say(best.sc.worst ? '一番いい一枚を選びました。' : LINES.ok, { wait: false });
    show(best, shots.length);
  }

  function show(best, n) {
    running = false; tries = 0;
    $('#ctl').hidden = true; $('#count').textContent = '';
    $('#result').hidden = false;
    $('#best').src = best.src;
    $('#marks').replaceChildren(...best.faces.map((f, i) => {
      const eye = Math.min(f.leftEyeOpen, f.rightEyeOpen) >= 0.5, sm = f.smile >= 0.55;
      const m = document.createElement('div'); m.className = `mark ${eye && sm && f.lookingAtCamera ? '' : 'bad'}`;
      Object.assign(m.style, { left: `${f.box.x * 100}%`, top: `${f.box.y * 100}%`, width: `${f.box.w * 100}%`, height: `${f.box.h * 100}%` });
      const b = document.createElement('b'); b.textContent = `${eye ? '目○' : '目×'} ${sm ? '笑顔○' : '笑顔△'}`; m.append(b);
      return m;
    }));
    $('#verdict').textContent = best.sc.worst
      ? `${n} 枚から選びました。${who(best.sc.worst.i)}が少し気になります`
      : `${n} 枚から選びました。${best.faces.length} 人とも目が開いて笑っています`;
    status('撮れました');
  }

  $('#share').addEventListener('click', () => brood.share.sheet({ title: '集合写真', file: { name: `集合写真-${new Date().toISOString().slice(0, 10)}.jpg`, type: 'image/jpeg', base64: $('#best').src.split(',')[1] } }).catch((e) => brood.ui.toast(e.message)));
  $('#again').addEventListener('click', () => { $('#result').hidden = true; $('#ctl').hidden = false; $('#shoot').classList.remove('busy'); status('もう一度撮ります'); listen(); });
  $('#done').addEventListener('click', () => brood.ui.close());
})();
