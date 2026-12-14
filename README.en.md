<h1 align="center">Brood</h1>

<p align="center">
  Say "I want an app that…" or "help me do this right now", and a small app appears on a honeycomb home screen.<br>
  Most of the time the AI does not write code: it wires vetted blocks together. Only when blocks are not enough does it write code, which then runs in a cage.
</p>

<p align="center">
  <img src="docs/media/make.gif" width="300" alt="Asking the honeycomb home screen for a cat-feeding tracker; the AI asks two questions, a cell hatches, and the app opens ready to use">
</p>

<p align="center"><a href="README.md">日本語</a></p>

---

Brood is the base for a personal phone app that holds a second home screen. Small apps are not installed from a store; you describe them. (A *brood* is the young bees growing in the comb: when you ask, an empty cell gets hatched lines, its rim fills as building and checking progress, and the app hatches when done.) The UI and docs are in Japanese.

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

Code apps can use services the PC connects for them; keys never leave the PC. Postgres (one schema and role per app, `SET LOCAL ROLE` on every call, embedded PGlite when no server is configured), Slack (listed channels only; you can also ask Slack to build an app), HTTP (listed hosts, https only) and Cloud Run. "Share" opens the app for anyone on the same Wi-Fi or hotspot through an unguessable, expiring link, and everyone who opens it sees the same small shared state.

<p align="center"><img src="docs/media/bundles.jpg" alt="Sample code apps: a hexagon puzzle, a family shopping list, the same list opened by a guest on the same Wi-Fi, and purchase history stored in Postgres"></p>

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
