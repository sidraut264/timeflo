/**
 * Singleton WebGL 3D stage engine, GLB template cache, diorama helpers,
 * and deterministic sceneDirector for The Existential Compendium.
 */

import * as THREE from '../zen/cloud-hop/vendor/three.module.js';
import { loadGLB, cloneModel } from './compendium-glb-loader.js';

const MODEL_MANIFEST = [
  'human_standard',
  'human_heavy',
  'human_child',
  'vintage_tram',
  'switch_lever',
  'footbridge',
  'medical_bed_monitor',
  'interrogation_desk_chair',
  'pharmacy_cabinet',
  'radium_vial',
  'crowbar',
  'experience_vat',
  'time_bomb_crate',
  'gyges_ring_pedestal',
  'utopia_tree_bench',
  'cubicle_desk',
  'elevator_cabin',
  'lounge_sofa_tv',
  'smartphone',
  'laptop',
  'checkout_kiosk',
  'pastry_plate_props',
];

const MOOD_PRESETS = {
  warm: {
    bg: 0xdeded8,
    fogNear: 18,
    fogFar: 44,
    hemiSky: 0xfff8ee,
    hemiGround: 0xb7b3a8,
    hemiInt: 1.65,
    keyColor: 0xfff6e5,
    keyInt: 1.85,
    rimColor: 0xc8d3dc,
    rimInt: 0.65,
  },
  clinical: {
    bg: 0xe4ebeb,
    fogNear: 18,
    fogFar: 44,
    hemiSky: 0xffffff,
    hemiGround: 0x9aa8ab,
    hemiInt: 1.85,
    keyColor: 0xf5f9fa,
    keyInt: 1.65,
    rimColor: 0xbae6fd,
    rimInt: 0.70,
  },
  nocturnal: {
    bg: 0x2b3240,
    fogNear: 14,
    fogFar: 38,
    hemiSky: 0x4f5b73,
    hemiGround: 0x1b1f29,
    hemiInt: 1.10,
    keyColor: 0xdbeafe,
    keyInt: 1.35,
    rimColor: 0xfde68a,
    rimInt: 0.85,
  },
  bunker: {
    bg: 0x262826,
    fogNear: 12,
    fogFar: 34,
    hemiSky: 0x52564e,
    hemiGround: 0x181917,
    hemiInt: 0.95,
    keyColor: 0xffe8c2,
    keyInt: 1.70,
    rimColor: 0xf87171,
    rimInt: 0.80,
  },
  dusk: {
    bg: 0xd8d5cc,
    fogNear: 16,
    fogFar: 40,
    hemiSky: 0xf5e8d0,
    hemiGround: 0x7d776c,
    hemiInt: 1.45,
    keyColor: 0xffdfad,
    keyInt: 1.80,
    rimColor: 0xfbbf24,
    rimInt: 0.75,
  },
  corporate: {
    bg: 0xe4e6e3,
    fogNear: 18,
    fogFar: 44,
    hemiSky: 0xf4f5f3,
    hemiGround: 0x9da19b,
    hemiInt: 1.75,
    keyColor: 0xfafaf8,
    keyInt: 1.75,
    rimColor: 0x94a3b8,
    rimInt: 0.60,
  },
};

const TEXTURE_SLOTS = [
  'map',
  'emissiveMap',
  'alphaMap',
  'roughnessMap',
  'metalnessMap',
  'normalMap',
  'bumpMap',
];

const DEFAULT_BASE_ASSET_URL = new URL('./assets/compendium-glb', import.meta.url).href.replace(/\/+$/, '');

// ---------------------------------------------------------------------------
// Math Helpers
// ---------------------------------------------------------------------------

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function subProgress(t, start, end) {
  const span = end - start;
  return clamp01((t - start) / (span || 1));
}

function easeInOut(t) {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - clamp01(t), 3);
}

