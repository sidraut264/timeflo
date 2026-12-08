#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const { startStaticServer, launchEphemeralChrome, connectCdp } = require('./compendium-browser.cjs');
const path = require('node:path');

async function main() {
    let server, chrome, cdp;
    try {
        server = await startStaticServer(path.resolve(__dirname, '..'));
        chrome = await launchEphemeralChrome();
        cdp = await connectCdp(chrome.port, server.baseUrl, 20000);
        await cdp.navigate('/games/puzzles/existential_philosophical_game_compendium.html');
        const renders = await cdp.js(`(async () => {
            const { createScenarioAudio } = await import('/games/puzzles/compendium-audio.js');
            const results = [];
            for (const deck of [1, 2]) for (let index = 1; index <= 10; index++) for (const choice of ['A', 'B']) {
                const ctx = new OfflineAudioContext(1, 2600 * 24, 24000);
                const output = ctx.createGain();
                output.gain.value = 0.65;
                output.connect(ctx.destination);
                const engine = { ctx, output, muted: false, init() {} };
                const audio = createScenarioAudio(engine);
                const id = 'p' + deck + '_' + index;
                audio.play(id, choice);
                const scheduled = audio.activeVoices;
                const buffer = await ctx.startRendering();
                const samples = buffer.getChannelData(0);
                let energy = 0, peak = 0, tail = 0;
                for (let i = 0; i < samples.length; i++) {
                    energy += samples[i] ** 2;
                    peak = Math.max(peak, Math.abs(samples[i]));
                    if (i > samples.length - 2400) tail += samples[i] ** 2;
                }
                await new Promise(resolve => setTimeout(resolve, 0));
                results.push({ id, choice, scheduled, rms: Math.sqrt(energy / samples.length), peak, tail, remaining: audio.activeVoices });
            }
            return results;
        })()`);
        assert.equal(renders.length, 40);
        for (const result of renders) {
            assert(result.scheduled > 0, JSON.stringify(result));
            assert(result.rms > 0.001, `Silent scene: ${JSON.stringify(result)}`);
            assert(result.peak < 0.95, `Clipping scene: ${JSON.stringify(result)}`);
            assert.equal(result.tail, 0, `Sound outlasted playback: ${result.id}`);
            assert.equal(result.remaining, 0, `Leaked sources: ${result.id}`);
        }
        console.log('PASS audio: 40 rendered scenario/choice tracks are audible, bounded, finite and released');

        const cancellation = await cdp.js(`(async () => {
            const { createScenarioAudio } = await import('/games/puzzles/compendium-audio.js');
            const ctx = new OfflineAudioContext(1, 24000, 24000);
            const output = ctx.createGain(); output.connect(ctx.destination);
            const engine = { ctx, output, muted: false, init() {} };
            const audio = createScenarioAudio(engine);
            audio.play('p1_1', 'A');
            audio.stop(); audio.stop();
            const remaining = audio.activeVoices;
            const buffer = await ctx.startRendering();
            const silent = buffer.getChannelData(0).every(value => value === 0);
            engine.muted = true;
            audio.play('p1_1', 'A');
            const muted = audio.activeVoices;
            engine.muted = false;
            engine.init = () => { throw new Error('unavailable audio'); };
            audio.play('p1_1', 'A');
            return { remaining, silent, muted, failed: audio.activeVoices };
        })()`);
        assert.deepEqual(cancellation, { remaining: 0, silent: true, muted: 0, failed: 0 });
        console.log('PASS audio: cancellation removes scheduled sound; mute and unavailable audio stay silent');

        await cdp.call('Runtime.evaluate', {
            expression: `window.app.startDeck('part1', 0)`, userGesture: true,
        });
        await cdp.until(`window.soundEngine.ctx?.state === 'running'`, 20000);
        await cdp.until(`window.__compendium3d()?.activeScenario === 'p1_1'`, 20000);
        await cdp.js(`document.querySelector('#choices-grid button').click()`);
        await cdp.until(`window.app.animating && window.soundEngine.activeSceneVoices > 0`, 20000);
        const muted = await cdp.js(`(() => {
            soundEngine.toggleMute();
            return { voices: soundEngine.activeSceneVoices, gain: soundEngine.output.gain.value, label: document.getElementById('audio-label').innerText };
        })()`);
        assert.deepEqual(muted, { voices: 0, gain: 0, label: 'Sound off' });
        await cdp.js(`window.app.showHub(); window.soundEngine.toggleMute(); window.app.startDeck('part2', 4)`);
        assert(Math.abs(await cdp.js(`soundEngine.output.gain.value`) - 0.65) < 0.00001);
        await cdp.until(`window.__compendium3d()?.activeScenario === 'p2_5'`, 20000);
        await cdp.js(`document.querySelectorAll('#choices-grid button')[1].click()`);
        await cdp.until(`window.soundEngine.activeSceneVoices > 0`, 20000);
        const cancelled = await cdp.js(`(() => { app.openDossier(); return soundEngine.activeSceneVoices; })()`);
        assert.equal(cancelled, 0);
        await cdp.js(`soundEngine.playScenario('p1_1', 'A'); window.dispatchEvent(new Event('pagehide'))`);
        assert.equal(await cdp.js(`soundEngine.activeSceneVoices`), 0);
        const hidden = await cdp.js(`(() => {
            soundEngine.playScenario('p1_1', 'A');
            const descriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
            try {
                Object.defineProperty(document, 'hidden', { configurable: true, value: true });
                document.dispatchEvent(new Event('visibilitychange'));
                return soundEngine.activeSceneVoices;
            } finally {
                if (descriptor) Object.defineProperty(document, 'hidden', descriptor);
                else delete document.hidden;
            }
        })()`);
        assert.equal(hidden, 0);
        try {
            await cdp.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
            await cdp.js(`soundEngine.playScenario('p1_1', 'A')`);
            assert.equal(await cdp.js(`soundEngine.activeSceneVoices`), 0);
        } finally {
            await cdp.call('Emulation.setEmulatedMedia', { features: [] });
        }
        await cdp.assertGlobalErrorGate('audio integration');
        console.log('PASS audio: real choices start tracks; mute/navigation/hidden tabs stop them; reduced motion has no trailing track');
    } finally {
        if (cdp) cdp.close();
        if (chrome) await chrome.cleanup();
        if (server) server.server.close();
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
