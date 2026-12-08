# Existential Compendium — 3D Scenes

The compendium presents 20 philosophical scenarios as Three.js dioramas using 22 local GLB models. Each scenario has a setup and distinct Option A/B outcomes, with replay and restoration of answered states. The upgrade preserves navigation, telemetry, briefings, dossier, audio, mobile layouts, and reduced-motion behavior.

## Run locally

From the repository root:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000/games/puzzles/existential_philosophical_game_compendium.html`. The root `existential_philosophical_game_compendium.html` mirror also works. Both HTML files are byte-identical; their import map resolves the shared modules relative to either location. Python's basic server requires the `.html` extension; the test server and production hosting support the extensionless route.

## Code and assets

| File | Responsibility |
| --- | --- |
| `games/puzzles/existential_philosophical_game_compendium.html` | Application, scenario text, local CSS, and UI |
| `existential_philosophical_game_compendium.html` | Root mirror |
| `games/puzzles/compendium-audio.js` | Procedural sound effects for all 20 scenarios and outcome branches |
| `games/puzzles/compendium-3d.js` | Stage engine, lifecycle, animation director, and scene helpers |
| `games/puzzles/compendium-glb-loader.js` | Compact glTF 2.0 binary loader and isolated model clones |
| `games/puzzles/compendium-scenes-p1.js` | Ten moral-dilemma scenes (`p1_1`–`p1_10`) |
| `games/puzzles/compendium-scenes-p2.js` | Ten social/existential scenes (`p2_1`–`p2_10`) |
| `games/puzzles/assets/compendium-glb/` | 22 generated local GLB models |
| `scripts/build-compendium-glbs.mjs` | Deterministic model generator and validation |
| `tests/compendium-browser.cjs` | Browser regression and screenshot runner |
| `tests/compendium-audio.cjs` | Actual audio rendering, mute, cancellation, and source cleanup checks |
| `tests/compendium-tier5.cjs` | Loader, engine, and adversarial app checks |

Three.js is reused from `games/zen/cloud-hop/vendor/three.module.js`. The page loads no external scripts, fonts, or models. Vercel excludes the development scripts, tests, and docs; the HTML, scene modules, vendored Three.js, and GLB assets are served as static files.

## Rendering and lifecycle

One persistent WebGL renderer/canvas serves all scenarios. The stage uses a `360/205` aspect ratio and resizes with its wrapper. Model templates are cached; mutable instance materials are cloned, and procedural geometry, materials, and textures are disposed when scenes are replaced. Lighting and idle motion provide depth without changing outcome playback.

Scene builders receive `{ THREE, getModel, helpers, root }` and return a synchronous controller:

```js
{
  cameraPos: [x, y, z],
  cameraTarget: [x, y, z],
  lighting: { mood: 'warm' }, // optional
  idle(elapsedSeconds) {},    // optional
  prepare(choiceKey) {
    return { outcome: '...', draw(t) {} };
  },
  dispose() {}                // optional
}
```

`draw(t)` must be deterministic for progress in `[0, 1]`, including backwards scrubbing. Scene-specific opacity changes must preserve baseline material flags and avoid shared mutable materials between independently animated props.

The director supports `init(builders, baseAssetUrl)`, `mount(scenario)`, `prepare(scenario, choice)`, `play(handle, onComplete, onAbort)`, `cancel()`, and `getDiagnostics()`. Playback normally lasts 2300ms; reduced motion completes immediately. Mount tokens reject stale asynchronous scene work, and context loss aborts active playback so the UI can recover.

The application exposes `window.app`, `window.soundEngine`, `window.sceneDirector`, and the read-only `window.__compendium3d()` diagnostics used by tests. The existing 63 DOM IDs, telemetry bounds `[5, 98]`, UI navigation, and dossier behavior are preserved.

## Build and verify

Regenerate and validate the models:

```bash
node scripts/build-compendium-glbs.mjs
```

Run browser and adversarial checks sequentially to avoid competing software-rendering workloads:

```bash
node tests/compendium-browser.cjs --tier=all --timeout-ms=20000
node tests/compendium-tier5.cjs --timeout-ms=20000
node tests/compendium-audio.cjs
```

See [TEST_INFRA.md](TEST_INFRA.md) for prerequisites, CLI options, and screenshot capture, and [TEST_READY.md](TEST_READY.md) for the verified results.

## Completion

The asset pipeline, loader, stage engine, both scene decks, HTML integration, and final verification are complete. The base 3D upgrade passed 74 browser regression checks and 32 Tier 5 checks. Subsequent audio-enhancement verification is recorded separately in `TEST_READY.md`. Independent visual review approved the 43-image representative capture after the breakroom scene's detached forearm was replaced with a geometric player-action pointer. Independent review, fresh coverage challenges, forensic audit, and final acceptance audit passed. The generator reproduced all 22 production GLBs byte-for-byte.


## Audio

A shared Web Audio master gain controls interface tones and local procedural scene effects. Each choice starts its scenario soundtrack when 3D playback starts, with cues such as tram wheels, water, monitor beeps, notifications, typing, and checkout sounds. Tracks end within the 2300ms playback window. Navigation, mute, tab hiding, and page exit cancel scheduled sources and disconnect their nodes. Reduced-motion playback omits scene tracks; interface feedback remains available. No downloaded audio files or external sound service is required.