function smoothstep(a, b, x) {
  const t = b === undefined ? clamp01(a) : clamp01((x - a) / ((b - a) || 1));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Geometry, Grounding, Screen, Label & Character Helpers
// ---------------------------------------------------------------------------

function markProceduralGeometry(geo) {
  if (geo && geo.userData) {
    geo.userData.isGlbTemplateGeometry = false;
  }
  return geo;
}

function snapToY(obj, targetY = 0) {
  if (!obj) return obj;
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (!box.isEmpty() && Number.isFinite(box.min.y)) {
    obj.position.y += targetY - box.min.y;
    obj.updateMatrixWorld(true);
  }
  return obj;
}

function createScreenTexture({ width = 512, height = 256, drawFn } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const update = (nextDrawFn = drawFn) => {
    if (typeof nextDrawFn === 'function' && ctx) {
      nextDrawFn(ctx, width, height, canvas);
    }
    texture.needsUpdate = true;
  };

  if (typeof drawFn === 'function') {
    update(drawFn);
  }

  return { texture, canvas, ctx, update };
}

function findTargetMesh(target, nodeName) {
  if (!target) return null;
  if (target.isMesh) return target;
  const named = typeof target.getObjectByName === 'function' ? target.getObjectByName(nodeName) : null;
  if (named) {
    if (named.isMesh) return named;
    let firstChildMesh = null;
    named.traverse((child) => {
      if (!firstChildMesh && child.isMesh) firstChildMesh = child;
    });
    if (firstChildMesh) return firstChildMesh;
  }
  let fallback = null;
  if (typeof target.traverse === 'function') {
    target.traverse((child) => {
      if (!fallback && child.isMesh && child.userData?.materialName === 'screen_dark') {
        fallback = child;
      }
    });
  }
  return fallback;
}

function applyScreenTexture(target, screenTexOrOpts, opts = {}, registerTexture = null) {
  const nodeName = opts.nodeName || 'screen_mesh';
  const mesh = findTargetMesh(target, nodeName);
  if (!mesh) {
    throw new Error(`applyScreenTexture: could not find mesh or node '${nodeName}'`);
  }

  const screenTex = screenTexOrOpts && screenTexOrOpts.texture
    ? screenTexOrOpts
    : createScreenTexture(
      typeof screenTexOrOpts === 'function'
        ? { drawFn: screenTexOrOpts }
        : (screenTexOrOpts || {}),
    );

  if (typeof registerTexture === 'function' && screenTex?.texture) {
    registerTexture(screenTex.texture);
  }

  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const mat of materials) {
    if (!mat) continue;
    mat.color.setHex(0xffffff);
    mat.map = screenTex.texture;
    mat.emissive.setHex(0xffffff);
    mat.emissiveMap = screenTex.texture;
    mat.emissiveIntensity = opts.emissiveIntensity ?? 0.65;
    mat.roughness = opts.roughness ?? 0.35;
    mat.metalness = opts.metalness ?? 0.05;
    mat.needsUpdate = true;
  }

  return { mesh, screenTex };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function makeLabelCard(text, opts = {}, registerTexture = null) {
  const cfg = {
    width: 2.1,
    height: 0.54,
    bg: '#f4f3ef',
    border: '#d6d5ce',
    borderWidth: 6,
    color: '#242622',
    font: '700 32px "Plus Jakarta Sans", sans-serif',
    subtext: '',
    subFont: '600 22px "Plus Jakarta Sans", sans-serif',
    subColor: '#666b63',
    radius: 18,
    doubleSided: true,
    opacity: 1,
    emissive: 0.25,
    ...opts,
  };

  const texW = 512;
  const texH = Math.max(128, Math.round(512 * (cfg.height / cfg.width)));

  const renderCard = (ctx, w, h, currentText, currentCfg) => {
    ctx.clearRect(0, 0, w, h);
    const pad = Math.max(2, currentCfg.borderWidth / 2);
    drawRoundedRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, currentCfg.radius);
    ctx.fillStyle = currentCfg.bg;
    ctx.fill();
    if (currentCfg.borderWidth > 0 && currentCfg.border) {
      ctx.lineWidth = currentCfg.borderWidth;
      ctx.strokeStyle = currentCfg.border;
      ctx.stroke();
    }

    const lines = String(currentText ?? '').split('\n');
    const hasSub = Boolean(currentCfg.subtext);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = currentCfg.font;
    ctx.fillStyle = currentCfg.color;
    const lineHeight = 38;
    const subGap = hasSub ? 28 : 0;
    const totalHeight = lines.length * lineHeight + subGap;
    let startY = h / 2 - totalHeight / 2 + lineHeight / 2;

    for (const line of lines) {
      ctx.fillText(line, w / 2, startY);
      startY += lineHeight;
    }

    if (hasSub) {
      ctx.font = currentCfg.subFont;
      ctx.fillStyle = currentCfg.subColor;
      ctx.fillText(String(currentCfg.subtext), w / 2, startY + 2);
    }
  };

  let activeText = text;
  let activeCfg = { ...cfg };

  const screenTex = createScreenTexture({
    width: texW,
    height: texH,
    drawFn: (ctx, w, h) => renderCard(ctx, w, h, activeText, activeCfg),
  });

  if (typeof registerTexture === 'function') {
    registerTexture(screenTex.texture);
  }

  const geo = markProceduralGeometry(new THREE.PlaneGeometry(cfg.width, cfg.height));
  const mat = new THREE.MeshStandardMaterial({
    map: screenTex.texture,
    emissiveMap: screenTex.texture,
    emissive: 0xffffff,
    emissiveIntensity: cfg.emissive,
    roughness: 0.8,
    metalness: 0,
    transparent: true,
    opacity: cfg.opacity,
    side: cfg.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.userData.screenTex = screenTex;
  mesh.userData.updateText = (newText, nextOpts = {}) => {
    activeText = newText;
    activeCfg = { ...activeCfg, ...nextOpts };
    if (nextOpts.opacity !== undefined) {
      mat.opacity = nextOpts.opacity;
    }
    if (nextOpts.emissive !== undefined) {
      mat.emissiveIntensity = nextOpts.emissive;
    }
    screenTex.update((ctx, w, h) => renderCard(ctx, w, h, activeText, activeCfg));
  };

  return mesh;
}

function createRoundedRectShape(width, depth, radius) {
  const shape = new THREE.Shape();
  const hw = width / 2;
  const hd = depth / 2;
  const r = Math.max(0, Math.min(radius, hw * 0.45, hd * 0.45));
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  return shape;
}

function makePlinth(opts = {}) {
  const {
    width = 11.6,
    depth = 7.4,
    height = 0.42,
    bevel = 0.06,
    radius = 0.32,
    color = 0xeeede8,
    rimColor = 0xd6d5ce,
    topY = 0,
    receiveShadow = true,
  } = opts;

  const group = new THREE.Group();
  group.name = 'stage_plinth';

  const shape = createRoundedRectShape(width, depth, radius);
  const extrudeDepth = Math.max(0.04, height - bevel * 2);
  const topGeo = markProceduralGeometry(
    new THREE.ExtrudeGeometry(shape, {
      depth: extrudeDepth,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      curveSegments: 4,
    }),
  );
  topGeo.rotateX(-Math.PI / 2);
  topGeo.computeBoundingBox();
  const topShiftY = topY - topGeo.boundingBox.max.y;
  topGeo.translate(0, topShiftY, 0);
  const bodyBottom = topGeo.boundingBox.min.y;

  const topMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.88,
    metalness: 0.02,
  });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.castShadow = false;
  topMesh.receiveShadow = receiveShadow;
  group.add(topMesh);

  const skirtHeight = 0.14;
  const skirtShape = createRoundedRectShape(
    Math.max(0.4, width - bevel * 1.5),
    Math.max(0.4, depth - bevel * 1.5),
    Math.max(0.05, radius - bevel * 0.5),
  );
  const skirtGeo = markProceduralGeometry(
    new THREE.ExtrudeGeometry(skirtShape, {
      depth: skirtHeight,
      bevelEnabled: false,
      curveSegments: 4,
    }),
  );
  skirtGeo.rotateX(-Math.PI / 2);
  skirtGeo.computeBoundingBox();
  skirtGeo.translate(0, bodyBottom - skirtGeo.boundingBox.max.y, 0);

  const skirtMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    roughness: 0.9,
    metalness: 0.03,
  });
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.castShadow = false;
  skirtMesh.receiveShadow = false;
  group.add(skirtMesh);

  return group;
}

function poseHuman(human, pose = 'stand') {
  if (!human) return human;

  const pelvis = human.getObjectByName('pelvis');
  const torso = human.getObjectByName('torso');
  const head = human.getObjectByName('head');
  const armL = human.getObjectByName('armL');
  const armR = human.getObjectByName('armR');
  const legL = human.getObjectByName('legL');
  const legR = human.getObjectByName('legR');

  if (pelvis && human.userData._basePelvisY === undefined) {
    human.userData._basePelvisY = Number.isFinite(pelvis.position.y) ? pelvis.position.y : 0.78;
  }
  const basePelvisY = human.userData._basePelvisY ?? 0.78;

  // Reset to clean baseline so repeated draw(t) calls never drift
  human.rotation.x = 0;
  if (pelvis) {
    pelvis.position.y = basePelvisY;
    pelvis.rotation.set(0, 0, 0);
  }
  if (torso) torso.rotation.set(0, 0, 0);
  if (head) head.rotation.set(0, 0, 0);
  if (armL) armL.rotation.set(0, 0, 0);
  if (armR) armR.rotation.set(0, 0, 0);
  if (legL) legL.rotation.set(0, 0, 0);
  if (legR) legR.rotation.set(0, 0, 0);

  const cfg = typeof pose === 'string' ? { preset: pose } : (pose || {});
  const preset = cfg.preset || 'stand';
  const phase = cfg.phase || 0;
  const s = Math.sin(phase);

  switch (preset) {
    case 'sit': {
      if (pelvis) pelvis.position.y = basePelvisY - 0.34;
      if (legL) legL.rotation.x = -Math.PI / 2;
      if (legR) legR.rotation.x = -Math.PI / 2;
      if (armL) armL.rotation.x = -0.35;
      if (armR) armR.rotation.x = -0.35;
      break;
    }
    case 'walk': {
      if (legL) legL.rotation.x = 0.55 * s;
      if (legR) legR.rotation.x = -0.55 * s;
      if (armL) armL.rotation.x = -0.45 * s;
      if (armR) armR.rotation.x = 0.45 * s;
      if (pelvis) pelvis.position.y = basePelvisY + Math.abs(s) * 0.03;
      break;
    }
    case 'push': {
      if (torso) torso.rotation.x = 0.35;
      if (armL) armL.rotation.x = -1.35;
      if (armR) armR.rotation.x = -1.35;
      break;
    }
    case 'reach': {
      if (armR) {
        armR.rotation.x = -1.15;
        armR.rotation.z = -0.15;
      }
      break;
    }
    case 'lie': {
      human.rotation.x = -Math.PI / 2;
      if (cfg.snapToGround) {
        snapToY(human, cfg.targetY ?? 0);
      }
      break;
    }
    case 'flail': {
      if (armL) armL.rotation.x = -2.2 + 0.55 * s;
      if (armR) armR.rotation.x = -2.2 - 0.55 * s;
      if (head) head.rotation.z = 0.18 * s;
      break;
    }
    case 'slump': {
      if (torso) torso.rotation.x = 0.28;
      if (head) head.rotation.x = 0.35;
      if (armL) armL.rotation.x = 0.1;
      if (armR) armR.rotation.x = 0.1;
      break;
    }
    case 'cheer': {
      if (armL) {
        armL.rotation.x = -2.65;
        armL.rotation.z = 0.32;
      }
      if (armR) {
        armR.rotation.x = -2.65;
        armR.rotation.z = -0.32;
      }
      break;
    }
    case 'type': {
      if (pelvis) pelvis.position.y = basePelvisY - 0.34;
      if (legL) legL.rotation.x = -Math.PI / 2;
      if (legR) legR.rotation.x = -Math.PI / 2;
      if (armL) armL.rotation.x = -1.05 + 0.08 * s;
      if (armR) armR.rotation.x = -1.05 - 0.08 * s;
      break;
    }
    case 'stand':
    default:
      break;
  }

  // Apply explicit numeric overrides on top of preset
  if (pelvis && cfg.pelvisY !== undefined) pelvis.position.y = cfg.pelvisY;
  if (torso) {
    if (cfg.torsoX !== undefined) torso.rotation.x = cfg.torsoX;
    if (cfg.torsoY !== undefined) torso.rotation.y = cfg.torsoY;
    if (cfg.torsoZ !== undefined) torso.rotation.z = cfg.torsoZ;
  }
  if (head) {
    if (cfg.headX !== undefined) head.rotation.x = cfg.headX;
    if (cfg.headY !== undefined) head.rotation.y = cfg.headY;
    if (cfg.headZ !== undefined) head.rotation.z = cfg.headZ;
  }
  if (armL) {
    if (cfg.armLX !== undefined) armL.rotation.x = cfg.armLX;
    if (cfg.armLY !== undefined) armL.rotation.y = cfg.armLY;
    if (cfg.armLZ !== undefined) armL.rotation.z = cfg.armLZ;
  }
  if (armR) {
    if (cfg.armRX !== undefined) armR.rotation.x = cfg.armRX;
    if (cfg.armRY !== undefined) armR.rotation.y = cfg.armRY;
    if (cfg.armRZ !== undefined) armR.rotation.z = cfg.armRZ;
  }
  if (legL && cfg.legLX !== undefined) legL.rotation.x = cfg.legLX;
  if (legR && cfg.legRX !== undefined) legR.rotation.x = cfg.legRX;

  return human;
}

