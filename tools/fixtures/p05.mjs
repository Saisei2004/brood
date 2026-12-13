// ペルソナ 05 写真編集の録画（dodai-rec/1）。流れ 'edit' に編集の操作を時刻つきで並べる。
//   op: open（写真を開く）・say（声）・strength・accept・reject・undo・redo・auto・adjust・filter・toggle・remove・export
//       edit_step（index・patch: 途中の手順の値を直す）・curve（points）・text（text・style・font）
// proc.image_pipeline が Node の試験（run-test.mjs）でこれを順に行う。
const rec = (name, duration_ms, samples, labels = []) => ({
  format: 'dodai-rec/1', app: 'photo_editor', name, started_at: '2026-12-13T07:40:00+09:00', duration_ms,
  streams: { edit: { kind: 'events', samples } }, labels,
});

export default function makeP05(out) {
  // 海辺の写真で「空を青く」→ 強めにして適用
  out('photo_editor', 'sky_blue', rec('sky_blue', 6000, [
    { t: 500, op: 'open', photo: 'beach_portrait' },
    { t: 1500, op: 'say', text: '空を青くして' },
    { t: 3000, op: 'strength', value: 1.5 },
    { t: 4000, op: 'accept' },
  ], [{ t: 4000, kind: 'expect_region', value: 'sky' }]));
  // 自動補正 → 明るさ → 取り消し → やり直し → 自動補正を外す（手順は 2・有効は 1）
  out('photo_editor', 'undo_toggle', rec('undo_toggle', 7000, [
    { t: 400, op: 'open', photo: 'street_dusk' },
    { t: 1200, op: 'auto' },
    { t: 2000, op: 'adjust', key: 'exposure', value: 24 },
    { t: 3000, op: 'undo' },
    { t: 3800, op: 'redo' },
    { t: 5000, op: 'toggle', index: 0 },
  ]));
  // 夜の写真で「空を青く」→ 空が無いので案は出ず、手順も増えない
  out('photo_editor', 'night_no_sky', rec('night_no_sky', 4000, [
    { t: 400, op: 'open', photo: 'street_night' },
    { t: 1500, op: 'say', text: '空を青く' },
  ], [{ t: 1500, kind: 'expect_reason', value: 'no_sky' }]));
  // 通行人を消して書き出す（元の写真は残す）
  out('photo_editor', 'export_keep', rec('export_keep', 5000, [
    { t: 400, op: 'open', photo: 'beach_portrait' },
    { t: 1200, op: 'erase' },
    { t: 2200, op: 'straighten' },
    { t: 3200, op: 'export', format: 'jpeg', size: 'full', keepOriginal: true },
  ]));
  // 明るさ → フィルム → 3 つ前に戻らず 1 つ目の明るさだけを直す（後のフィルムは残る）
  out('photo_editor', 'reedit_step', rec('reedit_step', 5000, [
    { t: 400, op: 'open', photo: 'beach_portrait' },
    { t: 1000, op: 'adjust', key: 'exposure', value: 20 },
    { t: 1800, op: 'filter', name: 'film', amount: 0.8 },
    { t: 2600, op: 'edit_step', index: 0, patch: { value: 40 } },
  ]));
  // 文字を入れて、トーンカーブで中間を明るくし、書き出す
  out('photo_editor', 'text_curve', rec('text_curve', 5000, [
    { t: 400, op: 'open', photo: 'beach_portrait' },
    { t: 1000, op: 'text', text: '2026 夏 由比ヶ浜', style: 'outline' },
    { t: 1800, op: 'curve', points: [[0, 0], [0.25, 0.2], [0.5, 0.58], [0.75, 0.8], [1, 1]] },
    { t: 3000, op: 'export', format: 'jpeg', size: 's', keepOriginal: true },
  ]));
}
