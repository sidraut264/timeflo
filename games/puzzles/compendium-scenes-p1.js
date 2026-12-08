/**
 * Deck I (p1_1 - p1_10) 3D diorama scene builders for The Existential Compendium.
 * All builders are synchronous and deterministic for t in [0, 1].
 */

function recordBaseOpacity(obj) {
  if (!obj) return;
  obj.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (mat.userData._baseOpacity === undefined) {
        mat.userData._baseOpacity = mat.opacity ?? 1;
        mat.userData._baseTransparent = Boolean(mat.transparent);
        mat.userData._baseDepthWrite = mat.depthWrite !== undefined ? mat.depthWrite : true;
      }
    }
  });
}

function setObjectOpacity(obj, factor) {
  if (!obj) return;
  recordBaseOpacity(obj);
  const f = Math.max(0, Math.min(1, factor));
  obj.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat) continue;
      const baseOp = mat.userData._baseOpacity ?? 1;
      const baseTrans = mat.userData._baseTransparent ?? false;
      const baseDepth = mat.userData._baseDepthWrite ?? true;
      const nextOp = baseOp * f;
      mat.opacity = nextOp;
      mat.transparent = baseTrans || nextOp < 0.999;
      mat.depthWrite = baseTrans ? baseDepth : nextOp >= 0.85;
      mat.needsUpdate = true;
    }
  });
}

function findMaterialsByName(obj, name) {
  const found = [];
  if (!obj) return found;
  obj.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (mat.userData?.materialName === name || mat.name === name) {
        found.push(mat);
      }
    }
  });
  return found;
}

function spinTramWheels(tram, radians) {
  const wf = tram.getObjectByName('wheels_front');
  const wr = tram.getObjectByName('wheels_rear');
  if (wf) wf.rotation.z = radians;
  if (wr) wr.rotation.z = radians;
}

function clampHeadPose(human, helpers, pose) {
  helpers.poseHuman(human, pose);
  const head = human.getObjectByName('head');
  if (head) {
    head.rotation.x = Math.max(-0.30, Math.min(0.30, head.rotation.x));
    head.rotation.z = Math.max(-0.30, Math.min(0.30, head.rotation.z));
  }
  return human;
}

// ---------------------------------------------------------------------------
// p1_1 — The Trolley Problem
// ---------------------------------------------------------------------------

