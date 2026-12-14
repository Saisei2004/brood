// 10 本の小アプリが裏で出した通知の模擬（模擬の 1 日、2026-12-13（土））。
// 本物では各小アプリの output.notify・リマインダー・「作る」・PC の AI が土台の通知に積む。
// 文は §5.8・§13.3（本文 1 文・40 字以内・具体的な事実・感嘆符なし）。at が今より後の物は、時計がそこまで進んだ時に届く。
//   kind: app（小アプリの知らせ）| pc（PC の AI からの頼み）| make（作成・修正の完了と質問）| remind（リマインダー。remind.js が出す）
export const SEED = [
  { id: 's-journal-otd', app: 'journal', at: '08:00', text: '1年前の今日の記録が2件あります', link: 'dodai://journal/on_this_day' },
  { id: 's-run-saved', app: 'activity', at: '08:12', text: '朝のランの記録を保存しました', link: 'dodai://activity/run_list/run_detail?row=activities:latest:started_at' },
  { id: 's-pose-rest', app: 'pose_fitness', at: '12:05', text: '今週のスクワットはまだ記録がありません', link: 'dodai://pose_fitness/start' },
  { id: 's-photo-export', app: 'photo_editor', at: '14:02', text: '書き出した写真を写真ライブラリに保存しました', link: 'dodai://photo_editor/editor' },
  { id: 's-make-pose', app: 'pose_fitness', kind: 'make', at: '15:10', text: '頼まれた修正を入れました。休憩の秒読みを声で止められます', link: 'dodai://pose_fitness/start' },
  { id: 's-norari', app: 'location_game', at: '15:24', text: '早緑川の近くに、まだ捕まえていないノラリがいます', link: 'dodai://location_game/adventure' },
  { id: 's-meal-pc', app: 'meal_log', kind: 'pc', at: '16:40', text: 'サラダの写真が足りません。別の角度から3枚撮ってください', link: 'dodai://meal_log/model' },
  { id: 's-make-q', app: 'budget_wip', kind: 'make', at: '17:05', text: '作成中の「家計簿」から質問があります。通知は要りますか？', link: 'dodai://host/building/budget_wip' },
  { id: 's-lens-pc', app: 'visual_lens', kind: 'pc', at: '17:30', text: 'マグカップを別の角度からも見せてください', link: 'dodai://visual_lens/teach' },
  { id: 's-maps-arrive', app: 'maps', at: '18:52', text: '弥生町駅に着きました。所要時間は24分でした', link: 'dodai://maps/saved' },
  { id: 's-home-heat', app: 'home_control', at: '19:40', text: '寝室が18℃を下回ったので、暖房を入れました', link: 'dodai://home_control/log' },
  { id: 's-meal-dinner', app: 'meal_log', at: '20:00', text: '夕食がまだ記録されていません', link: 'dodai://meal_log/today' },
  { id: 's-sound-fire', app: 'sound_id', at: '20:31', text: '火災報知器のような音を自宅で聞き取りました', link: 'dodai://sound_id/ambient',
    record: { table: 'sound_events', values: { id: 'ev-fire-2031', label: 'smoke_alarm', name: '火災報知器のような音', status: 'confirmed', conf: 0.86, started_at: '2026-12-13T20:31:00+09:00', notified: true } } },
  // ここから下は台本で時計を進めた時に届く
  { id: 's-home-night', app: 'home_control', at: '22:30', text: '玄関の鍵が開いたままです', link: 'dodai://home_control/home' },
];

/** 'HH:MM' → その日の時刻（ms） */
export function atOn(dayMs, hhmm) {
  const [hh, mm] = String(hhmm).split(':').map(Number);
  const d = new Date(dayMs); d.setHours(hh, mm, 0, 0);
  return d.getTime();
}
