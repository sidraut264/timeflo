# Test Suite Ready — Existential Compendium 3D E2E

## Runner & Command
- **Test Runner**: `tests/compendium-browser.cjs`
- **Test Infrastructure Spec**: `TEST_INFRA.md`
- **Command**: `node tests/compendium-browser.cjs --tier=all`
- **Screenshot Capture Command**: `node tests/compendium-browser.cjs --screenshots=/tmp/compendium-shots`

## Runtime Stack
- Self-contained Node.js `v20.20.1` built-in `http` static server (`127.0.0.1:0`, `.glb` → `model/gltf-binary`, `/favicon.ico` → `204`, `cleanUrls` `.html` fallback)
- Ephemeral headless `google-chrome` (`--headless=new --no-sandbox --disable-dev-shm-usage --use-gl=angle --use-angle=swiftshader --enable-webgl --ignore-gpu-blocklist --remote-debugging-port=0`, `HOME=/tmp`)
- `chess2/node_modules/ws` CDP client (`Runtime`, `Page`, `Network`, `Log`, `DOM`, `Emulation`, `Input`)

## Coverage Summary (Opaque-Box, 26/26 Features Mapped)
- **Tier 1 (Feature Coverage)**:
  - Boot & offline parity across `/games/puzzles/existential_philosophical_game_compendium.html`, `/games/puzzles/existential_philosophical_game_compendium` (`cleanUrls`), and `/existential_philosophical_game_compendium.html`
  - All 63 contracted DOM IDs and `window.app` / `window.soundEngine` / `window.sceneDirector` / `window.__compendium3d` globals
  - `.glb` wire verification (`status === 200`, `0x46546c67`, glTF v2, byteLength match) & singleton `<canvas>` (`triangles > 0`, `calls > 0`, `loadedModels.length > 0`, `contextLostCount === 0`)
  - Pass A + Pass B across all 20 scenarios (`p1_1`–`p2_10`) verifying metadata, setup state, outcomes, polls, delta badges, debrief analyses, and Option A vs Option B canvas pixel differences
  - Core UI controls (Hub launch, Briefing toggle, Audio toggle, Scenario Picker modal, Dossier Radar SVG)
- **Tier 2 (Boundary & Corner Cases)**:
  - Empty & reset Dossier baseline (`0/20`, `50%` telemetry, `(50,50,50,50)` radar polygon)
  - `[5, 98]` telemetry upper (`98%`) and lower (`5%`) clamping
  - Rapid double-click animation lock, clean Replay without telemetry double-counting, revisit restoration without WebGL context leaks
  - Responsive zero-overflow & `360/205` stage aspect ratio at `1440×900`, `390×844`, and `360×740`
  - `prefers-reduced-motion: reduce` immediate (`<250ms`) completion and `animationName === 'none'`
- **Tier 3 (Cross-Feature Pairwise Combinations)**:
  - Deck I ↔ Deck II switching preserving indices & answered states
  - Briefing toggle persistence across navigation & deck switches
  - Scenario Picker jump + Replay + `LOGGED [A]` badge + Dossier log update
  - Setup vs Option A vs Option B canvas pixel buffer diffs across 14 representative scenarios (`>5000` bytes each)
  - Audio toggle persistence across choice locks & navigation
  - Touch swipe gestures (`dx=30` no-op, `dx=-180` next, `dx=+180` prev) on `390×844`
- **Tier 4 (Real-World Playthroughs)**:
  - Playthrough A (20-scenario Utilitarian path → `Cold-Blooded Act Utilitarian`)
  - Playthrough B (20-scenario Deontological/Absurdist path → distinct archetype & Radar SVG polygon)
  - Playthrough C (Mixed 20-scenario run + Revisit + Replay + Radar SVG structure + Copy Report transcript + `390×844` mobile overflow check)
- **Global Error Gate (All Tiers & Screenshots)**:
  - Zero `Runtime.exceptionThrown`, zero `Network.loadingFailed`, zero HTTP `>= 400`, zero external CDN requests, zero WebGL console errors, `contextLostCount === 0`

## 3D Upgrade Baseline — 2026-12-08

These acceptance results describe the completed 3D upgrade before the subsequent scene-audio enhancement. See the audio verification section below for that update.

| Check | Result |
| --- | --- |
| Browser regression (`--tier=all --timeout-ms=20000`) | **74/74 PASS**: tiers 1–4 passed 53, 10, 7, and 4 checks |
| Independent Tier 5 (`--timeout-ms=20000`) | **32/32 PASS**: 12 loader, 12 engine, and 8 live-app checks |
| Screenshot capture | **43 PNGs + manifest**, clean error gate |
| Independent visual review | **APPROVE** after the breakroom action-pointer correction |
| Fresh final-source coverage challenges | No significant remaining gaps identified |
| Final forensic and acceptance audits | **CLEAN / APPROVE** |
| GLB reproducibility | All 22 generated models match production byte-for-byte |
| HTML mirrors and syntax checks | PASS |

Tier 5 covers malformed GLB input, hierarchy/accessor bounds, clone isolation, deterministic scene scrubbing, GPU memory stability, asynchronous mounting, playback cancellation, WebGL context recovery, resize boundaries, disposal, material opacity, clipboard/audio failures, and live-app error recovery. Focused review also verified same-material opacity restoration and stale preload cancellation after opening Hub or Dossier.

Functional test waits remained 20000ms. The final screenshot run used a 60000ms readiness wait after concurrent Chrome runs encountered timeouts; the successful functional suites then ran sequentially at their original timeout. Browser processes and temporary profiles created by the final verification runs were cleaned up.

The visual verdict covers representative setup and final A/B views, mobile layouts, depth/lighting, recognizable props, outcome contrast, and stage framing. It does not claim measured user preference or exhaustive frame-by-frame review. Temporary captures and local orchestration records are excluded from the change; reproduce captures with the command above.

## Scene Audio Enhancement — 2026-12-08

Added local procedural sound effects for all 20 scenarios, a shared master gain for interface and scene sounds, and cancellation on mute, navigation, tab hiding, and page exit. Reduced-motion choices omit scene tracks. Audio starts with user interaction and requires no downloaded assets.

Verification on the audio update:

- `node tests/compendium-audio.cjs` — PASS: all 40 scenario/choice tracks rendered through actual OfflineAudioContext with non-silent output, bounded peaks, silent tails, and no remaining sources. Cancellation, unavailable audio, user-activated running context, mute/unmute, real choices, dossier navigation, hidden tabs, page exit, and reduced motion passed.
- `node tests/compendium-tier5.cjs --timeout-ms=20000` — **32/32 PASS**, including unavailable/throwing audio contexts and rejected resume promises.
- `node tests/compendium-browser.cjs --tier=all --timeout-ms=20000` — **74/74 PASS**, including both choices across all 20 scenes and all three complete playthroughs.
- HTML mirrors remain byte-identical; JavaScript syntax and whitespace checks pass.

These audio-update tests were executed by the implementing agent; the independent audit verdicts in the baseline section describe the earlier 3D upgrade.
