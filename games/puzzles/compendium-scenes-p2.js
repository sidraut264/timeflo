/**
 * Deck II (p2_1 - p2_10) 3D diorama scene builders for The Existential Compendium.
 * Synchronous builders consuming ctx.getModel(name) and ctx.helpers from compendium-3d.js.
 */

function extractProp(pack, name) {
  const prop = pack.getObjectByName(name);
  if (!prop) {
    throw new Error(`compendium-scenes-p2: missing sub-prop "${name}" in GLB pack`);
  }
  prop.position.set(0, 0, 0);
  prop.rotation.set(0, 0, 0);
  prop.scale.set(1, 1, 1);
  return prop;
}

function markGeo(geo) {
  if (geo && geo.userData) {
    geo.userData.isGlbTemplateGeometry = false;
  }
  return geo;
}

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

function setObjectOpacity(obj, opacity) {
  if (!obj) return;
  recordBaseOpacity(obj);
  const f = Number.isFinite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1;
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

function isolateMaterials(obj) {
  if (!obj) return obj;
  const matMap = new Map();
  const cloneMat = (src) => {
    if (!src) return src;
    if (matMap.has(src)) return matMap.get(src);
    const copy = src.clone();
    copy.userData = { ...src.userData };
    matMap.set(src, copy);
    return copy;
  };
  obj.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    child.material = Array.isArray(child.material)
      ? child.material.map(cloneMat)
      : cloneMat(child.material);
  });
  return obj;
}

function setLampGlowColor(switchBox, hexColor) {
  const lamp = switchBox?.getObjectByName('signal_lamp');
  if (!lamp) return;
  lamp.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat) continue;
      const slot = mat.userData?.materialName || mat.name || '';
      if (slot === 'lamp_glow') {
        mat.color.setHex(hexColor);
        mat.emissive.setHex(hexColor);
        mat.needsUpdate = true;
      }
    }
  });
}

function makeSimpleBox(THREE, w, h, d, color, opts = {}) {
  const geo = markGeo(new THREE.BoxGeometry(w, h, d));
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.78,
    metalness: opts.metalness ?? 0.05,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  return mesh;
}

function makeAcousticRings(THREE, count, baseRadius, tubeRadius, color) {
  const rings = [];
  for (let i = 0; i < count; i++) {
    const geo = markGeo(new THREE.TorusGeometry(baseRadius, tubeRadius, 8, 28));
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.35,
      roughness: 0.4,
      metalness: 0.05,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = false;
    rings.push(mesh);
  }
  return rings;
}