function tintHuman(human, colors = {}) {
  if (!human || !colors) return human;
  const globalOpacity = colors.opacity;
  const globalTransparent = colors.transparent;

  human.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      const slot = mat.userData?.materialName || mat.name || '';
      const spec = slot ? colors[slot] : undefined;

      if (spec !== undefined && spec !== null) {
        if (typeof spec === 'object' && !spec.isColor) {
          if (spec.color !== undefined) mat.color.set(spec.color);
          if (spec.emissive !== undefined) mat.emissive.set(spec.emissive);
          if (spec.opacity !== undefined) {
            const nextTrans = spec.transparent ?? spec.opacity < 1;
            const nextDepth = spec.opacity >= 1;
            if (mat.transparent !== nextTrans || mat.depthWrite !== nextDepth) {
              mat.transparent = nextTrans;
              mat.depthWrite = nextDepth;
              mat.needsUpdate = true;
            }
            mat.opacity = spec.opacity;
          }
        } else {
          mat.color.set(spec);
        }
      }

      if (globalOpacity !== undefined) {
        const nextTrans = globalTransparent ?? globalOpacity < 1;
        const nextDepth = globalOpacity >= 1;
        if (mat.transparent !== nextTrans || mat.depthWrite !== nextDepth) {
          mat.transparent = nextTrans;
          mat.depthWrite = nextDepth;
          mat.needsUpdate = true;
        }
        mat.opacity = globalOpacity;
      } else if (globalTransparent !== undefined) {
        if (mat.transparent !== globalTransparent) {
          mat.transparent = globalTransparent;
          mat.needsUpdate = true;
        }
      }
    }
  });

  return human;
}

