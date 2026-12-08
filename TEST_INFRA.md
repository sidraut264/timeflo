# Test Infrastructure — Existential Compendium 3D E2E Suite

## Prerequisites

Run from the repository root with Node.js 20 or later, `google-chrome` available on `PATH`, and the existing Chess application's WebSocket dependency installed:

```bash
npm ci --prefix chess2
```

The runners reuse `chess2/node_modules/ws`; no separate package or browser automation framework is required. The application itself needs only a static HTTP server and a browser with WebGL support.

## 1. Architecture & Runtime Stack

The Existential Compendium E2E suite (`tests/compendium-browser.cjs`) is a zero-external-build, self-contained Node.js browser test harness modeled on the repository's existing CDP suites (`tests/cloud-hop-browser.cjs`, `tests/tarot-mobile-browser.cjs`).

- **Node.js Runtime**: Node.js `v20.20.1` built-in modules (`node:http`, `node:fs`, `node:path`, `node:os`, `node:child_process`, `node:assert/strict`).
- **CDP WebSocket Client**: `chess2/node_modules/ws` connecting directly to Chrome's DevTools `page` target WebSocket URL (`Runtime`, `Network`, `Log`, `Page`, `DOM`, `Emulation`, `Input`).
- **Headless Browser**: Ephemeral `google-chrome` (`140.0.7339.80`) launched with software WebGL via ANGLE SwiftShader:
  ```text
  --headless=new --no-sandbox --disable-dev-shm-usage
  --use-gl=angle --use-angle=swiftshader --enable-webgl --ignore-gpu-blocklist
  --remote-debugging-port=0 --user-data-dir=<tmpDir> --window-size=1440,900
  ```
  with `HOME=/tmp` in the child environment so Chrome never attempts to write to a read-only `/home/*/.local` directory, with browser termination and temporary-profile cleanup on exit or signal.
- **Built-in Static HTTP Server**: Binds `127.0.0.1:0` rooted at the repository directory, returns `204` for `/favicon.ico`, supports Vercel-compatible `cleanUrls` fallback (e.g., `/games/puzzles/existential_philosophical_game_compendium` → `.html`), and serves assets with strict MIME types:

| Extension | Content-Type |
|---|---|
| `.html` | `text/html; charset=utf-8` |
| `.js`, `.mjs` | `application/javascript; charset=utf-8` |
| `.glb` | `model/gltf-binary` |
| `.css` | `text/css; charset=utf-8` |
| `.json` | `application/json; charset=utf-8` |
| `.svg` | `image/svg+xml` |
| `.png` | `image/png` |

---

## 2. Diagnostic & Opaque-Box Contracts

The test suite operates strictly as an **opaque-box** browser driver: it interacts only through public UI controls (buttons, dock items, step dots, modal rows, touch events), CDP viewport/media emulation, HTTP wire checks, `Page.captureScreenshot` pixel buffers, and contracted read-only globals. It never mutates `app.records` or private `sceneDirector` state.

- **Public Entry Points Tested**:
  - `/games/puzzles/existential_philosophical_game_compendium.html`
  - `/games/puzzles/existential_philosophical_game_compendium` (`cleanUrls` parity)
  - `/existential_philosophical_game_compendium.html` (root mirror parity)
- **Read-Only Diagnostic Hook (`window.__compendium3d()`)**:
  Returns `{ hasCanvas, width, height, triangles, calls, loadedModels, activeScenario, progress, contextLostCount }` (accepting `loadedModels ?? loadedGlbs` as noted in `PROJECT.md`).
- **Contracted DOM & Globals**:
  - Verifies all 63 contracted DOM IDs exist on boot.
  - Verifies `typeof window.app === 'object'`, `typeof window.soundEngine === 'object'`, `typeof window.sceneDirector === 'object'`, `typeof window.__compendium3d === 'function'`.
