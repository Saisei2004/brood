// proc.image_pipeline（p05）: 非破壊の写真編集の芯。手順の列・取り消し/やり直し（50 段）・
// 1 つずつ外す・言葉の編集の計画（AI の模擬）・書き出しを持つ。描画は画面部品（ui.image_editor）が GL で行う。
// 出口: state（idle|editing）, photo, step_count, active_count, can_undo, can_redo, last_kind, last_region,
//       plan_state（none|ready|failed）, plan_reason, export_count, rev（変わるたびに増える）,
//       text_count（使っている文字の数）, curve（on|off）, exposure（明るさの今の値）, editing（直している手順の番号。無ければ -1）
// 動作（call:photo.<名前>）: open, instruct（ev.text）, accept, reject, undo, redo, auto, export, close
// 途中の手順を直す: beginEdit(i) の間は、下書き（setDraft）と commitDraft がその手順を置き換える（後の手順は保つ）。
// 録画の再生: 'edit' の流れの {t, op, ...} を順に行う（Node の試験と ?rec= の時だけ）。
import { registerBlock } from '../../../core/registry.js';
import { compose, planFromText, applyStrength, stepName, PHOTO_META, GENERIC_META, sliderValue, TEXT_DEFAULT } from './recipe.js';

const MAX_UNDO = 50;