function buildP1_1(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth,
    snapToY,
    makeLabelCard,
    tintHuman,
    makeTrackSpline,
    makeParticleBurst,
    lerp,
    subProgress,
    easeInOut,
    easeOutCubic,
  } = helpers;

  const plinth = makePlinth({ width: 12.8, depth: 7.8 });
  root.add(plinth);

  const mainTrack = makeTrackSpline(
    [[-5.2, 0, 0.3], [-2.5, 0, 0.3], [-0.5, 0, 0.3], [2.2, 0, -0.75], [5.2, 0, -1.85]],
    { railTopY: 0.08, sleeperCount: 26 },
  );
  const sideSpurVisual = makeTrackSpline(
    [[-0.5, 0, 0.3], [1.0, 0, 0.8], [2.4, 0, 1.45], [5.2, 0, 2.35]],
    { railTopY: 0.08, sleeperCount: 15 },
  );
  const sideSpline = makeTrackSpline(
    [[-5.2, 0, 0.3], [-2.5, 0, 0.3], [-0.5, 0, 0.3], [1.0, 0, 0.8], [2.4, 0, 1.45], [5.2, 0, 2.35]],
    { buildMesh: false },
  );
  root.add(mainTrack.group, sideSpurVisual.group);

  const tram = getModel('vintage_tram');
  const startSample = mainTrack.sample(0.14);
  let sideStartU = 0.14;
  {
    let lo = 0;
    let hi = 0.5;
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) * 0.5;
      if (sideSpline.curve.getPointAt(mid).x < startSample.position.x) lo = mid;
      else hi = mid;
    }
    sideStartU = (lo + hi) * 0.5;
  }
  tram.position.set(startSample.position.x, 0.08, startSample.position.z);
  tram.rotation.y = startSample.yaw;
  root.add(tram);

  const switchBox = getModel('switch_lever');
  switchBox.position.set(-0.6, 0, 1.35);
  snapToY(switchBox, 0);
  const leverArm = switchBox.getObjectByName('lever_arm');
  if (leverArm) leverArm.rotation.z = 0.45;
  const signalLamp = switchBox.getObjectByName('signal_lamp');
  const lampMats = findMaterialsByName(signalLamp || switchBox, 'lamp_glow');
  root.add(switchBox);

  const bystander = getModel('human_standard');
  tintHuman(bystander, { jacket: 0x476b5b, pants: 0x242622, shirt: 0xf4f3ef });
  bystander.position.set(-1.15, 0, 1.45);
  bystander.rotation.y = 0.9;
  snapToY(bystander, 0);
  root.add(bystander);

  const mainUs = [0.64, 0.71, 0.78, 0.85, 0.92];
  const mainWorkers = mainUs.map((u, i) => {
    const s = mainTrack.sample(u);
    const w = getModel('human_standard');
    tintHuman(w, { jacket: 0xa94e42, shirt: 0xf6efd9, pants: 0x242622 });
    w.rotation.order = 'YXZ';
    w.rotation.y = s.yaw;
    w.rotation.x = -Math.PI / 2;
    w.position.set(s.position.x, 0.08, s.position.z);
    snapToY(w, 0.08);
    const lyingY = w.position.y;
    const burst = makeParticleBurst({
      count: 10,
      color: 0xd6d5ce,
      size: 0.07,
      spread: 0.9,
      speedY: 1.4,
      origin: [s.position.x, 0.25, s.position.z],
      seed: 100 + i,
    });
    root.add(w, burst.group);
    return {
      human: w,
      sample: s,
      lyingY,
      burst,
    };
  });

  const sideSample = sideSpline.sample(0.80);
  const sideWorker = getModel('human_standard');
  tintHuman(sideWorker, { jacket: 0x93642f, shirt: 0xf6efd9, pants: 0x242622 });
  sideWorker.rotation.order = 'YXZ';
  sideWorker.rotation.y = sideSample.yaw;
  sideWorker.rotation.x = -Math.PI / 2;
  sideWorker.position.set(sideSample.position.x, 0.08, sideSample.position.z);
  snapToY(sideWorker, 0.08);
  const sideLyingY = sideWorker.position.y;
  const sideBurst = makeParticleBurst({
    count: 10,
    color: 0xd6d5ce,
    size: 0.07,
    spread: 0.9,
    speedY: 1.4,
    origin: [sideSample.position.x, 0.25, sideSample.position.z],
    seed: 150,
  });
  root.add(sideWorker, sideBurst.group);

  const label5 = makeLabelCard('5 WORKERS', { width: 1.75, height: 0.44, bg: '#f4f3ef', border: '#a94e42', color: '#242622' });
  label5.position.set(3.6, 1.90, -2.1);
  label5.rotation.x = -0.35;
  const label1 = makeLabelCard('1 WORKER', { width: 1.65, height: 0.44, bg: '#f4f3ef', border: '#93642f', color: '#242622' });
  label1.position.set(3.55, 0.35, 3.05);
  label1.rotation.x = -0.55;
  root.add(label5, label1);

  const setLampState = (diverted) => {
    for (const mat of lampMats) {
      if (diverted) {
        mat.color.setHex(0x476b5b);
        mat.emissive.setHex(0x34d399);
      } else {
        mat.color.setHex(0xfde68a);
        mat.emissive.setHex(0xf59e0b);
      }
      mat.needsUpdate = true;
    }
  };

  const resetBaseline = () => {
    tram.position.set(startSample.position.x, 0.08, startSample.position.z);
    tram.rotation.y = startSample.yaw;
    spinTramWheels(tram, 0);
    if (leverArm) leverArm.rotation.z = 0.45;
    setLampState(false);

    bystander.position.set(-1.15, 0, 1.45);
    bystander.rotation.set(0, 0.9, 0);
    clampHeadPose(bystander, helpers, 'stand');
    tintHuman(bystander, { opacity: 1 });

    for (const mw of mainWorkers) {
      clampHeadPose(mw.human, helpers, 'stand');
      mw.human.rotation.order = 'YXZ';
      mw.human.rotation.set(-Math.PI / 2, mw.sample.yaw, 0);
      mw.human.position.set(mw.sample.position.x, mw.lyingY, mw.sample.position.z);
      tintHuman(mw.human, { opacity: 1 });
      mw.burst.update(0);
    }

    clampHeadPose(sideWorker, helpers, 'stand');
    sideWorker.rotation.order = 'YXZ';
    sideWorker.rotation.set(-Math.PI / 2, sideSample.yaw, 0);
    sideWorker.position.set(sideSample.position.x, sideLyingY, sideSample.position.z);
    tintHuman(sideWorker, { opacity: 1 });
    sideBurst.update(0);
  };
  resetBaseline();

  return {
    cameraPos: [0, 7.4, 10.6],
    cameraTarget: [0.3, 0.6, 0],
    lighting: { mood: 'warm', accentColor: 0xa94e42, accentIntensity: 0.55, accentPos: [-4.2, 2.2, 1.5] },
    idle(elapsedSec) {
      tram.position.y = 0.08 + Math.sin(elapsedSec * 7) * 0.008;
      const head = bystander.getObjectByName('head');
      if (head) head.rotation.y = Math.sin(elapsedSec * 1.4) * 0.25;
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'The trolley takes the side track. One dies; five survive.'
        : 'The trolley stays on course. Five people die.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const uLever = easeOutCubic(subProgress(t, 0, 0.18));
            if (uLever > 0) {
              clampHeadPose(bystander, helpers, {
                armRX: -1.2 * Math.sin(Math.PI * uLever),
                torsoY: -0.25 * Math.sin(Math.PI * uLever),
              });
            }
            if (leverArm) leverArm.rotation.z = lerp(0.45, -0.45, uLever);
            setLampState(t > 0.14);

            const uTram = easeInOut(subProgress(t, 0.18, 0.92));
            if (uTram > 0) {
              const s = sideSpline.sample(lerp(sideStartU, 0.92, uTram));
              tram.position.set(s.position.x, 0.08, s.position.z);
              tram.rotation.y = s.yaw;
              spinTramWheels(tram, -uTram * 48);
            }

            const uHit = subProgress(t, 0.66, 0.84);
            if (uHit > 0) {
              const nudge = easeOutCubic(uHit) * 0.5;
              sideWorker.position.set(
                sideSample.position.x + sideSample.tangent.x * nudge,
                sideLyingY,
                sideSample.position.z + sideSample.tangent.z * nudge,
              );
              tintHuman(sideWorker, { opacity: lerp(1, 0.15, uHit) });
            }
            sideBurst.update(subProgress(t, 0.66, 0.92));

            const uCheer = easeOutCubic(subProgress(t, 0.75, 0.95));
            if (uCheer > 0) {
              for (const mw of mainWorkers) {
                clampHeadPose(mw.human, helpers, uCheer > 0.4 ? 'cheer' : 'stand');
                mw.human.rotation.order = 'YXZ';
                mw.human.rotation.x = lerp(-Math.PI / 2, 0, uCheer);
                mw.human.rotation.y = mw.sample.yaw;
                mw.human.position.y = lerp(mw.lyingY, 0.08, uCheer);
              }
            }
          } else {
            const uStep = easeOutCubic(subProgress(t, 0, 0.20));
            bystander.position.z = lerp(1.45, 1.80, uStep);
            if (uStep > 0) {
              clampHeadPose(bystander, helpers, { preset: 'slump', headX: 0.24 });
            }

            const uTram = easeInOut(subProgress(t, 0.18, 0.92));
            const s = mainTrack.sample(lerp(0.14, 0.94, uTram));
            tram.position.set(s.position.x, 0.08, s.position.z);
            tram.rotation.y = s.yaw;
            spinTramWheels(tram, -uTram * 48);

            for (let i = 0; i < mainWorkers.length; i++) {
              const mw = mainWorkers[i];
              const uHit = subProgress(t, 0.54 + i * 0.045, 0.70 + i * 0.045);
              if (uHit > 0) {
                const nudge = easeOutCubic(uHit) * 0.45;
                mw.human.position.set(
                  mw.sample.position.x + mw.sample.tangent.x * nudge,
                  mw.lyingY,
                  mw.sample.position.z + mw.sample.tangent.z * nudge,
                );
                tintHuman(mw.human, { opacity: lerp(1, 0.15, uHit) });
              }
              mw.burst.update(subProgress(t, 0.54 + i * 0.045, 0.78 + i * 0.045));
            }
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_2 — The Fat Man on the Footbridge
// ---------------------------------------------------------------------------

function buildP1_2(ctx) {
  const { getModel, helpers, root } = ctx;
  const {
    makePlinth,
    snapToY,
    tintHuman,
    makeTrackSpline,
    makeParticleBurst,
    lerp,
    subProgress,
    easeInOut,
    easeOutCubic,
  } = helpers;

  const plinth = makePlinth({ width: 13.6, depth: 8.2 });
  root.add(plinth);

  const track = makeTrackSpline([[-6.0, 0, 0], [0, 0, 0], [6.0, 0, 0]], {
    railTopY: 0.08,
    sleeperCount: 28,
  });
  root.add(track.group);

  const bridge = getModel('footbridge');
  bridge.position.set(-0.75, 0, 0);
  snapToY(bridge, 0);
  root.add(bridge);

  const tram = getModel('vintage_tram');
  tram.position.set(-4.60, 0.08, 0);
  root.add(tram);

  const you = getModel('human_standard');
  tintHuman(you, { jacket: 0x476b5b, pants: 0x242622, shirt: 0xf4f3ef });
  you.position.set(-0.98, 2.20, -0.18);
  you.rotation.y = Math.PI / 2;
  root.add(you);

  const stranger = getModel('human_heavy');
  tintHuman(stranger, { jacket: 0x93642f, shirt: 0xf6efd9, pants: 0x6d7185 });
  stranger.position.set(-0.45, 2.20, 0.06);
  stranger.rotation.y = Math.PI / 2;
  clampHeadPose(stranger, helpers, { torsoX: 0.22 });
  root.add(stranger);

  const workerXs = [1.8, 2.55, 3.3, 4.05, 4.8];
  const workers = workerXs.map((wx, i) => {
    const w = getModel('human_standard');
    tintHuman(w, { jacket: 0xa94e42, shirt: 0xf6efd9, pants: 0x242622 });
    w.rotation.x = -Math.PI / 2;
    w.position.set(wx, 0.08, 0);
    snapToY(w, 0.08);
    const lyingY = w.position.y;
    const burst = makeParticleBurst({
      count: 10,
      color: 0xd6d5ce,
      size: 0.07,
      spread: 0.9,
      speedY: 1.4,
      origin: [wx, 0.25, 0],
      seed: 200 + i,
    });
    root.add(w, burst.group);
    return { human: w, x: wx, lyingY, burst };
  });

  const sparks = makeParticleBurst({
    count: 18,
    color: 0xf59e0b,
    size: 0.06,
    spread: 1.5,
    speedY: 2.0,
    minY: 0.08,
    shape: 'shard',
    origin: [-0.15, 0.22, 0],
    seed: 299,
  });
  root.add(sparks.group);

  const resetBaseline = () => {
    tram.position.set(-4.60, 0.08, 0);
    tram.rotation.set(0, 0, 0);
    spinTramWheels(tram, 0);

    you.position.set(-0.98, 2.20, -0.18);
    you.rotation.set(0, Math.PI / 2, 0);
    clampHeadPose(you, helpers, 'stand');
    tintHuman(you, { opacity: 1 });

    stranger.position.set(-0.45, 2.20, 0.06);
    stranger.rotation.set(0, Math.PI / 2, 0);
    clampHeadPose(stranger, helpers, { torsoX: 0.22 });
    tintHuman(stranger, { opacity: 1 });

    for (const wk of workers) {
      clampHeadPose(wk.human, helpers, 'stand');
      wk.human.rotation.set(-Math.PI / 2, 0, 0);
      wk.human.position.set(wk.x, wk.lyingY, 0);
      tintHuman(wk.human, { opacity: 1 });
      wk.burst.update(0);
    }
    sparks.update(0);
  };

  return {
    cameraPos: [-1.4, 5.25, 10.75],
    cameraTarget: [0.4, 1.35, 0],
    lighting: { mood: 'warm', accentColor: 0x93642f, accentIntensity: 0.6, accentPos: [-0.3, 3.8, 1.8] },
    idle(elapsedSec) {
      tram.position.y = 0.08 + Math.sin(elapsedSec * 7) * 0.008;
      const torso = stranger.getObjectByName('torso');
      if (torso) torso.rotation.x = 0.22 + Math.sin(elapsedSec * 1.8) * 0.04;
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'The trolley stops. Five survive; the stranger dies.'
        : 'The trolley stays on course. Five people die.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const uPush = subProgress(t, 0.03, 0.16);
            if (uPush > 0) {
              you.position.x = lerp(-0.98, -0.68, easeOutCubic(uPush));
              clampHeadPose(you, helpers, 'push');
            }

            const uVault = subProgress(t, 0.10, 0.44);
            if (uVault > 0) {
              if (uVault <= 0.48) {
                const v = uVault / 0.48;
                stranger.position.x = lerp(-0.45, 0.08, v);
                stranger.position.y = 2.20 + 1.15 * Math.sin(v * Math.PI * 0.65);
                stranger.position.z = lerp(0.06, 0, v);
                clampHeadPose(stranger, helpers, {
                  torsoX: 0.22,
                  legLX: -0.55 * Math.sin(v * Math.PI),
                  legRX: -0.40 * Math.sin(v * Math.PI),
                  armLX: -0.8 * Math.sin(v * Math.PI),
                  armRX: -0.8 * Math.sin(v * Math.PI),
                });
              } else {
                const v = (uVault - 0.48) / 0.52;
                stranger.position.x = lerp(0.08, 0.40, v);
                stranger.position.y = lerp(3.22, 0.08, v * v);
                stranger.position.z = 0;
                stranger.rotation.y = lerp(Math.PI / 2, 0, v);
                clampHeadPose(stranger, helpers, {
                  pelvisY: lerp(0.74, 0.54, v),
                  legLX: -0.75 * v,
                  legRX: -0.75 * v,
                  torsoX: 0.22 + 0.18 * v,
                  armLX: -0.6 * (1 - v),
                  armRX: -0.6 * (1 - v),
                });
              }
            }

            const uTram = easeOutCubic(subProgress(t, 0.18, 0.78));
            tram.position.x = lerp(-4.60, -1.65, uTram);
            spinTramWheels(tram, -uTram * 16.4);

            sparks.update(subProgress(t, 0.68, 0.90));

            const uFade = subProgress(t, 0.76, 0.94);
            if (uFade > 0) {
              tintHuman(stranger, { opacity: lerp(1, 0.22, uFade) });
            }

            const uCheer = easeOutCubic(subProgress(t, 0.76, 0.96));
            if (uCheer > 0) {
              for (const wk of workers) {
                clampHeadPose(wk.human, helpers, uCheer > 0.4 ? 'cheer' : 'stand');
                wk.human.rotation.x = lerp(-Math.PI / 2, 0, uCheer);
                wk.human.position.y = lerp(wk.lyingY, 0.08, uCheer);
              }
            }
          } else {
            const uStep = easeOutCubic(subProgress(t, 0, 0.18));
            you.position.x = lerp(-0.98, -1.12, uStep);
            if (uStep > 0) {
              clampHeadPose(you, helpers, { preset: 'slump', headX: 0.24 });
            }

            const uTram = easeInOut(subProgress(t, 0.16, 0.92));
            tram.position.x = lerp(-4.60, 4.85, uTram);
            spinTramWheels(tram, -uTram * 52);

            for (let i = 0; i < workers.length; i++) {
              const wk = workers[i];
              const uHit = subProgress(t, 0.52 + i * 0.05, 0.68 + i * 0.05);
              if (uHit > 0) {
                wk.human.position.x = wk.x + easeOutCubic(uHit) * 0.45;
                tintHuman(wk.human, { opacity: lerp(1, 0.15, uHit) });
              }
              wk.burst.update(subProgress(t, 0.52 + i * 0.05, 0.76 + i * 0.05));
            }
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_3 — The Drowning Child & The Bugatti
// ---------------------------------------------------------------------------

function buildP1_3(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth,
    tintHuman,
    makeParticleBurst,
    lerp,
    subProgress,
    easeInOut,
  } = helpers;

  const plinth = makePlinth({ width: 11.6, depth: 7.4 });
  root.add(plinth);

  const turfMat = new THREE.MeshStandardMaterial({ color: 0x6b846d, roughness: 0.88, metalness: 0.02 });
  const bankGeo = new THREE.BoxGeometry(4.4, 0.46, 5.8);
  const bankMesh = new THREE.Mesh(bankGeo, turfMat);
  bankMesh.position.set(-3.4, 0.23, 0);
  bankMesh.receiveShadow = true;
  root.add(bankMesh);

  // Sloped ramp connecting x = -1.2 (y = 0.46) to x = -0.4 (y = 0.02)
  const rampShape = new THREE.Shape();
  rampShape.moveTo(-1.2, 0);
  rampShape.lineTo(-0.4, 0);
  rampShape.lineTo(-0.4, 0.02);
  rampShape.lineTo(-1.2, 0.46);
  rampShape.closePath();
  const rampGeo = new THREE.ExtrudeGeometry(rampShape, { depth: 2.2, bevelEnabled: false });
  rampGeo.translate(0, 0, -1.1);
  const rampMesh = new THREE.Mesh(rampGeo, turfMat);
  rampMesh.receiveShadow = true;
  root.add(rampMesh);

  // Raised stone-rimmed pond on right side (center +1.6, 0, 0)
  const copingGeo = new THREE.TorusGeometry(2.45, 0.21, 12, 36);
  copingGeo.rotateX(Math.PI / 2);
  const copingMat = new THREE.MeshStandardMaterial({ color: 0xd6d5ce, roughness: 0.85, metalness: 0.04 });
  const copingMesh = new THREE.Mesh(copingGeo, copingMat);
  copingMesh.position.set(1.6, 0.21, 0);
  copingMesh.castShadow = true;
  copingMesh.receiveShadow = true;
  root.add(copingMesh);

  const pondBedGeo = new THREE.CylinderGeometry(2.35, 2.35, 0.02, 36);
  const pondBedMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.92, metalness: 0.05 });
  const pondBed = new THREE.Mesh(pondBedGeo, pondBedMat);
  pondBed.position.set(1.6, 0.01, 0);
  pondBed.receiveShadow = true;
  root.add(pondBed);

  const waterGeo = new THREE.CylinderGeometry(2.35, 2.35, 0.02, 36);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x3b8291,
    roughness: 0.18,
    metalness: 0.12,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  const waterDisc = new THREE.Mesh(waterGeo, waterMat);
  waterDisc.position.set(1.6, 0.36, 0);
  root.add(waterDisc);

  const rippleGeo = new THREE.TorusGeometry(0.55, 0.018, 8, 28);
  rippleGeo.rotateX(Math.PI / 2);
  const ripple1 = new THREE.Mesh(
    rippleGeo,
    new THREE.MeshStandardMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.65, depthWrite: false }),
  );
  ripple1.position.set(1.5, 0.375, 0);
  const ripple2 = new THREE.Mesh(
    rippleGeo,
    new THREE.MeshStandardMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.45, depthWrite: false }),
  );
  ripple2.position.set(1.5, 0.375, 0);
  ripple2.scale.setScalar(1.45);
  root.add(ripple1, ripple2);

  const you = getModel('human_standard');
  const crispSuit = { jacket: 0x93642f, pants: 0x93642f, shirt: 0xf6efd9, shoes: 0x242622 };
  const muddySuit = { jacket: 0x4a3522, pants: 0x4a3522, shirt: 0xb8ad98, shoes: 0x2a2118 };
  tintHuman(you, crispSuit);
  you.position.set(-2.3, 0.46, 0.15);
  you.rotation.y = Math.PI / 2;
  root.add(you);

  // Brass wristwatch on left wrist
  const armL = you.getObjectByName('armL');
  if (armL) {
    const watchGeo = new THREE.TorusGeometry(0.056, 0.012, 8, 16);
    watchGeo.rotateX(Math.PI / 2);
    const watchMat = new THREE.MeshStandardMaterial({ color: 0xd4a23a, metalness: 0.88, roughness: 0.24 });
    const watchMesh = new THREE.Mesh(watchGeo, watchMat);
    watchMesh.position.set(0, -0.35, 0);
    armL.add(watchMesh);
  }

  const child = getModel('human_child');
  tintHuman(child, { jacket: 0xa94e42, pants: 0x6d7185, shirt: 0xf4f3ef });
  child.position.set(1.5, 0.02, 0);
  clampHeadPose(child, helpers, { preset: 'flail', phase: 0 });
  root.add(child);

  const splash = makeParticleBurst({
    count: 16,
    color: 0xbfe7f2,
    size: 0.06,
    spread: 1.3,
    speedY: 1.9,
    minY: 0.36,
    origin: [0.4, 0.38, 0.08],
    seed: 303,
  });
  root.add(splash.group);

  const blendSuitColor = (mudAmount) => {
    const cOchre = new THREE.Color(crispSuit.jacket);
    const cMud = new THREE.Color(muddySuit.jacket);
    const cShirt = new THREE.Color(crispSuit.shirt);
    const cMudShirt = new THREE.Color(muddySuit.shirt);
    const m = Math.max(0, Math.min(1, mudAmount));
    tintHuman(you, {
      jacket: cOchre.clone().lerp(cMud, m),
      pants: cOchre.clone().lerp(cMud, m),
      shirt: cShirt.clone().lerp(cMudShirt, m),
      shoes: new THREE.Color(crispSuit.shoes).lerp(new THREE.Color(muddySuit.shoes), m),
    });
  };

  const resetBaseline = () => {
    you.visible = true;
    you.position.set(-2.3, 0.46, 0.15);
    you.rotation.set(0, Math.PI / 2, 0);
    clampHeadPose(you, helpers, 'stand');
    tintHuman(you, { ...crispSuit, opacity: 1 });

    child.visible = true;
    child.position.set(1.5, 0.02, 0);
    child.rotation.set(0, 0, 0);
    clampHeadPose(child, helpers, { preset: 'flail', phase: 0 });
    tintHuman(child, { opacity: 1 });

    ripple1.scale.setScalar(1);
    ripple1.material.opacity = 0.65;
    ripple2.scale.setScalar(1.45);
    ripple2.material.opacity = 0.45;
    splash.update(0);
  };

  return {
    cameraPos: [-1.8, 3.8, 8.2],
    cameraTarget: [0.1, 0.6, 0],
    lighting: { mood: 'dusk', accentColor: 0x38bdf8, accentIntensity: 0.45, accentPos: [1.4, 2.2, 1.0] },
    idle(elapsedSec) {
      clampHeadPose(child, helpers, { preset: 'flail', phase: elapsedSec * 7 });
      const p1 = 0.85 + 0.30 * (0.5 + 0.5 * Math.sin(elapsedSec * 3.2));
      const p2 = 1.15 + 0.35 * (0.5 + 0.5 * Math.sin(elapsedSec * 3.2 - 1.2));
      ripple1.scale.setScalar(p1);
      ripple2.scale.setScalar(p2);
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'You carry the child to safety. The suit is ruined.'
        : 'You walk away. The child slips beneath the water.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const uWade = easeInOut(subProgress(t, 0, 0.46));
            const uCarry = easeInOut(subProgress(t, 0.46, 0.95));

            if (t <= 0.46) {
              let x;
              let y;
              let z;
              if (uWade < 0.35) {
                const v = uWade / 0.35;
                x = lerp(-2.3, -1.2, v);
                y = 0.46;
                z = lerp(0.15, 0.12, v);
              } else if (uWade < 0.60) {
                const v = (uWade - 0.35) / 0.25;
                x = lerp(-1.2, -0.4, v);
                y = lerp(0.46, 0.02, v);
                z = lerp(0.12, 0.10, v);
              } else {
                const v = (uWade - 0.60) / 0.40;
                x = lerp(-0.4, 0.95, v);
                y = 0.02;
                z = lerp(0.10, 0.05, v);
              }
              you.position.set(x, y, z);
              you.rotation.y = Math.PI / 2;
              clampHeadPose(you, helpers, { preset: 'walk', phase: uWade * 14 });
              if (x > -0.7) {
                blendSuitColor((x + 0.7) / 1.65);
              }
              clampHeadPose(child, helpers, { preset: 'flail', phase: uWade * 18 });
            } else {
              let x;
              let y;
              let z;
              if (uCarry < 0.45) {
                const v = uCarry / 0.45;
                x = lerp(0.95, -0.4, v);
                y = 0.02;
                z = lerp(0.05, 0.10, v);
              } else if (uCarry < 0.70) {
                const v = (uCarry - 0.45) / 0.25;
                x = lerp(-0.4, -1.2, v);
                y = lerp(0.02, 0.46, v);
                z = lerp(0.10, 0.12, v);
              } else {
                const v = (uCarry - 0.70) / 0.30;
                x = lerp(-1.2, -2.0, v);
                y = 0.46;
                z = lerp(0.12, 0.15, v);
              }
              you.position.set(x, y, z);
              you.rotation.y = -Math.PI / 2;
              const strideFade = 1 - subProgress(uCarry, 0.85, 1);
              clampHeadPose(you, helpers, {
                preset: 'walk',
                phase: uCarry * 14 * strideFade,
                armLX: -1.15,
                armRX: -1.15,
              });
              blendSuitColor(1);
              child.position.set(x - 0.35, y + 0.65, z);
              child.rotation.y = -Math.PI / 2;
              clampHeadPose(child, helpers, 'stand');
            }
            splash.update(subProgress(t, 0.26, 0.65));
          } else {
            const uWatch = subProgress(t, 0, 0.16);
            const uWalk = easeInOut(subProgress(t, 0.14, 0.62));
            const uSink = easeInOut(subProgress(t, 0.38, 0.95));

            if (t < 0.16) {
              you.rotation.y = lerp(Math.PI / 2, -Math.PI / 2, uWatch);
              clampHeadPose(you, helpers, {
                armLX: -1.1 * Math.sin(uWatch * Math.PI),
                headX: 0.18 * Math.sin(uWatch * Math.PI),
              });
            } else {
              you.rotation.y = -Math.PI / 2;
              you.position.x = lerp(-2.3, -4.8, uWalk);
              clampHeadPose(you, helpers, { preset: 'walk', phase: uWalk * 12 });
              const opYou = lerp(1, 0, subProgress(uWalk, 0.45, 1));
              you.visible = opYou > 0.04;
              tintHuman(you, { opacity: opYou });
            }

            child.position.y = lerp(0.02, -0.52, uSink);
            clampHeadPose(child, helpers, { preset: 'flail', phase: t * 14 * (1 - uSink) });
            const opChild = lerp(1, 0, subProgress(uSink, 0.25, 1));
            child.visible = opChild > 0.04;
            tintHuman(child, { opacity: opChild });

            ripple1.material.opacity = lerp(0.65, 0.08, uSink);
            ripple2.material.opacity = lerp(0.45, 0.05, uSink);
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_4 — The Transplant Surgeon
// ---------------------------------------------------------------------------

function buildP1_4(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth,
    snapToY,
    applyScreenTexture,
    makeLabelCard,
    tintHuman,
    lerp,
    subProgress,
    easeInOut,
    easeOutCubic,
  } = helpers;

  const plinth = makePlinth({ width: 11.8, depth: 7.4 });
  root.add(plinth);

  const bedGroup = getModel('medical_bed_monitor');
  bedGroup.position.set(-2.35, 0, 0.35);
  snapToY(bedGroup, 0);
  root.add(bedGroup);

  // Extract & scale monitor_stand 1.55x proud for crisp mobile legibility
  const monitorStand = bedGroup.getObjectByName('monitor_stand');
  if (monitorStand) {
    root.add(monitorStand);
    monitorStand.position.set(-3.35, 0, -0.65);
    monitorStand.scale.setScalar(1.55);
    monitorStand.rotation.y = 0.25;
    snapToY(monitorStand, 0);
  }

  let ecgMode = 'live';
  let ecgPhase = 0;
  const drawEcg = (ctx2d, w, h) => {
    const isFlat = ecgMode === 'flat';
    ctx2d.fillStyle = isFlat ? '#2b0d0d' : '#111a16';
    ctx2d.fillRect(0, 0, w, h);

    ctx2d.strokeStyle = isFlat ? 'rgba(248, 113, 113, 0.18)' : 'rgba(52, 211, 153, 0.14)';
    ctx2d.lineWidth = 2;
    for (let x = 0; x <= w; x += 48) {
      ctx2d.beginPath();
      ctx2d.moveTo(x, 0);
      ctx2d.lineTo(x, h);
      ctx2d.stroke();
    }
    for (let y = 0; y <= h; y += 48) {
      ctx2d.beginPath();
      ctx2d.moveTo(0, y);
      ctx2d.lineTo(w, y);
      ctx2d.stroke();
    }

    ctx2d.font = '700 44px "Plus Jakarta Sans", monospace';
    ctx2d.textAlign = 'left';
    ctx2d.textBaseline = 'top';
    ctx2d.fillStyle = isFlat ? '#fca5a5' : '#34d399';
    ctx2d.fillText(isFlat ? 'FLATLINE // 00 BPM' : 'HR: 68 BPM', 26, 22);

    ctx2d.strokeStyle = isFlat ? '#ef4444' : '#34d399';
    ctx2d.lineWidth = 8;
    ctx2d.lineJoin = 'round';
    ctx2d.beginPath();
    const midY = h * 0.62;
    if (isFlat) {
      ctx2d.moveTo(24, midY);
      ctx2d.lineTo(w - 24, midY);
    } else {
      for (let i = 0; i <= 80; i++) {
        const px = 24 + ((w - 48) * i) / 80;
        const u = ((i / 80) * 2 + ecgPhase) % 1;
        let dy = 0;
        if (u > 0.18 && u < 0.24) dy = -18 * Math.sin(((u - 0.18) / 0.06) * Math.PI);
        else if (u >= 0.30 && u < 0.34) dy = 24;
        else if (u >= 0.34 && u < 0.39) dy = -92;
        else if (u >= 0.39 && u < 0.44) dy = 38;
        else if (u >= 0.54 && u < 0.66) dy = -22 * Math.sin(((u - 0.54) / 0.12) * Math.PI);
        const py = midY + dy;
        if (i === 0) ctx2d.moveTo(px, py);
        else ctx2d.lineTo(px, py);
      }
    }
    ctx2d.stroke();
  };

  const { screenTex: ecgTex } = applyScreenTexture(monitorStand || bedGroup, {
    nodeName: 'screen_mesh',
    width: 512,
    height: 360,
    drawFn: drawEcg,
  });

  // Sage traveler backpack beside bed
  const packGroup = new THREE.Group();
  const packBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.42, 0.20),
    new THREE.MeshStandardMaterial({ color: 0x476b5b, roughness: 0.72 }),
  );
  packBody.position.set(0, 0.21, 0);
  packBody.castShadow = true;
  const packFlap = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.12, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x93642f, roughness: 0.68 }),
  );
  packFlap.position.set(0, 0.38, 0);
  packGroup.add(packBody, packFlap);
  packGroup.position.set(-2.4, 0, 1.02);
  packGroup.rotation.y = 0.3;
  root.add(packGroup);

  // Donor lying on mattress (y = 0.640) inside donorPivot (feet toward +X footboard, head on -X pillow)
  const donorPivot = new THREE.Group();
  const donor = getModel('human_standard');
  tintHuman(donor, { jacket: 0x476b5b, shirt: 0xf6efd9, pants: 0x6d7185 });
  donor.rotation.x = -Math.PI / 2;
  donorPivot.add(donor);
  donorPivot.rotation.y = Math.PI / 2;
  donorPivot.position.set(-1.50, 0.64, 0.35);
  snapToY(donorPivot, 0.640);
  const donorLyingY = donorPivot.position.y;
  root.add(donorPivot);

  const heartMat = new THREE.MeshStandardMaterial({
    color: 0xa94e42,
    emissive: 0xef4444,
    emissiveIntensity: 0.65,
    roughness: 0.35,
    transparent: true,
    opacity: 1,
  });
  const heartSphere = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), heartMat);
  heartSphere.position.set(-2.58, 0.96, 0.35);
  heartSphere.castShadow = true;
  root.add(heartSphere);

  // 5 ICU Ward bays + conduits + organ orbs
  const wardZs = [-2.0, -1.0, 0, 1.0, 2.0];
  const conduitMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.55, roughness: 0.45 });
  const wards = wardZs.map((wz, i) => {
    const wardGroup = new THREE.Group();
    wardGroup.position.set(2.8, 0, wz);

    const pedMat = new THREE.MeshStandardMaterial({ color: 0xeeede8, roughness: 0.85, transparent: true, opacity: 1 });
    const ped = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.6, 0.7),
      pedMat,
    );
    ped.position.set(0, 0.3, 0);
    ped.castShadow = true;
    ped.receiveShadow = true;

    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xa94e42,
      emissive: 0xa94e42,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      transparent: true,
      opacity: 1,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), beaconMat);
    beacon.position.set(-0.22, 0.73, 0.16);

    const patient = getModel('human_standard');
    tintHuman(patient, { jacket: 0xf4f3ef, shirt: 0xe4ebeb, pants: 0x6d7185 });
    patient.scale.setScalar(0.45);
    patient.position.set(0.12, 0.60, -0.04);
    patient.rotation.y = -Math.PI / 2;

    const card = makeLabelCard(`WARD 0${i + 1}`, {
      width: 1.08,
      height: 0.30,
      font: '700 48px "Plus Jakarta Sans", sans-serif',
      bg: '#f4f3ef',
      border: '#a94e42',
      color: '#242622',
    });
    card.position.set(0, 1.48, 0);
    card.rotation.y = -0.35;

    wardGroup.add(ped, beacon, patient, card);
    recordBaseOpacity(wardGroup);
    root.add(wardGroup);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.3, 0.72, 0.35),
      new THREE.Vector3(0.4, 0.32 + Math.abs(wz) * 0.08, 0.35 + wz * 0.38),
      new THREE.Vector3(2.35, 0.52, wz),
    ]);
    const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.025, 8, false);
    const tube = new THREE.Mesh(tubeGeo, conduitMat);
    tube.receiveShadow = true;
    root.add(tube);

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 12, 10),
      new THREE.MeshStandardMaterial({
        color: 0xa94e42,
        emissive: 0xef4444,
        emissiveIntensity: 0.85,
        roughness: 0.3,
      }),
    );
    orb.visible = false;
    root.add(orb);

    return { index: i, wardGroup, pedMat, beaconMat, patient, card, cardSaved: false, curve, orb };
  });

  const setEcgState = (mode, phase) => {
    if (ecgMode !== mode || Math.abs(ecgPhase - phase) > 0.01) {
      ecgMode = mode;
      ecgPhase = phase;
      ecgTex.update(drawEcg);
    }
  };

  const setWardSaved = (w, saved) => {
    if (w.cardSaved !== saved) {
      w.cardSaved = saved;
      w.card.userData.updateText(
        saved ? `SAVED 0${w.index + 1}` : `WARD 0${w.index + 1}`,
        saved
          ? { bg: '#476b5b', border: '#34d399', color: '#f4f3ef' }
          : { bg: '#f4f3ef', border: '#a94e42', color: '#242622' },
      );
    }
  };

  const baseLighting = { mood: 'clinical', accentColor: 0xa94e42, accentIntensity: 0.6, accentPos: [2.4, 2.2, 0] };

  const resetBaseline = () => {
    donorPivot.position.set(-1.50, donorLyingY, 0.35);
    donorPivot.rotation.set(0, Math.PI / 2, 0);
    clampHeadPose(donor, helpers, 'stand');
    donor.rotation.x = -Math.PI / 2;
    tintHuman(donor, { opacity: 1 });

    heartSphere.visible = true;
    heartSphere.position.set(-2.58, 0.96, 0.35);
    heartSphere.scale.setScalar(1);
    heartMat.opacity = 1;

    for (const w of wards) {
      w.orb.visible = false;
      w.pedMat.color.setHex(0xeeede8);
      w.beaconMat.color.setHex(0xa94e42);
      w.beaconMat.emissive.setHex(0xa94e42);
      w.beaconMat.emissiveIntensity = 0.55;
      clampHeadPose(w.patient, helpers, 'stand');
      tintHuman(w.patient, { jacket: 0xf4f3ef, opacity: 1 });
      setWardSaved(w, false);
      setObjectOpacity(w.wardGroup, 1);
    }

    setEcgState('live', 0);
    helpers.setLighting(baseLighting);
  };
  resetBaseline();

  return {
    cameraPos: [0, 6.4, 7.6],
    cameraTarget: [0.3, 0.85, 0],
    lighting: baseLighting,
    idle(elapsedSec) {
      heartSphere.scale.setScalar(1 + 0.12 * Math.pow(Math.sin(elapsedSec * 4.5), 4));
      setEcgState('live', (elapsedSec * 0.45) % 1);
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'Five patients receive organs. The healthy donor dies.'
        : 'The donor is protected. Five patients cannot be saved.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const uHeart = subProgress(t, 0.20, 0.65);
            heartSphere.scale.setScalar(Math.max(0.01, 1 - easeInOut(uHeart)));
            heartMat.opacity = 1 - easeInOut(uHeart);
            heartSphere.visible = uHeart < 0.99;

            const uDonorFade = subProgress(t, 0.50, 0.92);
            if (uDonorFade > 0) {
              tintHuman(donor, { opacity: lerp(1, 0.22, uDonorFade) });
            }

            for (let i = 0; i < wards.length; i++) {
              const w = wards[i];
              const uOrb = subProgress(t, 0.15 + i * 0.04, 0.68 + i * 0.04);
              if (uOrb > 0 && uOrb < 1) {
                w.orb.visible = true;
                w.orb.position.copy(w.curve.getPointAt(easeInOut(uOrb)));
              } else {
                w.orb.visible = false;
              }
              if (uOrb >= 0.85) {
                w.pedMat.color.setHex(0xd1fae5);
                w.beaconMat.color.setHex(0x476b5b);
                w.beaconMat.emissive.setHex(0x34d399);
                w.beaconMat.emissiveIntensity = 1.0;
                clampHeadPose(w.patient, helpers, 'cheer');
                tintHuman(w.patient, { jacket: 0x476b5b });
                setWardSaved(w, true);
              }
            }

            if (t >= 0.55) {
              helpers.setLighting({
                mood: 'clinical',
                accentColor: 0x34d399,
                accentIntensity: 1.15,
                accentPos: [2.6, 2.2, 0],
              });
            }

            if (t >= 0.60) {
              setEcgState('flat', 0);
            } else {
              setEcgState('live', (t * 1.4) % 1);
            }
          } else {
            const uSit = easeOutCubic(subProgress(t, 0.15, 0.80));
            const uWave = subProgress(t, 0.55, 1.0);
            if (uSit > 0 || uWave > 0) {
              clampHeadPose(donor, helpers, {
                pelvisY: lerp(donor.userData._basePelvisY ?? 0.78, 0.44, uSit),
                legLX: lerp(0, -Math.PI / 2, uSit),
                legRX: lerp(0, -Math.PI / 2, uSit),
                armRX: uWave > 0 ? -2.2 + 0.35 * Math.sin(uWave * Math.PI * 3) : lerp(0, -0.4, uSit),
              });
              donor.rotation.x = lerp(-Math.PI / 2, 0, uSit);
              donorPivot.position.x = lerp(-1.50, -2.35, uSit);
              donorPivot.position.y = lerp(donorLyingY, 0.272, uSit);
              heartSphere.position.set(
                lerp(-2.58, -2.20, uSit),
                lerp(0.96, 1.08, uSit),
                0.35,
              );
            }

            const uWards = easeInOut(subProgress(t, 0.30, 0.90));
            if (uWards > 0) {
              for (const w of wards) {
                setObjectOpacity(w.wardGroup, lerp(1, 0.18, uWards));
                w.beaconMat.color.setHex(0x242622);
                w.beaconMat.emissive.setHex(0x111111);
                w.beaconMat.emissiveIntensity = 0.1;
              }
            }
            setEcgState('live', (t * 1.2) % 1);
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_5 — The Prisoner’s Dilemma
// ---------------------------------------------------------------------------

function buildP1_5(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth,
    snapToY,
    createScreenTexture,
    makeLabelCard,
    tintHuman,
    setLighting,
    lerp,
    subProgress,
    easeInOut,
  } = helpers;

  const plinth = makePlinth({ width: 11.6, depth: 7.0, color: 0x363936, rimColor: 0x242622 });
  root.add(plinth);

  // Central glass-block soundproof divider
  const dividerGroup = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x4b515c, roughness: 0.72, metalness: 0.12 });
  const dividerWall = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.3, 4.4), wallMat);
  dividerWall.position.set(0, 1.15, 0);
  dividerWall.castShadow = true;
  dividerWall.receiveShadow = true;
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xa94e42, roughness: 0.6 });
  const dividerTrim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 4.42), trimMat);
  dividerTrim.position.set(0, 2.28, 0);
  const glassStrip = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.72, 3.4),
    new THREE.MeshStandardMaterial({ color: 0xd6ebeb, transparent: true, opacity: 0.36, roughness: 0.15 }),
  );
  glassStrip.position.set(0, 1.45, 0);
  dividerGroup.add(dividerWall, dividerTrim, glassStrip);
  root.add(dividerGroup);

  const cellA = getModel('interrogation_desk_chair');
  cellA.position.set(-2.3, 0, 0);
  snapToY(cellA, 0);
  root.add(cellA);

  const cellB = getModel('interrogation_desk_chair');
  cellB.position.set(2.3, 0, 0);
  snapToY(cellB, 0);
  root.add(cellB);

  const subject = getModel('human_standard');
  tintHuman(subject, { jacket: 0x476b5b, shirt: 0xf4f3ef, pants: 0x242622 });
  subject.position.set(-2.3, 0, 0.58);
  subject.rotation.y = Math.PI;
  clampHeadPose(subject, helpers, { preset: 'sit', pelvisY: 0.532 });
  root.add(subject);

  const partner = getModel('human_standard');
  tintHuman(partner, { jacket: 0x93642f, shirt: 0xf4f3ef, pants: 0x242622 });
  partner.position.set(2.3, 0, 0.58);
  partner.rotation.y = Math.PI;
  clampHeadPose(partner, helpers, { preset: 'sit', pelvisY: 0.532 });
  root.add(partner);

  const coneGeo = new THREE.ConeGeometry(0.68, 0.72, 20, 1, true);
  const coneMatA = new THREE.MeshBasicMaterial({
    color: 0xfde68a,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const coneA = new THREE.Mesh(coneGeo, coneMatA);
  coneA.position.set(-2.0, 1.06, -0.08);
  root.add(coneA);

  const coneMatB = coneMatA.clone();
  const coneB = new THREE.Mesh(coneGeo, coneMatB);
  coneB.position.set(2.6, 1.06, -0.08);
  root.add(coneB);

  // Confession sheet on desk
  const sheetTex = createScreenTexture({
    width: 256,
    height: 192,
    drawFn: (c, w, h) => {
      c.fillStyle = '#f4f3ef';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#666b63';
      c.lineWidth = 4;
      c.strokeRect(8, 8, w - 16, h - 16);
      c.fillStyle = '#242622';
      c.font = '700 22px "Plus Jakarta Sans", sans-serif';
      c.fillText('CONFESSION', 24, 40);
      c.fillStyle = '#666b63';
      for (let y = 66; y <= 130; y += 22) {
        c.fillRect(24, y, w - 48, 4);
      }
      c.fillStyle = '#a94e42';
      c.fillRect(24, 152, 92, 4);
    },
  });
  const sheetMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.30),
    new THREE.MeshStandardMaterial({ map: sheetTex.texture, roughness: 0.85, side: THREE.DoubleSide }),
  );
  sheetMesh.rotation.x = -Math.PI / 2;
  sheetMesh.position.set(-2.3, 0.755, -0.35);
  root.add(sheetMesh);

  const silentCard = makeLabelCard('YOU REMAIN SILENT', {
    width: 2.35,
    height: 0.52,
    bg: '#f4f3ef',
    border: '#476b5b',
    color: '#242622',
    opacity: 0,
  });
  silentCard.position.set(-2.3, 2.2, 0);
  silentCard.visible = false;

  const unknownCard = makeLabelCard('?', {
    width: 0.84,
    height: 0.64,
    font: '700 180px "Plus Jakarta Sans", sans-serif',
    bg: '#242622',
    border: '#93642f',
    color: '#fde68a',
    opacity: 0,
  });
  unknownCard.position.set(2.3, 2.2, 0);
  unknownCard.visible = false;

  const confessCard = makeLabelCard('CONFESSION SIGNED', {
    width: 2.45,
    height: 0.52,
    bg: '#f4f3ef',
    border: '#a94e42',
    color: '#a94e42',
    opacity: 0,
  });
  confessCard.position.set(-2.3, 2.2, 0);
  confessCard.visible = false;

  root.add(silentCard, unknownCard, confessCard);

  const baseLighting = {
    mood: 'bunker',
    accentColor: 0xfde68a,
    accentIntensity: 0.75,
    accentPos: [-2.2, 2.8, 0.5],
  };

  const resetBaseline = () => {
    clampHeadPose(subject, helpers, { preset: 'sit', pelvisY: 0.532 });
    clampHeadPose(partner, helpers, { preset: 'sit', pelvisY: 0.532 });
    coneMatA.opacity = 0.14;
    coneMatB.opacity = 0.14;
    sheetMesh.position.set(-2.3, 0.755, -0.35);
    silentCard.visible = false;
    silentCard.material.opacity = 0;
    unknownCard.visible = false;
    unknownCard.material.opacity = 0;
    confessCard.visible = false;
    confessCard.material.opacity = 0;
    setLighting(baseLighting);
  };

  return {
    cameraPos: [0, 4.1, 8.6],
    cameraTarget: [0, 0.95, 0],
    lighting: baseLighting,
    idle(elapsedSec) {
      coneMatA.opacity = 0.13 + 0.02 * Math.sin(elapsedSec * 11);
      coneMatB.opacity = 0.13 + 0.02 * Math.cos(elapsedSec * 9);
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'You stay silent. Your partner\u2019s decision is still unknown.'
        : 'You confess. Your sentence still depends on your partner.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const u = easeInOut(subProgress(t, 0.1, 0.75));
            clampHeadPose(subject, helpers, {
              preset: 'sit',
              pelvisY: 0.532,
              torsoX: lerp(0, -0.15, u),
              armLX: lerp(-0.35, -0.8, u),
              armLZ: lerp(0, 0.45, u),
              armRX: lerp(-0.35, -0.8, u),
              armRZ: lerp(0, -0.45, u),
            });
            coneMatA.opacity = lerp(0.14, 0.03, u);
            setLighting({
              mood: 'bunker',
              accentColor: 0xfde68a,
              accentIntensity: lerp(0.75, 0.25, u),
              accentPos: [-2.2, 2.8, 0.5],
            });
            silentCard.visible = u > 0.02;
            silentCard.material.opacity = u;
            unknownCard.visible = u > 0.02;
            unknownCard.material.opacity = u;
          } else {
            const u = easeInOut(subProgress(t, 0.15, 0.75));
            sheetMesh.position.z = lerp(-0.35, 0.16, u);
            clampHeadPose(subject, helpers, {
              preset: 'sit',
              pelvisY: 0.532,
              torsoX: lerp(0, 0.28, u),
              headX: lerp(0, 0.22, u),
              armRX: lerp(-0.35, -1.0 + 0.08 * Math.sin(u * 24), u),
            });
            setLighting({
              mood: 'bunker',
              accentColor: 0xfde68a,
              accentIntensity: lerp(0.75, 1.4, u),
              accentPos: [-2.2, 2.8, 0.5],
            });
            confessCard.visible = u > 0.15;
            confessCard.material.opacity = subProgress(u, 0.15, 0.85);
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_6 — The Heinz Dilemma
// ---------------------------------------------------------------------------

function buildP1_6(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth,
    snapToY,
    tintHuman,
    makeParticleBurst,
    lerp,
    subProgress,
    easeInOut,
    easeOutCubic,
  } = helpers;

  const plinth = makePlinth({ width: 10.6, depth: 6.4, color: 0x3b4048, rimColor: 0x242622 });
  root.add(plinth);

  const cabinet = getModel('pharmacy_cabinet');
  cabinet.position.set(0.65, 0, -0.30);
  snapToY(cabinet, 0);
  const glassPane = cabinet.getObjectByName('glass_pane');
  root.add(cabinet);

  const vial = getModel('radium_vial');
  vial.position.set(0.65, 1.100, -0.30);
  snapToY(vial, 1.100);
  const vialRestY = vial.position.y;
  const radiumMats = findMaterialsByName(vial, 'radium_glow');
  root.add(vial);

  const heinz = getModel('human_standard');
  tintHuman(heinz, { jacket: 0x476b5b, pants: 0x242622, shirt: 0xf4f3ef });
  heinz.position.set(-1.25, 0, 0.35);
  heinz.rotation.y = 1.15;
  snapToY(heinz, 0);
  root.add(heinz);

  // Hand anchors inside heinz's armR (crowbar) and armL (vial)
  const crowbarAnchor = new THREE.Object3D();
  crowbarAnchor.position.set(0, -0.38, 0.04);
  const armR = heinz.getObjectByName('armR');
  if (armR) armR.add(crowbarAnchor);

  const vialAnchor = new THREE.Object3D();
  vialAnchor.position.set(0, -0.38, 0.06);
  const armL = heinz.getObjectByName('armL');
  if (armL) armL.add(vialAnchor);

  const crowbar = getModel('crowbar');
  crowbar.rotation.set(0.85, 0.4, -0.3);
  root.add(crowbar);

  const handPos = new THREE.Vector3();
  const vialHandPos = new THREE.Vector3();
  const syncCrowbarToHand = () => {
    heinz.updateMatrixWorld(true);
    crowbarAnchor.getWorldPosition(handPos);
    crowbar.position.copy(handPos);
  };
  syncCrowbarToHand();
  const initialCrowbarPos = crowbar.position.clone();

  const glassShards = makeParticleBurst({
    count: 16,
    color: 0xd6ebeb,
    size: 0.09,
    spread: 1.4,
    speedY: 1.0,
    gravity: 8.5,
    minY: 0.02,
    shape: 'shard',
    origin: [0.65, 1.37, -0.05],
    seed: 606,
    fadeOut: false,
  });
  root.add(glassShards.group);

  const resetBaseline = () => {
    if (glassPane) glassPane.visible = true;
    vial.position.set(0.65, vialRestY, -0.30);
    setObjectOpacity(vial, 1);
    for (const m of radiumMats) m.emissiveIntensity = 0.85;

    heinz.position.set(-1.25, 0, 0.35);
    heinz.rotation.set(0, 1.15, 0);
    clampHeadPose(heinz, helpers, 'stand');
    tintHuman(heinz, { opacity: 1 });

    crowbar.rotation.set(0.85, 0.4, -0.3);
    crowbar.position.copy(initialCrowbarPos);
    setObjectOpacity(crowbar, 1);

    glassShards.update(0);
  };
  resetBaseline();

  return {
    cameraPos: [-0.2, 2.6, 6.8],
    cameraTarget: [0, 1.15, 0],
    lighting: { mood: 'nocturnal', accentColor: 0x34d399, accentIntensity: 1.0, accentPos: [0.6, 1.35, 0.3] },
    idle(elapsedSec) {
      const glow = 0.7 + 0.35 * Math.sin(elapsedSec * 3.0);
      for (const m of radiumMats) {
        m.emissiveIntensity = glow;
      }
      clampHeadPose(heinz, helpers, { armRX: -0.25 + 0.06 * Math.sin(elapsedSec * 2.0) });
      syncCrowbarToHand();
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'The glass breaks. You take the medicine for your wife.'
        : 'You leave the medicine behind the locked window.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const uSwing = easeOutCubic(subProgress(t, 0, 0.30));
            const uGrab = easeInOut(subProgress(t, 0.36, 0.95));

            if (t < 0.36) {
              if (uSwing > 0) {
                heinz.position.x = lerp(-1.25, -0.45, uSwing);
                heinz.position.z = lerp(0.35, 0.22, uSwing);
                const swingAngle = lerp(0, -0.3, subProgress(uSwing, 0, 0.2)) - 1.35 * Math.sin(uSwing * Math.PI * 0.85);
                clampHeadPose(heinz, helpers, { armRX: swingAngle, torsoX: 0.2 * uSwing });
                crowbar.rotation.set(lerp(0.85, 1.25, uSwing), 0.4, lerp(-0.3, -0.4, uSwing));
                syncCrowbarToHand();
              }
            } else {
              const uReach = subProgress(uGrab, 0, 0.35);
              const uFlee = subProgress(uGrab, 0.35, 1.0);
              if (uFlee <= 0) {
                heinz.position.set(-0.45, 0, 0.22);
                heinz.rotation.y = 1.15;
                clampHeadPose(heinz, helpers, {
                  armRX: lerp(-1.2, -1.45, uReach),
                  armLX: lerp(0, -1.2, uReach),
                });
                syncCrowbarToHand();
                heinz.updateMatrixWorld(true);
                vialAnchor.getWorldPosition(vialHandPos);
                vial.position.set(
                  lerp(0.65, vialHandPos.x, uReach),
                  lerp(vialRestY, vialHandPos.y, uReach),
                  lerp(-0.30, vialHandPos.z, uReach),
                );
              } else {
                heinz.rotation.y = lerp(1.15, -Math.PI / 2, Math.min(1, uFlee * 2.5));
                heinz.position.x = lerp(-0.45, -3.15, uFlee);
                heinz.position.z = lerp(0.22, 0.35, uFlee);
                clampHeadPose(heinz, helpers, {
                  preset: 'walk',
                  phase: uFlee * 14,
                  armLX: -1.1,
                });
                syncCrowbarToHand();
                heinz.updateMatrixWorld(true);
                vialAnchor.getWorldPosition(vialHandPos);
                vial.position.copy(vialHandPos);

                const fade = lerp(1, 0.82, subProgress(uFlee, 0.6, 1.0));
                tintHuman(heinz, { opacity: fade });
                setObjectOpacity(vial, fade);
                setObjectOpacity(crowbar, fade);
              }
            }

            if (glassPane) glassPane.visible = t < 0.28;
            if (t >= 0.28) {
              glassShards.update(subProgress(t, 0.28, 0.85));
            }
          } else {
            const uDrop = easeInOut(subProgress(t, 0, 0.38));
            const uLeave = easeInOut(subProgress(t, 0.38, 0.95));

            if (t < 0.38) {
              if (uDrop > 0) {
                clampHeadPose(heinz, helpers, { armRX: lerp(0, 0.15, uDrop) });
                crowbar.position.set(
                  lerp(initialCrowbarPos.x, -0.78, uDrop),
                  lerp(initialCrowbarPos.y, 0.04, uDrop),
                  lerp(initialCrowbarPos.z, 0.58, uDrop),
                );
                crowbar.rotation.set(lerp(0.85, Math.PI / 2, uDrop), 0.4, lerp(-0.3, 0.2, uDrop));
              }
            } else {
              crowbar.position.set(-0.78, 0.04, 0.58);
              crowbar.rotation.set(Math.PI / 2, 0.4, 0.2);
              setObjectOpacity(crowbar, 0.72);

              heinz.rotation.y = lerp(1.15, -Math.PI / 2, Math.min(1, uLeave * 2));
              heinz.position.x = lerp(-1.25, -3.15, uLeave);
              clampHeadPose(heinz, helpers, { preset: 'walk', phase: uLeave * 12, headX: 0.20 });
              tintHuman(heinz, { opacity: lerp(1, 0.78, subProgress(uLeave, 0.55, 1)) });
            }
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_7 — The Experience Machine
// ---------------------------------------------------------------------------

function buildP1_7(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth,
    snapToY,
    makeLabelCard,
    tintHuman,
    setLighting,
    lerp,
    subProgress,
    easeInOut,
    easeOutCubic,
  } = helpers;

  const plinth = makePlinth({ width: 11.2, depth: 6.8 });
  root.add(plinth);

  const vat = getModel('experience_vat');
  vat.position.set(0, 0, 0);
  snapToY(vat, 0);
  root.add(vat);

  const brainCore = vat.getObjectByName('brain_core');
  const capDome = vat.getObjectByName('cap_dome');
  const plugL = vat.getObjectByName('cable_plug_L');
  const plugR = vat.getObjectByName('cable_plug_R');
  const brainGlowMats = findMaterialsByName(brainCore || vat, 'radium_glow');

  const blissBadge = makeLabelCard('BLISS: 99.9%', {
    width: 0.54,
    height: 0.18,
    font: '700 44px "Plus Jakarta Sans", monospace',
    bg: '#161a18',
    border: '#34d399',
    color: '#34d399',
    emissive: 0.55,
  });
  blissBadge.position.set(0, 0.24, 0.692);
  root.add(blissBadge);

  // Left & right floor consoles
  const consoleGeo = new THREE.BoxGeometry(0.68, 0.55, 0.56);
  const consoleMat = new THREE.MeshStandardMaterial({ color: 0x6d7185, roughness: 0.6, metalness: 0.25 });
  const consoleL = new THREE.Mesh(consoleGeo, consoleMat);
  consoleL.position.set(-3.1, 0.275, -0.3);
  consoleL.castShadow = true;
  consoleL.receiveShadow = true;
  const consoleR = new THREE.Mesh(consoleGeo, consoleMat);
  consoleR.position.set(3.1, 0.275, -0.3);
  consoleR.castShadow = true;
  consoleR.receiveShadow = true;
  root.add(consoleL, consoleR);

  // 4 neural cables connecting consoles to cable_plug_L / cable_plug_R, anchored near plinth floor
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x242622, roughness: 0.55, metalness: 0.2 });
  const pivotLPos = new THREE.Vector3(-3.0, 0.03, -0.25);
  const pivotRPos = new THREE.Vector3(3.0, 0.03, -0.25);

  const cableGroupL = new THREE.Group();
  cableGroupL.position.copy(pivotLPos);
  const cableGroupR = new THREE.Group();
  cableGroupR.position.copy(pivotRPos);

  const worldCablePoints = [
    {
      group: cableGroupL,
      origin: pivotLPos,
      pts: [
        new THREE.Vector3(-3.0, 0.52, -0.35),
        new THREE.Vector3(-1.9, 0.16, -0.25),
        new THREE.Vector3(-1.1, 0.95, -0.05),
        new THREE.Vector3(-0.56, 1.40, 0),
      ],
    },
    {
      group: cableGroupL,
      origin: pivotLPos,
      pts: [
        new THREE.Vector3(-3.0, 0.42, -0.15),
        new THREE.Vector3(-1.8, 0.10, 0.20),
        new THREE.Vector3(-1.0, 0.85, 0.08),
        new THREE.Vector3(-0.56, 1.38, 0.04),
      ],
    },
    {
      group: cableGroupR,
      origin: pivotRPos,
      pts: [
        new THREE.Vector3(3.0, 0.52, -0.35),
        new THREE.Vector3(1.9, 0.16, -0.25),
        new THREE.Vector3(1.1, 0.95, -0.05),
        new THREE.Vector3(0.56, 1.40, 0),
      ],
    },
    {
      group: cableGroupR,
      origin: pivotRPos,
      pts: [
        new THREE.Vector3(3.0, 0.42, -0.15),
        new THREE.Vector3(1.8, 0.10, 0.20),
        new THREE.Vector3(1.0, 0.85, 0.08),
        new THREE.Vector3(0.56, 1.38, 0.04),
      ],
    },
  ];

  const cableWorldCurves = worldCablePoints.map((spec) => {
    const localPts = spec.pts.map((p) => p.clone().sub(spec.origin));
    const localCurve = new THREE.CatmullRomCurve3(localPts);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(localCurve, 28, 0.028, 8, false), cableMat);
    mesh.castShadow = true;
    spec.group.add(mesh);
    return new THREE.CatmullRomCurve3(spec.pts);
  });

  const tipAnchorL = new THREE.Object3D();
  tipAnchorL.position.set(-0.56 - pivotLPos.x, 1.40 - pivotLPos.y, 0 - pivotLPos.z);
  cableGroupL.add(tipAnchorL);

  const tipAnchorR = new THREE.Object3D();
  tipAnchorR.position.set(0.56 - pivotRPos.x, 1.40 - pivotRPos.y, 0 - pivotRPos.z);
  cableGroupR.add(tipAnchorR);

  root.add(cableGroupL, cableGroupR);
  const tipTmp = new THREE.Vector3();

  // 6 luminous data beads
  const beadMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const beads = Array.from({ length: 6 }, (_, i) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), beadMat);
    b.visible = false;
    root.add(b);
    return { mesh: b, curve: cableWorldCurves[i % cableWorldCurves.length], offset: (i * 0.28) % 1 };
  });

  // 2 golden euphoria halo rings
  const haloMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xfbbf24,
    emissiveIntensity: 0.85,
    transparent: true,
    opacity: 0,
    roughness: 0.3,
  });
  const halo1 = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.025, 10, 32), haloMat);
  halo1.position.set(0, 1.3, 0);
  halo1.rotation.x = Math.PI / 2 - 0.25;
  halo1.visible = false;
  const halo2 = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.025, 10, 32), haloMat);
  halo2.position.set(0, 1.3, 0);
  halo2.rotation.x = Math.PI / 2 + 0.25;
  halo2.visible = false;
  root.add(halo1, halo2);

  // Reality walker for Option B
  const person = getModel('human_standard');
  tintHuman(person, { jacket: 0x476b5b, shirt: 0xf4f3ef, pants: 0x242622 });
  person.position.set(0.9, 0, 0.2);
  person.rotation.y = 1.1;
  snapToY(person, 0);
  person.visible = false;
  root.add(person);

  const baseLighting = { mood: 'warm', accentColor: 0x34d399, accentIntensity: 0.8, accentPos: [0, 1.4, 0.8] };

  const resetBaseline = () => {
    if (brainCore) {
      brainCore.position.set(0, 1.24, 0);
      brainCore.rotation.set(0, 0, 0);
    }
    if (capDome) capDome.rotation.x = 0;
    cableGroupL.rotation.set(0, 0, 0);
    cableGroupL.scale.set(1, 1, 1);
    cableGroupR.rotation.set(0, 0, 0);
    cableGroupR.scale.set(1, 1, 1);
    if (plugL) {
      plugL.position.set(-0.56, 1.40, 0);
      plugL.rotation.set(0, 0, 0);
    }
    if (plugR) {
      plugR.position.set(0.56, 1.40, 0);
      plugR.rotation.set(0, 0, 0);
    }
    for (const m of brainGlowMats) m.emissiveIntensity = 0.85;
    for (const b of beads) b.mesh.visible = false;
    halo1.visible = false;
    halo2.visible = false;
    halo1.scale.setScalar(1);
    halo2.scale.setScalar(1);
    haloMat.opacity = 0;
    person.visible = false;
    person.position.set(0.9, 0, 0.2);
    person.rotation.set(0, 1.1, 0);
    clampHeadPose(person, helpers, 'stand');
    setLighting(baseLighting);
  };
  resetBaseline();

  return {
    cameraPos: [0, 2.7, 7.2],
    cameraTarget: [0, 1.3, 0],
    lighting: baseLighting,
    idle(elapsedSec) {
      if (brainCore) {
        brainCore.position.y = 1.24 + Math.sin(elapsedSec * 2.2) * 0.05;
        brainCore.rotation.y = Math.sin(elapsedSec * 0.8) * 0.2;
      }
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'You connect to the tank. The imagined life begins.'
        : 'You disconnect and return to the world outside.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const u = easeInOut(t);
            if (brainCore) brainCore.position.y = lerp(1.24, 1.42, u);
            for (const m of brainGlowMats) m.emissiveIntensity = 0.85 + 0.9 * u;

            for (const b of beads) {
              b.mesh.visible = u > 0.02;
              if (b.mesh.visible) {
                const pos = (b.offset + u * 1.6) % 1;
                b.mesh.position.copy(b.curve.getPointAt(pos));
              }
            }

            halo1.visible = u > 0.05;
            halo2.visible = u > 0.05;
            haloMat.opacity = lerp(0, 0.85, u);
            halo1.scale.setScalar(lerp(0.65, 1.12, u));
            halo2.scale.setScalar(lerp(0.65, 1.25, u));
            halo1.rotation.z = u * 2.4;
            halo2.rotation.z = -u * 2.0;

            if (u > 0.01) {
              setLighting({
                mood: 'dusk',
                accentColor: 0xf59e0b,
                accentIntensity: 0.4 + 1.4 * u,
                accentPos: [0, 1.4, 0.8],
              });
            }
          } else {
            const uUnplug = easeInOut(subProgress(t, 0, 0.48));
            const uDome = easeInOut(subProgress(t, 0.35, 0.55));
            const uExit = easeOutCubic(subProgress(t, 0.40, 0.95));

            cableGroupL.scale.set(lerp(1, 0.78, uUnplug), lerp(1, 0.16, uUnplug), 1);
            cableGroupR.scale.set(lerp(1, 0.78, uUnplug), lerp(1, 0.16, uUnplug), 1);
            cableGroupL.updateMatrixWorld(true);
            cableGroupR.updateMatrixWorld(true);

            if (plugL) {
              tipAnchorL.getWorldPosition(tipTmp);
              plugL.position.copy(tipTmp);
              plugL.rotation.z = lerp(0, 0.55, uUnplug);
            }
            if (plugR) {
              tipAnchorR.getWorldPosition(tipTmp);
              plugR.position.copy(tipTmp);
              plugR.rotation.z = lerp(0, -0.55, uUnplug);
            }
            for (const m of brainGlowMats) m.emissiveIntensity = lerp(0.85, 0.15, uUnplug);
            if (capDome) capDome.rotation.x = lerp(0, -1.1, uDome);

            if (uExit > 0.01) {
              person.visible = true;
              person.position.x = lerp(0.85, 2.8, uExit);
              person.position.z = lerp(0.2, 0.6, uExit);
              clampHeadPose(person, helpers, { preset: 'walk', phase: uExit * 10 });
            }

            if (uExit > 0.01) {
              setLighting({
                mood: 'warm',
                accentColor: 0xfff8ee,
                accentIntensity: lerp(0.4, 0.95, uExit),
                accentPos: [2.2, 2.2, 1.0],
              });
            }
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_8 — The Ticking Time Bomb
// ---------------------------------------------------------------------------

function buildP1_8(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth,
    snapToY,
    applyScreenTexture,
    makeLabelCard,
    tintHuman,
    setLighting,
    lerp,
    subProgress,
    easeOutCubic,
  } = helpers;

  const plinth = makePlinth({ width: 10.6, depth: 6.4, color: 0x323532, rimColor: 0x1e201e });
  root.add(plinth);

  const deskChair = getModel('interrogation_desk_chair');
  deskChair.position.set(-1.05, 0, -0.15);
  snapToY(deskChair, 0);
  root.add(deskChair);

  const operative = getModel('human_standard');
  tintHuman(operative, { jacket: 0x6d7185, shirt: 0xf4f3ef, pants: 0x242622 });
  operative.position.set(-1.05, 0, 0.43);
  operative.rotation.y = Math.PI;
  clampHeadPose(operative, helpers, { preset: 'sit', pelvisY: 0.532, torsoX: -0.18 });
  root.add(operative);

  const bomb = getModel('time_bomb_crate');
  bomb.scale.setScalar(1.45);
  bomb.position.set(1.35, 0, 0.45);
  bomb.rotation.y = -0.28;
  snapToY(bomb, 0);
  const beaconNode = bomb.getObjectByName('led_beacon');
  const beaconMats = findMaterialsByName(beaconNode || bomb, 'lamp_glow');
  root.add(bomb);

  let timerText = '04:59';
  const drawTimer = (ctx2d, w, h) => {
    ctx2d.fillStyle = '#110d0d';
    ctx2d.fillRect(0, 0, w, h);
    ctx2d.strokeStyle = '#7f1d1d';
    ctx2d.lineWidth = 6;
    ctx2d.strokeRect(6, 6, w - 12, h - 12);

    ctx2d.fillStyle = '#ef4444';
    ctx2d.font = '700 104px "Plus Jakarta Sans", monospace';
    ctx2d.textAlign = 'center';
    ctx2d.textBaseline = 'middle';
    ctx2d.fillText(timerText, w / 2, h * 0.44);

    ctx2d.fillStyle = '#fca5a5';
    ctx2d.font = '700 26px "Plus Jakarta Sans", monospace';
    ctx2d.fillText('BLAST: 4,000,000', w / 2, h * 0.82);
  };

  const { screenTex: timerTex } = applyScreenTexture(bomb, {
    nodeName: 'timer_screen',
    width: 512,
    height: 224,
    drawFn: drawTimer,
  });

  // 4 steel security shutter bars for Option A
  const shutterGroup = new THREE.Group();
  const barMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.78, roughness: 0.35 });
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.5, 10), barMat);
    bar.position.set(-1.95 + i * 0.6, 1.25, -1.6);
    bar.castShadow = true;
    shutterGroup.add(bar);
  }
  const crossBar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.10, 0.08), barMat);
  crossBar.position.set(-1.05, 2.35, -1.6);
  shutterGroup.add(crossBar);
  shutterGroup.position.y = 2.6;
  shutterGroup.visible = false;
  root.add(shutterGroup);

  const authCard = makeLabelCard('INTERROGATION AUTHORIZED', {
    width: 2.35,
    height: 0.46,
    font: '700 28px "Plus Jakarta Sans", sans-serif',
    bg: '#242622',
    border: '#ef4444',
    color: '#fca5a5',
    opacity: 0,
  });
  authCard.position.set(-1.05, 2.15, -0.2);
  authCard.visible = false;

  const deniedCard = makeLabelCard('DENIED', {
    width: 0.96,
    height: 0.36,
    font: '700 44px "Plus Jakarta Sans", sans-serif',
    bg: '#476b5b',
    border: '#f4f3ef',
    color: '#f4f3ef',
  });
  deniedCard.rotation.x = -Math.PI / 2;
  deniedCard.position.set(-1.05, 0.76, -0.15);
  deniedCard.visible = false;

  const refuseBanner = makeLabelCard('BOUNDARY HOLDS // DENIED', {
    width: 2.35,
    height: 0.46,
    font: '700 28px "Plus Jakarta Sans", sans-serif',
    bg: '#1b2b24',
    border: '#34d399',
    color: '#a7f3d0',
    opacity: 0,
  });
  refuseBanner.position.set(-1.05, 2.15, -0.2);
  refuseBanner.visible = false;

  const blastRingMat = new THREE.MeshBasicMaterial({
    color: 0xa94e42,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const blastRingGeo = new THREE.TorusGeometry(1.0, 0.035, 8, 36);
  blastRingGeo.rotateX(Math.PI / 2);
  const blastRing = new THREE.Mesh(blastRingGeo, blastRingMat);
  blastRing.position.set(1.35, 0.03, 0.45);
  blastRing.visible = false;

  root.add(authCard, deniedCard, refuseBanner, blastRing);

  const baseLighting = { mood: 'bunker', accentColor: 0xa94e42, accentIntensity: 0.7, accentPos: [1.3, 1.5, 1.0] };

  const setTimer = (next) => {
    if (timerText !== next) {
      timerText = next;
      timerTex.update(drawTimer);
    }
  };

  const resetBaseline = () => {
    clampHeadPose(operative, helpers, { preset: 'sit', pelvisY: 0.532, torsoX: -0.18 });
    shutterGroup.position.y = 2.6;
    shutterGroup.visible = false;
    authCard.visible = false;
    authCard.material.opacity = 0;
    deniedCard.visible = false;
    deniedCard.position.set(-1.05, 0.76, -0.15);
    refuseBanner.visible = false;
    refuseBanner.material.opacity = 0;
    blastRing.visible = false;
    blastRing.scale.setScalar(0.5);
    blastRingMat.opacity = 0;
    setTimer('04:59');
    for (const m of beaconMats) m.emissiveIntensity = 0.8;
    setLighting(baseLighting);
  };
  resetBaseline();

  return {
    cameraPos: [0.4, 2.5, 6.2],
    cameraTarget: [0.15, 0.9, 0.1],
    lighting: baseLighting,
    idle(elapsedSec) {
      const blink = Math.sin(elapsedSec * 6) > 0 ? 1.4 : 0.2;
      for (const m of beaconMats) m.emissiveIntensity = blink;
      const head = operative.getObjectByName('head');
      if (head) head.rotation.y = Math.sin(elapsedSec * 1.5) * 0.18;
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'You authorize torture. A reliable code is not guaranteed.'
        : 'You refuse torture. The countdown continues.';

      return {
        outcome,
        draw(t) {
          resetBaseline();
          setTimer(t >= 0.40 ? '04:58' : '04:59');

          if (isA) {
            const uBars = easeOutCubic(subProgress(t, 0, 0.35));
            shutterGroup.visible = uBars > 0.01;
            shutterGroup.position.y = lerp(2.6, 0.0, uBars);

            const uHunch = easeOutCubic(subProgress(t, 0.2, 0.65));
            clampHeadPose(operative, helpers, {
              preset: 'sit',
              pelvisY: 0.532,
              torsoX: lerp(-0.18, 0.35, uHunch),
              headX: lerp(0, 0.26, uHunch),
            });

            if (t > 0.01) {
              setLighting({
                mood: 'bunker',
                accentColor: 0xef4444,
                accentIntensity: 0.7 + 1.2 * Math.abs(Math.sin(t * 16)),
                accentPos: [-0.8, 1.8, 0.8],
              });
            }

            if (t >= 0.40) {
              authCard.visible = true;
              authCard.material.opacity = subProgress(t, 0.40, 0.70);
            }
          } else {
            const uStamp = easeOutCubic(subProgress(t, 0.10, 0.45));
            if (uStamp > 0.01) {
              deniedCard.visible = true;
              deniedCard.position.y = lerp(1.65, 0.76, uStamp);
              refuseBanner.visible = true;
              refuseBanner.material.opacity = uStamp;
            }

            if (t >= 0.40) {
              const uRing = subProgress(t, 0.40, 1.0);
              blastRing.visible = true;
              blastRing.scale.setScalar(lerp(0.5, 2.8, uRing));
              blastRingMat.opacity = lerp(0.85, 0.18, uRing);
            }
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_9 — The Ring of Gyges
// ---------------------------------------------------------------------------

function buildP1_9(ctx) {
  const { getModel, helpers, root } = ctx;
  const {
    makePlinth,
    snapToY,
    tintHuman,
    lerp,
    subProgress,
    easeInOut,
  } = helpers;

  const plinth = makePlinth({ width: 10.0, depth: 6.2 });
  root.add(plinth);

  const pedestalGroup = getModel('gyges_ring_pedestal');
  pedestalGroup.position.set(-0.15, 0, 0);
  snapToY(pedestalGroup, 0);
  root.add(pedestalGroup);

  const goldRing = pedestalGroup.getObjectByName('gold_ring');
  const coinStack = pedestalGroup.getObjectByName('coin_stack');
  const replacedMaterials = new Set();
  const isolateSubNodeMaterials = (sub) => {
    if (!sub) return;
    sub.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      if (Array.isArray(child.material)) {
        child.material = child.material.map((m) => {
          if (!m) return m;
          replacedMaterials.add(m);
          return m.clone();
        });
      } else {
        replacedMaterials.add(child.material);
        child.material = child.material.clone();
      }
    });
  };
  isolateSubNodeMaterials(goldRing);
  isolateSubNodeMaterials(coinStack);
  const activeMaterials = new Set();
  pedestalGroup.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of mats) {
      if (m) activeMaterials.add(m);
    }
  });
  for (const m of replacedMaterials) {
    if (!activeMaterials.has(m) && typeof m.dispose === 'function') {
      m.dispose();
    }
  }
  if (goldRing) goldRing.position.set(0, 1.32, 0);

  const person = getModel('human_standard');
  tintHuman(person, { jacket: 0x476b5b, shirt: 0xf4f3ef, pants: 0x242622 });
  person.position.set(-1.35, 0, 0.25);
  person.rotation.y = 0.65;
  snapToY(person, 0);
  root.add(person);

  const resetBaseline = () => {
    if (goldRing) {
      goldRing.position.set(0, 1.32, 0);
      goldRing.rotation.set(0, 0, 0);
      setObjectOpacity(goldRing, 1);
    }
    if (coinStack) {
      coinStack.position.set(0.78, 0, 0.14);
      setObjectOpacity(coinStack, 1);
    }
    person.position.set(-1.35, 0, 0.25);
    person.rotation.set(0, 0.65, 0);
    clampHeadPose(person, helpers, 'stand');
    tintHuman(person, { opacity: 1 });
  };

  return {
    cameraPos: [0, 2.55, 5.8],
    cameraTarget: [0.1, 1.15, 0],
    lighting: { mood: 'dusk', accentColor: 0xd4a23a, accentIntensity: 0.9, accentPos: [0, 2.1, 1.2] },
    idle(elapsedSec) {
      if (goldRing) {
        goldRing.rotation.y = elapsedSec * 1.2;
        goldRing.position.y = 1.32 + Math.sin(elapsedSec * 2.5) * 0.04;
      }
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'You set the ring down and keep your principles.'
        : 'You vanish. The coins vanish with you.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const uDrop = easeInOut(subProgress(t, 0.15, 0.78));
            const uWalk = easeInOut(subProgress(t, 0.45, 0.95));

            if (goldRing) {
              goldRing.position.y = lerp(1.32, 1.166, uDrop);
              goldRing.rotation.y = 0;
            }
            if (uWalk > 0) {
              person.rotation.y = lerp(0.65, -1.4, Math.min(1, uWalk * 2));
              person.position.x = lerp(-1.35, -2.45, uWalk);
              clampHeadPose(person, helpers, { preset: 'walk', phase: uWalk * 12 });
            }
          } else {
            const uEquip = easeInOut(subProgress(t, 0.05, 0.35));
            const uVanish = subProgress(t, 0.25, 0.85);
            const uCoins = easeInOut(subProgress(t, 0.40, 0.95));

            if (goldRing) {
              goldRing.position.set(
                lerp(0, -0.85, uEquip),
                lerp(1.32, 0.95, uEquip),
                lerp(0, 0.45, uEquip),
              );
              goldRing.rotation.y = lerp(0, Math.PI, uEquip);
            }

            if (uEquip > 0) {
              clampHeadPose(person, helpers, { armRX: -0.95 * Math.sin(uEquip * Math.PI * 0.5) });
            }

            const fade = lerp(1.0, 0.12, uVanish);
            tintHuman(person, { opacity: fade });
            if (goldRing) setObjectOpacity(goldRing, fade);

            if (coinStack && uCoins > 0) {
              coinStack.position.set(
                lerp(0.78, -1.8, uCoins),
                lerp(0, 0.55, uCoins),
                lerp(0.14, 0.25, uCoins),
              );
              setObjectOpacity(coinStack, lerp(1, 0.08, uCoins));
            }
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p1_10 — The Repugnant Conclusion
// ---------------------------------------------------------------------------

function buildInstancedCubicleGrid(THREE, template, maxCount = 72) {
  const group = new THREE.Group();
  template.updateMatrixWorld(true);
  const instancedMeshes = [];

  template.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    const mat = mats[0];
    const inst = new THREE.InstancedMesh(child.geometry, mat, maxCount);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.userData._localMat = child.matrixWorld.clone();
    instancedMeshes.push(inst);
    group.add(inst);
  });

  const dummy = new THREE.Object3D();
  const cols = 4;
  const rows = 6;
  const perTier = cols * rows;
  const spacingX = 1.02;
  const spacingZ = 0.78;
  const cellScale = 0.72;

  for (let i = 0; i < maxCount; i++) {
    const tier = Math.floor(i / perTier);
    const rem = i % perTier;
    const row = Math.floor(rem / cols);
    const col = rem % cols;

    const cx = (col - (cols - 1) / 2) * spacingX;
    const cz = (row - (rows - 1) / 2) * spacingZ;
    const cy = 0.30 + tier * 0.66;

    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(cellScale);
    dummy.updateMatrix();

    for (const inst of instancedMeshes) {
      const combined = dummy.matrix.clone().multiply(inst.userData._localMat);
      inst.setMatrixAt(i, combined);
    }
  }

  for (const inst of instancedMeshes) {
    inst.instanceMatrix.needsUpdate = true;
    inst.count = 24;
  }

  return {
    group,
    setCount(n) {
      const clamped = Math.max(0, Math.min(maxCount, n));
      for (const inst of instancedMeshes) {
        inst.count = clamped;
      }
    },
  };
}

function buildP1_10(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth,
    makeLabelCard,
    tintHuman,
    makeParticleBurst,
    setLighting,
    lerp,
    easeInOut,
  } = helpers;

  const plinth = makePlinth({ width: 12.6, depth: 7.6 });
  root.add(plinth);

  // World A (left)
  const worldA = new THREE.Group();
  worldA.position.set(-2.65, 0, 0);
  const platAMesh = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 0.30, 5.2),
    new THREE.MeshStandardMaterial({ color: 0xf4f3ef, roughness: 0.82 }),
  );
  platAMesh.position.set(0, 0.15, 0);
  platAMesh.receiveShadow = true;
  platAMesh.castShadow = true;
  worldA.add(platAMesh);

  const utopia = getModel('utopia_tree_bench');
  utopia.position.set(0, 0.30, 0);
  worldA.add(utopia);

  const blissSpecs = [
    { pos: [0.36, 0.42, 0.35], rot: -0.3, jacket: 0x93642f },
    { pos: [-0.25, 0.42, 0.65], rot: 0.45, jacket: 0x476b5b },
    { pos: [0.92, 0.42, -0.05], rot: -0.9, jacket: 0xf6efd9 },
  ];
  const blissFigures = blissSpecs.map((spec) => {
    const h = getModel('human_standard');
    tintHuman(h, { jacket: spec.jacket, shirt: 0xf4f3ef, pants: 0x6d7185 });
    h.scale.setScalar(0.78);
    h.position.set(...spec.pos);
    h.rotation.y = spec.rot;
    clampHeadPose(h, helpers, { armLX: -0.6, armRX: -0.6 });
    worldA.add(h);
    return h;
  });
  root.add(worldA);

  // World Z (right)
  const worldZ = new THREE.Group();
  worldZ.position.set(2.65, 0, 0);
  const platZMesh = new THREE.Mesh(
    new THREE.BoxGeometry(4.6, 0.30, 5.2),
    new THREE.MeshStandardMaterial({ color: 0xd6d5ce, roughness: 0.88 }),
  );
  platZMesh.position.set(0, 0.15, 0);
  platZMesh.receiveShadow = true;
  platZMesh.castShadow = true;
  worldZ.add(platZMesh);

  const cubicleTemplate = getModel('cubicle_desk');
  const cubicleGrid = buildInstancedCubicleGrid(THREE, cubicleTemplate, 72);
  worldZ.add(cubicleGrid.group);
  root.add(worldZ);

  // Frosted veils
  const veilGeo = new THREE.BoxGeometry(4.6, 3.2, 5.4);
  const veilAMat = new THREE.MeshStandardMaterial({
    color: 0xdeded8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const veilA = new THREE.Mesh(veilGeo, veilAMat);
  veilA.position.set(-2.65, 1.6, 0);
  veilA.visible = false;

  const veilZMat = veilAMat.clone();
  const veilZ = new THREE.Mesh(veilGeo, veilZMat);
  veilZ.position.set(2.65, 1.6, 0);
  veilZ.visible = false;
  root.add(veilA, veilZ);

  const cardA = makeLabelCard('WORLD A: 10M ECSTATIC', {
    width: 3.1,
    height: 0.48,
    bg: '#f4f3ef',
    border: '#476b5b',
    color: '#242622',
  });
  cardA.position.set(-2.65, 0.32, 3.15);
  cardA.rotation.x = -0.35;

  const cardZ = makeLabelCard('WORLD Z: 100T POTATOES', {
    width: 3.3,
    height: 0.48,
    bg: '#f4f3ef',
    border: '#6d7185',
    color: '#242622',
  });
  cardZ.position.set(2.65, 0.32, 3.15);
  cardZ.rotation.x = -0.35;
  root.add(cardA, cardZ);

  const goldSparkles = makeParticleBurst({
    count: 18,
    color: 0xf59e0b,
    size: 0.08,
    spread: 1.8,
    speedY: 2.3,
    gravity: 1.4,
    minY: 0.45,
    origin: [-2.65, 1.2, 0],
    seed: 1010,
  });
  root.add(goldSparkles.group);

  const baseLighting = { mood: 'warm', accentColor: 0xf59e0b, accentIntensity: 0.65, accentPos: [-2.6, 2.8, 1.2] };

  const resetBaseline = () => {
    worldA.position.y = 0;
    worldZ.position.y = 0;
    cubicleGrid.setCount(24);
    veilA.visible = false;
    veilAMat.opacity = 0;
    veilZ.visible = false;
    veilZMat.opacity = 0;
    goldSparkles.update(0);
    for (const h of blissFigures) {
      clampHeadPose(h, helpers, { armLX: -0.6, armRX: -0.6 });
    }
    setLighting(baseLighting);
  };
  resetBaseline();

  return {
    cameraPos: [0, 4.9, 9.4],
    cameraTarget: [0, 0.95, 0],
    lighting: baseLighting,
    idle(elapsedSec) {
      for (let i = 0; i < blissFigures.length; i++) {
        clampHeadPose(blissFigures[i], helpers, {
          armLX: -0.65 + 0.18 * Math.sin(elapsedSec * 2.2 + i),
          armRX: -0.65 + 0.18 * Math.cos(elapsedSec * 2.2 + i),
        });
      }
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'World A takes shape: fewer people, richer lives.'
        : 'World Z fills up: vast numbers, barely tolerable lives.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          const u = easeInOut(t);
          if (isA) {
            worldA.position.y = lerp(0, 0.38, u);
            worldZ.position.y = -0.18 * u;
            veilZ.visible = u > 0.01;
            veilZMat.opacity = lerp(0, 0.80, u);
            for (const h of blissFigures) {
              clampHeadPose(h, helpers, u > 0.4 ? 'cheer' : { armLX: -0.6, armRX: -0.6 });
            }
            goldSparkles.update(t);
            if (u > 0.01) {
              setLighting({
                mood: 'warm',
                accentColor: 0xf59e0b,
                accentIntensity: 0.65 + 0.9 * u,
                accentPos: [-2.6, lerp(2.8, 3.0, u), lerp(1.2, 1.5, u)],
              });
            }
          } else {
            veilA.visible = u > 0.01;
            veilAMat.opacity = lerp(0, 0.80, u);
            cubicleGrid.setCount(Math.round(lerp(24, 72, u)));
            if (u > 0.01) {
              setLighting({
                mood: 'corporate',
                accentColor: 0x94a3b8,
                accentIntensity: 0.6 + 0.7 * u,
                accentPos: [2.6, 3.2, 1.5],
              });
            }
          }
        },
      };
    },
  };
}

const scenesP1 = {
  p1_1: buildP1_1,
  p1_2: buildP1_2,
  p1_3: buildP1_3,
  p1_4: buildP1_4,
  p1_5: buildP1_5,
  p1_6: buildP1_6,
  p1_7: buildP1_7,
  p1_8: buildP1_8,
  p1_9: buildP1_9,
  p1_10: buildP1_10,
};

export { scenesP1 };
export default scenesP1;