- **Global Failure Gates (Enforced Across Every Tier)**:
  1. Zero `Runtime.exceptionThrown` events.
  2. Zero `Network.loadingFailed` events (including zero external CDN calls).
  3. Zero HTTP responses with `status >= 400` (excluding `/favicon.ico`, which returns `204`).
  4. Zero `Runtime.consoleAPICalled` (`type === 'error'`) or `Log.entryAdded` (`level === 'error'`) referencing WebGL/GL/shader/THREE/fetch/GLB/parse errors.
  5. `window.__compendium3d().contextLostCount === 0` and singleton `<canvas>` identity preserved inside `#svg-canvas-container`.
  6. `document.documentElement.scrollWidth <= document.documentElement.clientWidth` at every tested viewport.

---

## 3. 4-Tier Test Methodology & Feature Mapping

| # | Feature Area | Tier 1 | Tier 2 | Tier 3 | Tier 4 |
|---|---|---|---|---|---|
| 1 | Local GLB Asset Catalog (22 `.glb` files, `0x46546c67`, v2) | ✓ | | | ✓ |
| 2 | Local GLB Loader (`compendium-glb-loader.js`) | ✓ | | | ✓ |
| 3 | Singleton WebGL Stage & `sceneDirector` | ✓ | ✓ | ✓ | ✓ |
| 4–13 | Deck I (`p1_1`–`p1_10`) 3D Scenes, Outcomes & Polls | ✓ | ✓ | ✓ | ✓ |
| 14–23 | Deck II (`p2_1`–`p2_10`) 3D Scenes, Outcomes & Polls | ✓ | ✓ | ✓ | ✓ |
| 24 | Offline CSS & Zero-Error HTML Parity (`games/puzzles/` + root) | ✓ | | | |
| 25 | Compendium UI Flows, Replay, Revisit, Touch, Responsive & Reduced Motion | ✓ | ✓ | ✓ | ✓ |
| 26 | Independent E2E Suite & Visual Watchability Capture (`--screenshots`) | ✓ | ✓ | ✓ | ✓ |

- **Tier 1 — Feature Coverage**: Verifies offline boot & parity across both HTML paths + cleanUrl, all 63 DOM IDs, `.glb` HTTP `200` + binary `0x46546c67` v2 checks, singleton `<canvas>`, and Pass A + Pass B across all 20 scenarios (`p1_1`–`p2_10`) verifying metadata, WebGL triangles/calls/models, initial setup state, Option A/B outcomes/polls/deltas/analyses, Option A vs Option B `Page.captureScreenshot` pixel differences, and core UI controls (Hub, Briefing, Audio, Picker Modal, Dossier).
- **Tier 2 — Boundary & Corner Cases**: Verifies `[5, 98]` telemetry upper/lower clamping (`98%` and `5%`), rapid double-click lock during animation, clean Replay without telemetry double-counting, revisit restoration without WebGL context leaks, empty and reset Dossier states, responsive zero-overflow & `360/205` stage aspect ratio at `1440×900`, `390×844`, and `360×740`, and `prefers-reduced-motion: reduce` immediate (`<250ms`) completion.
- **Tier 3 — Cross-Feature Pairwise Combinations**: Verifies Deck I ↔ Deck II switching preserving indices & answers, Briefing toggle persistence across navigation, Scenario Picker jump + Replay + Dossier update, Option A vs B canvas pixel diffs across representative scenes, Audio toggle + choice lock/navigation, and mobile touch swipe gestures (`dx=30` no-op, `dx=-180` next, `dx=+180` prev) on `390×844`.
- **Tier 4 — Real-World Playthroughs**: Executes three complete 20-scenario journeys end-to-end: Playthrough A (Utilitarian → `Cold-Blooded Act Utilitarian`), Playthrough B (Deontological/Absurdist → distinct archetype & Radar polygon), and Playthrough C (Mixed + Revisit + Replay + Radar SVG structure + Copy Report transcript + `390×844` mobile overflow check).

---

## 4. CLI Usage & Screenshot Capture Mode

```bash
# Run all 4 tiers (default)
node tests/compendium-browser.cjs --tier=all

# Run a single tier or comma-separated tiers
node tests/compendium-browser.cjs --tier=1
node tests/compendium-browser.cjs --tier=2,3

# Capture Visual Watchability screenshots (43 PNGs + manifest.json)
node tests/compendium-browser.cjs --screenshots=/tmp/compendium-shots

# Combined run: all tiers + screenshot capture with custom timeout
node tests/compendium-browser.cjs --tier=all --screenshots=/tmp/compendium-shots --timeout-ms=20000
```