// ---------------------------------------------------------------------------
// p2_1 — The Existential Elevator
// ---------------------------------------------------------------------------
function buildP2_1(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth, snapToY, poseHuman, tintHuman, applyScreenTexture,
    makeLabelCard, lerp, subProgress, easeInOut,
  } = helpers;

  root.add(makePlinth({ width: 9.2, depth: 5.8 }));

  const cabin = getModel('elevator_cabin');
  snapToY(cabin, 0);
  const doorL = cabin.getObjectByName('door_L');
  const doorR = cabin.getObjectByName('door_R');
  if (doorL) doorL.position.x = -1.08;
  if (doorR) doorR.position.x = 1.08;
  root.add(cabin);

  let currentFloorText = 'FL 07 // STALL';
  let currentFloorColor = '#f59e0b';
  const drawFloorDisplay = (c, w, h, text, color, dim = 1) => {
    c.fillStyle = '#141715';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#4a4e49';
    c.lineWidth = 4;
    c.strokeRect(4, 4, w - 8, h - 8);
    c.globalAlpha = dim;
    c.fillStyle = color;
    c.font = '700 50px "Space Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 2);
    c.globalAlpha = 1;
  };
  const { screenTex } = applyScreenTexture(cabin, {
    nodeName: 'floor_display',
    width: 512,
    height: 128,
    drawFn: (c, w, h) => drawFloorDisplay(c, w, h, currentFloorText, currentFloorColor, 1),
  });

  const you = getModel('human_standard');
  tintHuman(you, { jacket: 0x476b5b, shirt: 0xf4f3ef, pants: 0x242622, shoes: 0x1e201e });
  you.position.set(-0.42, 0.06, 0.08);
  you.rotation.y = 0.12;
  poseHuman(you, 'stand');
  snapToY(you, 0.06);
  root.add(you);

  const davina = getModel('human_standard');
  tintHuman(davina, { jacket: 0x93642f, shirt: 0xf6efd9, pants: 0x3b4048, shoes: 0x242622 });
  davina.position.set(0.54, 0.06, 0.05);
  davina.rotation.y = -0.35;
  poseHuman(davina, 'stand');
  snapToY(davina, 0.06);
  root.add(davina);

  const coughRings = makeAcousticRings(THREE, 2, 0.16, 0.014, 0xa94e42);
  coughRings.forEach((ring, idx) => {
    const phase = idx * 0.5;
    ring.position.set(0.38, 1.48, 0.21);
    ring.rotation.y = -0.35;
    ring.scale.setScalar(0.6 + 1.1 * phase);
    ring.material.opacity = 0.7 * (1 - phase);
    root.add(ring);
  });

  const chatCard = makeLabelCard('“Lovely weather…”', {
    width: 1.65,
    height: 0.4,
    bg: '#f4f3ef',
    border: '#476b5b',
    color: '#242622',
    font: '700 32px "Plus Jakarta Sans", sans-serif',
    opacity: 0,
  });
  chatCard.position.set(0.02, 1.88, 1.08);
  chatCard.visible = false;
  root.add(chatCard);

  const certLabel = makeLabelCard('FLOOR 12 // STALL', {
    width: 1.5,
    height: 0.36,
    bg: '#242622',
    border: '#f59e0b',
    color: '#f59e0b',
    font: '700 28px "Space Mono", monospace',
    opacity: 0,
  });
  certLabel.position.set(-0.62, 1.96, 1.08);
  certLabel.visible = false;
  root.add(certLabel);

  return {
    cameraPos: [0, 2.1, 6.0],
    cameraTarget: [0, 1.2, 0],
    lighting: { mood: 'corporate', accentColor: 0xe2e8f0, accentIntensity: 0.7, accentPos: [0, 2.2, 0.2] },
    idle(elapsedSec) {
      coughRings.forEach((ring, idx) => {
        const phase = (elapsedSec * 0.85 + idx * 0.5) % 1;
        ring.scale.setScalar(0.6 + 1.2 * phase);
        ring.material.opacity = 0.7 * (1 - phase);
      });
      const flicker = 0.82 + 0.18 * Math.sin(elapsedSec * 9);
      screenTex.update((c, w, h) => drawFloorDisplay(c, w, h, currentFloorText, currentFloorColor, flicker));
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'You edge away and stare at the floor indicator.'
        : 'You fill the stalled elevator with weekend small talk.';
      let lastIsFl12 = null;

      return {
        outcome,
        draw(t) {
          if (isA) {
            const u = easeInOut(subProgress(t, 0, 0.55));
            you.position.x = lerp(-0.42, -0.58, u);
            you.rotation.y = lerp(0.12, -0.32, u);
            // Keep headX within +/-0.30 rad so neck has zero gap
            poseHuman(you, {
              preset: 'stand',
              headX: lerp(0, -0.26, u),
              headY: lerp(0, -0.28, u),
              armLZ: 0.02 * u,
              armRZ: -0.02 * u,
            });
            snapToY(you, 0.06);

            const isFl12 = t >= 0.45;
            if (isFl12 !== lastIsFl12) {
              lastIsFl12 = isFl12;
              currentFloorText = isFl12 ? 'FL 12 // STALL' : 'FL 07 // STALL';
              currentFloorColor = isFl12 ? '#ef4444' : '#f59e0b';
              screenTex.update((c, w, h) => drawFloorDisplay(c, w, h, currentFloorText, currentFloorColor, 1));
            }

            const uCard = subProgress(t, 0.45, 0.75);
            certLabel.visible = uCard > 0.01;
            certLabel.material.opacity = uCard;
            chatCard.visible = false;
            poseHuman(davina, 'stand');
            snapToY(davina, 0.06);
            const ringOp = lerp(0.7, 0.55, subProgress(t, 0, 0.1));
            coughRings.forEach((ring, idx) => {
              const phase = (t * 2.2 + idx * 0.5) % 1;
              ring.scale.setScalar(0.6 + 1.1 * phase);
              ring.material.opacity = ringOp * (1 - phase);
            });
          } else {
            if (lastIsFl12 !== false) {
              lastIsFl12 = false;
              currentFloorText = 'FL 07 // STALL';
              currentFloorColor = '#f59e0b';
              screenTex.update((c, w, h) => drawFloorDisplay(c, w, h, currentFloorText, currentFloorColor, 1));
            }
            const u = easeInOut(subProgress(t, 0, 0.6));
            you.position.x = lerp(-0.42, -0.3, u);
            you.rotation.y = lerp(0.12, 0.54, u);
            poseHuman(you, {
              preset: 'stand',
              headY: lerp(0, 0.22, u),
              headX: lerp(0, -0.08, u),
              armRX: -0.85 * Math.sin(Math.PI * subProgress(t, 0.15, 0.85)),
              armRZ: -0.2 * u,
            });
            snapToY(you, 0.06);

            poseHuman(davina, {
              preset: 'stand',
              headX: 0.14 * Math.sin(t * 14),
            });
            snapToY(davina, 0.06);

            const uChat = easeInOut(subProgress(t, 0.2, 0.65));
            chatCard.visible = uChat > 0.01;
            chatCard.position.y = lerp(1.88, 1.96, uChat);
            chatCard.material.opacity = uChat;
            certLabel.visible = false;

            const ringScale = lerp(1.1, 0.9, Math.min(1, t * 4));
            const ringOp = lerp(0.7, 0.4, subProgress(t, 0, 0.1));
            coughRings.forEach((ring, idx) => {
              const phase = (t * 1.8 + idx * 0.5) % 1;
              ring.scale.setScalar(0.6 + ringScale * phase);
              ring.material.opacity = ringOp * (1 - phase) * (1 - 0.5 * uChat);
            });
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_2 — Trolley Problem: Corporate Edition
// ---------------------------------------------------------------------------
function buildP2_2(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth, makeTrackSpline, snapToY, poseHuman, tintHuman,
    makeLabelCard, makeParticleBurst, lerp, subProgress, easeInOut, easeOutCubic,
  } = helpers;

  root.add(makePlinth({ width: 12.8, depth: 7.8, color: 0xe6e8e4 }));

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

  // Background corporate cubicle markers
  const cubMain = getModel('cubicle_desk');
  cubMain.scale.setScalar(0.62);
  cubMain.position.set(5.0, 0, -2.6);
  cubMain.rotation.y = -0.3;
  snapToY(cubMain, 0);
  root.add(cubMain);

  const cubSide = getModel('cubicle_desk');
  cubSide.scale.setScalar(0.62);
  cubSide.position.set(4.9, 0, 2.95);
  cubSide.rotation.y = -2.6;
  snapToY(cubSide, 0);
  root.add(cubSide);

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
  const pantograph = tram.getObjectByName('pantograph');
  if (pantograph) pantograph.visible = false;
  root.add(tram);

  const roofSocket = tram.getObjectByName('roof_sign_socket') || tram;
  const roofSign = makeLabelCard('Q3 SYNERGY', {
    width: 1.4,
    height: 0.38,
    bg: '#242622',
    border: '#94a3b8',
    color: '#f6efd9',
    font: '700 30px "Space Mono", monospace',
  });
  roofSign.position.set(0, 0.24, 0);
  roofSocket.add(roofSign);

  const wheelsFront = tram.getObjectByName('wheels_front');
  const wheelsRear = tram.getObjectByName('wheels_rear');

  const switchBox = getModel('switch_lever');
  switchBox.position.set(-0.6, 0, 1.35);
  snapToY(switchBox, 0);
  setLampGlowColor(switchBox, 0xf59e0b);
  const leverArm = switchBox.getObjectByName('lever_arm');
  if (leverArm) leverArm.rotation.z = 0.45;
  root.add(switchBox);

  const committeeCard = makeLabelCard('SEND TO COMMITTEE', {
    width: 1.75,
    height: 0.36,
    bg: '#f4f3ef',
    border: '#476b5b',
    color: '#242622',
    font: '700 22px "Space Mono", monospace',
  });
  committeeCard.position.set(-0.6, 0.22, 1.95);
  committeeCard.rotation.x = -0.35;
  root.add(committeeCard);

  const bystander = getModel('human_standard');
  tintHuman(bystander, { jacket: 0x476b5b, shirt: 0xf4f3ef, pants: 0x242622 });
  bystander.position.set(-1.18, 0, 1.45);
  bystander.rotation.y = 0.9;
  poseHuman(bystander, 'stand');
  snapToY(bystander, 0);
  root.add(bystander);

  const interns = [];
  const internU = [0.64, 0.71, 0.78, 0.85, 0.92];
  for (let i = 0; i < internU.length; i++) {
    const s = mainTrack.sample(internU[i]);
    const w = getModel('human_standard');
    tintHuman(w, { jacket: 0x6d7185, shirt: 0xf6efd9, pants: 0x3b4048 });
    w.position.set(s.position.x, 0, s.position.z);
    w.rotation.y = s.yaw;
    poseHuman(w, { preset: 'lie', snapToGround: true, targetY: 0.08 });
    root.add(w);
    interns.push({ mesh: w, sample: s });
  }

  const vpSample = sideSpline.sample(0.8);
  const vp = getModel('human_standard');
  tintHuman(vp, { jacket: 0x242622, shirt: 0x93642f, pants: 0x1a1c19 });
  vp.position.set(vpSample.position.x, 0, vpSample.position.z);
  vp.rotation.y = vpSample.yaw;
  poseHuman(vp, { preset: 'lie', snapToGround: true, targetY: 0.08 });
  root.add(vp);

  const briefcase = makeSimpleBox(THREE, 0.28, 0.22, 0.09, 0x93642f, { roughness: 0.45, metalness: 0.35 });
  const vpArmR = vp.getObjectByName('armR');
  briefcase.position.set(0, -0.44, 0.08);
  if (vpArmR) vpArmR.add(briefcase);
  else root.add(briefcase);

  const internsLabel = makeLabelCard('5 INTERNS', {
    width: 1.5,
    height: 0.38,
    bg: '#f4f3ef',
    border: '#6d7185',
    color: '#242622',
    font: '700 28px "Space Mono", monospace',
  });
  internsLabel.position.set(3.45, 1.25, -2.0);
  internsLabel.rotation.x = -0.3;
  root.add(internsLabel);

  const vpLabel = makeLabelCard('1 SENIOR VP', {
    width: 1.55,
    height: 0.38,
    bg: '#f4f3ef',
    border: '#93642f',
    color: '#242622',
    font: '700 28px "Space Mono", monospace',
  });
  vpLabel.position.set(3.2, 1.25, 2.55);
  vpLabel.rotation.x = -0.3;
  root.add(vpLabel);

  const retroCard = makeLabelCard('45-MIN RETROSPECTIVE', {
    width: 2.35,
    height: 0.44,
    bg: '#a94e42',
    border: '#242622',
    color: '#f4f3ef',
    font: '700 26px "Space Mono", monospace',
    opacity: 0,
  });
  retroCard.position.set(-1.18, 3.0, 1.45);
  retroCard.visible = false;
  root.add(retroCard);

  const stockCard = makeLabelCard('STOCK +18%', {
    width: 1.65,
    height: 0.42,
    bg: '#476b5b',
    border: '#f4f3ef',
    color: '#f4f3ef',
    font: '700 30px "Space Mono", monospace',
    opacity: 0,
  });
  stockCard.position.set(vpSample.position.x, 2.05, vpSample.position.z);
  stockCard.visible = false;
  root.add(stockCard);

  const internBursts = interns.map((it, idx) => {
    const b = makeParticleBurst({
      count: 10,
      color: 0xa94e42,
      size: 0.06,
      spread: 0.9,
      speedY: 1.6,
      minY: 0.05,
      seed: 220 + idx,
      origin: [it.sample.position.x, 0.25, it.sample.position.z],
    });
    root.add(b.group);
    return b;
  });

  const vpBurst = makeParticleBurst({
    count: 14,
    color: 0x93642f,
    size: 0.065,
    spread: 1.0,
    speedY: 2.0,
    minY: 0.05,
    seed: 229,
    origin: [vpSample.position.x, 0.25, vpSample.position.z],
  });
  root.add(vpBurst.group);

  const resetBaseline = () => {
    tram.position.set(startSample.position.x, 0.08, startSample.position.z);
    tram.rotation.y = startSample.yaw;
    if (wheelsFront) wheelsFront.rotation.z = 0;
    if (wheelsRear) wheelsRear.rotation.z = 0;
    if (leverArm) leverArm.rotation.z = 0.45;
    setLampGlowColor(switchBox, 0xf59e0b);

    bystander.position.set(-1.18, 0, 1.45);
    bystander.rotation.set(0, 0.9, 0);
    poseHuman(bystander, 'stand');
    snapToY(bystander, 0);

    interns.forEach((it, idx) => {
      it.mesh.position.set(it.sample.position.x, 0, it.sample.position.z);
      it.mesh.rotation.set(0, it.sample.yaw, 0);
      poseHuman(it.mesh, { preset: 'lie', snapToGround: true, targetY: 0.08 });
      setObjectOpacity(it.mesh, 1);
      internBursts[idx].update(0);
    });

    vp.position.set(vpSample.position.x, 0, vpSample.position.z);
    vp.rotation.set(0, vpSample.yaw, 0);
    poseHuman(vp, { preset: 'lie', snapToGround: true, targetY: 0.08 });
    setObjectOpacity(vp, 1);
    briefcase.position.y = -0.44;
    vpBurst.update(0);

    retroCard.visible = false;
    stockCard.visible = false;
  };
  resetBaseline();

  return {
    cameraPos: [0, 7.4, 10.6],
    cameraTarget: [0.3, 0.6, 0],
    lighting: { mood: 'corporate', accentColor: 0x94a3b8, accentIntensity: 0.55, accentPos: [0, 3.2, 2.0] },
    idle(elapsedSec) {
      tram.position.y = 0.08 + Math.sin(elapsedSec * 7) * 0.008;
      const head = bystander.getObjectByName('head');
      if (head) head.rotation.y = Math.sin(elapsedSec * 1.4) * 0.25;
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'Five interns saved. One VP lost. Your calendar gains a retrospective.'
        : 'Five interns lost. The VP and your calendar are untouched.';

      return {
        outcome,
        draw(t) {
          resetBaseline();

          if (isA) {
            const uLever = easeOutCubic(subProgress(t, 0, 0.18));
            if (uLever > 0) {
              poseHuman(bystander, {
                preset: 'stand',
                armRX: -1.15 * Math.sin(Math.PI * uLever),
              });
              snapToY(bystander, 0);
            }
            if (leverArm) leverArm.rotation.z = lerp(0.45, -0.45, uLever);
            setLampGlowColor(switchBox, t > 0.14 ? 0x476b5b : 0xf59e0b);

            const uTram = easeInOut(subProgress(t, 0.18, 0.92));
            if (uTram > 0) {
              const s = sideSpline.sample(lerp(sideStartU, 0.92, uTram));
              tram.position.set(s.position.x, 0.08, s.position.z);
              tram.rotation.y = s.yaw;
              if (wheelsFront) wheelsFront.rotation.z = -uTram * 48;
              if (wheelsRear) wheelsRear.rotation.z = -uTram * 48;
            }

            const uHit = subProgress(t, 0.66, 0.84);
            if (uHit > 0) {
              const push = easeOutCubic(uHit) * 0.5;
              vp.position.set(
                vpSample.position.x + vpSample.tangent.x * push,
                0,
                vpSample.position.z + vpSample.tangent.z * push,
              );
              poseHuman(vp, { preset: 'lie', snapToGround: true, targetY: 0.08 });
              setObjectOpacity(vp, lerp(1, 0.16, uHit));
              briefcase.position.y = lerp(-0.44, 0.85, uHit);
              vpBurst.update(uHit);
            }

            const uCheer = easeOutCubic(subProgress(t, 0.75, 0.95));
            if (uCheer > 0) {
              interns.forEach((it) => {
                poseHuman(it.mesh, uCheer > 0.5 ? 'cheer' : 'stand');
                it.mesh.rotation.x = lerp(-Math.PI / 2, 0, uCheer);
                snapToY(it.mesh, 0.08);
              });
            }

            const uRetro = easeOutCubic(subProgress(t, 0.55, 0.88));
            retroCard.visible = uRetro > 0.01;
            retroCard.position.y = lerp(3.0, 2.18, uRetro);
            retroCard.material.opacity = uRetro;
          } else {
            const uStep = easeOutCubic(subProgress(t, 0, 0.2));
            if (uStep > 0) {
              bystander.position.z = lerp(1.45, 1.82, uStep);
              poseHuman(bystander, {
                preset: 'stand',
                torsoX: 0.28 * uStep,
                headX: 0.30 * uStep,
                armLX: 0.1 * uStep,
                armRX: 0.1 * uStep,
              });
              snapToY(bystander, 0);
            }

            const uTram = easeInOut(subProgress(t, 0.18, 0.92));
            if (uTram > 0) {
              const s = mainTrack.sample(lerp(0.14, 0.94, uTram));
              tram.position.set(s.position.x, 0.08, s.position.z);
              tram.rotation.y = s.yaw;
              if (wheelsFront) wheelsFront.rotation.z = -uTram * 48;
              if (wheelsRear) wheelsRear.rotation.z = -uTram * 48;
            }

            interns.forEach((it, idx) => {
              const uHit = subProgress(t, 0.54 + idx * 0.045, 0.7 + idx * 0.045);
              if (uHit > 0) {
                const push = easeOutCubic(uHit) * 0.45;
                it.mesh.position.set(
                  it.sample.position.x + it.sample.tangent.x * push,
                  0,
                  it.sample.position.z + it.sample.tangent.z * push,
                );
                poseHuman(it.mesh, { preset: 'lie', snapToGround: true, targetY: 0.08 });
                setObjectOpacity(it.mesh, lerp(1, 0.15, uHit));
                internBursts[idx].update(uHit);
              }
            });

            const uVpRise = easeOutCubic(subProgress(t, 0.65, 0.92));
            if (uVpRise > 0) {
              poseHuman(vp, {
                preset: 'stand',
                armRX: lerp(0, -2.25, uVpRise),
              });
              vp.rotation.x = lerp(-Math.PI / 2, 0, uVpRise);
              snapToY(vp, 0.08);
            }
            stockCard.visible = uVpRise > 0.01;
            stockCard.position.y = lerp(1.9, 2.35, uVpRise);
            stockCard.material.opacity = uVpRise;
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_3 — The Sterile Waiting Room
// ---------------------------------------------------------------------------
function buildP2_3(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth, snapToY, poseHuman, tintHuman, applyScreenTexture,
    makeLabelCard, makeParticleBurst, lerp, subProgress, easeInOut,
  } = helpers;

  root.add(makePlinth({ width: 11.4, depth: 6.8 }));

  const pack = getModel('lounge_sofa_tv');
  const sofa = extractProp(pack, 'sofa');
  sofa.position.set(0.2, 0, -0.4);
  snapToY(sofa, 0);
  root.add(sofa);

  const sideTable = extractProp(pack, 'side_table');
  sideTable.position.set(-1.35, 0, -0.2);
  snapToY(sideTable, 0);
  root.add(sideTable);

  const remote = extractProp(pack, 'remote_control');
  remote.position.set(-1.35, 0.53, -0.15);
  snapToY(remote, 0.53);
  root.add(remote);

  const magazine = extractProp(pack, 'magazine');
  magazine.position.set(0.25, 0.72, -0.02);
  magazine.rotation.x = 0.55;
  root.add(magazine);

  const tvFrame = extractProp(pack, 'tv_frame');
  tvFrame.position.set(-2.55, 0, -1.2);
  tvFrame.rotation.y = 0.45;
  snapToY(tvFrame, 0);
  root.add(tvFrame);

  let tvVolText = 'VOL: 88%';
  let tvBgColor = '#7f1d1d';
  let tvAccentColor = '#f87171';
  const drawTvScreen = (c, w, h, volText, bgColor, accent) => {
    c.fillStyle = bgColor;
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#f4f3ef';
    c.fillRect(24, 24, w - 48, 62);
    c.fillStyle = '#242622';
    c.font = '700 32px "Space Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('HOME SHOPPING // LIVE', w / 2, 55);

    c.fillStyle = accent;
    c.font = '700 66px "Space Mono", monospace';
    c.fillText(volText, w / 2, h * 0.57);

    // Volume bars
    const activeBars = volText === 'MUTED' ? 0 : 9;
    for (let i = 0; i < 10; i++) {
      c.fillStyle = i < activeBars ? accent : '#374151';
      c.fillRect(46 + i * 43, h - 54, 32, 26);
    }
  };
  const tvScreenNode = tvFrame.getObjectByName('tv_screen') || tvFrame;
  const { screenTex: tvTex } = applyScreenTexture(tvScreenNode, {
    nodeName: 'tv_screen',
    width: 512,
    height: 288,
    drawFn: (c, w, h) => drawTvScreen(c, w, h, tvVolText, tvBgColor, tvAccentColor),
  });

  // Overhead fluorescent light bar
  const fluorBar = makeSimpleBox(THREE, 2.8, 0.08, 0.24, 0xf8fafc, { castShadow: false });
  fluorBar.material.emissive = new THREE.Color(0xe2f5f0);
  fluorBar.material.emissiveIntensity = 0.65;
  fluorBar.position.set(0, 2.38, -0.4);
  root.add(fluorBar);

  // Seated grandma (pelvisY = 0.502 flush on 0.430 cushion)
  const grandma = getModel('human_standard');
  tintHuman(grandma, { jacket: 0x6d7185, shirt: 0xf4f3ef, pants: 0x3b4048, hair: 0xd6d5ce });
  grandma.position.set(-0.42, 0, -0.35);
  poseHuman(grandma, { preset: 'sit', pelvisY: 0.502, headX: 0.24 });
  root.add(grandma);

  // You seated center (pelvisY = 0.502 flush on 0.430 cushion)
  const you = getModel('human_standard');
  tintHuman(you, { jacket: 0x476b5b, shirt: 0xf6efd9, pants: 0x242622 });
  you.position.set(0.25, 0, -0.35);
  poseHuman(you, { preset: 'sit', pelvisY: 0.502, armLX: -0.65, armRX: -0.65 });
  root.add(you);

  // Speakerphone guy
  const guy = getModel('human_standard');
  tintHuman(guy, { jacket: 0x93642f, shirt: 0xf6efd9, pants: 0x242622 });
  guy.position.set(1.65, 0, 0.35);
  guy.rotation.y = -0.75;
  poseHuman(guy, { preset: 'stand', armRX: -0.95, armRZ: -0.15 });
  snapToY(guy, 0);
  root.add(guy);

  const guyPhone = getModel('smartphone');
  guyPhone.scale.setScalar(0.65);
  const guyArmR = guy.getObjectByName('armR');
  if (guyArmR) {
    guyPhone.position.set(0, -0.46, 0.12);
    guyPhone.rotation.x = -0.75;
    guyArmR.add(guyPhone);
  } else {
    root.add(guyPhone);
  }

  const marimbaRings = makeAcousticRings(THREE, 3, 0.24, 0.016, 0x93642f);
  marimbaRings.forEach((ring, idx) => {
    const phase = idx * 0.33;
    ring.position.set(1.42, 1.32, 0.52);
    ring.rotation.y = -0.6;
    ring.scale.setScalar(0.65 + 1.05 * phase);
    ring.material.opacity = 0.78 * (1 - phase);
    root.add(ring);
  });

  const marimbaCard = makeLabelCard('MARIMBA x14', {
    width: 1.55,
    height: 0.36,
    bg: '#f4f3ef',
    border: '#93642f',
    color: '#93642f',
    font: '700 26px "Space Mono", monospace',
  });
  marimbaCard.position.set(1.65, 2.02, 0.35);
  root.add(marimbaCard);

  const furyBurst = makeParticleBurst({
    count: 14,
    color: 0xa94e42,
    size: 0.065,
    spread: 0.55,
    speedY: 1.9,
    gravity: 1.2,
    minY: 1.3,
    seed: 231,
    origin: [0.25, 1.48, -0.35],
  });
  root.add(furyBurst.group);

  const silenceCard = makeLabelCard('QUIET RESTORED', {
    width: 1.75,
    height: 0.4,
    bg: '#476b5b',
    border: '#f4f3ef',
    color: '#f4f3ef',
    font: '700 28px "Space Mono", monospace',
    opacity: 0,
  });
  silenceCard.position.set(0.1, 2.1, -0.2);
  silenceCard.visible = false;
  root.add(silenceCard);

  const simmeringCard = makeLabelCard('BP: 190 // SIMMERING', {
    width: 1.95,
    height: 0.4,
    bg: '#a94e42',
    border: '#f4f3ef',
    color: '#f4f3ef',
    font: '700 26px "Space Mono", monospace',
    opacity: 0,
  });
  simmeringCard.position.set(0.25, 1.88, -0.35);
  simmeringCard.visible = false;
  root.add(simmeringCard);

  return {
    cameraPos: [-1.4, 3.1, 7.6],
    cameraTarget: [0.1, 1.0, 0],
    lighting: { mood: 'clinical', accentColor: 0xfef08a, accentIntensity: 0.5, accentPos: [0, 3.0, 0] },
    idle(elapsedSec) {
      fluorBar.material.emissiveIntensity = 0.5 + 0.25 * Math.sin(elapsedSec * 13);
      marimbaRings.forEach((ring, idx) => {
        const phase = (elapsedSec * 0.9 + idx * 0.33) % 1;
        ring.scale.setScalar(0.65 + 1.05 * phase);
        ring.material.opacity = 0.78 * (1 - phase);
      });
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'The noise continues. You keep your complaint to yourself.'
        : 'You turn down the TV and ask him to stop the speakerphone.';
      let lastMuted = null;
      const clinicalAccent = new THREE.Color(0xfef08a);
      const hotAccent = new THREE.Color(0xa94e42);
      const curAccent = new THREE.Color();

      return {
        outcome,
        draw(t) {
          fluorBar.material.emissiveIntensity = 0.65;
          if (isA) {
            const u = easeInOut(subProgress(t, 0, 0.75));
            you.position.set(0.25, 0, -0.35);
            you.rotation.y = 0;
            poseHuman(you, {
              preset: 'sit',
              pelvisY: 0.502,
              torsoX: lerp(0, -0.1, u),
              armLX: lerp(-0.65, -0.95, u),
              armRX: lerp(-0.65, -0.95, u),
            });
            magazine.position.set(0.25, lerp(0.72, 0.88, u), lerp(-0.02, -0.08, u));
            magazine.rotation.x = 0.55;
            remote.position.set(-1.35, 0.53, -0.15);
            remote.rotation.y = 0;
            snapToY(remote, 0.53);
            guy.position.set(1.65, 0, 0.35);
            poseHuman(guy, { preset: 'stand', armRX: -0.95, armRZ: -0.15 });
            snapToY(guy, 0);

            furyBurst.update(subProgress(t, 0.15, 0.95));
            curAccent.copy(clinicalAccent).lerp(hotAccent, u);
            helpers.setLighting({
              mood: 'clinical',
              accentColor: curAccent.getHex(),
              accentIntensity: 0.5 + 0.9 * u,
              accentPos: [lerp(0, 0.25, u), lerp(3.0, 1.6, u), lerp(0, 0.2, u)],
            });

            if (lastMuted !== false) {
              lastMuted = false;
              tvTex.update((c, w, h) => drawTvScreen(c, w, h, 'VOL: 88%', '#7f1d1d', '#f87171'));
            }
            marimbaRings.forEach((ring, idx) => {
              const phase = (t * 2.5 + idx * 0.33) % 1;
              ring.scale.setScalar(0.65 + 1.05 * phase);
              ring.material.opacity = 0.78 * (1 - phase);
            });
            marimbaCard.material.opacity = 1;
            silenceCard.visible = false;
            simmeringCard.visible = u > 0.05;
            simmeringCard.position.y = lerp(1.75, 2.02, u);
            simmeringCard.material.opacity = u;
          } else {
            simmeringCard.visible = false;
            furyBurst.update(0);
            helpers.setLighting({
              mood: 'clinical',
              accentColor: 0xfef08a,
              accentIntensity: 0.5,
              accentPos: [0, 3.0, 0],
            });
            const uRise = easeInOut(subProgress(t, 0, 0.22));
            const uStep = easeInOut(subProgress(t, 0.14, 0.48));
            const uConfront = easeInOut(subProgress(t, 0.48, 0.94));

            if (t < 0.48) {
              you.position.set(lerp(0.25, -0.55, uStep), 0, lerp(-0.35, -0.15, uRise));
              you.rotation.y = lerp(0, -0.95, uStep);
              const walkWave = Math.sin(uStep * Math.PI * 2) * uRise;
              poseHuman(you, {
                preset: 'stand',
                pelvisY: lerp(0.502, 0.78, uRise),
                legLX: lerp(-Math.PI / 2, 0.55 * walkWave, uRise),
                legRX: lerp(-Math.PI / 2, -0.55 * walkWave, uRise),
                armLX: lerp(-0.65, -1.25, uStep),
                armRX: lerp(-0.65, 0.45 * walkWave, uRise),
              });
              you.updateMatrixWorld(true);
              const yBox = new THREE.Box3().setFromObject(you);
              if (yBox.min.y < 0) you.position.y -= yBox.min.y;

              const uLift = Math.sin((Math.PI / 2) * easeInOut(subProgress(t, 0.22, 0.48)));
              remote.position.set(
                lerp(-1.35, -0.82, uLift),
                lerp(0.53, 1.05, uLift),
                lerp(-0.15, -0.35, uLift),
              );
              remote.rotation.y = lerp(0, 0.95, uLift);
            } else {
              you.position.set(lerp(-0.55, 0.85, uConfront), 0, lerp(-0.15, 0.28, uConfront));
              you.rotation.y = lerp(-0.95, 1.25, Math.min(1, uConfront * 2));
              const uRet = easeInOut(subProgress(t, 0.48, 0.62));
              const phase = uConfront * Math.PI * 4;
              poseHuman(you, {
                preset: 'walk',
                phase,
                armLX: lerp(-1.25, -0.45 * Math.sin(phase), uRet),
                armRX: lerp(0, -1.35, uConfront),
              });
              snapToY(you, 0);
              remote.position.set(
                lerp(-0.82, -1.35, uRet),
                lerp(1.05, 0.53, uRet),
                lerp(-0.35, -0.15, uRet),
              );
              remote.rotation.y = lerp(0.95, 0, uRet);
            }
            magazine.position.set(0.25, lerp(0.72, 0.45, uRise), lerp(-0.02, -0.35, uRise));
            magazine.rotation.x = lerp(0.55, 0, uRise);

            const isMuted = t >= 0.48;
            if (isMuted !== lastMuted) {
              lastMuted = isMuted;
              tvTex.update((c, w, h) => drawTvScreen(
                c, w, h,
                isMuted ? 'MUTED' : 'VOL: 88%',
                isMuted ? '#1e352b' : '#7f1d1d',
                isMuted ? '#86efac' : '#f87171',
              ));
            }

            const uHush = easeInOut(subProgress(t, 0.55, 0.95));
            guy.position.x = lerp(1.65, 1.98, uHush);
            poseHuman(guy, {
              preset: 'stand',
              armRX: lerp(-0.95, -0.15, uHush),
              armRZ: lerp(-0.15, 0, uHush),
            });
            snapToY(guy, 0);
            marimbaRings.forEach((ring, idx) => {
              const phase = (t * 2.0 + idx * 0.33) % 1;
              ring.scale.setScalar(lerp(0.65 + 1.05 * phase, 0.25, uHush));
              ring.material.opacity = (1 - uHush) * 0.78 * (1 - phase);
            });
            marimbaCard.material.opacity = 1 - uHush;
            silenceCard.visible = uHush > 0.05;
            silenceCard.material.opacity = uHush;
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_4 — The Reply Guy / Communication Void
// ---------------------------------------------------------------------------
function buildP2_4(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const { makePlinth, applyScreenTexture, lerp, subProgress, easeInOut } = helpers;

  root.add(makePlinth({ width: 8.6, depth: 5.4, color: 0x2a2f3a, rimColor: 0x1a1d24 }));

  const dockBase = makeSimpleBox(THREE, 1.15, 0.14, 0.72, 0x3b4048, { roughness: 0.6 });
  dockBase.position.set(0, 0.07, 0);
  root.add(dockBase);

  const dockBack = makeSimpleBox(THREE, 0.84, 0.48, 0.08, 0x242622, { roughness: 0.6 });
  dockBack.position.set(0, 0.3, -0.16);
  dockBack.rotation.x = -0.22;
  root.add(dockBack);

  const phone = getModel('smartphone');
  phone.scale.setScalar(3.4);
  phone.position.set(0, 0.12, 0);
  phone.rotation.x = -0.22;
  root.add(phone);

  const drawPhoneScreen = (c, w, h, opts = {}) => {
    const {
      scrollY = 0,
      showSent = false,
      sentAlpha = 0,
      showCal = false,
      airToggle = false,
      airplaneOn = false,
      airplaneAlpha = 0,
      cursorHover = false,
      pulse = 1,
    } = opts;
    const pillOn = airToggle || airplaneOn;

    c.fillStyle = airplaneOn && airplaneAlpha >= 1 ? '#1e2923' : '#12151c';
    c.fillRect(0, 0, w, h);

    // Status bar
    c.fillStyle = pillOn ? '#2c3d33' : '#1b202b';
    c.fillRect(0, 0, w, 128);
    c.fillStyle = '#f4f3ef';
    c.font = '700 44px "Space Mono", monospace';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('11:42 PM', 28, 66);

    // Airplane pill top-right
    c.fillStyle = pillOn ? '#476b5b' : '#334155';
    c.fillRect(w - 196, 32, 168, 64);
    c.strokeStyle = cursorHover ? '#fde68a' : (pillOn ? '#86efac' : '#64748b');
    c.lineWidth = cursorHover ? 6 : 3;
    c.strokeRect(w - 196, 32, 168, 64);
    c.fillStyle = '#f4f3ef';
    c.font = '700 28px "Space Mono", monospace';
    c.textAlign = 'center';
    c.fillText(pillOn ? 'AIR: ON' : 'AIR: OFF', w - 112, 66);

    const cards = [
      { title: 'Read Tue 11:42 PM', body: '(No Reply — 72h ago)', border: '#a94e42', accent: '#fca5a5' },
      { title: 'Ex reacted 🔥', body: 'to your story 4m ago', border: '#93642f', accent: '#fcd34d' },
      { title: 'LinkedIn Message', body: 'Quick sync to pick brain?', border: '#476b5b', accent: '#86efac' },
    ];

    if (!airplaneOn || airplaneAlpha < 1) {
      c.save();
      c.beginPath();
      c.rect(0, 134, w, h - 134);
      c.clip();

      cards.forEach((card, i) => {
        const y = 172 + i * 208 + scrollY;
        c.fillStyle = '#1e2430';
        c.fillRect(24, y, w - 48, 174);
        c.strokeStyle = card.border;
        c.lineWidth = 6;
        c.strokeRect(24, y, w - 48, 174);
        c.fillStyle = card.accent;
        c.font = '700 32px "Space Mono", monospace';
        c.textAlign = 'left';
        c.fillText(card.title, 44, y + 60);
        c.fillStyle = '#e2e8f0';
        c.font = '600 28px "Plus Jakarta Sans", sans-serif';
        c.fillText(card.body, 44, y + 120);
      });

      if (showSent) {
        c.globalAlpha = sentAlpha;
        c.fillStyle = '#476b5b';
        c.fillRect(42, 650, w - 66, 136);
        c.strokeStyle = '#86efac';
        c.lineWidth = 4;
        c.strokeRect(42, 650, w - 66, 136);
        c.fillStyle = '#ffffff';
        c.font = '700 28px "Plus Jakarta Sans", sans-serif';
        c.textAlign = 'left';
        c.fillText('Just following up again…', 64, 718);
        c.globalAlpha = 1;
      }

      if (showCal) {
        c.fillStyle = '#93642f';
        c.fillRect(24, 816, w - 48, 128);
        c.strokeStyle = '#fde68a';
        c.lineWidth = 5;
        c.strokeRect(24, 816, w - 48, 128);
        c.fillStyle = '#ffffff';
        c.font = '700 28px "Space Mono", monospace';
        c.textAlign = 'center';
        c.fillText('Calendar Invite Accepted', w / 2, 880);
      }
      c.restore();
    }

    if (airplaneOn && airplaneAlpha > 0) {
      c.save();
      c.globalAlpha = airplaneAlpha;
      c.fillStyle = '#1e2923';
      c.fillRect(0, 128, w, h - 128);
      c.fillStyle = '#86efac';
      c.font = '700 44px "Space Mono", monospace';
      c.textAlign = 'center';
      c.fillText('AIRPLANE MODE ON', w / 2, h * 0.44);
      c.fillStyle = '#d1fae5';
      c.font = '600 30px "Plus Jakarta Sans", sans-serif';
      c.fillText('0 unread notifications', w / 2, h * 0.53);
      c.fillText('Silence restored.', w / 2, h * 0.6);
      c.restore();
    }

    if (pulse < 1) {
      c.fillStyle = `rgba(255,255,255,${(1 - pulse) * 0.06})`;
      c.fillRect(0, 0, w, h);
    }
  };

  const { screenTex } = applyScreenTexture(phone, {
    nodeName: 'screen_mesh',
    width: 512,
    height: 1024,
    drawFn: (c, w, h) => drawPhoneScreen(c, w, h),
  });

  const anxietyGeo = markGeo(new THREE.TorusGeometry(1.15, 0.018, 10, 48));
  const anxietyMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa,
    emissive: 0x60a5fa,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  const anxietyRing = new THREE.Mesh(anxietyGeo, anxietyMat);
  anxietyRing.rotation.x = Math.PI / 2;
  anxietyRing.position.set(0, 0.03, 0);
  root.add(anxietyRing);

  return {
    cameraPos: [0, 2.05, 4.75],
    cameraTarget: [0, 0.95, 0],
    lighting: { mood: 'nocturnal', accentColor: 0x60a5fa, accentIntensity: 0.95, accentPos: [0, 1.5, 1.4] },
    idle(elapsedSec) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 3.2);
      anxietyMat.opacity = 0.25 + 0.3 * pulse;
      screenTex.update((c, w, h) => drawPhoneScreen(c, w, h, { pulse: 0.85 + 0.15 * pulse }));
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'Another paragraph sent. The meeting invitation is accepted.'
        : 'You switch to airplane mode. The notifications disappear.';

      return {
        outcome,
        draw(t) {
          const u = easeInOut(t);
          if (isA) {
            phone.rotation.x = lerp(-0.22, -0.1, u);
            const scrollY = -160 * subProgress(t, 0.08, 0.55);
            const showSent = t >= 0.2;
            const sentAlpha = subProgress(t, 0.2, 0.55);
            const showCal = t >= 0.45;
            screenTex.update((c, w, h) => drawPhoneScreen(c, w, h, {
              scrollY,
              showSent,
              sentAlpha,
              showCal,
            }));
            const ringHex = t > 0.05 ? 0xa94e42 : 0x60a5fa;
            anxietyMat.color.setHex(ringHex);
            anxietyMat.emissive.setHex(ringHex);
            anxietyMat.opacity = 0.4 + 0.35 * Math.abs(Math.sin(t * 10));
            helpers.setLighting({
              mood: 'nocturnal',
              accentColor: ringHex,
              accentIntensity: 0.95 + 0.6 * Math.abs(Math.sin(t * 12)),
              accentPos: [0, 1.5, 1.4],
            });
          } else {
            phone.rotation.x = lerp(-0.22, -0.26, u);
            const cursorHover = t > 0.02 && t < 0.35;
            const airToggle = t >= 0.38;
            const wipe = easeInOut(subProgress(t, 0.35, 0.72));
            const airplaneOn = t >= 0.72;
            const airplaneAlpha = easeInOut(subProgress(t, 0.72, 0.86));
            screenTex.update((c, w, h) => drawPhoneScreen(c, w, h, {
              scrollY: wipe * 860,
              airToggle,
              airplaneOn,
              airplaneAlpha,
              cursorHover,
            }));
            const ringHex = airplaneOn ? 0x476b5b : 0x60a5fa;
            anxietyMat.color.setHex(ringHex);
            anxietyMat.emissive.setHex(ringHex);
            anxietyMat.opacity = 0.4 * (1 - wipe);
            if (airplaneOn) {
              helpers.setLighting({
                mood: 'warm',
                accentColor: 0x476b5b,
                accentIntensity: 0.75,
                accentPos: [0, 1.8, 1.4],
              });
            } else {
              helpers.setLighting({
                mood: 'nocturnal',
                accentColor: 0x60a5fa,
                accentIntensity: 0.95,
                accentPos: [0, 1.5, 1.4],
              });
            }
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_5 — The Last Cookie in the Breakroom
// ---------------------------------------------------------------------------
function buildP2_5(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth, snapToY, poseHuman, tintHuman, makeLabelCard,
    lerp, subProgress, easeInOut,
  } = helpers;

  root.add(makePlinth({ width: 9.0, depth: 5.6 }));

  // Breakroom counter (top y = 0.600, x in [-2.05, +1.35])
  const counter = makeSimpleBox(THREE, 3.4, 0.6, 1.8, 0xd6d5ce, { roughness: 0.72 });
  counter.position.set(-0.35, 0.3, 0.1);
  root.add(counter);

  // Open-top trash bin standing beside the counter (x in [1.61, 2.09])
  const binGeo = markGeo(new THREE.CylinderGeometry(0.24, 0.2, 0.56, 14));
  const binMat = new THREE.MeshStandardMaterial({ color: 0x242622, roughness: 0.85 });
  const trashBin = new THREE.Mesh(binGeo, binMat);
  trashBin.position.set(1.85, 0.28, 0.15);
  trashBin.castShadow = true;
  trashBin.receiveShadow = true;
  const binMouthGeo = markGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.01, 14));
  const binMouthMat = new THREE.MeshStandardMaterial({ color: 0x111312, roughness: 0.95 });
  const binMouth = new THREE.Mesh(binMouthGeo, binMouthMat);
  binMouth.position.set(1.85, 0.561, 0.15);
  root.add(trashBin, binMouth);

  const pack = getModel('pastry_plate_props');

  const bakeryBox = extractProp(pack, 'bakery_box');
  bakeryBox.scale.setScalar(1.35);
  bakeryBox.position.set(-0.95, 0.6, -0.05);
  bakeryBox.rotation.y = 0.22;
  snapToY(bakeryBox, 0.6);
  root.add(bakeryBox);

  const plate = extractProp(pack, 'plate');
  plate.scale.setScalar(1.5);
  plate.position.set(0.1, 0.6, 0.2);
  snapToY(plate, 0.6);
  root.add(plate);

  // Dish inner surface at y = 0.600 + 1.5 * 0.018 = 0.627
  const pastryA = isolateMaterials(extractProp(pack, 'pastry_half_A'));
  pastryA.scale.setScalar(1.5);
  pastryA.position.set(0.1, 0.627, 0.2);
  root.add(pastryA);

  const pastryB = isolateMaterials(extractProp(pack, 'pastry_half_B'));
  pastryB.scale.setScalar(1.5);
  pastryB.position.set(0.1, 0.627, 0.2);
  root.add(pastryB);

  // Rotate knife +PI/2 so blade (+Z) aligns cleanly with +X seam at z = 0
  const knife = extractProp(pack, 'plastic_knife');
  knife.scale.setScalar(1.5);
  knife.position.set(0.58, 0.6, 0.35);
  knife.rotation.y = Math.PI / 2;
  snapToY(knife, 0.6);
  root.add(knife);

  // An explicit player-action pointer follows the grab/slice choreography.
  // Its label and geometric tip read as a cue rather than a detached limb.
  const actionPointer = new THREE.Group();
  actionPointer.name = 'player_action_pointer';
  const pointerMat = new THREE.MeshStandardMaterial({ color: 0x476b5b, roughness: 0.65 });
  const pointerTip = new THREE.Mesh(markGeo(new THREE.ConeGeometry(0.045, 0.12, 8)), pointerMat);
  pointerTip.rotation.z = Math.PI;
  pointerTip.position.y = 0.06;
  const pointerRing = new THREE.Mesh(markGeo(new THREE.TorusGeometry(0.095, 0.012, 6, 24)), pointerMat);
  pointerRing.rotation.x = Math.PI / 2;
  const pointerLabel = makeLabelCard('YOU', {
    width: 0.5, height: 0.22, bg: '#476b5b', border: '#476b5b', color: '#f4f3ef',
    font: '700 30px "Space Mono", monospace',
  });
  pointerLabel.position.y = 0.22;
  actionPointer.add(pointerTip, pointerRing, pointerLabel);
  actionPointer.position.set(0.18, 1.05, 0.2);
  root.add(actionPointer);

  // Gareth in doorway
  const gareth = getModel('human_standard');
  tintHuman(gareth, { jacket: 0x3b4048, shirt: 0x93642f, pants: 0x242622 });
  gareth.position.set(-1.6, 0, -1.45);
  gareth.rotation.y = 0.4;
  poseHuman(gareth, { preset: 'stand', armRX: -0.65 });
  snapToY(gareth, 0);
  root.add(gareth);

  const mug = new THREE.Mesh(
    markGeo(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 10)),
    new THREE.MeshStandardMaterial({ color: 0xf4f3ef, roughness: 0.4 }),
  );
  mug.position.set(0, -0.44, 0.08);
  const garethArmR = gareth.getObjectByName('armR');
  if (garethArmR) garethArmR.add(mug);

  const fractionCard = makeLabelCard('1/16 REMAINS', {
    width: 1.45,
    height: 0.38,
    bg: '#f4f3ef',
    border: '#93642f',
    color: '#93642f',
    font: '700 28px "Space Mono", monospace',
    opacity: 0,
  });
  fractionCard.position.set(0.1, 1.28, 0.2);
  fractionCard.visible = false;
  root.add(fractionCard);

  return {
    cameraPos: [0, 2.55, 4.4],
    cameraTarget: [0, 0.72, -0.1],
    lighting: { mood: 'corporate', accentColor: 0xfde68a, accentIntensity: 0.7, accentPos: [0, 2.3, 0.8] },
    idle(elapsedSec) {
      actionPointer.position.y = 1.05 + 0.03 * Math.sin(elapsedSec * 3);
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'You eat the last piece and clear the plate.'
        : 'You halve the sliver. The next person inherits the problem.';

      return {
        outcome,
        draw(t) {
          if (isA) {
            const uGrab = easeInOut(subProgress(t, 0, 0.38));
            const uEat = easeInOut(subProgress(t, 0.38, 0.85));
            const uTrash = easeInOut(subProgress(t, 0.55, 0.95));

            knife.position.set(0.58, 0.6, 0.35);
            knife.rotation.y = Math.PI / 2;
            snapToY(knife, 0.6);

            if (t < 0.38) {
              actionPointer.position.set(0.18, lerp(1.05, 0.69, uGrab), 0.2);
              pastryA.position.set(0.1, 0.627, 0.2);
              pastryB.position.set(0.1, 0.627, 0.2);
              setObjectOpacity(pastryA, 1);
              setObjectOpacity(pastryB, 1);
            } else {
              const liftY = lerp(0.69, 1.75, uEat);
              actionPointer.position.set(0.18, liftY, 0.2);
              pastryA.position.set(0.1, lerp(0.627, 1.7, uEat), 0.2);
              pastryB.position.set(0.1, lerp(0.627, 1.7, uEat), 0.2);
              const fade = 1 - uEat;
              setObjectOpacity(pastryA, fade);
              setObjectOpacity(pastryB, fade);
            }

            // Arc bakery_box cleanly over counter edge into open-mouth trash bin
            const arcY = 0.6 + 0.55 * Math.sin(Math.PI * uTrash) - 0.18 * uTrash;
            bakeryBox.position.set(lerp(-0.95, 1.85, uTrash), arcY, lerp(-0.05, 0.15, uTrash));
            bakeryBox.scale.setScalar(lerp(1.35, 0.52, uTrash));
            setObjectOpacity(bakeryBox, 1 - subProgress(uTrash, 0.65, 1));

            poseHuman(gareth, {
              preset: 'stand',
              armRX: -0.65,
              headZ: lerp(0, 0.22, uTrash),
            });
            snapToY(gareth, 0);
            fractionCard.visible = false;
          } else {
            const uPick = easeInOut(subProgress(t, 0, 0.32));
            const uSlice = easeInOut(subProgress(t, 0.32, 0.52));
            const uTake = easeInOut(subProgress(t, 0.52, 0.92));

            if (t < 0.32) {
              const reach = subProgress(uPick, 0, 0.45);
              const carry = subProgress(uPick, 0.45, 1);
              const kx = lerp(0.58, 0.22, carry);
              const ky = lerp(0.6, 0.84, carry);
              const kz = lerp(0.35, 0.2, carry);
              knife.position.set(kx, ky, kz);
              knife.rotation.y = Math.PI / 2;
              if (uPick < 0.45) {
                actionPointer.position.set(lerp(0.18, 0.68, reach), lerp(1.05, 0.64, reach), lerp(0.2, 0.35, reach));
              } else {
                actionPointer.position.set(kx + 0.1, ky + 0.04, kz);
              }
              pastryA.position.set(0.1, 0.627, 0.2);
              setObjectOpacity(pastryA, 1);
            } else if (t < 0.52) {
              const ky = lerp(0.84, 0.628, uSlice);
              knife.position.set(0.22, ky, 0.2);
              knife.rotation.y = Math.PI / 2;
              actionPointer.position.set(0.32, ky + 0.04, 0.2);
              pastryA.position.set(0.1, 0.627, 0.2);
              setObjectOpacity(pastryA, 1);
            } else {
              const ret = subProgress(uTake, 0, 0.4);
              knife.position.set(lerp(0.22, 0.58, ret), lerp(0.628, 0.6, ret), lerp(0.2, 0.35, ret));
              knife.rotation.y = Math.PI / 2;
              actionPointer.position.set(lerp(0.32, 0.18, ret), lerp(0.68, 1.55, uTake), 0.2);
              pastryA.position.set(0.1, lerp(0.627, 1.55, uTake), lerp(0.2, 0.28, uTake));
              setObjectOpacity(pastryA, 1 - uTake);
            }

            pastryB.position.set(0.1, 0.627, 0.2);
            setObjectOpacity(pastryB, 1);
            bakeryBox.scale.setScalar(1.35);
            bakeryBox.position.set(-0.95, 0.6, -0.05);
            snapToY(bakeryBox, 0.6);
            setObjectOpacity(bakeryBox, 1);
            poseHuman(gareth, { preset: 'stand', armRX: -0.65 });
            snapToY(gareth, 0);

            fractionCard.visible = uTake > 0.1;
            fractionCard.material.opacity = uTake;
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_6 — The Dinner Party Cancellation Protocol
// ---------------------------------------------------------------------------
function buildP2_6(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth, snapToY, poseHuman, tintHuman, applyScreenTexture,
    makeLabelCard, lerp, subProgress, easeInOut,
  } = helpers;

  root.add(makePlinth({ width: 10.6, depth: 6.4 }));

  // Cozy living room rug
  const rug = makeSimpleBox(THREE, 4.2, 0.02, 2.6, 0x93642f, { roughness: 0.95 });
  rug.position.set(-0.4, 0.01, 0.1);
  root.add(rug);

  const loungePack = getModel('lounge_sofa_tv');
  const sofa = extractProp(loungePack, 'sofa');
  sofa.position.set(-0.5, 0, -0.2);
  snapToY(sofa, 0);
  root.add(sofa);

  const sideTable = extractProp(loungePack, 'side_table');
  sideTable.position.set(-2.0, 0, -0.1);
  snapToY(sideTable, 0);
  root.add(sideTable);

  // Table lamp atop side_table (y = 0.53)
  const lampBase = new THREE.Mesh(
    markGeo(new THREE.CylinderGeometry(0.08, 0.1, 0.22, 10)),
    new THREE.MeshStandardMaterial({ color: 0x93642f, roughness: 0.45, metalness: 0.4 }),
  );
  lampBase.position.set(-2.0, 0.64, -0.1);
  const lampShade = new THREE.Mesh(
    markGeo(new THREE.CylinderGeometry(0.12, 0.22, 0.24, 12)),
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.55,
      roughness: 0.6,
    }),
  );
  lampShade.position.set(-2.0, 0.84, -0.1);
  root.add(lampBase, lampShade);

  // Wall shelf & digital clock (alarm_clock extracted & scaled 2.0x)
  const shelf = makeSimpleBox(THREE, 0.95, 0.06, 0.38, 0x6e4c36);
  shelf.position.set(0.4, 1.82, -0.85);
  root.add(shelf);

  const propsPack = getModel('pastry_plate_props');
  const wallClock = extractProp(propsPack, 'alarm_clock');
  wallClock.scale.setScalar(2.0);
  wallClock.position.set(0.4, 1.85, -0.82);
  snapToY(wallClock, 1.85);
  root.add(wallClock);

  const drawWallClock = (c, w, h, timeStr, blink = true) => {
    c.fillStyle = '#111514';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#93642f';
    c.lineWidth = 6;
    c.strokeRect(4, 4, w - 8, h - 8);
    const display = blink ? timeStr : timeStr.replace(':', ' ');
    c.fillStyle = timeStr === '18:50' ? '#86efac' : '#f87171';
    c.font = '700 110px "Space Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(display, w / 2, h / 2 + 4);
  };
  const { screenTex: clockTex } = applyScreenTexture(wallClock, {
    nodeName: 'clock_screen',
    width: 512,
    height: 232,
    drawFn: (c, w, h) => drawWallClock(c, w, h, '18:15', true),
  });

  // Apartment exit door frame on right
  const doorFrameGroup = new THREE.Group();
  doorFrameGroup.position.set(2.85, 0, -0.3);
  const jambL = makeSimpleBox(THREE, 0.08, 2.25, 0.14, 0x6e4c36);
  jambL.position.set(0, 1.125, -0.52);
  const jambR = makeSimpleBox(THREE, 0.08, 2.25, 0.14, 0x6e4c36);
  jambR.position.set(0, 1.125, 0.52);
  const header = makeSimpleBox(THREE, 0.1, 0.1, 1.16, 0x6e4c36);
  header.position.set(0, 2.25, 0);
  const doorPivot = new THREE.Group();
  doorPivot.position.set(0, 0, -0.46);
  const doorPanel = makeSimpleBox(THREE, 0.06, 2.18, 0.92, 0x855e42);
  doorPanel.position.set(0, 1.09, 0.46);
  const knob = new THREE.Mesh(
    markGeo(new THREE.SphereGeometry(0.045, 8, 8)),
    new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.7, roughness: 0.3 }),
  );
  knob.position.set(-0.05, 1.02, 0.82);
  doorPivot.add(doorPanel, knob);
  doorFrameGroup.add(jambL, jambR, header, doorPivot);
  root.add(doorFrameGroup);

  // You seated on sofa (pelvisY = 0.502 flush on 0.430 cushion)
  const you = getModel('human_standard');
  tintHuman(you, { jacket: 0x6d7185, shirt: 0xf4f3ef, pants: 0x9ca3af });
  you.position.set(-0.5, 0, -0.15);
  poseHuman(you, { preset: 'sit', pelvisY: 0.502, torsoX: -0.22, armRX: -0.85 });
  root.add(you);

  const phone = getModel('smartphone');
  phone.scale.setScalar(0.75);
  const youArmR = you.getObjectByName('armR');
  if (youArmR) {
    phone.position.set(0, -0.44, 0.1);
    phone.rotation.x = -0.65;
    youArmR.add(phone);
  } else {
    root.add(phone);
  }

  const textCard = makeLabelCard('“So sorry. Stomach bug.”', {
    width: 2.05,
    height: 0.42,
    bg: '#f4f3ef',
    border: '#476b5b',
    color: '#242622',
    font: '700 28px "Plus Jakarta Sans", sans-serif',
    opacity: 0,
  });
  textCard.position.set(-0.5, 1.5, 0.35);
  textCard.visible = false;
  root.add(textCard);

  return {
    cameraPos: [0, 2.7, 7.0],
    cameraTarget: [0.3, 0.95, 0],
    lighting: { mood: 'nocturnal', accentColor: 0xf59e0b, accentIntensity: 0.95, accentPos: [-1.4, 1.8, 0.5] },
    idle(elapsedSec) {
      const blink = Math.floor(elapsedSec * 2) % 2 === 0;
      clockTex.update((c, w, h) => drawWallClock(c, w, h, '18:15', blink));
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'Cancellation sent. You settle back onto the couch.'
        : 'You get dressed and head out to keep your promise.';
      let lastClockStr = null;
      const warmAccent = new THREE.Color(0xf59e0b);
      const coolAccent = new THREE.Color(0x94a3b8);
      const curAccent = new THREE.Color();

      return {
        outcome,
        draw(t) {
          if (isA) {
            const u = easeInOut(t);
            tintHuman(you, { jacket: 0x6d7185, shirt: 0xf4f3ef, pants: 0x9ca3af });
            setObjectOpacity(you, 1);
            you.position.set(-0.5, 0, -0.15);
            you.rotation.y = 0;
            poseHuman(you, {
              preset: 'sit',
              pelvisY: lerp(0.502, 0.45, u),
              torsoX: lerp(-0.22, -0.58, u),
              armRX: lerp(-0.85, -0.45, u),
            });
            phone.visible = true;
            doorPivot.rotation.y = 0;

            const uCard = easeInOut(subProgress(t, 0.15, 0.65));
            textCard.visible = uCard > 0.01;
            textCard.position.y = lerp(1.5, 1.88, uCard);
            textCard.material.opacity = uCard;

            helpers.setLighting({
              mood: 'nocturnal',
              accentColor: 0xf59e0b,
              accentIntensity: lerp(0.95, 1.65, u),
              accentPos: [lerp(-1.4, -1.6, u), 1.8, 0.5],
            });

            if (lastClockStr !== '18:15') {
              lastClockStr = '18:15';
              clockTex.update((c, w, h) => drawWallClock(c, w, h, '18:15', true));
            }
          } else {
            const uStand = easeInOut(subProgress(t, 0, 0.35));
            const uExit = easeInOut(subProgress(t, 0.35, 0.95));

            textCard.visible = false;
            if (t < 0.35) {
              tintHuman(you, {
                jacket: uStand > 0.45 ? 0x476b5b : 0x6d7185,
                shirt: 0xf4f3ef,
                pants: uStand > 0.45 ? 0x242622 : 0x9ca3af,
              });
              you.position.set(-0.5, 0, lerp(-0.15, 0.38, uStand));
              you.rotation.y = lerp(0, Math.PI / 2, uStand);
              poseHuman(you, {
                preset: 'stand',
                pelvisY: lerp(0.502, 0.78, uStand),
                torsoX: lerp(-0.22, 0, uStand),
                armLX: lerp(-0.35, 0, uStand),
                armRX: lerp(-0.85, 0, uStand),
                legLX: lerp(-Math.PI / 2, 0, uStand),
                legRX: lerp(-Math.PI / 2, 0, uStand),
              });
              you.updateMatrixWorld(true);
              const yBox = new THREE.Box3().setFromObject(you);
              if (yBox.min.y < 0) you.position.y -= yBox.min.y;
              setObjectOpacity(you, 1);
              phone.visible = uStand < 0.45;
              doorPivot.rotation.y = 0;
            } else {
              tintHuman(you, { jacket: 0x476b5b, shirt: 0xf4f3ef, pants: 0x242622 });
              phone.visible = false;
              const uZ = easeInOut(subProgress(uExit, 0.2, 1));
              you.position.set(lerp(-0.5, 2.85, uExit), 0, lerp(0.38, 0.15, uZ));
              you.rotation.y = Math.PI / 2;
              poseHuman(you, { preset: 'walk', phase: uExit * 14 });
              snapToY(you, 0);
              doorPivot.rotation.y = lerp(0, -1.2, subProgress(uExit, 0.35, 0.85));
              setObjectOpacity(you, lerp(1, 0.05, subProgress(uExit, 0.72, 1)));
            }

            const clockStr = t >= 0.7 ? '18:50' : '18:15';
            if (clockStr !== lastClockStr) {
              lastClockStr = clockStr;
              clockTex.update((c, w, h) => drawWallClock(c, w, h, clockStr, true));
            }
            const uLight = easeInOut(subProgress(t, 0.25, 0.85));
            curAccent.copy(warmAccent).lerp(coolAccent, uLight);
            helpers.setLighting({
              mood: 'nocturnal',
              accentColor: curAccent.getHex(),
              accentIntensity: lerp(0.95, 0.9, uLight),
              accentPos: [lerp(-1.4, 0.6, uLight), lerp(1.8, 2.0, uLight), 0.5],
            });
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_7 — The Infinite Supermarket Queue
// ---------------------------------------------------------------------------
function buildP2_7(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth, snapToY, poseHuman, tintHuman, applyScreenTexture,
    makeLabelCard, lerp, subProgress, easeInOut,
  } = helpers;

  root.add(makePlinth({ width: 11.8, depth: 7.4 }));

  const kiosk4 = getModel('checkout_kiosk');
  kiosk4.position.set(-2.0, 0, -1.2);
  snapToY(kiosk4, 0);
  root.add(kiosk4);

  applyScreenTexture(kiosk4, {
    nodeName: 'screen_mesh',
    width: 512,
    height: 360,
    drawFn: (c, w, h) => {
      c.fillStyle = '#241414';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#a94e42';
      c.lineWidth = 10;
      c.strokeRect(8, 8, w - 16, h - 16);
      c.fillStyle = '#fca5a5';
      c.font = '700 48px "Space Mono", monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('LANE 4', w / 2, h * 0.34);
      c.fillStyle = '#f4f3ef';
      c.font = '700 38px "Space Mono", monospace';
      c.fillText('19 ITEMS // TURNIPS', w / 2, h * 0.64);
    },
  });

  const kiosk5 = getModel('checkout_kiosk');
  kiosk5.position.set(2.0, 0, -1.2);
  snapToY(kiosk5, 0);
  root.add(kiosk5);

  const drawLane5 = (c, w, h, pulse = 1) => {
    c.fillStyle = '#14261c';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#476b5b';
    c.lineWidth = 10;
    c.strokeRect(8, 8, w - 16, h - 16);
    c.globalAlpha = 0.7 + 0.3 * pulse;
    c.fillStyle = '#86efac';
    c.font = '700 48px "Space Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('LANE 5', w / 2, h * 0.34);
    c.fillStyle = '#f4f3ef';
    c.font = '700 46px "Space Mono", monospace';
    c.fillText('OPEN!', w / 2, h * 0.65);
    c.globalAlpha = 1;
  };
  const { screenTex: lane5Tex } = applyScreenTexture(kiosk5, {
    nodeName: 'screen_mesh',
    width: 512,
    height: 360,
    drawFn: (c, w, h) => drawLane5(c, w, h, 1),
  });

  const lane4Card = makeLabelCard('LANE 4 // 19 ITEMS', {
    width: 2.0,
    height: 0.4,
    bg: '#f4f3ef',
    border: '#a94e42',
    color: '#a94e42',
    font: '700 26px "Space Mono", monospace',
  });
  lane4Card.position.set(-2.0, 2.22, -1.2);
  root.add(lane4Card);

  const lane5Card = makeLabelCard('LANE 5 // OPEN!', {
    width: 1.95,
    height: 0.4,
    bg: '#476b5b',
    border: '#f4f3ef',
    color: '#f4f3ef',
    font: '700 26px "Space Mono", monospace',
  });
  lane5Card.position.set(2.0, 2.22, -1.2);
  root.add(lane5Card);

  // Turnip cart + binder ahead of Lane 4
  const turnipCart = makeSimpleBox(THREE, 0.56, 0.44, 0.46, 0x9ca3af, { metalness: 0.5 });
  turnipCart.position.set(-1.35, 0.22, -0.45);
  root.add(turnipCart);

  const turnipBinder = makeSimpleBox(THREE, 0.26, 0.06, 0.2, 0xd97706);
  turnipBinder.position.set(-1.82, 0.895, -1.14);
  root.add(turnipBinder);

  const slowShopper = getModel('human_standard');
  tintHuman(slowShopper, { jacket: 0x6d7185, shirt: 0xf4f3ef, pants: 0x3b4048 });
  slowShopper.position.set(-1.6, 0, -0.15);
  slowShopper.rotation.y = Math.PI;
  poseHuman(slowShopper, { preset: 'stand', armRX: -0.65 });
  snapToY(slowShopper, 0);
  root.add(slowShopper);

  // You in ochre holding basket
  const you = getModel('human_standard');
  tintHuman(you, { jacket: 0x93642f, shirt: 0xf6efd9, pants: 0x242622 });
  you.position.set(-1.6, 0, 0.95);
  you.rotation.y = Math.PI;
  poseHuman(you, 'stand');
  snapToY(you, 0);
  root.add(you);

  const propsPack = getModel('pastry_plate_props');
  const basket = extractProp(propsPack, 'shopping_basket');
  basket.position.set(-1.26, 0.62, 0.95);
  root.add(basket);

  // Rival in sage
  const rival = getModel('human_standard');
  tintHuman(rival, { jacket: 0x476b5b, shirt: 0xf4f3ef, pants: 0x242622 });
  rival.position.set(-1.6, 0, 2.05);
  rival.rotation.y = Math.PI;
  poseHuman(rival, { preset: 'stand', torsoX: 0.16 });
  snapToY(rival, 0);
  root.add(rival);

  return {
    cameraPos: [0, 5.2, 8.6],
    cameraTarget: [0, 0.85, 0],
    lighting: { mood: 'corporate', accentColor: 0x476b5b, accentIntensity: 0.7, accentPos: [1.9, 2.4, 0.4] },
    idle(elapsedSec) {
      const p = 0.5 + 0.5 * Math.sin(elapsedSec * 5);
      lane5Tex.update((c, w, h) => drawLane5(c, w, h, p));
      helpers.setLighting({
        mood: 'corporate',
        accentColor: 0x476b5b,
        accentIntensity: 0.5 + 0.5 * p,
        accentPos: [1.9, 2.4, 0.4],
      });
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'You reach Lane 5 first with your basket.'
        : 'The newcomer takes Lane 5. You keep waiting.';
      let lane5Reset = false;

      return {
        outcome,
        draw(t) {
          if (!lane5Reset) {
            lane5Reset = true;
            lane5Tex.update((c, w, h) => drawLane5(c, w, h, 1));
          }
          helpers.setLighting({
            mood: 'corporate',
            accentColor: 0x476b5b,
            accentIntensity: 0.7,
            accentPos: [1.9, 2.4, 0.4],
          });

          if (isA) {
            const uSprint = easeInOut(subProgress(t, 0.08, 0.85));
            const inv = 1 - uSprint;
            const px = inv * inv * -1.6 + 2 * inv * uSprint * 0.25 + uSprint * uSprint * 1.85;
            const pz = inv * inv * 0.95 + 2 * inv * uSprint * 0.65 + uSprint * uSprint * -0.25;

            you.position.set(px, 0, pz);
            you.rotation.y = uSprint < 0.75 ? lerp(Math.PI, 1.85, Math.min(1, uSprint * 2)) : lerp(1.85, Math.PI, (uSprint - 0.75) * 4);
            poseHuman(you, {
              preset: 'walk',
              phase: uSprint * 18,
              armRX: uSprint > 0.75 ? lerp(-0.4, -1.1, (uSprint - 0.75) * 4) : undefined,
            });
            snapToY(you, 0);

            if (uSprint < 0.78) {
              basket.position.set(px + 0.34, 0.62, pz);
            } else {
              const uPlace = (uSprint - 0.78) / 0.22;
              basket.position.set(lerp(px + 0.34, 1.64, uPlace), lerp(0.62, 0.89, uPlace), lerp(pz, -1.2, uPlace));
            }

            const uLunge = easeInOut(subProgress(t, 0.1, 0.6));
            const uSlump = easeInOut(subProgress(t, 0.45, 0.85));
            rival.position.set(-1.6, 0, lerp(2.05, 1.55, uLunge));
            rival.rotation.y = Math.PI;
            poseHuman(rival, {
              preset: 'stand',
              torsoX: lerp(0.16, 0.28, uSlump),
              headX: lerp(0, 0.28, uSlump),
              armLX: lerp(0, 0.1, uSlump),
              armRX: lerp(0, 0.1, uSlump),
            });
            snapToY(rival, 0);
          } else {
            const uYield = subProgress(t, 0, 0.25);
            you.position.set(-1.6, 0, 0.95);
            you.rotation.y = Math.PI - 0.4 * uYield;
            poseHuman(you, {
              preset: 'stand',
              armRX: -1.1 * uYield,
              armRZ: -0.4 * uYield,
            });
            snapToY(you, 0);
            basket.position.set(-1.26, 0.62, 0.95);

            const uRival = easeInOut(subProgress(t, 0.12, 0.85));
            const inv = 1 - uRival;
            const rx = inv * inv * -1.6 + 2 * inv * uRival * 0.6 + uRival * uRival * 1.85;
            const rz = inv * inv * 2.05 + 2 * inv * uRival * 0.8 + uRival * uRival * -0.25;
            rival.position.set(rx, 0, rz);
            rival.rotation.y = uRival < 0.8
              ? lerp(Math.PI, 1.85, Math.min(1, uRival * 4))
              : lerp(1.85, Math.PI, (uRival - 0.8) * 5);
            poseHuman(rival, {
              preset: 'walk',
              phase: uRival * 18,
              torsoX: lerp(0.16, 0.08, Math.min(1, uRival * 2)),
            });
            snapToY(rival, 0);
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_8 — The Job Application Honesty Test
// ---------------------------------------------------------------------------
function buildP2_8(ctx) {
  const { getModel, helpers, root } = ctx;
  const {
    makePlinth, snapToY, poseHuman, tintHuman, applyScreenTexture,
    makeLabelCard, makeParticleBurst, lerp, subProgress, easeOutCubic,
  } = helpers;

  root.add(makePlinth({ width: 9.0, depth: 5.8 }));

  const deskChair = getModel('interrogation_desk_chair');
  snapToY(deskChair, 0);
  root.add(deskChair);

  // Laptop scaled 1.45x flush on desk top y = 0.750
  const laptop = getModel('laptop');
  laptop.scale.setScalar(1.45);
  laptop.position.set(0, 0.75, -0.05);
  laptop.rotation.y = -0.24;
  snapToY(laptop, 0.75);
  root.add(laptop);

  const drawPortal = (c, w, h, opts = {}) => {
    const {
      line1 = '',
      line2 = '',
      submitted = false,
      rejected = false,
      cursorOn = true,
    } = opts;

    c.clearRect(0, 0, w, h);
    c.fillStyle = '#f4f3ef';
    c.fillRect(0, 0, w, h);

    // Header
    c.fillStyle = '#242622';
    c.fillRect(0, 0, w, 58);
    c.fillStyle = '#f6efd9';
    c.font = '700 22px "Space Mono", monospace';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText('WORKDAY_PORTAL // REQUIRED *', 18, 30);

    // Essay box
    c.fillStyle = '#ffffff';
    c.fillRect(20, 74, w - 40, 146);
    c.strokeStyle = '#93642f';
    c.lineWidth = 4;
    c.strokeRect(20, 74, w - 40, 146);

    c.fillStyle = '#242622';
    c.font = '700 24px "Space Mono", monospace';
    if (line1) c.fillText(line1, 34, 122);
    if (line2) c.fillText(line2, 34, 168);
    if (!line1 && cursorOn) {
      c.fillStyle = '#476b5b';
      c.fillRect(36, 108, 12, 30);
    }

    // Submit button
    c.fillStyle = submitted ? '#476b5b' : '#3b4048';
    c.fillRect(20, 236, w - 40, 56);
    c.fillStyle = '#ffffff';
    c.font = '700 24px "Space Mono", monospace';
    c.textAlign = 'center';
    c.fillText(submitted ? 'Application submitted.' : '[ SUBMIT APPLICATION ]', w / 2, 265);

    if (rejected) {
      c.save();
      c.translate(w / 2, h * 0.56);
      c.rotate(-0.14);
      c.fillStyle = '#a94e42';
      c.fillRect(-200, -34, 400, 68);
      c.strokeStyle = '#242622';
      c.lineWidth = 4;
      c.strokeRect(-200, -34, 400, 68);
      c.fillStyle = '#ffffff';
      c.font = '700 28px "Space Mono", monospace';
      c.fillText('AUTO-REJECTED 0.004s', 0, 2);
      c.restore();
    }
  };

  const { screenTex } = applyScreenTexture(laptop, {
    nodeName: 'screen_mesh',
    width: 512,
    height: 314,
    drawFn: (c, w, h) => drawPortal(c, w, h),
  });

  // Applicant seated flush on chair seat y = 0.460 -> pelvisY = 0.532
  const applicant = getModel('human_standard');
  tintHuman(applicant, { jacket: 0x3b4048, shirt: 0xf4f3ef, pants: 0x242622 });
  applicant.position.set(0, 0, 0.58);
  applicant.rotation.y = Math.PI;
  poseHuman(applicant, { preset: 'type', pelvisY: 0.532 });
  root.add(applicant);

  const goldBurst = makeParticleBurst({
    count: 16,
    color: 0xf59e0b,
    size: 0.06,
    spread: 1.1,
    speedY: 2.2,
    minY: 0.75,
    seed: 280,
    origin: [0, 1.15, -0.05],
  });
  root.add(goldBurst.group);

  const submittedCard = makeLabelCard('SUBMITTED // SYNERGY+', {
    width: 1.95,
    height: 0.4,
    bg: '#476b5b',
    border: '#f6efd9',
    color: '#f4f3ef',
    font: '700 26px "Space Mono", monospace',
    opacity: 0,
  });
  submittedCard.position.set(-0.05, 1.72, -0.05);
  submittedCard.rotation.y = -0.24;
  submittedCard.visible = false;
  root.add(submittedCard);

  const rejectedCard = makeLabelCard('AUTO-REJECTED 0.004s', {
    width: 2.05,
    height: 0.42,
    bg: '#a94e42',
    border: '#242622',
    color: '#f4f3ef',
    font: '700 26px "Space Mono", monospace',
    opacity: 0,
  });
  rejectedCard.position.set(-0.05, 1.72, -0.05);
  rejectedCard.rotation.y = -0.24;
  rejectedCard.visible = false;
  root.add(rejectedCard);

  return {
    cameraPos: [-1.95, 2.25, 3.65],
    cameraTarget: [0, 0.92, 0.05],
    lighting: { mood: 'corporate', accentColor: 0xfde68a, accentIntensity: 0.75, accentPos: [0.4, 1.6, 0.2] },
    idle(elapsedSec) {
      poseHuman(applicant, { preset: 'type', pelvisY: 0.532, phase: elapsedSec * 6 });
      const cursorOn = Math.floor(elapsedSec * 2) % 2 === 0;
      screenTex.update((c, w, h) => drawPortal(c, w, h, { cursorOn }));
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'Your polished enthusiasm goes to the hiring portal.'
        : 'Your honest answer goes to the hiring portal.';
      let lastStage = -1;
      const baseAccent = new ctx.THREE.Color(0xfde68a);
      const warmAccent = new ctx.THREE.Color(0xf59e0b);
      const redAccent = new ctx.THREE.Color(0xa94e42);
      const curAccent = new ctx.THREE.Color();

      return {
        outcome,
        draw(t) {
          const typing = t < 0.68;
          const torsoX = isA
            ? lerp(0, 0.1, subProgress(t, 0, 0.2))
            : (t < 0.72 ? lerp(0, 0.1, subProgress(t, 0, 0.2)) : lerp(0.1, -0.15, subProgress(t, 0.72, 0.85)));
          poseHuman(applicant, {
            preset: 'type',
            pelvisY: 0.532,
            phase: typing ? t * (isA ? 32 : 18) : 0,
            torsoX,
          });

          const stage = t >= 0.75 ? 3 : (t >= 0.5 ? 2 : (t >= 0.2 ? 1 : 0));
          if (stage !== lastStage) {
            lastStage = stage;
            const line1 = stage >= 1
              ? (isA ? 'Since childhood, freight has' : 'I require currency for')
              : '';
            const line2 = stage >= 2
              ? (isA ? 'been my greatest passion.' : 'food and shelter.')
              : '';
            screenTex.update((c, w, h) => drawPortal(c, w, h, {
              line1,
              line2,
              submitted: stage >= 3,
              rejected: !isA && stage >= 3,
              cursorOn: true,
            }));
          }

          const uCard = easeOutCubic(subProgress(t, 0.72, 0.96));
          if (isA) {
            goldBurst.update(subProgress(t, 0.75, 1.0));
            submittedCard.visible = uCard > 0.01;
            submittedCard.position.y = lerp(1.58, 1.84, uCard);
            submittedCard.material.opacity = uCard;
            rejectedCard.visible = false;
            curAccent.copy(baseAccent).lerp(warmAccent, uCard);
            helpers.setLighting({
              mood: 'corporate',
              accentColor: curAccent.getHex(),
              accentIntensity: 0.75 + 0.6 * uCard,
              accentPos: [lerp(0.4, 0.3, uCard), lerp(1.6, 1.7, uCard), lerp(0.2, 0.3, uCard)],
            });
          } else {
            goldBurst.update(0);
            submittedCard.visible = false;
            rejectedCard.visible = uCard > 0.01;
            rejectedCard.position.y = lerp(1.58, 1.84, uCard);
            rejectedCard.material.opacity = uCard;
            curAccent.copy(baseAccent).lerp(redAccent, uCard);
            helpers.setLighting({
              mood: 'corporate',
              accentColor: curAccent.getHex(),
              accentIntensity: 0.75 + 0.85 * uCard,
              accentPos: [lerp(0.4, 0.3, uCard), lerp(1.6, 1.7, uCard), lerp(0.2, 0.3, uCard)],
            });
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_9 — The Mirror Problem (Morning Crisis)
// ---------------------------------------------------------------------------
function buildP2_9(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth, snapToY, poseHuman, tintHuman, applyScreenTexture,
    lerp, subProgress, easeInOut, easeOutCubic,
  } = helpers;

  root.add(makePlinth({ width: 10.2, depth: 6.2 }));

  // Bed (extract ONLY bed_frame, mattress_top, pillow; exclude monitor_stand)
  const medPack = getModel('medical_bed_monitor');
  const bedGroup = new THREE.Group();
  const bedFrame = extractProp(medPack, 'bed_frame');
  const mattress = extractProp(medPack, 'mattress_top');
  const pillow = extractProp(medPack, 'pillow');
  pillow.position.set(-0.7, 0.64, 0);
  bedGroup.add(bedFrame, mattress, pillow);
  // Orient bed with headboard toward -Z back wall so right arm reaches nightstand cleanly
  bedGroup.position.set(-1.25, 0, -0.35);
  bedGroup.rotation.y = -Math.PI / 2;
  snapToY(bedGroup, 0);
  root.add(bedGroup);

  const duvet = makeSimpleBox(THREE, 0.88, 0.13, 1.28, 0x476b5b, { roughness: 0.9 });
  duvet.position.set(-1.25, 0.705, -0.04);
  root.add(duvet);

  // Sleeper inside donorPivot supine on mattress top y = 0.640 (feet +0.45, head -1.05 on pillow)
  const donorPivot = new THREE.Group();
  const sleeper = getModel('human_standard');
  tintHuman(sleeper, { jacket: 0x6d7185, shirt: 0xf4f3ef, pants: 0x3b4048 });
  sleeper.rotation.x = -Math.PI / 2;
  donorPivot.add(sleeper);
  donorPivot.position.set(-1.25, 0, 0.45);
  snapToY(donorPivot, 0.64);
  const bedBaseY = donorPivot.position.y;
  root.add(donorPivot);

  // Nightstand right beside sleeper's right shoulder
  const nightstand = makeSimpleBox(THREE, 0.68, 0.56, 0.56, 0x6e4c36);
  nightstand.position.set(-0.35, 0.28, -0.78);
  root.add(nightstand);

  const propsPack = getModel('pastry_plate_props');
  const alarmClock = extractProp(propsPack, 'alarm_clock');
  alarmClock.scale.setScalar(2.4);
  alarmClock.position.set(-0.35, 0.56, -0.78);
  snapToY(alarmClock, 0.56);
  root.add(alarmClock);

  const snoozeBtn = alarmClock.getObjectByName('snooze_btn');

  const drawClock = (c, w, h, timeStr, subText, subColor = '#fca5a5') => {
    c.fillStyle = '#141615';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#a94e42';
    c.lineWidth = 6;
    c.strokeRect(4, 4, w - 8, h - 8);
    c.fillStyle = subColor === '#86efac' ? '#86efac' : '#f87171';
    c.font = '700 104px "Space Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(timeStr, w / 2, h * 0.42);
    c.fillStyle = subColor;
    c.font = '700 30px "Space Mono", monospace';
    c.fillText(subText, w / 2, h * 0.8);
  };
  const { screenTex: clockTex } = applyScreenTexture(alarmClock, {
    nodeName: 'clock_screen',
    width: 512,
    height: 232,
    drawFn: (c, w, h) => drawClock(c, w, h, '06:30', 'ALARM RINGING'),
  });

  const ringWave = makeAcousticRings(THREE, 1, 0.42, 0.02, 0xa94e42)[0];
  ringWave.position.set(-0.35, 0.82, -0.78);
  ringWave.rotation.x = Math.PI / 2;
  ringWave.scale.setScalar(0.8);
  ringWave.material.opacity = 0.75;
  root.add(ringWave);

  // Bathroom mirror on right
  const mirrorGroup = new THREE.Group();
  mirrorGroup.position.set(2.25, 1.35, -0.75);
  mirrorGroup.rotation.y = -0.35;
  const mirrorFrame = makeSimpleBox(THREE, 1.12, 1.48, 0.08, 0x6e4c36);
  const mirrorGlass = new THREE.Mesh(
    markGeo(new THREE.BoxGeometry(0.96, 1.32, 0.03)),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.18 }),
  );
  mirrorGlass.position.z = 0.035;
  mirrorGroup.add(mirrorFrame, mirrorGlass);
  root.add(mirrorGroup);

  return {
    cameraPos: [0, 2.35, 5.4],
    cameraTarget: [0.25, 0.95, 0],
    lighting: { mood: 'dusk', accentColor: 0x94a3b8, accentIntensity: 0.5, accentPos: [0, 2.2, 1.0] },
    idle(elapsedSec) {
      alarmClock.rotation.z = 0.04 * Math.sin(elapsedSec * 24);
      const p = (elapsedSec * 1.4) % 1;
      ringWave.scale.setScalar(0.8 + 0.8 * p);
      ringWave.material.opacity = 0.75 * (1 - p);
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'Four snoozes later, it is 7:06. Time to rush.'
        : 'You switch off the alarm and get out of bed.';
      let lastClockState = '';
      const duskAccent = new THREE.Color(0x94a3b8);
      const sunAccent = new THREE.Color(0xfbbf24);
      const curAccent = new THREE.Color();

      return {
        outcome,
        draw(t) {
          if (isA) {
            const slapCenters = [0.14, 0.34, 0.54, 0.74];
            let slapPulse = 0;
            for (const c of slapCenters) {
              const d = Math.abs(t - c);
              if (d < 0.07) {
                slapPulse = Math.max(slapPulse, 1 - d / 0.07);
              }
            }
            const uPanic = easeOutCubic(subProgress(t, 0.84, 1.0));

            donorPivot.position.set(-1.25, bedBaseY, 0.45);
            donorPivot.rotation.y = 0;
            poseHuman(sleeper, {
              preset: 'stand',
              torsoX: lerp(0, 1.05, uPanic),
              armRZ: 1.35 * slapPulse,
              armRX: -0.25 * slapPulse,
            });
            sleeper.rotation.x = -Math.PI / 2;
            duvet.position.y = lerp(0.705, 0.68, uPanic);

            if (snoozeBtn) {
              snoozeBtn.position.y = lerp(0.18, 0.162, slapPulse);
            }
            alarmClock.rotation.z = slapPulse > 0.1 ? 0 : 0.03 * Math.sin(t * 60);

            const times = ['06:30', '06:39', '06:48', '06:57', '07:06'];
            let idx = 0;
            if (t >= 0.74) idx = 4;
            else if (t >= 0.54) idx = 3;
            else if (t >= 0.34) idx = 2;
            else if (t >= 0.14) idx = 1;
            const sub = t >= 0.14 ? 'One more snooze…' : 'ALARM RINGING';
            const stateKey = `${times[idx]}|${sub}`;
            if (stateKey !== lastClockState) {
              lastClockState = stateKey;
              clockTex.update((c, w, h) => drawClock(c, w, h, times[idx], sub, '#fca5a5'));
            }

            const ringPhase = (t * 4) % 1;
            ringWave.scale.setScalar(0.8 + 0.8 * ringPhase);
            ringWave.material.opacity = 0.75 * (1 - ringPhase);
            curAccent.copy(duskAccent).lerp(sunAccent, t);
            helpers.setLighting({
              mood: 'dusk',
              accentColor: curAccent.getHex(),
              accentIntensity: lerp(0.5, 1.6, t),
              accentPos: [0, lerp(2.2, 2.4, t), 1.0],
            });
          } else {
            const uOff = subProgress(t, 0, 0.35);
            const slap = Math.sin(Math.PI * uOff);
            const uRise = easeInOut(subProgress(t, 0.35, 0.95));

            duvet.position.y = 0.705;
            if (snoozeBtn) {
              snoozeBtn.position.y = lerp(0.18, 0.162, slap);
            }
            alarmClock.rotation.z = 0;

            const stateKey = t >= 0.18 ? '06:30|Alarm off' : '06:30|ALARM RINGING';
            if (stateKey !== lastClockState) {
              lastClockState = stateKey;
              clockTex.update((c, w, h) => drawClock(
                c, w, h,
                '06:30',
                t >= 0.18 ? 'Alarm off' : 'ALARM RINGING',
                t >= 0.18 ? '#86efac' : '#fca5a5',
              ));
            }
            const uRingFade = Math.min(1, uOff * 1.5);
            ringWave.scale.setScalar(lerp(0.8, 1.15, uRingFade));
            ringWave.material.opacity = 0.75 * (1 - uRingFade);
            helpers.setLighting({
              mood: 'dusk',
              accentColor: 0x94a3b8,
              accentIntensity: 0.5,
              accentPos: [0, 2.2, 1.0],
            });

            if (t < 0.35) {
              donorPivot.position.set(-1.25, bedBaseY, 0.45);
              donorPivot.rotation.y = 0;
              poseHuman(sleeper, {
                preset: 'stand',
                armRZ: 1.35 * slap,
                armRX: -0.25 * slap,
              });
              sleeper.rotation.x = -Math.PI / 2;
            } else {
              const uStand = Math.min(1, uRise * 2.5);
              donorPivot.position.set(
                lerp(-1.25, 1.45, uRise),
                lerp(bedBaseY, 0, uStand),
                lerp(0.45, 0.15, uRise),
              );
              donorPivot.rotation.y = lerp(0, 1.05, uRise);
              poseHuman(sleeper, { preset: 'walk', phase: uRise * 10 });
              sleeper.rotation.x = lerp(-Math.PI / 2, 0, uStand);
              if (uStand >= 1) {
                snapToY(donorPivot, 0);
              }
            }
          }
        },
      };
    },
  };
}

// ---------------------------------------------------------------------------
// p2_10 — The Void Supermarket
// ---------------------------------------------------------------------------
function buildP2_10(ctx) {
  const { THREE, getModel, helpers, root } = ctx;
  const {
    makePlinth, snapToY, poseHuman, tintHuman, applyScreenTexture,
    createScreenTexture, makeLabelCard, lerp, subProgress, easeOutCubic,
  } = helpers;

  root.add(makePlinth({ width: 11.4, depth: 6.8 }));

  const propsPack = getModel('pastry_plate_props');
  const shelf = extractProp(propsPack, 'olive_oil_shelf');
  shelf.scale.setScalar(1.2);
  shelf.position.set(-2.55, 0, -0.55);
  shelf.rotation.y = 0.35;
  snapToY(shelf, 0);
  root.add(shelf);

  const kiosk = getModel('checkout_kiosk');
  kiosk.scale.setScalar(1.25);
  kiosk.position.set(1.05, 0, -0.25);
  kiosk.rotation.y = -0.25;
  snapToY(kiosk, 0);
  root.add(kiosk);

  const basket = extractProp(propsPack, 'shopping_basket');
  basket.position.set(-0.36, 0.89, 0);
  kiosk.add(basket);

  const drawKioskScreen = (c, w, h, state = 'idle', pulse = 1) => {
    c.fillStyle = '#14181a';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#93642f';
    c.lineWidth = 8;
    c.strokeRect(6, 6, w - 12, h - 12);

    c.fillStyle = '#f4f3ef';
    c.font = '700 40px "Space Mono", monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('DONATE $1.00 TO END', w / 2, 70, w - 36);
    c.fillStyle = '#fcd34d';
    c.fillText('EXISTENTIAL DREAD?', w / 2, 124, w - 36);

    if (state === 'yes') {
      c.fillStyle = '#476b5b';
      c.fillRect(42, 176, w - 84, 132);
      c.fillStyle = '#ffffff';
      c.font = '700 46px "Space Mono", monospace';
      c.fillText('THANK YOU!', w / 2, 242);
      return;
    }

    // Left YES $1 button
    c.fillStyle = '#476b5b';
    c.fillRect(36, 196, 200, 114);
    c.strokeStyle = pulse > 0.5 ? '#86efac' : '#476b5b';
    c.lineWidth = 5;
    c.strokeRect(36, 196, 200, 114);
    c.fillStyle = '#ffffff';
    c.font = '700 36px "Space Mono", monospace';
    c.fillText('YES $1', 136, 253);

    // Right NO $0 button
    c.fillStyle = '#a94e42';
    c.fillRect(276, 196, 200, 114);
    c.strokeStyle = state === 'no' ? '#fef08a' : (pulse > 0.5 ? '#fca5a5' : '#a94e42');
    c.lineWidth = state === 'no' ? 8 : 5;
    c.strokeRect(276, 196, 200, 114);
    c.fillStyle = '#ffffff';
    c.fillText('NO $0', 376, 253);
  };

  const { screenTex: kioskTex } = applyScreenTexture(kiosk, {
    nodeName: 'screen_mesh',
    width: 512,
    height: 372,
    drawFn: (c, w, h) => drawKioskScreen(c, w, h, 'idle', 1),
  });

  // Receipt ribbon pivot clearing kiosk cabinet front z = +0.28 at local z = +0.312
  const receiptPivot = new THREE.Group();
  receiptPivot.position.set(0.36, 0.915, 0.312);
  receiptPivot.scale.y = 0.001;
  receiptPivot.visible = false;
  kiosk.add(receiptPivot);

  let currentReceiptAmount = '$0.00';
  const receiptScreen = createScreenTexture({
    width: 256,
    height: 512,
    drawFn: (c, w, h) => {
      c.fillStyle = '#f8f7f3';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#d6d5ce';
      c.lineWidth = 6;
      c.strokeRect(4, 4, w - 8, h - 8);
      c.fillStyle = '#242622';
      c.font = '700 24px "Space Mono", monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('EXISTENTIAL', w / 2, 70);
      c.fillText('VOID MART', w / 2, 112);
      c.fillText('-----------', w / 2, 165);
      c.fillText('Donation:', w / 2, 240);
      c.fillStyle = currentReceiptAmount === '$1.00' ? '#476b5b' : '#a94e42';
      c.font = '700 44px "Space Mono", monospace';
      c.fillText(currentReceiptAmount, w / 2, 320);
    },
  });
  const receiptGeo = markGeo(new THREE.PlaneGeometry(0.14, 0.56));
  const receiptMat = new THREE.MeshStandardMaterial({
    map: receiptScreen.texture,
    roughness: 0.85,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const receiptMesh = new THREE.Mesh(receiptGeo, receiptMat);
  receiptMesh.position.set(0, -0.28, 0);
  receiptPivot.add(receiptMesh);

  // Golden halo + badge for Option B
  const halo = makeAcousticRings(THREE, 1, 0.48, 0.025, 0xfbbf24)[0];
  halo.position.set(1.05, 2.25, -0.25);
  halo.rotation.x = Math.PI / 2;
  halo.material.opacity = 0;
  root.add(halo);

  const donatedCard = makeLabelCard('RECEIPT: $1.00', {
    width: 1.65,
    height: 0.38,
    bg: '#476b5b',
    border: '#fbbf24',
    color: '#f4f3ef',
    font: '700 26px "Space Mono", monospace',
    opacity: 0,
  });
  donatedCard.position.set(1.05, 2.35, -0.25);
  donatedCard.visible = false;
  root.add(donatedCard);

  const you = getModel('human_standard');
  tintHuman(you, { jacket: 0x93642f, shirt: 0xf6efd9, pants: 0x242622 });
  you.position.set(0.45, 0, 0.85);
  you.rotation.y = 2.65;
  poseHuman(you, 'stand');
  snapToY(you, 0);
  root.add(you);

  const queue = [
    { pos: [-0.35, 0, 1.55], rot: 2.35 },
    { pos: [-0.95, 0, 1.8], rot: 2.2 },
  ].map((cfg) => {
    const q = getModel('human_standard');
    tintHuman(q, { jacket: 0x6d7185, shirt: 0xf4f3ef, pants: 0x3b4048 });
    q.position.set(...cfg.pos);
    q.rotation.y = cfg.rot;
    poseHuman(q, 'stand');
    snapToY(q, 0);
    root.add(q);
    return q;
  });

  return {
    cameraPos: [-0.6, 2.75, 6.75],
    cameraTarget: [0.3, 0.98, 0],
    lighting: { mood: 'corporate', accentColor: 0x93642f, accentIntensity: 0.65, accentPos: [1.1, 2.2, 0.8] },
    idle(elapsedSec) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 4);
      kioskTex.update((c, w, h) => drawKioskScreen(c, w, h, 'idle', pulse));
      queue.forEach((q, idx) => {
        const head = q.getObjectByName('head');
        if (head) head.rotation.y = 0.14 * Math.sin(elapsedSec * 1.6 + idx * 1.4);
      });
    },
    prepare(choiceKey) {
      const isA = choiceKey === 'A';
      const outcome = isA
        ? 'No donation added. Your receipt prints.'
        : 'One dollar added. Your receipt prints.';
      let lastScreenState = null;

      return {
        outcome,
        draw(t) {
          const uTap = subProgress(t, 0, 0.35);
          const uPrint = easeOutCubic(subProgress(t, 0.35, 0.95));

          poseHuman(you, {
            preset: 'stand',
            armRX: -1.25 * Math.sin(Math.PI * uTap),
            armRY: isA ? -0.18 * uTap : 0.22 * uTap,
          });
          snapToY(you, 0);

          const screenState = t >= 0.25 ? (isA ? 'no' : 'yes') : 'idle';
          const targetAmt = isA ? '$0.00' : '$1.00';
          if (screenState !== lastScreenState || currentReceiptAmount !== targetAmt) {
            lastScreenState = screenState;
            currentReceiptAmount = targetAmt;
            kioskTex.update((c, w, h) => drawKioskScreen(c, w, h, screenState, 1));
            receiptScreen.update();
          }

          receiptPivot.visible = uPrint > 0.01;
          receiptPivot.scale.y = Math.max(0.01, uPrint);

          if (isA) {
            halo.material.opacity = 0;
            donatedCard.visible = false;
            queue.forEach((q) => {
              poseHuman(q, { preset: 'stand', torsoX: 0.15 * uPrint });
              snapToY(q, 0);
            });
          } else {
            const uHalo = easeOutCubic(subProgress(t, 0.3, 0.95));
            halo.material.opacity = 0.78 * uHalo;
            halo.scale.setScalar(lerp(0.75, 1.12, uHalo));
            donatedCard.visible = uHalo > 0.05;
            donatedCard.material.opacity = uHalo;
            donatedCard.position.y = lerp(2.15, 2.38, uHalo);
            queue.forEach((q) => {
              poseHuman(q, 'stand');
              snapToY(q, 0);
            });
          }
        },
      };
    },
  };
}

export const scenesP2 = {
  p2_1: buildP2_1,
  p2_2: buildP2_2,
  p2_3: buildP2_3,
  p2_4: buildP2_4,
  p2_5: buildP2_5,
  p2_6: buildP2_6,
  p2_7: buildP2_7,
  p2_8: buildP2_8,
  p2_9: buildP2_9,
  p2_10: buildP2_10,
};