registerBlock('proc.image_pipeline', {
  primary: 'state',
  create(api) {
    const rt = api.runtime;
    const tbl = (t) => (rt.db?.has(t) ? t : null);
    const S = {
      project: null, steps: [], past: [], future: [], draft: null,
      plan: null, strength: 1, compare: false, edit: null,
      ui: { tool: 'adjust', key: 'exposure', filter: null, region: null, panel: null },
      rev: 0, exported: 0,
    };
    const listeners = new Set();

    function publish() {
      S.rev++;
      const active = S.steps.filter((s) => s.on !== false);
      const last = active.at(-1);
      api.set('state', S.project ? 'editing' : 'idle');
      api.set('photo', S.project?.photo ?? null);
      api.set('step_count', S.steps.length);
      api.set('active_count', active.length);
      api.set('can_undo', S.past.length > 0);
      api.set('can_redo', S.future.length > 0);
      api.set('last_kind', last?.kind ?? null);
      api.set('last_region', [...active].reverse().find((s) => s.kind === 'local')?.region ?? null);
      api.set('plan_state', S.plan ? (S.plan.ok ? 'ready' : 'failed') : 'none');
      api.set('plan_reason', S.plan && !S.plan.ok ? S.plan.reason : null);
      api.set('export_count', S.exported);
      const st = compose(S.steps);
      api.set('text_count', st.texts.length);
      api.set('curve', st.curve ? 'on' : 'off');
      api.set('exposure', sliderValue(S.steps, 'exposure'));
      api.set('editing', editIndex());
      api.set('rev', S.rev);
      for (const f of listeners) f(S);
    }
    function save() {
      if (!S.project || !tbl('projects')) return;
      const values = { recipe: S.steps, active: S.steps.filter((s) => s.on !== false).length, edited_at: api.wall() };
      if (S.project.rowId) rt.db.update('projects', S.project.rowId, values);
    }
    /** 手順の列を変える（取り消しの段を 1 つ積む） */
    function commit(next, { keepFuture = false } = {}) {
      S.past.push(S.steps);
      if (S.past.length > MAX_UNDO) S.past.shift();
      if (!keepFuture) S.future = [];
      S.steps = next;
      S.draft = null;
      save(); publish();
    }
    /** 直している手順の番号（id で引く。取り消しで消えたら直すのをやめる） */
    function editIndex() {
      if (!S.edit) return -1;
      const i = S.steps.findIndex((s) => s.id === S.edit.id);
      if (i < 0) S.edit = null;
      return i;
    }
    /** 手順 i を patch で置き換える（種類・出どころ・作った時刻は保つ） */
    function merged(i, patch) {
      const t = S.steps[i];
      const { kind, id, source, by, group, at, index, ...rest } = patch; // eslint-disable-line no-unused-vars
      return { ...t, ...rest, on: true, edited_at: api.wall() };
    }
    const uid = () => `s${Math.round(api.now())}_${Math.random().toString(36).slice(2, 6)}`;
    const mkStep = (s) => ({ on: true, source: 'hand', ...s, id: uid(), at: api.wall() });

    const A = {
      get state() { return S; },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      meta() { return S.project ? (PHOTO_META[S.project.photo] || GENERIC_META) : null; },
      /** 描画の状態（下書き・計画の案を含む） */
      composed() {
        const extra = [];
        if (S.plan?.ok) for (const s of S.plan.steps) extra.push(applyStrength(s, S.strength));
        const ei = editIndex();
        if (S.draft && ei >= 0) { const steps = S.steps.slice(); steps[ei] = merged(ei, S.draft); return compose(steps, { draft: extra }); }
        if (S.draft) extra.push(S.draft);
        return compose(S.steps, { draft: extra });
      },
      sliderValue(key) {
        if (S.draft?.kind === 'adjust' && S.draft.key === key) return S.draft.value;
        const e = A.editing();
        if (e?.kind === 'adjust') return e.key === key ? e.value : 0;
        return sliderValue(S.steps, key);
      },
      /** 直している手順（無ければ null） */
      editing() { const i = editIndex(); return i >= 0 ? { ...S.steps[i], index: i } : null; },
      beginEdit(i) { const s = S.steps[i]; if (!s) return; S.edit = { id: s.id }; S.draft = null; S.plan = null; publish(); },
      endEdit() { if (!S.edit && !S.draft) return; S.edit = null; S.draft = null; publish(); },
      /** 手順 i の値を直す（後の手順は保つ。取り消しは 1 段） */
      editStep(i, patch) { if (!S.steps[i]) return; const next = S.steps.slice(); next[i] = merged(i, patch); commit(next); },
      /** 文字を足して、そのまま直す状態にする */
      addText(t) { A.add({ kind: 'text', ...TEXT_DEFAULT, ...t }); S.edit = { id: S.steps.at(-1).id }; publish(); },
      open(photo, { resume = true } = {}) {
        const row = tbl('projects') ? rt.db.all('SELECT * FROM "projects" WHERE photo = ? ORDER BY edited_at DESC LIMIT 1', [photo], 'projects')[0] : null;
        S.project = { photo, rowId: row?.id || null };
        S.steps = resume && Array.isArray(row?.recipe) ? row.recipe : [];
        S.past = []; S.future = []; S.draft = null; S.plan = null; S.compare = false; S.edit = null;
        S.ui.tool = 'adjust'; S.ui.panel = null; S.ui.region = null;
        if (!row && tbl('projects')) { const r = rt.db.insert('projects', { photo, title: '', recipe: [], active: 0, edited_at: api.wall() }); S.project.rowId = r.id; }
        api.signal('opened', { photo });
        publish();
      },
      close() { S.project = null; S.steps = []; S.past = []; S.future = []; S.plan = null; S.draft = null; S.edit = null; publish(); },
      discard() {
        // 開いてからの変更を捨てる（最初の段まで戻す）
        if (S.past.length) S.steps = S.past[0];
        save(); A.close();
      },
      /** 動かしている途中の値（手順にはまだ積まない） */
      setDraft(step) { S.draft = step ? { on: true, ...step } : null; publish(); },
      /** 下書きを手順にする。同じ値を続けて動かした時は 1 つにまとめる（取り消しは 1 段ずつ戻る） */
      commitDraft() {
        const d = S.draft; if (!d) return;
        const ei = editIndex();
        if (ei >= 0) { commit(Object.assign(S.steps.slice(), { [ei]: merged(ei, d) })); return; }
        const last = S.steps.at(-1);
        if (d.kind === 'adjust') {
          const before = sliderValue(S.steps, d.key);
          if (Math.round(before) === Math.round(d.value)) { S.draft = null; publish(); return; }
          if (last?.kind === 'adjust' && last.key === d.key && last.on !== false) { commit([...S.steps.slice(0, -1), { ...last, value: d.value }]); return; }
        }
        if (d.kind === 'filter' && last?.kind === 'filter' && last.on !== false) { commit([...S.steps.slice(0, -1), { ...last, name: d.name, amount: d.amount }]); return; }
        if (d.kind === 'geom' && last?.kind === 'geom' && last.on !== false) { commit([...S.steps.slice(0, -1), { ...last, ...d, id: last.id }]); return; }
        if (d.kind === 'curve' && last?.kind === 'curve' && last.on !== false) { commit([...S.steps.slice(0, -1), { ...last, points: d.points }]); return; }
        commit([...S.steps, mkStep(d)]);
      },
      replaceSteps(next) { commit(next); },
      add(step) { S.draft = null; commit([...S.steps, mkStep(step)]); api.signal('step', { kind: step.kind }); },
      auto() {
        const m = A.meta(); if (!m) return;
        if (S.steps.some((s) => s.kind === 'auto' && s.on !== false)) { A.remove(S.steps.findIndex((s) => s.kind === 'auto' && s.on !== false)); return; }
        A.add({ kind: 'auto', params: { ...m.auto } });
      },
      undo() { if (!S.past.length) return; S.future.push(S.steps); S.steps = S.past.pop(); S.draft = null; S.plan = null; save(); publish(); },
      redo() { if (!S.future.length) return; S.past.push(S.steps); S.steps = S.future.pop(); S.draft = null; save(); publish(); },
      toggle(i) { const s = S.steps[i]; if (!s) return; const next = S.steps.slice(); next[i] = { ...s, on: s.on === false }; commit(next); },
      remove(i) { if (!S.steps[i]) return null; const gone = S.steps[i]; commit(S.steps.filter((_, k) => k !== i)); return gone; },
      setCompare(on) { if (S.compare !== !!on) { S.compare = !!on; publish(); } },
      // ---- 言葉の編集 ----
      instruct(text) {
        if (!S.project) return null;
        S.plan = planFromText(text, S.project.photo);
        S.strength = 1;
        api.signal(S.plan.ok ? 'planned' : 'plan_failed', { text, reason: S.plan.reason });
        publish();
        return S.plan;
      },
      setStrength(k) { S.strength = k; publish(); },
      accept() {
        if (!S.plan?.ok) return;
        const k = S.strength;
        const group = uid();
        const steps = S.plan.steps.map((s) => mkStep({ ...applyStrength(s, k), source: 'ai', group, by: S.plan.text }));
        S.plan = null;
        commit([...S.steps, ...steps]);
        api.signal('accepted', { count: steps.length });
      },
      reject() { if (S.plan) { S.plan = null; publish(); } },
      // ---- 書き出し ----
      export(opts = {}) {
        if (!S.project) return;
        const values = { project: S.project.rowId, format: opts.format || 'jpeg', size: opts.size || 'full', keep_original: opts.keepOriginal !== false, strip_location: opts.stripLocation !== false, steps: S.steps.filter((s) => s.on !== false).length };
        if (tbl('exports')) rt.db.insert('exports', values);
        S.exported++;
        api.emit('exported', values);
        publish();
      },
      stepName,
    };

    // ---- 録画の再生（試験・?rec=） ----
    const isNode = typeof window === 'undefined';
    const wantReplay = isNode || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('rec'));
    const stream = wantReplay ? api.replay('edit') : null;
    let cursor = 0;
    function play(o) {
      switch (o.op) {
        case 'open': A.open(o.photo, { resume: false }); break;
        case 'say': rt.hear(o.text); break;
        case 'strength': A.setStrength(o.value); break;
        case 'accept': A.accept(); break;
        case 'reject': A.reject(); break;
        case 'undo': A.undo(); break;
        case 'redo': A.redo(); break;
        case 'auto': A.auto(); break;
        case 'adjust': A.setDraft({ kind: 'adjust', key: o.key, value: o.value }); A.commitDraft(); break;
        case 'filter': A.setDraft({ kind: 'filter', name: o.name, amount: o.amount ?? 1 }); A.commitDraft(); break;
        case 'subject': A.add({ kind: 'subject', bg: o.bg || 'blur' }); break;
        case 'erase': A.add({ kind: 'erase', targets: o.targets || A.meta()?.passersby || [] }); break;
        case 'straighten': A.add({ kind: 'geom', straighten: o.value ?? A.meta()?.tilt ?? 0, aspect: 'free', quarter: 0, flip: false }); break;
        case 'toggle': A.toggle(o.index); break;
        case 'edit_step': A.editStep(o.index, o.patch || {}); break;
        case 'curve': A.setDraft({ kind: 'curve', points: o.points }); A.commitDraft(); break;
        case 'text': A.addText({ text: o.text, ...(o.style ? { style: o.style } : {}), ...(o.font ? { font: o.font } : {}) }); A.endEdit(); break;
        case 'remove': A.remove(o.index); break;
        case 'export': A.export(o); break;
        case 'close': A.close(); break;
        default: api.warn(`録画の知らない操作 ${o.op}`);
      }
    }

    publish();
    return {
      api: A,
      update(t) {
        if (!stream?.samples) return;
        while (cursor < stream.samples.length && stream.samples[cursor].t <= t) play(stream.samples[cursor++]);
      },
      actions: {
        open: (scope) => A.open(scope?.photo || scope?.row?.photo || scope?.ev?.photo || 'beach_portrait'),
        instruct: (scope) => A.instruct(scope?.ev?.text ?? scope?.text ?? ''),
        accept: () => A.accept(),
        reject: () => A.reject(),
        undo: () => A.undo(),
        redo: () => A.redo(),
        auto: () => A.auto(),
        export: (scope) => A.export(scope || {}),
        close: () => A.close(),
      },
    };
  },
});
