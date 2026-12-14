<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" height="84" alt="Brood">
  </picture>
</p>

<h3 align="center">"Make that an app for me."</h3>

<p align="center">
  Say what you need, and an app made just for you shows up on your home screen.
</p>

<p align="center">
  <img src="docs/media/make.gif" width="300" alt="Asking the honeycomb home screen for a cat-feeding tracker; the AI asks two questions, a cell hatches, and the app opens ready to use">
</p>

<p align="center">
  <a href="https://github.com/Saisei2004/brood/actions/workflows/ci.yml"><img src="https://github.com/Saisei2004/brood/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
  <img src="https://img.shields.io/badge/tests-40%20replay%20%2B%2042%20pc-E59A1E" alt="tests">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2B2013" alt="MIT"></a>
  <a href="README.md"><img src="https://img.shields.io/badge/README-日本語-F6CF7E" alt="日本語"></a>
</p>

---

Brood is the base for a personal phone app that holds a second home screen. Small apps are not installed from a store; you describe them. (A *brood* is the young bees growing in the comb: when you ask, an empty cell gets hatched lines, its rim fills as building and checking progress, and the app hatches when done.) The UI and docs are in Japanese.

## Highlights

The interesting part is deciding what the AI should do and what plain rules should do.

- **Blocks first.** Most requests become one YAML file of wired blocks (under 1 KB gzipped), checked by schema and types before anything runs. Code is written only when blocks cannot express the idea.
- **The builder tests its own work.** Claude Code opens the app it wrote in a headless "phone", taps the buttons, looks at the screenshots and fixes until it passes. Its tools are confined to its work folder, and the check command lives where it cannot be rewritten.
- **A latency budget.** Routing by on-device rules (0 ms), Gemini Flash-Lite only when rules cannot decide (0.6–1.2 s), faces and eyes on device (tens of ms), first audio of the voice in 0.57 s by streaming TTS, 6 ms for prepared lines, live transcription about 1 s after each sentence.
- **Layered defenses, holes turned into tests.** Two adversarial reviews (before and after going public) found 20 issues, among them a Postgres role escape via `set_config` and quoted identifiers, and a path for the builder to run arbitrary code by rewriting its own check script. All fixed and covered by tests; what is *not* protected (e.g. WebRTC from the sandbox) is written down.
- **Recordings as tests.** Inputs (camera, GPS, microphone) are swappable, so 40 recorded sessions replay deterministically in CI. Code apps are tested with a fake microphone playing a meeting, through to real transcription.
- **Say what it cannot do.** The builder ends every job with a per-feature "built / not built (why)" list.

## Recording and transcription

```js
await brood.mic.start({ live: true, keywords: ['deadline', 'contract'] });
brood.on('transcript', ({ text }) => addLine(text));   // one sentence at a time, ~1 s
brood.on('keyword', ({ word }) => flag(word));         // plain matching, no AI
const rec = await brood.mic.stop();                    // { wav_base64, ms, text }
```

## Three ways to build

| | What the AI writes | When | How it is kept safe |
|---|---|---|---|
| **Definition** (`brood/1`) | One YAML file wiring blocks | Most requests: logging, totals, reminders, maps | Schema and types reject bad output before it runs. Expressions use a tiny parser, no `eval` |
| **Code app** (`brood-bundle/1`) | A folder of HTML and JS | Games, Bluetooth, NFC, burst camera, voice, Postgres… | Separate-origin `sandbox` iframe; CSP blocks `fetch` and friends. External services go through the `window.brood` bridge (see the threat model in docs/advanced.md) |
| **New block** (`brood-module/1`) | One JS block | Code that keeps getting rewritten gets promoted to a block | Static checks plus `selfTest` under `node --permission`. Not a cage: blocks are treated as trusted code added by you or your own builder |

The builder (Claude Code by default) chooses. Both paths go through the same "open it and try it" check: the app is opened inside the host with Playwright, run for 5 seconds, its main buttons pressed, and the screenshots read back by the builder before it ships.

Measured on 2026-12-14: "Connect to my Bluetooth heart-rate belt, show the current rate large, a one-minute graph with average and max, and save a record when I finish running" → the builder picked the code-app path on its own, passed the check on the first try, and deployed in 96 s for about $0.43.

## The companion and "right now" moments

Call it by name ("ブルード, I want a group photo of five people, and say 'いくよー' when you shoot") and it answers in one of four ways: do it now (no app), open an app you already have, suggest an existing app to remix, or build a new app. A "right now" moment is not added to the home screen; afterwards Brood asks once whether to keep it as an app.

<p align="center"><img src="docs/media/moment.jpg" alt="Group photo moment: the companion replies, the camera counts four people, shoots a burst on 'OK', and picks the frame where everyone has open eyes and a smile"></p>