function makeTrackSpline(points, opts = {}) {
  const {
    closed = false,
    tension = 0.45,
    gauge = 0.84,
    railTopY = 0.08,
    railRadius = 0.024,
    sleeperCount = 24,
    sleeperColor = 0x6e4c36,
    railColor = 0x9ca3af,
    buildMesh = true,
  } = opts;

  const vecs = (points || []).map((p) => (
    p && p.isVector3 ? p.clone() : new THREE.Vector3(p[0], p[1], p[2])
  ));
  const curve = new THREE.CatmullRomCurve3(vecs, closed, 'catmullrom', tension);
  const group = new THREE.Group();
  group.name = 'track_spline';

  if (buildMesh && vecs.length >= 2) {
    const up = new THREE.Vector3(0, 1, 0);
    const leftPts = [];
    const rightPts = [];
    const railSamples = 40;
    const halfGauge = gauge / 2;
    const railCenterY = railTopY - railRadius;

    const sampleLimit = closed ? railSamples - 1 : railSamples;
    for (let i = 0; i <= sampleLimit; i++) {
      const u = i / railSamples;
      const pt = curve.getPointAt(u);
      const tan = curve.getTangentAt(u).normalize();
      const lateral = new THREE.Vector3().crossVectors(up, tan);
      if (lateral.lengthSq() < 1e-6) lateral.set(0, 0, 1);
      lateral.normalize();

      leftPts.push(new THREE.Vector3(
        pt.x + lateral.x * halfGauge,
        pt.y + railCenterY,
        pt.z + lateral.z * halfGauge,
      ));
      rightPts.push(new THREE.Vector3(
        pt.x - lateral.x * halfGauge,
        pt.y + railCenterY,
        pt.z - lateral.z * halfGauge,
      ));
    }

    const railMat = new THREE.MeshStandardMaterial({
      color: railColor,
      metalness: 0.78,
      roughness: 0.36,
    });

    const leftCurve = new THREE.CatmullRomCurve3(leftPts, closed, 'catmullrom', tension);
    const rightCurve = new THREE.CatmullRomCurve3(rightPts, closed, 'catmullrom', tension);

    const leftGeo = markProceduralGeometry(new THREE.TubeGeometry(leftCurve, 40, railRadius, 6, closed));
    const rightGeo = markProceduralGeometry(new THREE.TubeGeometry(rightCurve, 40, railRadius, 6, closed));

    const leftRail = new THREE.Mesh(leftGeo, railMat);
    leftRail.castShadow = true;
    leftRail.receiveShadow = true;
    const rightRail = new THREE.Mesh(rightGeo, railMat);
    rightRail.castShadow = true;
    rightRail.receiveShadow = true;
    group.add(leftRail, rightRail);

    if (sleeperCount > 0) {
      const tieGeo = markProceduralGeometry(new THREE.BoxGeometry(0.14, 0.05, gauge + 0.34));
      const tieMat = new THREE.MeshStandardMaterial({
        color: sleeperColor,
        roughness: 0.78,
        metalness: 0.04,
      });
      const ties = new THREE.InstancedMesh(tieGeo, tieMat, sleeperCount);
      ties.castShadow = true;
      ties.receiveShadow = true;

      const dummy = new THREE.Object3D();
      for (let i = 0; i < sleeperCount; i++) {
        const u = sleeperCount === 1 ? 0.5 : (closed ? i / sleeperCount : i / (sleeperCount - 1));
        const pt = curve.getPointAt(clamp01(u));
        const tan = curve.getTangentAt(clamp01(u)).normalize();
        const yaw = Math.atan2(-tan.z, tan.x);
        dummy.position.set(pt.x, pt.y + 0.025, pt.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ties.setMatrixAt(i, dummy.matrix);
      }
      ties.instanceMatrix.needsUpdate = true;
      group.add(ties);
    }
  }

  const sample = (u, { forwardAxis = '+x' } = {}) => {
    const cu = clamp01(u);
    const position = curve.getPointAt(cu);
    const tangent = curve.getTangentAt(cu).normalize();
    const yaw = String(forwardAxis || '+x').toLowerCase() === '+x'
      ? Math.atan2(-tangent.z, tangent.x)
      : Math.atan2(tangent.x, tangent.z);
    return { position, tangent, yaw };
  };

  return { curve, group, sample };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeParticleBurst(opts = {}) {
  const {
    count = 16,
    color = 0xa94e42,
    size = 0.055,
    spread = 1.4,
    speedY = 2.2,
    gravity = 4.5,
    minY = 0.02,
    shape = 'sphere',
    seed = 1337,
    origin = [0, 0.5, 0],
    fadeOut = true,
  } = opts;

  const group = new THREE.Group();
  group.name = 'particle_burst';
  group.visible = false;

  let geo;
  if (shape === 'box') {
    geo = new THREE.BoxGeometry(size, size, size);
  } else if (shape === 'shard') {
    geo = new THREE.BoxGeometry(size * 1.4, size * 0.45, size * 0.9);
  } else {
    geo = new THREE.SphereGeometry(size * 0.65, 8, 6);
  }
  markProceduralGeometry(geo);

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.45,
    metalness: 0.1,
    transparent: true,
    opacity: 1,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  group.add(mesh);

  const rng = mulberry32(seed);
  const particles = [];
  for (let i = 0; i < count; i++) {
    const angle = rng() * Math.PI * 2;
    const horiz = (0.25 + 0.75 * rng()) * spread;
    particles.push({
      vx: Math.cos(angle) * horiz,
      vy: speedY * (0.55 + 0.7 * rng()),
      vz: Math.sin(angle) * horiz,
      rx: (rng() - 0.5) * 8,
      ry: (rng() - 0.5) * 8,
      rz: (rng() - 0.5) * 8,
      scale: 0.65 + 0.7 * rng(),
    });
  }

  const [ox, oy, oz] = origin;
  const dummy = new THREE.Object3D();

  const update = (localT) => {
    const t = clamp01(localT);
    group.visible = t > 0 && !(fadeOut && t >= 1);
    if (!group.visible) return;

    const sFactor = fadeOut ? 1 - t * 0.7 : 1;
    mat.opacity = fadeOut ? 1 - easeInOut(t) : 1;

    for (let i = 0; i < count; i++) {
      const p = particles[i];
      const x = ox + p.vx * t;
      const y = Math.max(minY, oy + p.vy * t - 0.5 * gravity * t * t);
      const z = oz + p.vz * t;
      dummy.position.set(x, y, z);
      dummy.rotation.set(p.rx * t, p.ry * t, p.rz * t);
      const s = Math.max(0.001, p.scale * sFactor);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  return { group, mesh, update };
}

// ---------------------------------------------------------------------------
// Stage Engine (Singleton WebGLRenderer, ResizeObserver, Lighting)
// ---------------------------------------------------------------------------

function getDefaultViewportSize() {
  if (typeof window === 'undefined') return [590, 336];
  if (window.innerWidth <= 380) return [330, 188];
  if (window.innerWidth <= 420) return [360, 205];
  return [590, 336];
}

function createStageEngine({ container, wrapper, onDiagnostic } = {}) {
  const containerEl = container || (typeof document !== 'undefined' ? document.getElementById('svg-canvas-container') : null);
  const wrapperEl = wrapper || (typeof document !== 'undefined' ? document.getElementById('svg-stage-wrapper') : null) || containerEl;

  if (!containerEl) {
    throw new Error('createStageEngine: #svg-canvas-container not found');
  }

  const [initW, initH] = getDefaultViewportSize();
  let currentWidth = initW;
  let currentHeight = initH;
  let currentDpr = Math.min((typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 1.6);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(currentDpr);
  renderer.setSize(currentWidth, currentHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;

  const canvas = renderer.domElement;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '3D scenario diorama');

  containerEl.innerHTML = '';
  containerEl.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, currentWidth / currentHeight, 0.1, 80);
  camera.position.set(0, 4.2, 8.6);
  camera.lookAt(0, 0.8, 0);

  const rigGroup = new THREE.Group();
  rigGroup.name = 'lighting_rig';
  const stageGroup = new THREE.Group();
  stageGroup.name = 'stage_root';
  scene.add(rigGroup, stageGroup);

  const hemiLight = new THREE.HemisphereLight(0xfff8ee, 0xb7b3a8, 1.65);
  const keyLight = new THREE.DirectionalLight(0xfff6e5, 1.85);
  keyLight.position.set(-5.5, 9.5, 6.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  Object.assign(keyLight.shadow.camera, {
    left: -8,
    right: 8,
    top: 8,
    bottom: -8,
    near: 1,
    far: 32,
  });
  keyLight.shadow.bias = -0.0008;
  keyLight.shadow.normalBias = 0.025;

  const rimLight = new THREE.DirectionalLight(0xc8d3dc, 0.65);
  rimLight.position.set(6.5, 4.5, -5.5);

  const accentLight = new THREE.PointLight(0xf59e0b, 0.0, 14, 1.5);
  accentLight.position.set(0, 3.2, 2.2);

  rigGroup.add(hemiLight, keyLight, keyLight.target, rimLight, accentLight);

  function applyLighting({
    mood = 'warm',
    accentColor = null,
    accentIntensity = 0.75,
    accentPos = null,
    fog = true,
  } = {}) {
    const preset = MOOD_PRESETS[mood] || MOOD_PRESETS.warm;
    scene.background = new THREE.Color(preset.bg);
    scene.fog = fog ? new THREE.Fog(preset.bg, preset.fogNear, preset.fogFar) : null;

    hemiLight.color.setHex(preset.hemiSky);
    hemiLight.groundColor.setHex(preset.hemiGround);
    hemiLight.intensity = preset.hemiInt;

    keyLight.color.setHex(preset.keyColor);
    keyLight.intensity = preset.keyInt;

    rimLight.color.setHex(preset.rimColor);
    rimLight.intensity = preset.rimInt;

    if (accentColor !== null && accentColor !== undefined) {
      accentLight.color.set(accentColor);
      accentLight.intensity = accentIntensity;
      if (Array.isArray(accentPos) && accentPos.length === 3) {
        accentLight.position.set(accentPos[0], accentPos[1], accentPos[2]);
      } else {
        accentLight.position.set(0, 3.2, 2.2);
      }
    } else {
      accentLight.intensity = 0;
    }
  }

  applyLighting({ mood: 'warm' });

  let contextLostCount = 0;
  let contextLost = false;
  let onContextLostCallback = null;
  let onContextRestoredCallback = null;
  let disposed = false;

  const handleContextLost = (e) => {
    e.preventDefault();
    contextLostCount += 1;
    contextLost = true;
    if (typeof onContextLostCallback === 'function') {
      onContextLostCallback();
    }
    if (typeof onDiagnostic === 'function') {
      onDiagnostic();
    }
  };

  const handleContextRestored = () => {
    contextLost = false;
    if (typeof onContextRestoredCallback === 'function') {
      onContextRestoredCallback();
    }
    renderFrame();
    if (typeof onDiagnostic === 'function') {
      onDiagnostic();
    }
  };

  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);

  function syncSize() {
    if (disposed || !wrapperEl) return false;
    const rect = wrapperEl.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 2 || h < 2) return false;

    const dpr = Math.min((typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 1.6);
    const changed = w !== currentWidth || h !== currentHeight || dpr !== currentDpr;
    if (!changed) return false;

    currentWidth = w;
    currentHeight = h;
    currentDpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    return true;
  }

  function isContextLostNow() {
    if (contextLost) return true;
    const gl = typeof renderer.getContext === 'function' ? renderer.getContext() : null;
    return Boolean(gl && typeof gl.isContextLost === 'function' && gl.isContextLost());
  }

  function renderFrame() {
    if (disposed || isContextLostNow()) return;
    renderer.render(scene, camera);
    if (typeof onDiagnostic === 'function') {
      onDiagnostic();
    }
  }

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined' && wrapperEl) {
    resizeObserver = new ResizeObserver(() => {
      if (syncSize()) {
        renderFrame();
      }
    });
    resizeObserver.observe(wrapperEl);
  }

  syncSize();

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    canvas.removeEventListener('webglcontextlost', handleContextLost, false);
    canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
    renderer.dispose();
  }

  return {
    containerEl,
    wrapperEl,
    canvas,
    renderer,
    scene,
    camera,
    stageGroup,
    applyLighting,
    syncSize,
    renderFrame,
    dispose,
    setOnContextLost(fn) {
      onContextLostCallback = fn;
    },
    setOnContextRestored(fn) {
      onContextRestoredCallback = fn;
    },
    getMetrics() {
      return {
        hasCanvas: Boolean(renderer && renderer.domElement && renderer.domElement.isConnected),
        width: currentWidth,
        height: currentHeight,
        triangles: renderer ? renderer.info.render.triangles : 0,
        calls: renderer ? renderer.info.render.calls : 0,
        contextLostCount,
        contextLost: isContextLostNow(),
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Scene Director (GLB Preload Cache, Safe Disposal, Deterministic Playback)
// ---------------------------------------------------------------------------

function createSceneDirector(engineOpts = {}) {
  let engine = null;
  let builders = new Map();
  let baseUrl = DEFAULT_BASE_ASSET_URL;
  let preloadPromise = null;

  const templateCache = new Map();
  const inflightLoads = new Map();
  const templateGeometries = new WeakSet();
  const templateMaterials = new WeakSet();
  let drawnPrograms = new WeakSet();

  let activeEntry = null;
  let playbackFrame = 0;
  let idleFrame = 0;
  let playToken = 0;
  let mountToken = 0;
  let currentProgress = 0;
  let directorState = 'idle';
  let pendingPrepare = null;
  let pendingSameScenarioReset = false;
  let activePlayAbort = null;

  const reducedMotionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

  function isReducedMotion() {
    return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  }

  function handleReducedMotionChange() {
    if (isReducedMotion() && idleFrame) {
      cancelAnimationFrame(idleFrame);
      idleFrame = 0;
    }
  }

  if (reducedMotionQuery) {
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', handleReducedMotionChange);
    } else if (typeof reducedMotionQuery.addListener === 'function') {
      reducedMotionQuery.addListener(handleReducedMotionChange);
    }
  }

  function abortActivePlay(err) {
    const abortCb = activePlayAbort;
    activePlayAbort = null;
    stopAllRaf();
    if (directorState === 'playing') {
      directorState = 'idle';
    }
    emitDiagnostics();
    if (typeof abortCb === 'function') {
      try {
        abortCb(err || new Error('WebGL context lost during playback'));
      } catch (cbErr) {
        console.error('Error in play onAbort callback:', cbErr);
      }
    }
  }

  function ensureEngine() {
    if (engine) return engine;
    if (engineOpts && typeof engineOpts.renderFrame === 'function') {
      engine = engineOpts;
    } else {
      engine = createStageEngine({
        ...engineOpts,
        onDiagnostic: emitDiagnostics,
      });
    }
    if (typeof engine.setOnContextLost === 'function') {
      engine.setOnContextLost(() => {
        const wasPlaying = directorState === 'playing';
        const abortCb = activePlayAbort;
        activePlayAbort = null;
        stopAllRaf();
        drawnPrograms = new WeakSet();
        if (wasPlaying) {
          directorState = 'idle';
        }
        emitDiagnostics();
        if (wasPlaying && typeof abortCb === 'function') {
          try {
            abortCb(new Error('WebGL context lost during playback'));
          } catch (cbErr) {
            console.error('Error in play onAbort callback:', cbErr);
          }
        }
      });
    }
    if (typeof engine.setOnContextRestored === 'function') {
      engine.setOnContextRestored(() => {
        drawnPrograms = new WeakSet();
        if (activeEntry && activeEntry.built) {
          activeEntry.shadersWarmed = false;
          warmSceneShaders(engine, activeEntry);
          if (!isReducedMotion() && (directorState === 'mounted' || directorState === 'idle')) {
            startIdleLoop(activeEntry);
          }
        }
        emitDiagnostics();
      });
    }
    return engine;
  }

  function emitDiagnostics() {
    const diag = getDiagnostics();
    const containerEl = engine?.containerEl || (typeof document !== 'undefined' ? document.getElementById('svg-canvas-container') : null);
    if (containerEl) {
      containerEl.dataset.scenario = diag.activeScenario || '';
      containerEl.dataset.progress = diag.progress.toFixed(3);
      containerEl.dataset.triangles = String(diag.triangles);
      containerEl.dataset.calls = String(diag.calls);
      containerEl.dataset.state = directorState;
      containerEl.dataset.loadedModels = String(diag.loadedModels.length);
    }
    if (engineOpts && typeof engineOpts.onDiagnostic === 'function') {
      engineOpts.onDiagnostic(diag);
    }
    return diag;
  }

  function stopAllRaf() {
    playToken += 1;
    activePlayAbort = null;
    if (playbackFrame) {
      cancelAnimationFrame(playbackFrame);
      playbackFrame = 0;
    }
    if (idleFrame) {
      cancelAnimationFrame(idleFrame);
      idleFrame = 0;
    }
  }

  function loadAndCacheModel(name) {
    if (templateCache.has(name)) {
      return Promise.resolve(templateCache.get(name));
    }
    if (inflightLoads.has(name)) {
      return inflightLoads.get(name);
    }

    const url = `${baseUrl}/${name}.glb`;
    const promise = loadGLB(url)
      .then((group) => {
        group.traverse((obj) => {
          if (!obj.isMesh) return;
          if (obj.geometry) {
            templateGeometries.add(obj.geometry);
            obj.geometry.userData = obj.geometry.userData || {};
            obj.geometry.userData.isGlbTemplateGeometry = true;
          }
          if (obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (mat) templateMaterials.add(mat);
            }
          }
        });
        templateCache.set(name, group);
        inflightLoads.delete(name);
        return group;
      })
      .catch((err) => {
        inflightLoads.delete(name);
        throw err;
      });

    inflightLoads.set(name, promise);
    return promise;
  }

  function getModel(name) {
    const tpl = templateCache.get(name);
    if (!tpl) {
      throw new Error(`Model "${name}" not preloaded yet. Call sceneDirector.init() first.`);
    }
    return cloneModel(tpl, { cloneMaterials: true });
  }

  function normalizeBuildersMap(buildersMap) {
    if (!buildersMap) return new Map();
    if (buildersMap instanceof Map) return new Map(buildersMap);
    return new Map(Object.entries(buildersMap));
  }

  function init(buildersMap, baseAssetUrl) {
    if (buildersMap) {
      builders = normalizeBuildersMap(buildersMap);
    }
    if (typeof baseAssetUrl === 'string' && baseAssetUrl.length > 0) {
      const normalized = baseAssetUrl.replace(/\/+$/, '');
      if (normalized !== baseUrl) {
        baseUrl = normalized;
        preloadPromise = null;
      }
    }

    if (preloadPromise) return preloadPromise;

    const promise = Promise.all(MODEL_MANIFEST.map((name) => loadAndCacheModel(name)))
      .then(() => {
        emitDiagnostics();
        return Array.from(templateCache.keys()).sort();
      })
      .catch((err) => {
        if (preloadPromise === promise) {
          preloadPromise = null;
        }
        throw err;
      });

    preloadPromise = promise;
    return preloadPromise;
  }

  function disposeSceneEntry(entry) {
    if (!entry) return;
    if (entry.owner) {
      entry.owner.state = 'disposed';
    }
    if (typeof entry.controller?.dispose === 'function') {
      try {
        entry.controller.dispose();
      } catch (err) {
        console.error('Error in scenario controller.dispose():', err);
      }
    }

    const disposedGeos = new Set();
    const disposedMats = new Set();
    const disposedTex = new Set();

    if (entry.root) {
      entry.root.traverse((obj) => {
        if (obj.isInstancedMesh && typeof obj.dispose === 'function') {
          obj.dispose();
        }
        if (obj.geometry && !disposedGeos.has(obj.geometry)) {
          const isTemplate = templateGeometries.has(obj.geometry)
            || Boolean(obj.geometry.userData?.isGlbTemplateGeometry);
          if (!isTemplate) {
            obj.geometry.dispose();
          }
          disposedGeos.add(obj.geometry);
        }
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat || templateMaterials.has(mat) || disposedMats.has(mat)) continue;
            for (const slot of TEXTURE_SLOTS) {
              const tex = mat[slot];
              if (tex && tex.isTexture && !disposedTex.has(tex)) {
                tex.dispose();
                disposedTex.add(tex);
              }
            }
            mat.dispose();
            disposedMats.add(mat);
          }
        }
      });

      if (engine?.stageGroup) {
        engine.stageGroup.remove(entry.root);
      }
      entry.root.clear();
    }

    if (entry.screenTextures) {
      for (const tex of entry.screenTextures) {
        if (tex && !disposedTex.has(tex)) {
          tex.dispose();
          disposedTex.add(tex);
        }
      }
      entry.screenTextures.clear();
    }
  }

  function createScenarioHelpers(screenTextures, owner) {
    const registerTex = (tex) => {
      if (tex && screenTextures) screenTextures.add(tex);
    };

    return {
      setLighting(opts) {
        if (!owner || owner.state === 'disposed') return;
        if (owner.state === 'building') {
          if (owner.mountToken !== mountToken) return;
          owner.pendingLighting = opts;
          return;
        }
        if (activeEntry?.root !== owner.root) return;
        ensureEngine().applyLighting(opts);
      },
      snapToY,
      cloneModel,
      createScreenTexture(opts = {}) {
        const res = createScreenTexture(opts);
        registerTex(res.texture);
        return res;
      },
      applyScreenTexture(target, screenTexOrOpts, opts = {}) {
        return applyScreenTexture(target, screenTexOrOpts, opts, registerTex);
      },
      makeLabelCard(text, opts = {}) {
        return makeLabelCard(text, opts, registerTex);
      },
      makePlinth,
      poseHuman,
      tintHuman,
      makeTrackSpline,
      makeParticleBurst,
      lerp,
      clamp01,
      subProgress,
      easeInOut,
      easeOutCubic,
      smoothstep,
    };
  }

  function buildEntrySyncOrAsync(scenario, ownerToken = mountToken) {
    const eng = ensureEngine();
    const builder = builders.get(scenario.id);
    if (typeof builder !== 'function') {
      throw new Error(`No 3D scene builder registered for scenario "${scenario.id}"`);
    }

    const root = new THREE.Group();
    root.name = `scenario_${scenario.id}`;
    const screenTextures = new Set();
    const owner = {
      root,
      mountToken: ownerToken,
      state: 'building',
      pendingLighting: null,
    };
    const ctx = {
      THREE,
      scenario,
      getModel,
      models: { get: getModel, has: (n) => templateCache.has(n) },
      helpers: createScenarioHelpers(screenTextures, owner),
      root,
      camera: eng.camera,
    };

    let result;
    try {
      result = builder(ctx);
    } catch (err) {
      disposeSceneEntry({ root, screenTextures, owner });
      throw err;
    }

    if (result && typeof result.then === 'function') {
      result = result.catch((err) => {
        disposeSceneEntry({ root, screenTextures, owner });
        throw err;
      });
    }

    return { root, screenTextures, owner, result };
  }

  function hasUndrawnPrograms(renderer) {
    const programs = renderer?.info?.programs;
    if (!Array.isArray(programs)) return true;
    for (let i = 0; i < programs.length; i++) {
      if (!drawnPrograms.has(programs[i])) return true;
    }
    return false;
  }

  function markAllProgramsDrawn(renderer) {
    const programs = renderer?.info?.programs;
    if (!Array.isArray(programs)) return;
    for (let i = 0; i < programs.length; i++) {
      drawnPrograms.add(programs[i]);
    }
  }

  function warmSceneShaders(eng, entry) {
    if (!entry || !entry.root || entry.shadersWarmed) return;
    const renderer = eng?.renderer;
    const scene = eng?.scene;
    const camera = eng?.camera;
    if (!renderer || typeof renderer.render !== 'function' || !scene || !camera) return;
    if (typeof eng.getMetrics === 'function' && eng.getMetrics().contextLost) return;

    const root = entry.root;
    const savedTrans = [];
    const seenMats = new Set();
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat || seenMats.has(mat)) continue;
        seenMats.add(mat);
        if (mat.transparent === false) {
          savedTrans.push([mat, mat.transparent, mat.opacity, mat.depthWrite]);
        }
      }
    });

    const restoreTransparent = () => {
      for (const [mat, origTrans, origOpacity, origDepthWrite] of savedTrans) {
        mat.transparent = origTrans;
        mat.opacity = origOpacity;
        mat.depthWrite = origDepthWrite;
        mat.needsUpdate = true;
      }
    };

    const setTransparentPass = () => {
      for (const [mat] of savedTrans) {
        mat.transparent = true;
        mat.needsUpdate = true;
      }
    };

    const canCompileAcquire = typeof renderer.compile === 'function'
      && Array.isArray(renderer.info?.programs);

    let pass1NeedsRender = true;
    let pass2NeedsRender = savedTrans.length > 0;

    if (canCompileAcquire) {
      try {
        renderer.compile(root, camera, scene);
        pass1NeedsRender = hasUndrawnPrograms(renderer);
        if (savedTrans.length > 0) {
          setTransparentPass();
          renderer.compile(root, camera, scene);
        }
        pass2NeedsRender = savedTrans.length > 0 && hasUndrawnPrograms(renderer);
      } finally {
        restoreTransparent();
      }

      if (!pass1NeedsRender && !pass2NeedsRender) {
        entry.shadersWarmed = true;
        return;
      }
    }

    const savedVis = [];
    const savedFC = [];
    const savedCount = [];
    root.traverse((obj) => {
      if (obj.visible === false) {
        savedVis.push(obj);
        obj.visible = true;
      }
      if (obj.isMesh || obj.isInstancedMesh) {
        if (obj.frustumCulled) {
          savedFC.push(obj);
          obj.frustumCulled = false;
        }
        if (obj.isInstancedMesh && obj.count === 0) {
          savedCount.push([obj, obj.count]);
          obj.count = 1;
        }
      }
    });

    try {
      if (pass1NeedsRender) {
        renderer.render(scene, camera);
      }
      if (pass2NeedsRender) {
        setTransparentPass();
        renderer.render(scene, camera);
      }
      markAllProgramsDrawn(renderer);
      entry.shadersWarmed = true;
    } finally {
      restoreTransparent();
      for (const [obj, origCount] of savedCount) {
        obj.count = origCount;
      }
      for (const obj of savedFC) {
        obj.frustumCulled = true;
      }
      for (const obj of savedVis) {
        obj.visible = false;
      }
    }
  }

  function applyBuiltController(scenario, root, screenTextures, controller, owner) {
    const eng = ensureEngine();
    const oldEntry = activeEntry;

    if (oldEntry && oldEntry.root && eng.stageGroup) {
      eng.stageGroup.remove(oldEntry.root);
    }
    eng.stageGroup.add(root);

    if (owner) {
      owner.state = 'active';
    }

    if (Array.isArray(controller.cameraPos) && controller.cameraPos.length === 3) {
      eng.camera.position.set(...controller.cameraPos);
    }
    if (Array.isArray(controller.cameraTarget) && controller.cameraTarget.length === 3) {
      eng.camera.lookAt(...controller.cameraTarget);
    }
    eng.applyLighting(controller.lighting || owner?.pendingLighting || { mood: 'warm' });

    currentProgress = 0;
    eng.containerEl.dataset.progress = '0.000';
    eng.canvas.dataset.progress = '0.000';

    activeEntry = {
      scenarioId: scenario.id,
      scenario,
      root,
      controller,
      owner,
      cameraPos: controller.cameraPos,
      cameraTarget: controller.cameraTarget,
      lighting: controller.lighting || owner?.pendingLighting,
      dirty: false,
      lastChoiceKey: null,
      lastOutcome: '',
      lastT: 0,
      built: true,
      shadersWarmed: false,
      screenTextures,
    };

    try {
      warmSceneShaders(eng, activeEntry);
    } finally {
      if (oldEntry) {
        disposeSceneEntry(oldEntry);
      }
    }

    return activeEntry;
  }

  function startIdleLoop(entry) {
    if (!entry || typeof entry.controller?.idle !== 'function') return;
    if (isReducedMotion() || ensureEngine().getMetrics().contextLost) return;

    const eng = ensureEngine();
    const token = playToken;
    const t0 = performance.now();

    const idleTick = (now) => {
      const lost = Boolean(eng.getMetrics?.()?.contextLost);
      if (token !== playToken || activeEntry !== entry || isReducedMotion() || lost) {
        idleFrame = 0;
        if (lost) stopAllRaf();
        return;
      }
      const elapsedSec = (now - t0) / 1000;
      entry.controller.idle(elapsedSec);
      entry.dirty = true;
      eng.renderFrame();
      idleFrame = requestAnimationFrame(idleTick);
    };

    idleFrame = requestAnimationFrame(idleTick);
  }

  function rebuildActiveSync(scenario) {
    const { root, screenTextures, owner, result } = buildEntrySyncOrAsync(scenario, mountToken);
    if (result && typeof result.then === 'function') {
      result.catch(() => {});
      disposeSceneEntry({ root, screenTextures, owner });
      throw new Error(`rebuildActiveSync: builder for "${scenario.id}" must be synchronous for instant prepare/replay`);
    }
    return applyBuiltController(scenario, root, screenTextures, result, owner);
  }

  function mount(scenario) {
    cancel();
    if (!scenario || !scenario.id) {
      throw new Error('sceneDirector.mount(scenario): valid scenario with id is required');
    }

    const eng = ensureEngine();
    eng.canvas.setAttribute('aria-label', scenario.title || scenario.id);
    eng.containerEl.dataset.scenario = scenario.id;
    eng.syncSize();

    // Same-scenario seamless remount (e.g. selectChoice() -> renderStage()),
    // with microtask fallback to reset cleanly to t=0 if prepare() does not follow synchronously.
    if (activeEntry && activeEntry.scenarioId === scenario.id && activeEntry.built) {
      const remountToken = ++mountToken;
      directorState = 'mounted';
      if (activeEntry.dirty || activeEntry.lastT > 0) {
        pendingSameScenarioReset = true;
        emitDiagnostics();
        return Promise.resolve().then(() => {
          if (pendingSameScenarioReset && remountToken === mountToken && activeEntry?.scenarioId === scenario.id) {
            pendingSameScenarioReset = false;
            const entry = rebuildActiveSync(scenario);
            eng.renderFrame();
            startIdleLoop(entry);
            emitDiagnostics();
          }
          return activeEntry;
        });
      }
      pendingSameScenarioReset = false;
      eng.renderFrame();
      startIdleLoop(activeEntry);
      emitDiagnostics();
      return Promise.resolve(activeEntry);
    }

    const currentMountToken = ++mountToken;
    pendingPrepare = null;
    pendingSameScenarioReset = false;

    const completeMount = (built) => {
      if (currentMountToken !== mountToken) {
        disposeSceneEntry({
          root: built.root,
          controller: built.controller,
          screenTextures: built.screenTextures,
          owner: built.owner,
        });
        return activeEntry;
      }
      eng.syncSize();
      const entry = applyBuiltController(scenario, built.root, built.screenTextures, built.controller, built.owner);
      const isActivelyPlaying = directorState === 'playing' && playbackFrame !== 0;
      if (!isActivelyPlaying && directorState !== 'complete') {
        directorState = 'mounted';
      }

      if (pendingPrepare && pendingPrepare.scenario.id === scenario.id) {
        const queued = pendingPrepare;
        pendingPrepare = null;
        const prep = entry.controller.prepare(queued.choiceKey);
        queued.resolvedPrep = prep;
        queued.owner = entry.owner;
        entry.dirty = true;
        if (queued.queuedT !== null) {
          const clamped = clamp01(queued.queuedT);
          prep.draw(clamped);
          entry.lastT = clamped;
          entry.lastChoiceKey = queued.choiceKey;
          entry.lastOutcome = prep.outcome || '';
          currentProgress = clamped;
          eng.containerEl.dataset.progress = clamped.toFixed(3);
          eng.canvas.dataset.progress = clamped.toFixed(3);
        }
        eng.renderFrame();
      } else {
        eng.renderFrame();
        startIdleLoop(entry);
      }

      emitDiagnostics();
      return entry;
    };

    const allModelsReady = MODEL_MANIFEST.every((name) => templateCache.has(name));
    if (allModelsReady) {
      const built = buildEntrySyncOrAsync(scenario, currentMountToken);
      if (built.result && typeof built.result.then === 'function') {
        return built.result.then((controller) => completeMount({
          root: built.root,
          screenTextures: built.screenTextures,
          owner: built.owner,
          controller,
        }));
      }
      return Promise.resolve(completeMount({
        root: built.root,
        screenTextures: built.screenTextures,
        owner: built.owner,
        controller: built.result,
      }));
    }

    const readyPromise = preloadPromise || init(builders, baseUrl);
    return readyPromise.then(async () => {
      if (currentMountToken !== mountToken) {
        return activeEntry;
      }
      const built = buildEntrySyncOrAsync(scenario, currentMountToken);
      const controller = built.result && typeof built.result.then === 'function'
        ? await built.result
        : built.result;
      return completeMount({
        root: built.root,
        screenTextures: built.screenTextures,
        owner: built.owner,
        controller,
      });
    });
  }

  function prepare(scenario, choice) {
    stopAllRaf();
    pendingSameScenarioReset = false;
    if (!scenario || !scenario.id) {
      throw new Error('sceneDirector.prepare(scenario, choice): valid scenario is required');
    }
    const eng = ensureEngine();
    const choiceKey = typeof choice === 'string' ? choice : choice?.key;
    if (!choiceKey) {
      throw new Error('sceneDirector.prepare(scenario, choice): valid choice key ("A" or "B") is required');
    }

    if (!activeEntry || activeEntry.scenarioId !== scenario.id) {
      mount(scenario);
      if (!activeEntry || activeEntry.scenarioId !== scenario.id) {
        // Defer prepare until async mount (preload or async builder) finishes while keeping previous canvas stable
        const deferred = { scenario, choiceKey, resolvedPrep: null, owner: null, queuedT: null };
        pendingPrepare = deferred;
        return {
          get outcome() {
            return deferred.resolvedPrep?.outcome || '';
          },
          draw(t) {
            const clamped = clamp01(t);
            if (deferred.resolvedPrep) {
              if (!activeEntry || activeEntry.owner !== deferred.owner) return;
              deferred.resolvedPrep.draw(clamped);
              activeEntry.lastT = clamped;
              activeEntry.lastChoiceKey = choiceKey;
              activeEntry.lastOutcome = deferred.resolvedPrep.outcome || '';
              activeEntry.dirty = true;
              currentProgress = clamped;
              eng.containerEl.dataset.progress = clamped.toFixed(3);
              eng.canvas.dataset.progress = clamped.toFixed(3);
              eng.renderFrame();
            } else {
              deferred.queuedT = clamped;
            }
          },
        };
      }
      stopAllRaf();
    }

    // Fast-path: post-play renderStage() calls prepare(item, choice) then draw(1)
    if (
      activeEntry
      && activeEntry.scenarioId === scenario.id
      && activeEntry.lastChoiceKey === choiceKey
      && activeEntry.lastT === 1
    ) {
      let localPrep = null;
      const cachedOutcome = activeEntry.lastOutcome || '';

      return {
        outcome: cachedOutcome,
        draw(t) {
          const clamped = clamp01(t);
          if (!localPrep && clamped === 1 && activeEntry.lastT === 1 && activeEntry.lastChoiceKey === choiceKey) {
            currentProgress = 1;
            eng.containerEl.dataset.progress = '1.000';
            eng.canvas.dataset.progress = '1.000';
            eng.renderFrame();
            return;
          }
          if (!localPrep) {
            // Replay or scrub backwards from t=1 -> atomic rebuild once
            const entry = rebuildActiveSync(scenario);
            localPrep = entry.controller.prepare(choiceKey);
          }
          localPrep.draw(clamped);
          activeEntry.lastT = clamped;
          activeEntry.lastChoiceKey = choiceKey;
          activeEntry.lastOutcome = localPrep.outcome || cachedOutcome;
          activeEntry.dirty = true;
          currentProgress = clamped;
          eng.containerEl.dataset.progress = clamped.toFixed(3);
          eng.canvas.dataset.progress = clamped.toFixed(3);
          eng.renderFrame();
        },
      };
    }

    // Dirty entry (e.g. idle ran or previously played another choice) -> atomic rebuild
    if (activeEntry && activeEntry.dirty) {
      rebuildActiveSync(scenario);
    }

    const prep = activeEntry.controller.prepare(choiceKey);
    const outcome = prep.outcome || '';
    activeEntry.dirty = true;

    return {
      outcome,
      draw(t) {
        const clamped = clamp01(t);
        prep.draw(clamped);
        if (activeEntry) {
          activeEntry.lastT = clamped;
          activeEntry.lastChoiceKey = choiceKey;
          activeEntry.lastOutcome = outcome;
          activeEntry.dirty = true;
        }
        currentProgress = clamped;
        eng.containerEl.dataset.progress = clamped.toFixed(3);
        eng.canvas.dataset.progress = clamped.toFixed(3);
        eng.renderFrame();
      },
    };
  }

  function play(sceneHandle, onComplete, onAbort) {
    stopAllRaf();
    pendingSameScenarioReset = false;
    if (!sceneHandle || typeof sceneHandle.draw !== 'function') {
      throw new Error('sceneDirector.play(scene, onComplete): valid scene handle with draw(t) is required');
    }

    if (isReducedMotion()) {
      sceneHandle.draw(1);
      directorState = 'complete';
      emitDiagnostics();
      if (typeof onComplete === 'function') {
        onComplete();
      }
      return;
    }

    const eng = ensureEngine();
    const duration = 2300;
    const token = playToken;
    activePlayAbort = typeof onAbort === 'function' ? onAbort : null;
    directorState = 'playing';
    emitDiagnostics();
    sceneHandle.draw(0);
    if (eng.getMetrics?.()?.contextLost) {
      abortActivePlay();
      return;
    }
    const start = performance.now();

    const tick = (now) => {
      if (token !== playToken) {
        playbackFrame = 0;
        return;
      }
      if (eng.getMetrics?.()?.contextLost) {
        playbackFrame = 0;
        abortActivePlay();
        return;
      }
      const p = Math.min(1, (now - start) / duration);
      sceneHandle.draw(p);
      if (eng.getMetrics?.()?.contextLost) {
        playbackFrame = 0;
        abortActivePlay();
        return;
      }
      if (p < 1) {
        playbackFrame = requestAnimationFrame(tick);
      } else {
        playbackFrame = 0;
        activePlayAbort = null;
        directorState = 'complete';
        emitDiagnostics();
        if (typeof onComplete === 'function') {
          onComplete();
        }
      }
    };

    playbackFrame = requestAnimationFrame(tick);
  }

  function cancel() {
    stopAllRaf();
    mountToken += 1;
    pendingPrepare = null;
    pendingSameScenarioReset = false;
    directorState = 'idle';
    emitDiagnostics();
  }

  function getDiagnostics() {
    const metrics = engine ? engine.getMetrics() : {
      hasCanvas: false,
      width: 0,
      height: 0,
      triangles: 0,
      calls: 0,
      contextLostCount: 0,
    };

    return {
      hasCanvas: metrics.hasCanvas,
      width: metrics.width,
      height: metrics.height,
      triangles: metrics.triangles,
      calls: metrics.calls,
      loadedModels: Array.from(templateCache.keys()).sort(),
      activeScenario: activeEntry ? activeEntry.scenarioId : null,
      progress: Number(currentProgress.toFixed(3)),
      contextLostCount: metrics.contextLostCount,
    };
  }

  function dispose() {
    cancel();
    drawnPrograms = new WeakSet();
    if (activeEntry) {
      disposeSceneEntry(activeEntry);
      activeEntry = null;
    }
    if (reducedMotionQuery) {
      if (typeof reducedMotionQuery.removeEventListener === 'function') {
        reducedMotionQuery.removeEventListener('change', handleReducedMotionChange);
      } else if (typeof reducedMotionQuery.removeListener === 'function') {
        reducedMotionQuery.removeListener(handleReducedMotionChange);
      }
    }
    if (engine && typeof engine.dispose === 'function' && engine !== engineOpts) {
      engine.dispose();
    }
    engine = null;
  }

  return {
    init,
    mount,
    prepare,
    play,
    cancel,
    getDiagnostics,
    getModel,
    dispose,
  };
}

const sceneDirector = createSceneDirector();

if (typeof window !== 'undefined') {
  window.__compendium3d = () => sceneDirector.getDiagnostics();
}

export {
  THREE,
  MODEL_MANIFEST,
  MOOD_PRESETS,
  createStageEngine,
  createSceneDirector,
  sceneDirector,
  cloneModel,
  snapToY,
  createScreenTexture,
  applyScreenTexture,
  makeLabelCard,
  makePlinth,
  poseHuman,
  tintHuman,
  makeTrackSpline,
  makeParticleBurst,
  lerp,
  clamp01,
  subProgress,
  easeInOut,
  easeOutCubic,
  smoothstep,
};