- **Flags**:
  - `--tier=1|2|3|4|all` (comma-separated allowed; defaults to `all` when `--screenshots` is not specified)
  - `--screenshots=<dir>` (runs standalone or after selected tiers)
  - `--url=<baseUrl>` (attach to an external static server instead of spawning built-in HTTP server)
  - `--cdp-port=<port>` (attach to an already-running Chrome DevTools instance)
  - `--timeout-ms=<ms>` (per-wait timeout override; default `15000`)
- **Exit Codes**:
  - `0` — All selected tiers (and screenshots if requested) passed with zero global gate violations.
  - `1` — One or more assertions, exceptions, network failures (`>= 400`), or WebGL errors failed.
  - `2` — Invalid CLI flag/tier or missing runtime prerequisite (`google-chrome`, `chess2/node_modules/ws`).
- **Screenshot Output (`--screenshots=<dir>`)**:
  Produces `<dir>/manifest.json` and `43` PNG captures:
  - `desktop-hub.png`, `desktop-dossier.png` (`1440×900`)
  - `12` representative scenarios (`p1_1`, `p1_2`, `p1_3`, `p1_4`, `p1_7`, `p1_9`, `p1_10`, `p2_1`, `p2_4`, `p2_5`, `p2_9`, `p2_10`) × `{setup, optionA, optionB}` (`36` PNGs)
  - `5` mobile (`390×844`) captures: `mobile-hub.png`, `mobile-p1_1-setup.png`, `mobile-p1_1-optionA.png`, `mobile-p2_4-optionB.png`, `mobile-dossier.png`

---

## 5. Extending or Debugging Tests

- **Attaching to External Server / Chrome**:
  Start Chrome manually (`google-chrome --headless=new --use-gl=angle --use-angle=swiftshader --enable-webgl --remote-debugging-port=9222 --user-data-dir=/tmp/dbg`) and pass `--cdp-port=9222 --url=http://127.0.0.1:8080` to inspect DevTools interactively while tests execute.
- **SwiftShader Timing Guidance**:
  Software WebGL in headless Chrome runs at lower frame cadence than hardware GPUs. Allow `--timeout-ms=20000` on slower hosts for `2300ms` scene animations, and wait `150ms` after state completion before `Page.captureScreenshot` so SwiftShader flushes the final frame.
- **Invalidation Conditions**:
  Any change to `PROJECT.md § Feature Inventory`, `PROJECT.md § Interface Contracts` (including `window.__compendium3d()`), the 63 contracted DOM IDs, or scenario texts/polls/telemetry deltas in `games/puzzles/existential_philosophical_game_compendium.html` invalidates the corresponding test assertions and requires updating `tests/compendium-browser.cjs`.


## 6. Tier 5 Adversarial Checks

```bash
node tests/compendium-tier5.cjs --timeout-ms=20000
node tests/compendium-tier5.cjs --suite=node
node tests/compendium-tier5.cjs --suite=browser
```

The default `all` suite runs 12 Node loader checks, 12 real-browser engine/scene checks, and 8 live-app checks. It uses local models and actual rendered scenes; synthetic builders and deliberate failures exercise specific lifecycle/error paths. Expected-error cases reset diagnostic gates after their intentional failures; ordinary app paths retain clean-error assertions.

Run GPU-heavy suites and screenshot capture sequentially. For slow screenshot environments, `--screenshots=<dir> --timeout-ms=60000` allows extra readiness time without changing the functional test assertions. Any production change should be verified with both runners; preserve byte-identical HTML mirrors.


## 7. Audio Rendering and Integration

```bash
node tests/compendium-audio.cjs
```

This runner reuses the browser harness without running its CLI suite on import. It renders all 40 scenario/choice tracks through Chrome's actual OfflineAudioContext and checks non-silent RMS, clipping bounds, silent tails, and released sources. It also checks scheduled-source cancellation, mute/unavailable audio, and real UI choices, mute, navigation, and page-exit cleanup. It requires the same Chrome/WebSocket prerequisites as the other browser suites.