Speed is placed deliberately: routing is decided by on-device rules first (zero wait) and falls back to Gemini Flash-Lite (0.6–1.2 s measured); face checks run on device; speech prefers good voices — recorded clips, then cached synthesis (zero wait), then streamed Gemini TTS (first audio in ~0.6 s measured), then local VOICEVOX, and the device voice only as a last resort.

## Device-to-device

Bluetooth LE, NFC (FeliCa transit-card history and NDEF tags), local-network discovery, nearby Brood devices and the share sheet (AirDrop) all go through the same bridge.

<p align="center"><img src="docs/media/devices.jpg" alt="Heart-rate belt over Bluetooth, nearby chat and an AirDrop'd note, the NFC scan sheet, a transit card balance and history, and the share sheet"></p>

What it cannot do: an iPhone cannot act as a transit card (card emulation on iOS is only open to approved providers), and there is no public way to post straight into a LINE album.

## External services and LAN sharing

Code apps can use services the PC connects for them; keys never leave the PC. Postgres (a schema and role per app, dangerous functions revoked, embedded PGlite by default), Google Calendar / Gmail / Sheets / Drive (declared scopes only; **mail stops at drafts**), Slack and Discord (declared channels/webhooks only), Notion and GitHub Issues (declared databases/repos only), Home Assistant (declared entities; never locks or alarms), weather and maps (no key), HTTP (declared hosts) and Cloud Run (project pinned by the PC). A grant is tied to what the manifest declared when you granted it; widen the manifest and you are asked again. "Share" opens the app for anyone on the same Wi-Fi or hotspot through an unguessable, expiring link, and everyone who opens it sees the same small shared state.

<p align="center"><img src="docs/media/bundles.jpg" alt="Sample code apps: a hexagon puzzle, a family shopping list, the same list opened by a guest on the same Wi-Fi, and purchase history stored in Postgres"></p>

## Ten requests, built as-is

Another AI wrote ten recording-related requests; each went to the builder (Claude Code) untouched. The results were wired to a fake microphone playing a meeting and tapped through.

| Request (short) | Kind | Build time | Cost | What actually happened |
|---|---|---|---|---|
| Flag deadlines, prices, contracts | code | 77 s | $0.39 | live text, "estimate" and "¥…" flagged |
| Who-does-what table from talk | blocks | 44 s | $0.23 | "Tanaka / send the estimate" lands in the table; date shows 1970 (bug left in). Asked for Google Sheets, got CSV export (no Sheets connector yet at the time) |
| Site report by voice and photo | blocks | 40 s | $0.23 | entries listed with time |
| Voice memo pinned on a map | blocks | 45 s | $0.19 | shows in history and on the map |
| Family message board | code | 76 s | $0.23 | transcribed and posted to the shared board |
| Live English subtitles | blocks | 29 s | $0.12 | translated line appears |
| Sleep sounds and snoring | code | 110 s | $0.37 | chart appears (0 min snoring on a short clip) |
| Calories from what you ate | blocks | 37 s | $0.14 | "curry rice, one plate, 700 kcal", week/year charts |
| Spoken daily report to Slack | code | 85 s | $0.29 | stops at a draft; a person sends it |
| Mood from pitch and pace | code | 90 s | $0.32 | 63 points, 115 Hz, 9.0 chars/s |

$2.51 for all ten. Every one passed the builder's self-check, yet half did not work when actually tapped, and almost always because of the platform, not the generated app: the speech block never emitted the documented "final" event, the "ask AI" block returned canned answers even in the live simulator, and the builder's docs left out an `await`. All three are fixed and all ten now get as far as shown. Passing your own check is not the same as working with real input.

## Run it

Node 24 and Python 3.

```sh
git clone https://github.com/Saisei2004/brood.git
cd brood
npm run setup
npm run dev            # http://127.0.0.1:5180/
npm test               # 40 replay tests + 38 pc-server tests
```

Building apps needs the Claude Code CLI or a Gemini API key (`GEMINI_API_KEY`), used only on the PC.

## Not done yet

There is no native app yet. The plan is SwiftUI and Compose hosts; [docs/advanced.md](docs/advanced.md) maps every bridge call to its native API (Core Bluetooth, Core NFC, Multipeer Connectivity, AVSpeechSynthesizer…). Today a browser simulator runs the same definitions and the same bridge, with camera, Bluetooth, NFC and nearby devices simulated; LAN discovery and LAN sharing are real. Continuous spoken conversation (Gemini Live) is not wired yet.

## Author

[@Saisei2004](https://github.com/Saisei2004). The author sets the concept and direction; much of the implementation is written together with Claude Code, which is why commits are authored by `claude`.

## License

[MIT](LICENSE)
