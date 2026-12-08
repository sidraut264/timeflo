// Local procedural sound design. Sources are short-lived and owned by one playback.
const profiles = {
  p1_1: 'rail', p1_2: 'rail', p1_3: 'water', p1_4: 'medical',
  p1_5: 'interview', p1_6: 'glass', p1_7: 'machine', p1_8: 'clock',
  p1_9: 'magic', p1_10: 'garden', p2_1: 'elevator', p2_2: 'rail',
  p2_3: 'phone', p2_4: 'message', p2_5: 'pastry', p2_6: 'message',
  p2_7: 'checkout', p2_8: 'typing', p2_9: 'alarm', p2_10: 'checkout',
};

export function createScenarioAudio(engine) {
  const voices = new Set();
  let noiseBuffer = null;
  let noiseContext = null;

  function stop() {
    for (const voice of [...voices]) {
      try { voice.source.stop(); } catch (_) {}
      voice.release();
    }
  }

  function voice({ at = 0, duration = 0.15, frequency = 440, end = frequency,
    level = 0.06, type = 'sine', noise = false, cutoff = 800 }) {
    const ctx = engine.ctx;
    const source = noise ? ctx.createBufferSource() : ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = noise ? ctx.createBiquadFilter() : null;
    const start = ctx.currentTime + at;
    const finish = start + duration;
    const nodes = [source, gain, ...(filter ? [filter] : [])];
    const entry = { source, release() {
      for (const node of nodes) { try { node.disconnect(); } catch (_) {} }
      voices.delete(entry);
    } };
    voices.add(entry);
    source.onended = entry.release;
    try {
      if (noise) {
        if (!noiseBuffer || noiseContext !== ctx) {
          noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
          const samples = noiseBuffer.getChannelData(0);
          for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
          noiseContext = ctx;
        }
        source.buffer = noiseBuffer;
        source.loop = true;
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(cutoff, start);
        source.connect(filter);
        filter.connect(gain);
      } else {
        source.type = type;
        source.frequency.setValueAtTime(frequency, start);
        source.frequency.exponentialRampToValueAtTime(Math.max(20, end), finish);
        source.connect(gain);
      }
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(level, start + Math.min(0.025, duration / 4));
      gain.gain.exponentialRampToValueAtTime(0.0001, finish);
      gain.connect(engine.output);
      source.start(start);
      source.stop(finish + 0.01);
    } catch (err) {
      try { source.stop(); } catch (_) {}
      entry.release();
      throw err;
    }
  }

  function play(id, choice) {
    stop();
    if (engine.muted || document.hidden) return;
    try {
      engine.init();
      if (!engine.ctx || !engine.output) return;
      const family = profiles[id];
      if (!family) return;
      const a = choice === 'A';
      const tone = (at, frequency, duration = 0.12, level = 0.065, type = 'sine', end = frequency) =>
        voice({ at, frequency, duration, level, type, end });
      const noise = (at, duration, cutoff = 800, level = 0.08) =>
        voice({ at, duration, cutoff, level, noise: true });
      const chime = (at, base = 660) => {
        tone(at, base, 0.25);
        tone(at + 0.12, base * 1.5, 0.35, 0.04);
      };
      switch (family) {
        case 'rail':
          noise(0, 2.1, 450, 0.18);
          for (let i = 0; i < 9; i++) tone(i * 0.21, 75, 0.055, 0.1, 'triangle', 42);
          chime(0.12, 880);
          if (a) tone(0.9, 1100, 0.65, 0.045, 'sawtooth', 180);
          else noise(1.65, 0.3, 180, 0.16);
          break;
        case 'water':
          noise(0, 2.1, 1500, 0.11);
          for (let i = 0; i < 5; i++) tone(i * 0.32, 320 + i * 65, 0.17, 0.055, 'sine', 130);
          if (a) noise(1.25, 0.45, 2800, 0.14);
          else tone(1.4, 220, 0.6, 0.045, 'sine', 45);
          break;
        case 'medical':
          for (let i = 0; i < 3; i++) tone(i * 0.55, 980, 0.08);
          if (a) tone(1.6, 760, 0.55, 0.045);
          else tone(1.8, 980, 0.08);
          break;
        case 'interview':
          tone(0, 90, 1.9, 0.035, 'triangle');
          noise(a ? 0.9 : 0.55, 0.35, 1900, 0.07);
          if (!a) for (let i = 0; i < 4; i++) noise(1 + i * 0.15, 0.06, 2600, 0.065);
          break;
        case 'glass':
          tone(0, 130, 1.6, 0.04);
          if (a) { noise(0.65, 0.22, 6500, 0.12); chime(1.35, 1175); }
          else noise(1.25, 0.25, 350, 0.08);
          break;
        case 'machine':
        case 'elevator':
          tone(0, 95, 2, 0.055, 'triangle', 70);
          if (family === 'elevator') { chime(0.25, 554); if (!a) chime(1.4, 440); }
          else tone(0.65, a ? 240 : 480, 1.25, 0.06, 'sine', a ? 80 : 960);
          break;
        case 'clock':
        case 'alarm':
          for (let i = 0; i < 7; i++) tone(i * 0.24, family === 'alarm' ? 880 : 140, 0.055, 0.07, 'triangle');
          if (family === 'clock' && a) { tone(1.6, 620, 0.12); tone(1.85, 620, 0.12); }
          if (family === 'alarm' && a) noise(1.65, 0.16, 450, 0.12);
          break;
        case 'magic':
        case 'garden':
          [0, 0.35, 0.7, 1.1].forEach((at, i) => tone(at, (family === 'magic' ? 440 : 330) * [1, 1.5, 2, a ? 3 : 1][i], 0.65, 0.035));
          if (family === 'garden') noise(0, 2, 700, 0.035);
          break;
        case 'phone':
        case 'message':
          chime(0.1, 740);
          if ((family === 'phone' && !a) || (family === 'message' && !a)) tone(0.95, 680, 0.18, 0.06, 'sine', 200);
          else { chime(0.85, 880); chime(1.5, 740); }
          break;
        case 'pastry':
          noise(0.2, 0.25, 2300, 0.09);
          noise(0.8, a ? 0.28 : 0.13, a ? 1100 : 4200, 0.11);
          noise(1.4, 0.18, a ? 400 : 1800, 0.08);
          if (!a) tone(1.65, 1100, 0.1, 0.035, 'triangle');
          break;
        case 'typing':
          for (let i = 0; i < (a ? 12 : 6); i++) noise(0.1 + i * (a ? 0.11 : 0.2), 0.035, 1800, 0.08);
          chime(1.65, a ? 740 : 554);
          break;
        case 'checkout':
          for (let i = 0; i < 3; i++) tone(0.15 + i * 0.4, 1400, 0.065, 0.055);
          if (id === 'p2_10' && !a) chime(1.35, 660);
          else noise(1.3, 0.5, 1200, 0.055);
          break;
      }
    } catch (_) { stop(); } // Sound must never block a choice or navigation.
  }

  return { play, stop, get activeVoices() { return voices.size; } };
}
