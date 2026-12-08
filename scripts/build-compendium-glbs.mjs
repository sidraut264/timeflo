#!/usr/bin/env node
/**
 * Pure-Node.js glTF 2.0 binary (.glb) generator for the Existential Philosophical Game Compendium.
 * Generates 22 articulated low-poly maquette models under games/puzzles/assets/compendium-glb/*.glb
 * and performs built-in binary/AABB/node-name self-validation before exiting.
 */

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'games', 'puzzles', 'assets', 'compendium-glb');

// ---------------------------------------------------------------------------
// Color conversion (sRGB -> Linear RGB per glTF 2.0 spec)
// ---------------------------------------------------------------------------
function srgbChanToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function hexToLinearRgb(hex) {
  const n = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
  return [
    srgbChanToLinear(((n >> 16) & 255) / 255),
    srgbChanToLinear(((n >> 8) & 255) / 255),
    srgbChanToLinear((n & 255) / 255),
  ];
}

// ---------------------------------------------------------------------------
// Warm-Editorial Maquette PBR Material Palette
// ---------------------------------------------------------------------------
const PALETTE = {
  ink: { hex: '#242622', metallic: 0.06, roughness: 0.78 },
  paper: { hex: '#f4f3ef', metallic: 0.02, roughness: 0.86 },
  plinth: { hex: '#eeede8', metallic: 0.02, roughness: 0.88 },
  ochre: { hex: '#93642f', metallic: 0.10, roughness: 0.64 },
  sage: { hex: '#476b5b', metallic: 0.06, roughness: 0.68 },
  rust: { hex: '#a94e42', metallic: 0.10, roughness: 0.58 },
  slate: { hex: '#6d7185', metallic: 0.12, roughness: 0.68 },
  skin: { hex: '#e6be9a', metallic: 0.02, roughness: 0.74 },
  cream: { hex: '#f6efd9', metallic: 0.04, roughness: 0.56 },
  steel: { hex: '#9ca3af', metallic: 0.78, roughness: 0.36 },
  brass: { hex: '#d4a23a', metallic: 0.88, roughness: 0.24 },
  walnut: { hex: '#6e4c36', metallic: 0.04, roughness: 0.76 },
  velvet: { hex: '#6b2737', metallic: 0.02, roughness: 0.90 },
  bakery_pink: { hex: '#f2b8c6', metallic: 0.02, roughness: 0.70, doubleSided: true },
  glass_clear: { hex: '#d6ebeb', alpha: 0.34, metallic: 0.10, roughness: 0.14, alphaMode: 'BLEND', doubleSided: true },
  radium_glow: { hex: '#34d399', metallic: 0.05, roughness: 0.24, emissiveHex: '#10b981', emissiveScale: 0.85 },
  lamp_glow: { hex: '#fde68a', metallic: 0.02, roughness: 0.30, emissiveHex: '#f59e0b', emissiveScale: 0.90 },
  screen_dark: { hex: '#161a18', metallic: 0.15, roughness: 0.28, emissiveHex: '#101814', emissiveScale: 0.30 },
};

// ---------------------------------------------------------------------------
// Quaternion / Matrix / AABB Math Helpers
// ---------------------------------------------------------------------------
function eulerToQuat(rx = 0, ry = 0, rz = 0) {
  const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
  // XYZ intrinsic order (matching Three.js Euler 'XYZ')
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

function mat4Identity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function mat4Compose(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const [sx, sy, sz] = s;
  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    t[0], t[1], t[2], 1,
  ];
}

function mat4Mul(a, b) {
  const out = new Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4], b1 = b[col * 4 + 1], b2 = b[col * 4 + 2], b3 = b[col * 4 + 3];
    out[col * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function transformPoint(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

// ---------------------------------------------------------------------------
// GlbBuilder — Spec-Compliant Pure-Node glTF 2.0 Binary Writer
// ---------------------------------------------------------------------------
function align4(n) {
  return (n + 3) & ~3;
}

class GlbBuilder {
  constructor(name = 'Scene') {
    this.sceneName = name;
    this.nodes = [];
    this.meshes = [];
    this.materials = [];
    this.materialByKey = new Map();
    this.accessors = [];
    this.bufferViews = [];
    this.binChunks = [];
    this.binByteLength = 0;
    this.meshBoxes = []; // [min, max] per mesh
  }

  useMaterial(key, customName = null, overrides = null) {
    const matName = customName || key;
    const cacheKey = overrides ? `${matName}:${JSON.stringify(overrides)}` : matName;
    if (this.materialByKey.has(cacheKey)) return this.materialByKey.get(cacheKey);
    const spec = PALETTE[key];
    if (!spec) throw new Error(`Unknown palette key: ${key}`);
    const idx = this.addMaterial({
      name: matName,
      ...spec,
      ...(overrides || {}),
    });
    this.materialByKey.set(cacheKey, idx);
    return idx;
  }

  addMaterial({
    name,
    hex,
    alpha = 1,
    metallic = 0.06,
    roughness = 0.72,
    emissiveHex = null,
    emissiveScale = 1,
    alphaMode = 'OPAQUE',
    doubleSided = false,
  }) {
    const rgb = hexToLinearRgb(hex);
    const mat = {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [rgb[0], rgb[1], rgb[2], alpha],
        metallicFactor: metallic,
        roughnessFactor: roughness,
      },
    };
    if (emissiveHex) {
      mat.emissiveFactor = hexToLinearRgb(emissiveHex).map((v) => Math.min(1, Math.max(0, v * emissiveScale)));
    }
    if (alphaMode && alphaMode !== 'OPAQUE') {
      mat.alphaMode = alphaMode;
    }
    if (doubleSided) {
      mat.doubleSided = true;
    }
    const idx = this.materials.length;
    this.materials.push(mat);
    return idx;
  }

  appendBufferView(typedArray, target) {
    const byteOffset = align4(this.binByteLength);
    if (byteOffset > this.binByteLength) {
      this.binChunks.push(Buffer.alloc(byteOffset - this.binByteLength));
    }
    const buf = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const bvIdx = this.bufferViews.length;
    const bv = {
      buffer: 0,
      byteOffset,
      byteLength: buf.byteLength,
    };
    if (target) bv.target = target;
    this.bufferViews.push(bv);
    this.binChunks.push(buf);
    this.binByteLength = byteOffset + buf.byteLength;
    return bvIdx;
  }

  addMeshPrimitive(geo, materialIdx) {
    const { positions, normals, uvs, indices } = geo;
    if (!positions || positions.length === 0 || positions.length % 3 !== 0) {
      throw new Error('Invalid geometry: positions empty or not multiple of 3');
    }
    const vertCount = positions.length / 3;
    if (!normals || normals.length !== positions.length) {
      throw new Error(`Invalid geometry: normals length ${normals?.length} != ${positions.length}`);
    }
    if (!uvs || uvs.length !== vertCount * 2) {
      throw new Error(`Invalid geometry: uvs length ${uvs?.length} != ${vertCount * 2}`);
    }
    if (!indices || indices.length === 0 || indices.length % 3 !== 0) {
      throw new Error('Invalid geometry: indices empty or not multiple of 3');
    }
    if (vertCount > 65534) {
      throw new Error(`Vertex count ${vertCount} exceeds 65534 for UNSIGNED_SHORT`);
    }

    for (let i = 0; i < positions.length; i++) {
      if (!Number.isFinite(positions[i])) throw new Error('Non-finite position');
      if (!Number.isFinite(normals[i])) throw new Error('Non-finite normal');
    }
    for (let i = 0; i < uvs.length; i++) {
      if (!Number.isFinite(uvs[i])) throw new Error('Non-finite UV');
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (a >= vertCount || b >= vertCount || c >= vertCount || a < 0 || b < 0 || c < 0) {
        throw new Error(`Index out of bounds: (${a}, ${b}, ${c}) >= ${vertCount}`);
      }
      const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
      const bx = positions[b * 3] - ax, by = positions[b * 3 + 1] - ay, bz = positions[b * 3 + 2] - az;
      const cx = positions[c * 3] - ax, cy = positions[c * 3 + 1] - ay, cz = positions[c * 3 + 2] - az;
      const nx = by * cz - bz * cy;
      const ny = bz * cx - bx * cz;
      const nz = bx * cy - by * cx;
      const area2 = Math.hypot(nx, ny, nz);
      if (area2 <= 1e-8) {
        throw new Error(`Degenerate triangle at index ${i}: area2=${area2}`);
      }
    }

    const posArr = new Float32Array(positions);
    const normArr = new Float32Array(normals);
    const uvArr = new Float32Array(uvs);
    const idxArr = new Uint16Array(indices);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < posArr.length; i += 3) {
      const x = posArr[i], y = posArr[i + 1], z = posArr[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    const posBV = this.appendBufferView(posArr, 34962);
    const normBV = this.appendBufferView(normArr, 34962);
    const uvBV = this.appendBufferView(uvArr, 34962);
    const idxBV = this.appendBufferView(idxArr, 34963);

    const posAcc = this.accessors.length;
    this.accessors.push({
      bufferView: posBV,
      componentType: 5126,
      count: vertCount,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });
    const normAcc = this.accessors.length;
    this.accessors.push({
      bufferView: normBV,
      componentType: 5126,
      count: vertCount,
      type: 'VEC3',
    });
    const uvAcc = this.accessors.length;
    this.accessors.push({
      bufferView: uvBV,
      componentType: 5126,
      count: vertCount,
      type: 'VEC2',
    });
    const idxAcc = this.accessors.length;
    this.accessors.push({
      bufferView: idxBV,
      componentType: 5123,
      count: idxArr.length,
      type: 'SCALAR',
    });

    return {
      primitive: {
        attributes: { POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc },
        indices: idxAcc,
        material: materialIdx,
        mode: 4,
      },
      box: [[minX, minY, minZ], [maxX, maxY, maxZ]],
    };
  }

  addMesh(parts, name = undefined) {
    // parts: Array<{ geo, materialIdx }>
    // Coalesce parts sharing the same materialIdx into a single primitive to minimize draw calls
    const byMat = new Map();
    for (const part of parts) {
      if (!byMat.has(part.materialIdx)) byMat.set(part.materialIdx, []);
      byMat.get(part.materialIdx).push(part.geo);
    }
    const primitives = [];
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const [matIdx, geos] of byMat.entries()) {
      const merged = geos.length === 1 ? geos[0] : mergeGeos(geos);
      const { primitive, box } = this.addMeshPrimitive(merged, matIdx);
      primitives.push(primitive);
      if (box[0][0] < minX) minX = box[0][0];
      if (box[0][1] < minY) minY = box[0][1];
      if (box[0][2] < minZ) minZ = box[0][2];
      if (box[1][0] > maxX) maxX = box[1][0];
      if (box[1][1] > maxY) maxY = box[1][1];
      if (box[1][2] > maxZ) maxZ = box[1][2];
    }
    const meshIdx = this.meshes.length;
    const meshDef = { primitives };
    if (name) meshDef.name = name;
    this.meshes.push(meshDef);
    this.meshBoxes.push([[minX, minY, minZ], [maxX, maxY, maxZ]]);
    return meshIdx;
  }

  addNode({ name, parts = null, mesh = undefined, translation = null, rotation = null, scale = null, children = null }) {
    let meshIdx = mesh;
    if (parts && parts.length > 0) {
      meshIdx = this.addMesh(parts, name);
    }
    const node = {};
    if (name) node.name = name;
    if (meshIdx !== undefined) node.mesh = meshIdx;
    if (translation && (translation[0] !== 0 || translation[1] !== 0 || translation[2] !== 0)) {
      node.translation = translation;
    }
    if (rotation && (rotation[0] !== 0 || rotation[1] !== 0 || rotation[2] !== 0 || rotation[3] !== 1)) {
      node.rotation = rotation;
    }
    if (scale && (scale[0] !== 1 || scale[1] !== 1 || scale[2] !== 1)) {
      node.scale = scale;
    }
    if (children && children.length > 0) {
      node.children = children;
    }
    const idx = this.nodes.length;
    this.nodes.push(node);
    return idx;
  }

  computeSubtreeAABB(nodeIdx, parentMat = mat4Identity(), ignoreRootTransform = false) {
    const node = this.nodes[nodeIdx];
    const localMat = ignoreRootTransform
      ? mat4Identity()
      : mat4Compose(
          node.translation || [0, 0, 0],
          node.rotation || [0, 0, 0, 1],
          node.scale || [1, 1, 1],
        );
    const worldMat = mat4Mul(parentMat, localMat);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    if (node.mesh !== undefined) {
      const [bMin, bMax] = this.meshBoxes[node.mesh];
      for (let ix = 0; ix < 2; ix++) {
        for (let iy = 0; iy < 2; iy++) {
          for (let iz = 0; iz < 2; iz++) {
            const p = transformPoint(worldMat, [
              ix ? bMax[0] : bMin[0],
              iy ? bMax[1] : bMin[1],
              iz ? bMax[2] : bMin[2],
            ]);
            if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
            if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
            if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
          }
        }
      }
    }
    if (node.children) {
      for (const childIdx of node.children) {
        const [cMin, cMax] = this.computeSubtreeAABB(childIdx, worldMat, false);
        if (cMin[0] < minX) minX = cMin[0]; if (cMax[0] > maxX) maxX = cMax[0];
        if (cMin[1] < minY) minY = cMin[1]; if (cMax[1] > maxY) maxY = cMax[1];
        if (cMin[2] < minZ) minZ = cMin[2]; if (cMax[2] > maxZ) maxZ = cMax[2];
      }
    }
    return [[minX, minY, minZ], [maxX, maxY, maxZ]];
  }

  buildBuffer(rootNodeIdx) {
    const binPadLen = align4(this.binByteLength);
    if (binPadLen > this.binByteLength) {
      this.binChunks.push(Buffer.alloc(binPadLen - this.binByteLength));
    }
    const binBuf = Buffer.concat(this.binChunks, binPadLen);

    const gltf = {
      asset: { version: '2.0', generator: 'timeflo/scripts/build-compendium-glbs.mjs' },
      scene: 0,
      scenes: [{ name: this.sceneName, nodes: [rootNodeIdx] }],
      nodes: this.nodes,
      meshes: this.meshes,
      materials: this.materials,
      accessors: this.accessors,
      bufferViews: this.bufferViews,
      buffers: [{ byteLength: binPadLen }],
    };

    const rawJson = Buffer.from(JSON.stringify(gltf), 'utf8');
    const jsonPadLen = align4(rawJson.byteLength);
    const jsonChunk = Buffer.alloc(jsonPadLen, 0x20);
    rawJson.copy(jsonChunk, 0);

    const totalLength = 12 + 8 + jsonPadLen + 8 + binPadLen;
    const out = Buffer.alloc(totalLength);

    // Header
    out.writeUInt32LE(0x46546c67, 0); // 'glTF'
    out.writeUInt32LE(2, 4);
    out.writeUInt32LE(totalLength, 8);

    // JSON chunk
    out.writeUInt32LE(jsonPadLen, 12);
    out.writeUInt32LE(0x4E4F534A, 16); // 'JSON'
    jsonChunk.copy(out, 20);

    // BIN chunk
    const binHeaderOffset = 20 + jsonPadLen;
    out.writeUInt32LE(binPadLen, binHeaderOffset);
    out.writeUInt32LE(0x004E4942, binHeaderOffset + 4); // 'BIN\0'
    binBuf.copy(out, binHeaderOffset + 8);

    return { buffer: out, gltf };
  }
}

// ---------------------------------------------------------------------------
// Procedural Geometry Helpers (CCW Outward Winding, Normals, UVs)
// ---------------------------------------------------------------------------
function mergeGeos(geos) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let vertOffset = 0;
  for (const g of geos) {
    for (let i = 0; i < g.positions.length; i++) positions.push(g.positions[i]);
    for (let i = 0; i < g.normals.length; i++) normals.push(g.normals[i]);
    for (let i = 0; i < g.uvs.length; i++) uvs.push(g.uvs[i]);
    for (let i = 0; i < g.indices.length; i++) indices.push(g.indices[i] + vertOffset);
    vertOffset += g.positions.length / 3;
  }
  return { positions, normals, uvs, indices };
}

function translateGeo(geo, x = 0, y = 0, z = 0) {
  const positions = geo.positions.slice();
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] += x;
    positions[i + 1] += y;
    positions[i + 2] += z;
  }
  return { positions, normals: geo.normals.slice(), uvs: geo.uvs.slice(), indices: geo.indices.slice() };
}

function scaleGeo(geo, sx = 1, sy = 1, sz = 1) {
  const positions = geo.positions.slice();
  const normals = geo.normals.slice();
  const invX = sx !== 0 ? 1 / sx : 1;
  const invY = sy !== 0 ? 1 / sy : 1;
  const invZ = sz !== 0 ? 1 / sz : 1;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] *= sx;
    positions[i + 1] *= sy;
    positions[i + 2] *= sz;
    const nx = normals[i] * invX;
    const ny = normals[i + 1] * invY;
    const nz = normals[i + 2] * invZ;
    const len = Math.hypot(nx, ny, nz) || 1;
    normals[i] = nx / len;
    normals[i + 1] = ny / len;
    normals[i + 2] = nz / len;
  }
  const indices = geo.indices.slice();
  if (sx * sy * sz < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
  }
  return { positions, normals, uvs: geo.uvs.slice(), indices };
}

function rotateGeoEuler(geo, rx = 0, ry = 0, rz = 0) {
  const q = eulerToQuat(rx, ry, rz);
  const m = mat4Compose([0, 0, 0], q, [1, 1, 1]);
  const positions = new Array(geo.positions.length);
  const normals = new Array(geo.normals.length);
  for (let i = 0; i < geo.positions.length; i += 3) {
    const p = transformPoint(m, [geo.positions[i], geo.positions[i + 1], geo.positions[i + 2]]);
    positions[i] = p[0]; positions[i + 1] = p[1]; positions[i + 2] = p[2];
    const n = transformPoint(m, [geo.normals[i], geo.normals[i + 1], geo.normals[i + 2]]);
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    normals[i] = n[0] / nl; normals[i + 1] = n[1] / nl; normals[i + 2] = n[2] / nl;
  }
  return { positions, normals, uvs: geo.uvs.slice(), indices: geo.indices.slice() };
}

function makeBox(w, h, d, cx = 0, cy = 0, cz = 0) {
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const faces = [
    // +Z front
    { n: [0, 0, 1], v: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },
    // -Z back
    { n: [0, 0, -1], v: [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]] },
    // +X right
    { n: [1, 0, 0], v: [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]] },
    // -X left
    { n: [-1, 0, 0], v: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] },
    // +Y top
    { n: [0, 1, 0], v: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]] },
    // -Y bottom
    { n: [0, -1, 0], v: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] },
  ];
  const positions = [], normals = [], uvs = [], indices = [];
  for (let f = 0; f < 6; f++) {
    const base = f * 4;
    const { n, v } = faces[f];
    for (let k = 0; k < 4; k++) {
      positions.push(v[k][0] + cx, v[k][1] + cy, v[k][2] + cz);
      normals.push(n[0], n[1], n[2]);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions, normals, uvs, indices };
}

function makeGroundedBox(w, h, d, cx = 0, cz = 0) {
  return makeBox(w, h, d, cx, h / 2, cz);
}

function makeChamferBox(w, h, d, bevel = 0.02, cx = 0, cy = 0, cz = 0) {
  const b = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  if (b <= 1e-4) return makeBox(w, h, d, cx, cy, cz);
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const ix = hx - b, iy = hy - b, iz = hz - b;

  const positions = [], normals = [], uvs = [], indices = [];
  function pushTri(a, bPt, cPt) {
    const ux = bPt[0] - a[0], uy = bPt[1] - a[1], uz = bPt[2] - a[2];
    const vx = cPt[0] - a[0], vy = cPt[1] - a[1], vz = cPt[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const base = positions.length / 3;
    positions.push(a[0] + cx, a[1] + cy, a[2] + cz);
    positions.push(bPt[0] + cx, bPt[1] + cy, bPt[2] + cz);
    positions.push(cPt[0] + cx, cPt[1] + cy, cPt[2] + cz);
    normals.push(nx / nl, ny / nl, nz / nl, nx / nl, ny / nl, nz / nl, nx / nl, ny / nl, nz / nl);
    uvs.push(0, 0, 1, 0, 0.5, 1);
    indices.push(base, base + 1, base + 2);
  }
  function pushQuad(a, bPt, cPt, dPt) {
    // CCW outward quad a->b->c->d
    const ux = bPt[0] - a[0], uy = bPt[1] - a[1], uz = bPt[2] - a[2];
    const vx = cPt[0] - a[0], vy = cPt[1] - a[1], vz = cPt[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const base = positions.length / 3;
    for (const p of [a, bPt, cPt, dPt]) {
      positions.push(p[0] + cx, p[1] + cy, p[2] + cz);
      normals.push(nx / nl, ny / nl, nz / nl);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // 6 Main Faces
  pushQuad([-ix, -iy, hz], [ix, -iy, hz], [ix, iy, hz], [-ix, iy, hz]); // +Z
  pushQuad([ix, -iy, -hz], [-ix, -iy, -hz], [-ix, iy, -hz], [ix, iy, -hz]); // -Z
  pushQuad([hx, -iy, iz], [hx, -iy, -iz], [hx, iy, -iz], [hx, iy, iz]); // +X
  pushQuad([-hx, -iy, -iz], [-hx, -iy, iz], [-hx, iy, iz], [-hx, iy, -iz]); // -X
  pushQuad([-ix, hy, iz], [ix, hy, iz], [ix, hy, -iz], [-ix, hy, -iz]); // +Y
  pushQuad([-ix, -hy, -iz], [ix, -hy, -iz], [ix, -hy, iz], [-ix, -hy, iz]); // -Y

  // 12 Edge Chamfers (45-deg strips)
  // 4 around +Z/-Z top & bottom
  pushQuad([-ix, iy, hz], [ix, iy, hz], [ix, hy, iz], [-ix, hy, iz]); // +Z/+Y
  pushQuad([ix, -iy, hz], [-ix, -iy, hz], [-ix, -hy, iz], [ix, -hy, iz]); // +Z/-Y
  pushQuad([ix, iy, -hz], [-ix, iy, -hz], [-ix, hy, -iz], [ix, hy, -iz]); // -Z/+Y
  pushQuad([-ix, -iy, -hz], [ix, -iy, -hz], [ix, -hy, -iz], [-ix, -hy, -iz]); // -Z/-Y

  // 4 around +X/-X top & bottom
  pushQuad([hx, iy, iz], [hx, iy, -iz], [ix, hy, -iz], [ix, hy, iz]); // +X/+Y
  pushQuad([hx, -iy, -iz], [hx, -iy, iz], [ix, -hy, iz], [ix, -hy, -iz]); // +X/-Y
  pushQuad([-hx, iy, -iz], [-hx, iy, iz], [-ix, hy, iz], [-ix, hy, -iz]); // -X/+Y
  pushQuad([-hx, -iy, iz], [-hx, -iy, -iz], [-ix, -hy, -iz], [-ix, -hy, iz]); // -X/-Y

  // 4 vertical edges (±X, ±Z)
  pushQuad([ix, -iy, hz], [hx, -iy, iz], [hx, iy, iz], [ix, iy, hz]); // +X/+Z
  pushQuad([hx, -iy, -iz], [ix, -iy, -hz], [ix, iy, -hz], [hx, iy, -iz]); // +X/-Z
  pushQuad([-ix, -iy, -hz], [-hx, -iy, -iz], [-hx, iy, -iz], [-ix, iy, -hz]); // -X/-Z
  pushQuad([-hx, -iy, iz], [-ix, -iy, hz], [-ix, iy, hz], [-hx, iy, iz]); // -X/+Z

  // 8 Corner triangles
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = [sx * hx, sy * iy, sz * iz];
        const py = [sx * ix, sy * hy, sz * iz];
        const pz = [sx * ix, sy * iy, sz * hz];
        // Check outward orientation dot(normal, [sx, sy, sz]) > 0
        const ux = py[0] - px[0], uy = py[1] - px[1], uz = py[2] - px[2];
        const vx = pz[0] - px[0], vy = pz[1] - px[1], vz = pz[2] - px[2];
        const dot = (uy * vz - uz * vy) * sx + (uz * vx - ux * vz) * sy + (ux * vy - uy * vx) * sz;
        if (dot > 0) pushTri(px, py, pz);
        else pushTri(px, pz, py);
      }
    }
  }
  return { positions, normals, uvs, indices };
}

function makeLathe(profile, segs = 14) {
  // profile: [[r0, y0], [r1, y1], ...] with ascending y and r >= 0
  const positions = [], normals = [], uvs = [], indices = [];
  const ringCount = profile.length;
  const cols = segs + 1;

  // Precompute 2D outward normals (dr, dy) -> (dy, -dr)
  const profNorms = [];
  for (let i = 0; i < ringCount; i++) {
    const prev = profile[Math.max(0, i - 1)];
    const next = profile[Math.min(ringCount - 1, i + 1)];
    const dr = next[0] - prev[0];
    const dy = next[1] - prev[1];
    let nr = dy;
    let ny = -dr;
    const len = Math.hypot(nr, ny);
    if (len < 1e-8) {
      nr = 1; ny = 0;
    } else {
      nr /= len; ny /= len;
    }
    if (profile[i][0] <= 1e-6) {
      if (i === 0) { nr = 0; ny = -1; }
      else if (i === ringCount - 1) { nr = 0; ny = 1; }
    }
    profNorms.push([nr, ny]);
  }

  for (let i = 0; i < ringCount; i++) {
    const [r, y] = profile[i];
    const [nr, ny] = profNorms[i];
    const vCoord = i / (ringCount - 1);
    for (let s = 0; s <= segs; s++) {
      const uCoord = s / segs;
      const theta = uCoord * Math.PI * 2;
      const ct = Math.cos(theta), st = Math.sin(theta);
      positions.push(r * ct, y, r * st);
      normals.push(nr * ct, ny, nr * st);
      uvs.push(uCoord, vCoord);
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    const r0 = profile[i][0];
    const r1 = profile[i + 1][0];
    const y0 = profile[i][1];
    const y1 = profile[i + 1][1];
    if ((r0 <= 1e-6 && r1 <= 1e-6) || Math.hypot(r1 - r0, y1 - y0) <= 1e-7) continue;
    for (let s = 0; s < segs; s++) {
      const a = i * cols + s;
      const b = (i + 1) * cols + s;
      const c = (i + 1) * cols + (s + 1);
      const d = i * cols + (s + 1);
      if (r0 <= 1e-6) {
        indices.push(a, b, c);
      } else if (r1 <= 1e-6) {
        indices.push(a, b, d);
      } else {
        indices.push(a, b, c, a, c, d);
      }
    }
  }
  return { positions, normals, uvs, indices };
}

function makeCylinder(rTop, rBot, h, segs = 12, cy = 0, openEnded = false) {
  const positions = [], normals = [], uvs = [], indices = [];
  const yBot = cy - h / 2;
  const yTop = cy + h / 2;
  const slopeLen = Math.hypot(h, rBot - rTop) || 1;
  const nr = h / slopeLen;
  const ny = (rBot - rTop) / slopeLen;

  // Side ring
  const sideStart = 0;
  for (let s = 0; s <= segs; s++) {
    const u = s / segs;
    const th = u * Math.PI * 2;
    const ct = Math.cos(th), st = Math.sin(th);
    positions.push(rBot * ct, yBot, rBot * st);
    normals.push(nr * ct, ny, nr * st);
    uvs.push(u, 0);
    positions.push(rTop * ct, yTop, rTop * st);
    normals.push(nr * ct, ny, nr * st);
    uvs.push(u, 1);
  }
  for (let s = 0; s < segs; s++) {
    const i0 = sideStart + s * 2;
    indices.push(i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2);
  }

  if (!openEnded) {
    // Top cap (+Y)
    if (rTop > 1e-5) {
      const cIdx = positions.length / 3;
      positions.push(0, yTop, 0);
      normals.push(0, 1, 0);
      uvs.push(0.5, 0.5);
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const ct = Math.cos(th), st = Math.sin(th);
        positions.push(rTop * ct, yTop, rTop * st);
        normals.push(0, 1, 0);
        uvs.push(0.5 + 0.5 * ct, 0.5 + 0.5 * st);
      }
      for (let s = 0; s < segs; s++) {
        indices.push(cIdx, cIdx + 1 + s + 1, cIdx + 1 + s);
      }
    }
    // Bottom cap (-Y)
    if (rBot > 1e-5) {
      const cIdx = positions.length / 3;
      positions.push(0, yBot, 0);
      normals.push(0, -1, 0);
      uvs.push(0.5, 0.5);
      for (let s = 0; s <= segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const ct = Math.cos(th), st = Math.sin(th);
        positions.push(rBot * ct, yBot, rBot * st);
        normals.push(0, -1, 0);
        uvs.push(0.5 + 0.5 * ct, 0.5 - 0.5 * st);
      }
      for (let s = 0; s < segs; s++) {
        indices.push(cIdx, cIdx + 1 + s, cIdx + 1 + s + 1);
      }
    }
  }
  return { positions, normals, uvs, indices };
}

function makeGroundedCylinder(rTop, rBot, h, segs = 12, cx = 0, cz = 0, openEnded = false) {
  const g = makeCylinder(rTop, rBot, h, segs, h / 2, openEnded);
  return (cx !== 0 || cz !== 0) ? translateGeo(g, cx, 0, cz) : g;
}

function makeSphere(r, wSegs = 14, hSegs = 10, cx = 0, cy = 0, cz = 0) {
  const profile = [];
  for (let i = 0; i <= hSegs; i++) {
    const phi = (i / hSegs) * Math.PI;
    const pr = i === 0 || i === hSegs ? 0 : r * Math.sin(phi);
    const py = -r * Math.cos(phi);
    profile.push([pr, py]);
  }
  const g = makeLathe(profile, wSegs);
  return (cx !== 0 || cy !== 0 || cz !== 0) ? translateGeo(g, cx, cy, cz) : g;
}

function makeCapsule(r, cylLen, segs = 12, hemiSegs = 4, cy = 0) {
  const half = cylLen / 2;
  const profile = [];
  for (let i = 0; i <= hemiSegs; i++) {
    const phi = (i / hemiSegs) * (Math.PI / 2);
    const pr = i === 0 ? 0 : r * Math.sin(phi);
    const py = -half - r * Math.cos(phi);
    profile.push([pr, py]);
  }
  for (let i = 0; i <= hemiSegs; i++) {
    const phi = (Math.PI / 2) + (i / hemiSegs) * (Math.PI / 2);
    const pr = i === hemiSegs ? 0 : r * Math.sin(phi);
    const py = half - r * Math.cos(phi);
    profile.push([pr, py]);
  }
  const g = makeLathe(profile, segs);
  return cy !== 0 ? translateGeo(g, 0, cy, 0) : g;
}

function makeTorus(R, r, rSegs = 10, tSegs = 20, axis = 'y') {
  const positions = [], normals = [], uvs = [], indices = [];
  const cols = rSegs + 1;
  for (let t = 0; t <= tSegs; t++) {
    const u = t / tSegs;
    const th = u * Math.PI * 2;
    const ct = Math.cos(th), st = Math.sin(th);
    for (let s = 0; s <= rSegs; s++) {
      const v = s / rSegs;
      const ph = v * Math.PI * 2;
      const cp = Math.cos(ph), sp = Math.sin(ph);
      const ringR = R + r * cp;
      positions.push(ringR * ct, r * sp, ringR * st);
      normals.push(cp * ct, sp, cp * st);
      uvs.push(u, v);
    }
  }
  for (let t = 0; t < tSegs; t++) {
    for (let s = 0; s < rSegs; s++) {
      const a = t * cols + s;
      const b = t * cols + (s + 1);
      const c = (t + 1) * cols + (s + 1);
      const d = (t + 1) * cols + s;
      indices.push(a, b, c, a, c, d);
    }
  }
  const geo = { positions, normals, uvs, indices };
  if (axis === 'z') return rotateGeoEuler(geo, Math.PI / 2, 0, 0);
  if (axis === 'x') return rotateGeoEuler(geo, 0, 0, Math.PI / 2);
  return geo;
}

function makeWedge(w, h, d, slopeDir = '+z') {
  // Right-triangular prism with min.y = 0, centered in X and Z.
  // slopeDir '+z' means tall edge at -Z, tapering down to y=0 at +Z.
  // slopeDir '-z' means tall edge at +Z, tapering down to y=0 at -Z.
  // slopeDir '+x' means tall edge at -X, tapering down to y=0 at +X.
  const hw = w / 2, hd = d / 2;
  let pts2D, depth, axis, rotY = 0;
  if (slopeDir === '+z') {
    // Profile in (z, y) extruded along X? Easier: build profile in XY and rotate!
    pts2D = [[-hd, 0], [hd, 0], [-hd, h]];
    const base = makeExtrudedProfile(pts2D, w, 'z');
    return rotateGeoEuler(base, 0, -Math.PI / 2, 0);
  }
  if (slopeDir === '-z') {
    pts2D = [[-hd, 0], [hd, 0], [-hd, h]];
    const base = makeExtrudedProfile(pts2D, w, 'z');
    return rotateGeoEuler(base, 0, Math.PI / 2, 0);
  }
  if (slopeDir === '+x') {
    pts2D = [[-hw, 0], [hw, 0], [-hw, h]];
    return makeExtrudedProfile(pts2D, d, 'z');
  }
  pts2D = [[-hw, 0], [hw, 0], [hw, h]];
  return makeExtrudedProfile(pts2D, d, 'z');
}

function makePieWedge(r, h, theta0, theta1, rSegs = 6) {
  const positions = [], normals = [], uvs = [], indices = [];
  function pushTri(a, b, c, n) {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    normals.push(...n, ...n, ...n);
    uvs.push(0, 0, 1, 0, 0.5, 1);
    indices.push(base, base + 1, base + 2);
  }
  function pushQuad(a, b, c, d, n) {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    normals.push(...n, ...n, ...n, ...n);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  for (let i = 0; i < rSegs; i++) {
    const tA = theta0 + (i / rSegs) * (theta1 - theta0);
    const tB = theta0 + ((i + 1) / rSegs) * (theta1 - theta0);
    const ca = Math.cos(tA), sa = Math.sin(tA);
    const cb = Math.cos(tB), sb = Math.sin(tB);
    const pA0 = [r * ca, 0, r * sa], pA1 = [r * ca, h, r * sa];
    const pB0 = [r * cb, 0, r * sb], pB1 = [r * cb, h, r * sb];

    // Top cap (+Y)
    pushTri([0, h, 0], pB1, pA1, [0, 1, 0]);
    // Bottom cap (-Y)
    pushTri([0, 0, 0], pA0, pB0, [0, -1, 0]);
    // Outer arc
    const base = positions.length / 3;
    positions.push(...pA0, ...pA1, ...pB1, ...pB0);
    normals.push(ca, 0, sa, ca, 0, sa, cb, 0, sb, cb, 0, sb);
    uvs.push(i / rSegs, 0, i / rSegs, 1, (i + 1) / rSegs, 1, (i + 1) / rSegs, 0);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // Cut wall at theta0 (normal -theta)
  const c0 = Math.cos(theta0), s0 = Math.sin(theta0);
  pushQuad([0, 0, 0], [0, h, 0], [r * c0, h, r * s0], [r * c0, 0, r * s0], [s0, 0, -c0]);
  // Cut wall at theta1 (normal +theta)
  const c1 = Math.cos(theta1), s1 = Math.sin(theta1);
  pushQuad([0, 0, 0], [r * c1, 0, r * s1], [r * c1, h, r * s1], [0, h, 0], [-s1, 0, c1]);

  return { positions, normals, uvs, indices };
}

function earClip2D(pts) {
  // pts: CCW simple 2D polygon [[x,y], ...]
  const n = pts.length;
  if (n < 3) return [];
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(i);
  const tris = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p, a, b, c) => {
    const c1 = cross(a, b, p), c2 = cross(b, c, p), c3 = cross(c, a, p);
    return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
  };
  let guard = 0;
  while (idx.length > 3 && guard++ < n * n) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i - 1 + idx.length) % idx.length];
      const i1 = idx[i];
      const i2 = idx[(i + 1) % idx.length];
      if (cross(pts[i0], pts[i1], pts[i2]) <= 1e-9) continue;
      let hasInside = false;
      for (let j = 0; j < idx.length; j++) {
        const ij = idx[j];
        if (ij === i0 || ij === i1 || ij === i2) continue;
        if (inTri(pts[ij], pts[i0], pts[i1], pts[i2])) {
          hasInside = true;
          break;
        }
      }
      if (!hasInside) {
        tris.push([i0, i1, i2]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}

function makeExtrudedProfile(pts2D, depth, axis = 'z') {
  // Ensure CCW winding
  let area = 0;
  for (let i = 0; i < pts2D.length; i++) {
    const a = pts2D[i], b = pts2D[(i + 1) % pts2D.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const pts = area >= 0 ? pts2D.slice() : pts2D.slice().reverse();
  const tris = earClip2D(pts);
  const hz = depth / 2;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const spanX = maxX - minX || 1, spanY = maxY - minY || 1;

  const positions = [], normals = [], uvs = [], indices = [];
  // Front (+Z)
  for (const [x, y] of pts) {
    positions.push(x, y, hz);
    normals.push(0, 0, 1);
    uvs.push((x - minX) / spanX, (y - minY) / spanY);
  }
  for (const [a, b, c] of tris) indices.push(a, b, c);

  // Back (-Z)
  const backStart = pts.length;
  for (const [x, y] of pts) {
    positions.push(x, y, -hz);
    normals.push(0, 0, -1);
    uvs.push((x - minX) / spanX, (y - minY) / spanY);
  }
  for (const [a, b, c] of tris) indices.push(backStart + a, backStart + c, backStart + b);

  // Perimeter side quads
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % pts.length];
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len, ny = -dx / len; // CCW outward
    const base = positions.length / 3;
    positions.push(
      p0[0], p0[1], -hz,
      p1[0], p1[1], -hz,
      p1[0], p1[1], hz,
      p0[0], p0[1], hz,
    );
    normals.push(nx, ny, 0, nx, ny, 0, nx, ny, 0, nx, ny, 0);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geo = { positions, normals, uvs, indices };
  if (axis === 'x') return rotateGeoEuler(geo, 0, Math.PI / 2, 0);
  if (axis === 'y') return rotateGeoEuler(geo, -Math.PI / 2, 0, 0);
  return geo;
}

function makeScreenQuad(w, h) {
  const hw = w / 2, hh = h / 2;
  return {
    positions: [-hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    indices: [0, 1, 2, 0, 2, 3],
  };
}

// ---------------------------------------------------------------------------
// Shared Character Builder (human_standard, human_heavy, human_child)
// ---------------------------------------------------------------------------
function buildHuman({
  name,
  pelvisY,
  pelvisSize,
  legX,
  legRTop,
  legRBot,
  legH,
  shoeSize,
  shoeZ,
  torsoOffsetY,
  torsoPartsFn,
  headOffsetY,
  headR,
  headCylLen,
  armX,
  armY,
  armRadius,
  armLen,
  handR,
  jacketHex = null,
  shirtHex = null,
  pantsHex = null,
}) {
  const b = new GlbBuilder(name);
  const mSkin = b.useMaterial('skin');
  const mShirt = b.useMaterial('cream', 'shirt', shirtHex ? { hex: shirtHex } : null);
  const mPants = b.useMaterial('slate', 'pants', pantsHex ? { hex: pantsHex } : null);
  const mJacket = b.useMaterial('sage', 'jacket', jacketHex ? { hex: jacketHex } : null);
  const mShoes = b.useMaterial('ink', 'shoes');
  const mHair = b.useMaterial('ink', 'hair', { hex: '#2e241d', roughness: 0.85 });
  const mEyes = b.useMaterial('ink', 'eyes', { hex: '#141513', roughness: 0.35 });

  // Legs (hip pivot at y = pelvisY)
  function buildLeg(side) {
    const legGeo = makeCylinder(legRTop, legRBot, legH, 10, -legH / 2);
    const shoeY = -pelvisY + shoeSize[1] / 2;
    const shoeGeo = makeChamferBox(shoeSize[0], shoeSize[1], shoeSize[2], 0.015, 0, shoeY, shoeZ);
    return b.addNode({
      name: side < 0 ? 'legL' : 'legR',
      translation: [side * legX, 0, 0],
      parts: [
        { geo: legGeo, materialIdx: mPants },
        { geo: shoeGeo, materialIdx: mShoes },
      ],
    });
  }
  const legL = buildLeg(-1);
  const legR = buildLeg(1);

  // Arms (shoulder pivot on torso)
  function buildArm(side) {
    const sleeveCenterY = -(armLen / 2 + armRadius * 0.4);
    const sleeveGeo = makeCapsule(armRadius, armLen, 10, 3, sleeveCenterY);
    const handGeo = makeSphere(handR, 10, 8, 0, sleeveCenterY - armLen / 2 - armRadius - handR * 0.45, 0);
    return b.addNode({
      name: side < 0 ? 'armL' : 'armR',
      translation: [side * armX, armY, 0],
      parts: [
        { geo: sleeveGeo, materialIdx: name === 'human_heavy' ? mShirt : mJacket },
        { geo: handGeo, materialIdx: mSkin },
      ],
    });
  }
  const armL = buildArm(-1);
  const armR = buildArm(1);

  // Head (neck pivot on torso)
  const neckGeo = makeCylinder(headR * 0.38, headR * 0.44, 0.115, 10, 0.0025);
  const skullGeo = makeCapsule(headR, headCylLen, 14, 4, headR + headCylLen * 0.5 + 0.04);
  const hairTopY = 2 * headR + headCylLen + 0.04;
  const hairGeo = mergeGeos([
    makeChamferBox(headR * 2.02, headR * 0.85, headR * 2.05, headR * 0.35, 0, hairTopY - headR * 0.36, -headR * 0.14),
    makeChamferBox(headR * 1.98, headR * 1.15, headR * 0.85, headR * 0.25, 0, hairTopY - headR * 0.52, -headR * 0.68),
  ]);
  const eyeY = headR + headCylLen * 0.5 + 0.045;
  const eyeZ = headR * 0.92;
  const eyesGeo = mergeGeos([
    makeSphere(headR * 0.14, 8, 6, -headR * 0.36, eyeY, eyeZ),
    makeSphere(headR * 0.14, 8, 6, headR * 0.36, eyeY, eyeZ),
  ]);
  const head = b.addNode({
    name: 'head',
    translation: [0, headOffsetY, 0],
    parts: [
      { geo: neckGeo, materialIdx: mSkin },
      { geo: skullGeo, materialIdx: mSkin },
      { geo: hairGeo, materialIdx: mHair },
      { geo: eyesGeo, materialIdx: mEyes },
    ],
  });

  // Torso
  const torso = b.addNode({
    name: 'torso',
    translation: [0, torsoOffsetY, 0],
    parts: torsoPartsFn({ mJacket, mShirt }),
    children: [head, armL, armR],
  });

  // Pelvis
  const pelvis = b.addNode({
    name: 'pelvis',
    translation: [0, pelvisY, 0],
    parts: [{ geo: makeChamferBox(pelvisSize[0], pelvisSize[1], pelvisSize[2], 0.025, 0, 0, 0), materialIdx: mPants }],
    children: [legL, legR, torso],
  });

  const root = b.addNode({ name: `${name}_root`, children: [pelvis] });
  return { builder: b, root };
}

// ---------------------------------------------------------------------------
// 22 Model Builders
// ---------------------------------------------------------------------------
const MODEL_BUILDERS = {
  human_standard() {
    return buildHuman({
      name: 'human_standard',
      pelvisY: 0.78,
      pelvisSize: [0.34, 0.14, 0.21],
      legX: 0.10,
      legRTop: 0.072,
      legRBot: 0.052,
      legH: 0.69,
      shoeSize: [0.105, 0.095, 0.19],
      shoeZ: 0.03,
      torsoOffsetY: 0.06,
      torsoPartsFn: ({ mJacket, mShirt }) => [
        { geo: makeChamferBox(0.40, 0.48, 0.23, 0.04, 0, 0.24, 0), materialIdx: mJacket },
        { geo: makeChamferBox(0.14, 0.36, 0.235, 0.015, 0, 0.26, 0.008), materialIdx: mShirt },
      ],
      headOffsetY: 0.51,
      headR: 0.138,
      headCylLen: 0.07,
      armX: 0.255,
      armY: 0.43,
      armRadius: 0.055,
      armLen: 0.26,
      handR: 0.052,
    });
  },

  human_heavy() {
    return buildHuman({
      name: 'human_heavy',
      pelvisY: 0.74,
      pelvisSize: [0.50, 0.16, 0.32],
      legX: 0.16,
      legRTop: 0.105,
      legRBot: 0.075,
      legH: 0.65,
      shoeSize: [0.13, 0.095, 0.21],
      shoeZ: 0.035,
      torsoOffsetY: 0.06,
      jacketHex: '#93642f',
      shirtHex: '#f6efd9',
      torsoPartsFn: ({ mJacket, mShirt }) => {
        const belly = makeLathe(
          [[0, 0], [0.22, 0.03], [0.29, 0.18], [0.30, 0.34], [0.24, 0.50], [0, 0.54]],
          14,
        );
        const vest = scaleGeo(belly, 1.08, 1.0, 0.78);
        const front = makeChamferBox(0.16, 0.38, 0.42, 0.02, 0, 0.30, 0.02);
        return [
          { geo: vest, materialIdx: mJacket },
          { geo: front, materialIdx: mShirt },
        ];
      },
      headOffsetY: 0.56,
      headR: 0.155,
      headCylLen: 0.07,
      armX: 0.37,
      armY: 0.46,
      armRadius: 0.076,
      armLen: 0.27,
      handR: 0.062,
    });
  },

  human_child() {
    return buildHuman({
      name: 'human_child',
      pelvisY: 0.36,
      pelvisSize: [0.24, 0.09, 0.16],
      legX: 0.07,
      legRTop: 0.048,
      legRBot: 0.036,
      legH: 0.30,
      shoeSize: [0.075, 0.06, 0.13],
      shoeZ: 0.02,
      torsoOffsetY: 0.04,
      jacketHex: '#a94e42',
      torsoPartsFn: ({ mJacket, mShirt }) => [
        { geo: makeChamferBox(0.26, 0.27, 0.18, 0.03, 0, 0.135, 0), materialIdx: mJacket },
        { geo: makeChamferBox(0.10, 0.20, 0.185, 0.01, 0, 0.15, 0.005), materialIdx: mShirt },
      ],
      headOffsetY: 0.29,
      headR: 0.132,
      headCylLen: 0.02,
      armX: 0.165,
      armY: 0.23,
      armRadius: 0.042,
      armLen: 0.13,
      handR: 0.040,
    });
  },

  vintage_tram() {
    const b = new GlbBuilder('vintage_tram');
    const mRust = b.useMaterial('rust', 'tram_body');
    const mCream = b.useMaterial('cream');
    const mInk = b.useMaterial('ink');
    const mSteel = b.useMaterial('steel');
    const mBrass = b.useMaterial('brass');
    const mWalnut = b.useMaterial('walnut');
    const mGlass = b.useMaterial('glass_clear');
    const mGlow = b.useMaterial('lamp_glow');

    function makeWheelSet(name, xPos) {
      const axle = rotateGeoEuler(makeCylinder(0.032, 0.032, 0.92, 10, 0), Math.PI / 2, 0, 0);
      const wheelGeos = [];
      const treadGeos = [];
      for (const zSign of [-1, 1]) {
        const w = rotateGeoEuler(makeCylinder(0.18, 0.18, 0.055, 16, 0), Math.PI / 2, 0, 0);
        wheelGeos.push(translateGeo(w, 0, 0, zSign * 0.42));
        const hub = rotateGeoEuler(makeCylinder(0.07, 0.07, 0.07, 12, 0), Math.PI / 2, 0, 0);
        treadGeos.push(translateGeo(hub, 0, 0, zSign * 0.42));
      }
      return b.addNode({
        name,
        translation: [xPos, 0.18, 0],
        parts: [
          { geo: mergeGeos([axle, ...wheelGeos]), materialIdx: mSteel },
          { geo: mergeGeos(treadGeos), materialIdx: mInk },
        ],
      });
    }

    const wheelsFront = makeWheelSet('wheels_front', 0.88);
    const wheelsRear = makeWheelSet('wheels_rear', -0.88);

    // Pantograph at [-0.15, 1.52, 0]
    const pantoStruts = [
      translateGeo(rotateGeoEuler(makeBox(0.03, 0.24, 0.03), 0, 0, 0.65), 0.08, 0.09, -0.22),
      translateGeo(rotateGeoEuler(makeBox(0.03, 0.24, 0.03), 0, 0, -0.65), -0.08, 0.09, -0.22),
      translateGeo(rotateGeoEuler(makeBox(0.03, 0.24, 0.03), 0, 0, 0.65), 0.08, 0.09, 0.22),
      translateGeo(rotateGeoEuler(makeBox(0.03, 0.24, 0.03), 0, 0, -0.65), -0.08, 0.09, 0.22),
      translateGeo(rotateGeoEuler(makeBox(0.025, 0.24, 0.025), 0, 0, -0.65), 0.08, 0.27, -0.22),
      translateGeo(rotateGeoEuler(makeBox(0.025, 0.24, 0.025), 0, 0, 0.65), -0.08, 0.27, -0.22),
      translateGeo(rotateGeoEuler(makeBox(0.025, 0.24, 0.025), 0, 0, -0.65), 0.08, 0.27, 0.22),
      translateGeo(rotateGeoEuler(makeBox(0.025, 0.24, 0.025), 0, 0, 0.65), -0.08, 0.27, 0.22),
      makeBox(0.08, 0.03, 0.66, 0, 0.365, 0),
    ];
    const pantograph = b.addNode({
      name: 'pantograph',
      translation: [-0.15, 1.52, 0],
      parts: [{ geo: mergeGeos(pantoStruts), materialIdx: mSteel }],
    });

    const roofSignSocket = b.addNode({
      name: 'roof_sign_socket',
      translation: [0, 1.52, 0],
      parts: [{
        geo: mergeGeos([
          makeBox(0.12, 0.06, 0.06, 0, 0.03, -0.16),
          makeBox(0.12, 0.06, 0.06, 0, 0.03, 0.16),
        ]),
        materialIdx: mBrass,
      }],
    });

    const headlight = b.addNode({
      name: 'headlight',
      translation: [1.49, 0.62, 0],
      parts: [
        { geo: rotateGeoEuler(makeCylinder(0.11, 0.11, 0.08, 14), 0, 0, -Math.PI / 2), materialIdx: mBrass },
        { geo: translateGeo(rotateGeoEuler(makeCylinder(0.085, 0.085, 0.03, 14), 0, 0, -Math.PI / 2), 0.035, 0, 0), materialIdx: mGlow },
      ],
    });

    // Tram body assembly (y = 0.18 .. 1.52)
    const chassis = makeBox(2.86, 0.12, 0.92, 0, 0.24, 0);
    const hull = makeChamferBox(2.96, 0.58, 1.04, 0.03, 0, 0.59, 0);
    const bumpers = mergeGeos([
      makeChamferBox(0.12, 0.10, 1.06, 0.02, 1.50, 0.28, 0),
      makeChamferBox(0.12, 0.10, 1.06, 0.02, -1.50, 0.28, 0),
    ]);
    // Window mullions + roof
    const posts = [];
    for (const x of [-1.42, -0.78, -0.26, 0.26, 0.78, 1.42]) {
      for (const z of [-0.48, 0.48]) {
        posts.push(makeBox(0.08, 0.48, 0.06, x, 1.11, z));
      }
    }
    posts.push(makeBox(0.08, 0.48, 0.96, 1.42, 1.11, 0));
    posts.push(makeBox(0.08, 0.48, 0.96, -1.42, 1.11, 0));
    const upperBand = makeChamferBox(2.92, 0.09, 1.02, 0.02, 0, 1.385, 0);
    const clerestory = makeChamferBox(2.40, 0.12, 0.70, 0.03, 0, 1.46, 0);
    const glassWindows = mergeGeos([
      makeBox(2.74, 0.42, 0.02, 0, 1.11, 0.47),
      makeBox(2.74, 0.42, 0.02, 0, 1.11, -0.47),
      makeBox(0.02, 0.42, 0.88, 1.40, 1.11, 0),
      makeBox(0.02, 0.42, 0.88, -1.40, 1.11, 0),
    ]);

    const body = b.addNode({
      name: 'body',
      parts: [
        { geo: chassis, materialIdx: mInk },
        { geo: hull, materialIdx: mRust },
        { geo: bumpers, materialIdx: mSteel },
        { geo: mergeGeos([...posts, upperBand]), materialIdx: mCream },
        { geo: clerestory, materialIdx: mWalnut },
        { geo: glassWindows, materialIdx: mGlass },
      ],
      children: [headlight, pantograph, roofSignSocket],
    });

    const root = b.addNode({
      name: 'vintage_tram_root',
      children: [wheelsFront, wheelsRear, body],
    });
    return { builder: b, root };
  },

  switch_lever() {
    const b = new GlbBuilder('switch_lever');
    const mInk = b.useMaterial('ink');
    const mSteel = b.useMaterial('steel');
    const mRust = b.useMaterial('rust');
    const mBrass = b.useMaterial('brass');
    const mGlow = b.useMaterial('lamp_glow');

    const baseGeo = makeChamferBox(0.42, 0.22, 0.34, 0.02, 0, 0.11, 0);
    const slotPlate = makeChamferBox(0.32, 0.04, 0.10, 0.01, 0, 0.23, 0);
    const baseBox = b.addNode({
      name: 'base_box',
      parts: [
        { geo: baseGeo, materialIdx: mInk },
        { geo: slotPlate, materialIdx: mSteel },
      ],
    });

    const leverArm = b.addNode({
      name: 'lever_arm',
      translation: [0, 0.22, 0],
      parts: [
        { geo: makeGroundedCylinder(0.024, 0.028, 0.62, 10, 0, 0), materialIdx: mSteel },
        { geo: makeSphere(0.065, 12, 10, 0, 0.64, 0), materialIdx: mRust },
      ],
    });

    const signalLamp = b.addNode({
      name: 'signal_lamp',
      translation: [0, 0.22, -0.20],
      parts: [
        { geo: makeGroundedCylinder(0.022, 0.028, 0.42, 10, 0, 0), materialIdx: mInk },
        { geo: makeGroundedCylinder(0.055, 0.055, 0.04, 12, 0, 0), materialIdx: mBrass },
        { geo: translateGeo(makeGroundedCylinder(0.052, 0.052, 0.10, 12, 0, 0), 0, 0.42, 0), materialIdx: mGlow },
        { geo: translateGeo(makeSphere(0.052, 12, 8, 0, 0.52, 0), 0, 0, 0), materialIdx: mGlow },
      ],
    });

    const root = b.addNode({
      name: 'switch_lever_root',
      children: [baseBox, leverArm, signalLamp],
    });
    return { builder: b, root };
  },

  footbridge() {
    const b = new GlbBuilder('footbridge');
    const mSteel = b.useMaterial('steel');
    const mSlate = b.useMaterial('slate');
    const mWalnut = b.useMaterial('walnut');

    // 4 Pillars spanning y=0..2.08 at [±0.56, 0, ±1.60]
    const pillarGeos = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pillarGeos.push(makeGroundedBox(0.14, 2.08, 0.14, sx * 0.56, sz * 1.60));
        pillarGeos.push(makeGroundedBox(0.22, 0.08, 0.22, sx * 0.56, sz * 1.60));
      }
    }
    const pillars = b.addNode({
      name: 'pillars',
      parts: [{ geo: mergeGeos(pillarGeos), materialIdx: mSteel }],
    });

    // Deck top at y = 2.200
    const deck = b.addNode({
      name: 'deck',
      parts: [
        { geo: makeBox(1.26, 0.08, 3.50, 0, 2.12, 0), materialIdx: mSlate },
        { geo: makeBox(1.28, 0.04, 3.50, 0, 2.18, 0), materialIdx: mWalnut },
      ],
    });

    function makeRailing(name, xPos) {
      const rails = [
        makeBox(0.04, 0.04, 3.50, 0, 0.76, 0),
        makeBox(0.03, 0.03, 3.50, 0, 0.38, 0),
      ];
      for (let i = 0; i <= 8; i++) {
        const z = -1.60 + i * 0.40;
        rails.push(makeGroundedBox(0.03, 0.76, 0.03, 0, z));
      }
      return b.addNode({
        name,
        translation: [xPos, 2.20, 0],
        parts: [{ geo: mergeGeos(rails), materialIdx: mSteel }],
      });
    }
    const railingFront = makeRailing('railing_front', 0.59);
    const railingBack = makeRailing('railing_back', -0.59);

    function makeStairs(name, zOffset, dirSign) {
      // dirSign = -1 for stairs_L (ascends from z=-1.45,y=0 to z=0,y=2.20)
      // dirSign = +1 for stairs_R (descends from z=0,y=2.20 to z=+1.45,y=0)
      const treadGeos = [];
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const t = (i + 1) / steps;
        const stepH = t * 2.20;
        const zCenter = dirSign * (1.45 * (1 - (i + 0.5) / steps));
        treadGeos.push(makeBox(1.18, 0.06, 1.45 / steps + 0.02, 0, stepH - 0.03, zCenter));
      }
      // Stringer beams via extruded 2D profile with horizontal base at y=0
      const stringer2D = dirSign < 0
        ? [[-1.45, 0], [-1.27, 0], [0, 2.08], [0, 2.20]]
        : [[0, 2.20], [0, 2.08], [1.27, 0], [1.45, 0]];
      const stringerRaw = rotateGeoEuler(makeExtrudedProfile(stringer2D, 0.06, 'z'), 0, -Math.PI / 2, 0);
      const stringerGeos = [
        translateGeo(stringerRaw, -0.58, 0, 0),
        translateGeo(stringerRaw, 0.58, 0, 0),
      ];
      return b.addNode({
        name,
        translation: [0, 0, zOffset],
        parts: [
          { geo: mergeGeos(treadGeos), materialIdx: mWalnut },
          { geo: mergeGeos(stringerGeos), materialIdx: mSteel },
        ],
      });
    }
    const stairsL = makeStairs('stairs_L', -1.75, -1);
    const stairsR = makeStairs('stairs_R', 1.75, 1);

    const root = b.addNode({
      name: 'footbridge_root',
      children: [pillars, deck, railingFront, railingBack, stairsL, stairsR],
    });
    return { builder: b, root };
  },

  medical_bed_monitor() {
    const b = new GlbBuilder('medical_bed_monitor');
    const mInk = b.useMaterial('ink');
    const mSteel = b.useMaterial('steel');
    const mPlinth = b.useMaterial('plinth');
    const mCream = b.useMaterial('cream');
    const mScreen = b.useMaterial('screen_dark');

    // Bed frame: 4 casters (min.y = 0) + legs + pan + headboard + footboard
    const casters = [];
    const legs = [];
    for (const x of [-0.92, 0.92]) {
      for (const z of [-0.38, 0.38]) {
        casters.push(translateGeo(rotateGeoEuler(makeCylinder(0.05, 0.05, 0.04, 12), Math.PI / 2, 0, 0), x, 0.05, z));
        legs.push(translateGeo(makeGroundedCylinder(0.028, 0.028, 0.34, 8, x, z), 0, 0.08, 0));
      }
    }
    const pan = makeBox(2.04, 0.08, 0.92, 0, 0.44, 0);
    const headboard = makeChamferBox(0.07, 0.44, 0.90, 0.015, -1.00, 0.70, 0);
    const footboard = makeChamferBox(0.06, 0.24, 0.90, 0.015, 1.00, 0.60, 0);

    const bedFrame = b.addNode({
      name: 'bed_frame',
      parts: [
        { geo: mergeGeos(casters), materialIdx: mInk },
        { geo: mergeGeos([...legs, pan, headboard, footboard]), materialIdx: mSteel },
      ],
    });

    const mattressTop = b.addNode({
      name: 'mattress_top',
      parts: [{ geo: makeChamferBox(1.94, 0.16, 0.86, 0.025, 0, 0.56, 0), materialIdx: mPlinth }],
    });

    const pillow = b.addNode({
      name: 'pillow',
      translation: [-0.70, 0.64, 0],
      parts: [{ geo: makeChamferBox(0.36, 0.10, 0.62, 0.03, 0, 0.05, 0), materialIdx: mCream }],
    });

    const screenMesh = b.addNode({
      name: 'screen_mesh',
      translation: [0, 1.32, 0.072],
      parts: [{ geo: makeScreenQuad(0.42, 0.30), materialIdx: mScreen }],
    });

    const standGeo = mergeGeos([
      makeGroundedBox(0.48, 0.04, 0.06, 0, 0),
      makeGroundedBox(0.06, 0.04, 0.48, 0, 0),
      makeGroundedCylinder(0.026, 0.032, 1.24, 10, 0, 0),
    ]);
    const monitorHousing = makeChamferBox(0.48, 0.36, 0.14, 0.02, 0, 1.32, 0);
    const monitorStand = b.addNode({
      name: 'monitor_stand',
      translation: [-1.22, 0, -0.56],
      parts: [
        { geo: standGeo, materialIdx: mSteel },
        { geo: monitorHousing, materialIdx: mInk },
      ],
      children: [screenMesh],
    });

    const root = b.addNode({
      name: 'medical_bed_monitor_root',
      children: [bedFrame, mattressTop, pillow, monitorStand],
    });
    return { builder: b, root };
  },

  interrogation_desk_chair() {
    const b = new GlbBuilder('interrogation_desk_chair');
    const mSteel = b.useMaterial('steel');
    const mSlate = b.useMaterial('slate');
    const mInk = b.useMaterial('ink');
    const mGlow = b.useMaterial('lamp_glow');

    const deskLegs = [];
    for (const x of [-0.58, 0.58]) {
      for (const z of [-0.30, 0.30]) {
        deskLegs.push(makeGroundedBox(0.045, 0.70, 0.045, x, z));
      }
    }
    const desk = b.addNode({
      name: 'desk',
      parts: [
        { geo: mergeGeos(deskLegs), materialIdx: mSteel },
        { geo: makeChamferBox(1.30, 0.05, 0.72, 0.01, 0, 0.725, 0), materialIdx: mSlate },
      ],
    });

    const chairLegs = [];
    for (const x of [-0.18, 0.18]) {
      for (const z of [-0.17, 0.17]) {
        chairLegs.push(makeGroundedBox(0.032, 0.41, 0.032, x, z));
      }
    }
    chairLegs.push(translateGeo(makeGroundedBox(0.032, 0.46, 0.032, -0.18, 0.18), 0, 0.41, 0));
    chairLegs.push(translateGeo(makeGroundedBox(0.032, 0.46, 0.032, 0.18, 0.18), 0, 0.41, 0));
    const chair = b.addNode({
      name: 'chair',
      translation: [0, 0, 0.58],
      parts: [
        { geo: mergeGeos(chairLegs), materialIdx: mSteel },
        { geo: makeChamferBox(0.44, 0.05, 0.42, 0.015, 0, 0.435, 0), materialIdx: mInk },
        { geo: makeChamferBox(0.42, 0.24, 0.04, 0.015, 0, 0.78, 0.18), materialIdx: mInk },
      ],
    });

    const lampCone = b.addNode({
      name: 'lamp_cone',
      translation: [-0.14, 0.54, 0.12],
      rotation: eulerToQuat(0.35, 0, 0.30),
      parts: [
        { geo: makeCylinder(0.05, 0.14, 0.18, 14, 0, true), materialIdx: mInk },
        { geo: makeSphere(0.045, 10, 8, 0, -0.04, 0), materialIdx: mGlow },
      ],
    });

    const lampStand = b.addNode({
      name: 'lamp_stand',
      translation: [0.44, 0.75, -0.20],
      parts: [
        { geo: makeGroundedCylinder(0.09, 0.10, 0.04, 14, 0, 0), materialIdx: mInk },
        { geo: makeGroundedCylinder(0.016, 0.018, 0.42, 8, 0, 0), materialIdx: mSteel },
        { geo: translateGeo(rotateGeoEuler(makeCylinder(0.014, 0.014, 0.22, 8), 0.55, 0, 0.52), -0.07, 0.48, 0.06), materialIdx: mSteel },
      ],
      children: [lampCone],
    });

    const root = b.addNode({
      name: 'interrogation_desk_chair_root',
      children: [desk, chair, lampStand],
    });
    return { builder: b, root };
  },

  pharmacy_cabinet() {
    const b = new GlbBuilder('pharmacy_cabinet');
    const mWalnut = b.useMaterial('walnut');
    const mVelvet = b.useMaterial('velvet');
    const mGlass = b.useMaterial('glass_clear');

    const frame = b.addNode({
      name: 'frame',
      parts: [{
        geo: mergeGeos([
          makeGroundedBox(1.30, 0.78, 0.56, 0, 0),
          makeBox(0.07, 1.18, 0.54, -0.615, 1.37, 0),
          makeBox(0.07, 1.18, 0.54, 0.615, 1.37, 0),
          makeBox(1.30, 1.18, 0.04, 0, 1.37, -0.26),
          makeChamferBox(1.34, 0.14, 0.58, 0.02, 0, 2.03, 0),
        ]),
        materialIdx: mWalnut,
      }],
    });

    const shelf = b.addNode({
      name: 'shelf',
      parts: [{ geo: makeBox(1.16, 0.04, 0.46, 0, 1.04, -0.02), materialIdx: mWalnut }],
    });

    const velvetPad = b.addNode({
      name: 'velvet_pad',
      parts: [{ geo: makeChamferBox(0.34, 0.04, 0.28, 0.012, 0, 1.08, 0), materialIdx: mVelvet }],
    });

    const glassPane = b.addNode({
      name: 'glass_pane',
      translation: [0, 1.37, 0.25],
      parts: [{ geo: makeBox(1.14, 1.14, 0.018), materialIdx: mGlass }],
    });

    const root = b.addNode({
      name: 'pharmacy_cabinet_root',
      children: [frame, shelf, velvetPad, glassPane],
    });
    return { builder: b, root };
  },

  radium_vial() {
    const b = new GlbBuilder('radium_vial');
    const mGlass = b.useMaterial('glass_clear');
    const mRadium = b.useMaterial('radium_glow');
    const mCork = b.useMaterial('ochre', 'cap_cork');

    const bottleProfile = [
      [0, 0], [0.068, 0], [0.072, 0.02], [0.072, 0.20], [0.040, 0.26],
      [0.036, 0.28], [0.044, 0.295], [0.036, 0.30], [0, 0.30],
    ];
    const vialGlass = b.addNode({
      name: 'vial_glass',
      parts: [{ geo: makeLathe(bottleProfile, 16), materialIdx: mGlass }],
    });

    const radiumCore = b.addNode({
      name: 'radium_core',
      parts: [{ geo: translateGeo(makeGroundedCylinder(0.050, 0.052, 0.17, 14), 0, 0.025, 0), materialIdx: mRadium }],
    });

    const capCork = b.addNode({
      name: 'cap_cork',
      parts: [{ geo: translateGeo(makeGroundedCylinder(0.042, 0.030, 0.08, 12), 0, 0.28, 0), materialIdx: mCork }],
    });

    const root = b.addNode({
      name: 'radium_vial_root',
      children: [vialGlass, radiumCore, capCork],
    });
    return { builder: b, root };
  },

  crowbar() {
    const b = new GlbBuilder('crowbar');
    const mRust = b.useMaterial('rust');
    const mSteel = b.useMaterial('steel');

    const tip = makeWedge(0.036, 0.05, 0.036, '+x');
    const shaftGeo = translateGeo(makeGroundedCylinder(0.020, 0.020, 0.54, 6), 0, 0.04, 0);
    const shaft = b.addNode({
      name: 'shaft',
      parts: [
        { geo: tip, materialIdx: mSteel },
        { geo: shaftGeo, materialIdx: mRust },
      ],
    });

    // J-hook profile in XY extruded along Z
    const hookPts = [
      [-0.02, 0.0], [0.02, 0.0], [0.03, 0.09], [0.08, 0.12],
      [0.13, 0.08], [0.15, 0.03], [0.12, 0.02], [0.10, 0.07],
      [0.06, 0.09], [0.01, 0.07], [-0.02, 0.04],
    ];
    const clawHook = b.addNode({
      name: 'claw_hook',
      translation: [0, 0.57, 0],
      parts: [{ geo: makeExtrudedProfile(hookPts, 0.034, 'z'), materialIdx: mRust }],
    });

    const root = b.addNode({
      name: 'crowbar_root',
      children: [shaft, clawHook],
    });
    return { builder: b, root };
  },

  experience_vat() {
    const b = new GlbBuilder('experience_vat');
    const mSteel = b.useMaterial('steel');
    const mSlate = b.useMaterial('slate');
    const mBrass = b.useMaterial('brass');
    const mInk = b.useMaterial('ink');
    const mGlass = b.useMaterial('glass_clear');
    const mPink = b.useMaterial('bakery_pink', 'brain_tissue', { doubleSided: false });
    const mGlow = b.useMaterial('radium_glow');
    const mScreen = b.useMaterial('screen_dark');

    const plinthProfile = [
      [0, 0], [0.72, 0], [0.72, 0.14], [0.64, 0.18], [0.62, 0.36],
      [0.58, 0.42], [0, 0.42],
    ];
    const basePlinth = b.addNode({
      name: 'base_plinth',
      parts: [
        { geo: makeLathe(plinthProfile, 18), materialIdx: mSlate },
        { geo: makeChamferBox(0.40, 0.20, 0.10, 0.015, 0, 0.24, 0.63), materialIdx: mScreen },
      ],
    });

    const glassCylinder = b.addNode({
      name: 'glass_cylinder',
      parts: [{ geo: translateGeo(makeGroundedCylinder(0.52, 0.52, 1.60, 20, 0, 0, true), 0, 0.42, 0), materialIdx: mGlass }],
    });

    const domeProfile = [
      [0, 0], [0.56, 0], [0.56, 0.06], [0.46, 0.18], [0.22, 0.26], [0, 0.28],
    ];
    const capDome = b.addNode({
      name: 'cap_dome',
      translation: [0, 2.02, -0.52],
      parts: [
        { geo: translateGeo(makeLathe(domeProfile, 18), 0, 0, 0.52), materialIdx: mSteel },
        { geo: translateGeo(makeTorus(0.54, 0.025, 8, 20, 'y'), 0, 0.02, 0.52), materialIdx: mBrass },
      ],
    });

    const lobeL = scaleGeo(makeCapsule(0.11, 0.14, 12, 4, 0), 0.9, 1.0, 1.2);
    const lobeR = translateGeo(lobeL, 0.085, 0, 0);
    const brainCore = b.addNode({
      name: 'brain_core',
      translation: [0, 1.24, 0],
      parts: [
        { geo: mergeGeos([translateGeo(lobeL, -0.085, 0, 0), lobeR]), materialIdx: mPink },
        { geo: makeChamferBox(0.28, 0.07, 0.18, 0.02, 0, 0.02, 0.09), materialIdx: mGlow },
      ],
    });

    function makePlug(name, sign) {
      const flange = rotateGeoEuler(makeCylinder(0.08, 0.09, 0.06, 12), 0, 0, sign * Math.PI / 2);
      const pin = translateGeo(rotateGeoEuler(makeCylinder(0.04, 0.04, 0.14, 10), 0, 0, sign * Math.PI / 2), sign * 0.08, 0, 0);
      return b.addNode({
        name,
        translation: [sign * 0.56, 1.40, 0],
        parts: [
          { geo: flange, materialIdx: mBrass },
          { geo: pin, materialIdx: mInk },
        ],
      });
    }
    const cablePlugL = makePlug('cable_plug_L', -1);
    const cablePlugR = makePlug('cable_plug_R', 1);

    const root = b.addNode({
      name: 'experience_vat_root',
      children: [basePlinth, glassCylinder, capDome, brainCore, cablePlugL, cablePlugR],
    });
    return { builder: b, root };
  },

  time_bomb_crate() {
    const b = new GlbBuilder('time_bomb_crate');
    const mInk = b.useMaterial('ink');
    const mSlate = b.useMaterial('slate');
    const mSteel = b.useMaterial('steel');
    const mRust = b.useMaterial('rust');
    const mOchre = b.useMaterial('ochre');
    const mSage = b.useMaterial('sage');
    const mGlow = b.useMaterial('lamp_glow');
    const mScreen = b.useMaterial('screen_dark');

    const crateBody = b.addNode({
      name: 'crate_body',
      parts: [
        { geo: makeChamferBox(0.86, 0.42, 0.58, 0.02, 0, 0.21, 0), materialIdx: mSlate },
        {
          geo: mergeGeos([
            makeGroundedBox(0.06, 0.42, 0.06, -0.40, -0.26),
            makeGroundedBox(0.06, 0.42, 0.06, 0.40, -0.26),
            makeGroundedBox(0.06, 0.42, 0.06, -0.40, 0.26),
            makeGroundedBox(0.06, 0.42, 0.06, 0.40, 0.26),
          ]),
          materialIdx: mInk,
        },
        {
          geo: mergeGeos([
            translateGeo(rotateGeoEuler(makeCylinder(0.08, 0.08, 0.52, 12), 0, 0, Math.PI / 2), 0, 0.40, -0.10),
            translateGeo(rotateGeoEuler(makeCylinder(0.08, 0.08, 0.52, 12), 0, 0, Math.PI / 2), 0, 0.40, 0.08),
          ]),
          materialIdx: mSteel,
        },
      ],
    });

    const lidOpen = b.addNode({
      name: 'lid_open',
      translation: [0, 0.42, -0.28],
      rotation: eulerToQuat(-1.75, 0, 0),
      parts: [{ geo: makeChamferBox(0.86, 0.06, 0.58, 0.015, 0, 0.03, 0.29), materialIdx: mInk }],
    });

    const wireBundle = b.addNode({
      name: 'wire_bundle',
      translation: [0, 0.42, -0.02],
      parts: [
        { geo: translateGeo(makeTorus(0.14, 0.016, 8, 14, 'z'), -0.12, 0.04, 0), materialIdx: mRust },
        { geo: translateGeo(makeTorus(0.14, 0.016, 8, 14, 'z'), 0, 0.04, 0.04), materialIdx: mOchre },
        { geo: translateGeo(makeTorus(0.14, 0.016, 8, 14, 'z'), 0.12, 0.04, 0), materialIdx: mSage },
      ],
    });

    const ledBeacon = b.addNode({
      name: 'led_beacon',
      translation: [0.28, 0.44, 0.14],
      parts: [
        { geo: makeGroundedCylinder(0.04, 0.045, 0.05, 10), materialIdx: mRust },
        { geo: makeSphere(0.038, 10, 8, 0, 0.05, 0), materialIdx: mGlow },
      ],
    });

    const timerScreen = b.addNode({
      name: 'timer_screen',
      translation: [0, 0.24, 0.295],
      parts: [{ geo: makeScreenQuad(0.46, 0.20), materialIdx: mScreen }],
    });

    const root = b.addNode({
      name: 'time_bomb_crate_root',
      children: [crateBody, lidOpen, wireBundle, ledBeacon, timerScreen],
    });
    return { builder: b, root };
  },

  gyges_ring_pedestal() {
    const b = new GlbBuilder('gyges_ring_pedestal');
    const mPlinth = b.useMaterial('plinth');
    const mVelvet = b.useMaterial('velvet');
    const mBrass = b.useMaterial('brass');
    const mGlow = b.useMaterial('lamp_glow');

    const pedestal = b.addNode({
      name: 'pedestal',
      parts: [{
        geo: mergeGeos([
          makeGroundedBox(0.78, 0.14, 0.78, 0, 0),
          makeGroundedCylinder(0.26, 0.28, 0.64, 12, 0, 0),
          makeBox(0.48, 0.64, 0.48, 0, 0.46, 0),
          makeChamferBox(0.68, 0.12, 0.68, 0.02, 0, 0.84, 0),
        ]),
        materialIdx: mPlinth,
      }],
    });

    const velvetCushion = b.addNode({
      name: 'velvet_cushion',
      translation: [0, 0.90, 0],
      parts: [{ geo: makeChamferBox(0.38, 0.07, 0.38, 0.02, 0, 0.035, 0), materialIdx: mVelvet }],
    });

    const goldRing = b.addNode({
      name: 'gold_ring',
      translation: [0, 1.30, 0],
      parts: [
        { geo: makeTorus(0.16, 0.036, 10, 22, 'z'), materialIdx: mBrass },
        { geo: makeChamferBox(0.10, 0.06, 0.09, 0.012, 0, 0.19, 0), materialIdx: mBrass },
        { geo: makeSphere(0.032, 10, 8, 0, 0.21, 0), materialIdx: mGlow },
      ],
    });

    const coinGeos = [];
    for (let i = 0; i < 8; i++) {
      coinGeos.push(translateGeo(makeGroundedCylinder(0.055, 0.055, 0.018, 12, -0.065, 0), 0, 0.03 + i * 0.018, 0));
    }
    for (let i = 0; i < 5; i++) {
      coinGeos.push(translateGeo(makeGroundedCylinder(0.055, 0.055, 0.018, 12, 0.065, 0.02), 0, 0.03 + i * 0.018, 0));
    }
    const coinStack = b.addNode({
      name: 'coin_stack',
      translation: [0.78, 0, 0.14],
      parts: [
        { geo: makeGroundedBox(0.32, 0.03, 0.26, 0, 0), materialIdx: mPlinth },
        { geo: mergeGeos(coinGeos), materialIdx: mBrass },
      ],
    });

    const root = b.addNode({
      name: 'gyges_ring_pedestal_root',
      children: [pedestal, velvetCushion, goldRing, coinStack],
    });
    return { builder: b, root };
  },

  utopia_tree_bench() {
    const b = new GlbBuilder('utopia_tree_bench');
    const mSage = b.useMaterial('sage');
    const mWalnut = b.useMaterial('walnut');
    const mOchre = b.useMaterial('ochre');
    const mInk = b.useMaterial('ink');
    const mPlinth = b.useMaterial('plinth');

    const grassMound = b.addNode({
      name: 'grass_mound',
      parts: [{ geo: makeGroundedCylinder(1.28, 1.35, 0.12, 16), materialIdx: mSage }],
    });

    const treeTrunk = b.addNode({
      name: 'tree_trunk',
      translation: [-0.55, 0.12, -0.42],
      parts: [{ geo: makeGroundedCylinder(0.07, 0.12, 1.22, 10), materialIdx: mWalnut }],
    });

    const treeCanopy = b.addNode({
      name: 'tree_canopy',
      translation: [-0.55, 1.52, -0.42],
      parts: [
        { geo: makeSphere(0.52, 14, 10, 0, 0, 0), materialIdx: mSage },
        { geo: makeSphere(0.38, 12, 8, 0.34, -0.10, 0.18), materialIdx: mSage },
        { geo: makeSphere(0.36, 12, 8, -0.28, 0.12, -0.14), materialIdx: mOchre },
      ],
    });

    const benchLegs = mergeGeos([
      makeGroundedBox(0.05, 0.38, 0.34, -0.34, 0),
      makeGroundedBox(0.05, 0.38, 0.34, 0.34, 0),
      makeBox(0.04, 0.42, 0.04, -0.34, 0.59, -0.15),
      makeBox(0.04, 0.42, 0.04, 0.34, 0.59, -0.15),
    ]);
    const benchWood = mergeGeos([
      makeBox(0.82, 0.05, 0.34, 0, 0.40, 0),
      makeBox(0.82, 0.07, 0.04, 0, 0.56, -0.15),
      makeBox(0.82, 0.07, 0.04, 0, 0.70, -0.15),
    ]);
    const parkBench = b.addNode({
      name: 'park_bench',
      translation: [0.36, 0.12, -0.18],
      parts: [
        { geo: benchLegs, materialIdx: mInk },
        { geo: benchWood, materialIdx: mWalnut },
      ],
    });

    const classicalColumn = b.addNode({
      name: 'classical_column',
      translation: [-0.92, 0.12, 0.34],
      parts: [{
        geo: mergeGeos([
          makeGroundedBox(0.30, 0.10, 0.30, 0, 0),
          translateGeo(makeGroundedCylinder(0.10, 0.11, 1.24, 8), 0, 0.10, 0),
          makeBox(0.32, 0.10, 0.32, 0, 1.39, 0),
        ]),
        materialIdx: mPlinth,
      }],
    });

    const root = b.addNode({
      name: 'utopia_tree_bench_root',
      children: [grassMound, treeTrunk, treeCanopy, parkBench, classicalColumn],
    });
    return { builder: b, root };
  },

  cubicle_desk() {
    const b = new GlbBuilder('cubicle_desk');
    const mSlate = b.useMaterial('slate');
    const mPlinth = b.useMaterial('plinth');
    const mInk = b.useMaterial('ink');
    const mPaper = b.useMaterial('paper');
    const mOchre = b.useMaterial('ochre');

    const partitionWalls = b.addNode({
      name: 'partition_walls',
      parts: [{
        geo: mergeGeos([
          makeGroundedBox(0.94, 0.88, 0.04, 0, -0.40),
          makeGroundedBox(0.04, 0.88, 0.82, -0.45, 0),
          makeGroundedBox(0.04, 0.88, 0.82, 0.45, 0),
        ]),
        materialIdx: mSlate,
      }],
    });

    const deskSurface = b.addNode({
      name: 'desk_surface',
      parts: [{ geo: makeBox(0.86, 0.04, 0.40, 0, 0.52, -0.18), materialIdx: mPlinth }],
    });

    const chairStool = b.addNode({
      name: 'chair_stool',
      translation: [0, 0, 0.18],
      parts: [{
        geo: mergeGeos([
          makeGroundedCylinder(0.12, 0.14, 0.03, 10),
          makeGroundedCylinder(0.03, 0.03, 0.33, 8),
          translateGeo(makeGroundedCylinder(0.14, 0.14, 0.04, 12), 0, 0.33, 0),
        ]),
        materialIdx: mInk,
      }],
    });

    const potatoPlate = b.addNode({
      name: 'potato_plate',
      translation: [0, 0.54, -0.16],
      parts: [
        { geo: makeGroundedCylinder(0.10, 0.08, 0.02, 12), materialIdx: mPaper },
        { geo: translateGeo(scaleGeo(makeSphere(0.048, 10, 8), 1.25, 0.72, 0.90), 0, 0.042, 0), materialIdx: mOchre },
      ],
    });

    const root = b.addNode({
      name: 'cubicle_desk_root',
      children: [partitionWalls, deskSurface, chairStool, potatoPlate],
    });
    return { builder: b, root };
  },

  elevator_cabin() {
    const b = new GlbBuilder('elevator_cabin');
    const mInk = b.useMaterial('ink');
    const mSlate = b.useMaterial('slate');
    const mPlinth = b.useMaterial('plinth');
    const mCream = b.useMaterial('cream');
    const mSteel = b.useMaterial('steel');
    const mBrass = b.useMaterial('brass');
    const mPaper = b.useMaterial('paper');
    const mScreen = b.useMaterial('screen_dark');

    const cabinShell = b.addNode({
      name: 'cabin_shell',
      parts: [
        { geo: makeGroundedBox(2.60, 0.06, 1.90, 0, 0), materialIdx: mInk },
        { geo: makeBox(2.60, 2.34, 0.06, 0, 1.23, -0.92), materialIdx: mPlinth },
        {
          geo: mergeGeos([
            makeBox(0.06, 2.34, 1.84, -1.27, 1.23, 0),
            makeBox(0.06, 2.34, 1.84, 1.27, 1.23, 0),
          ]),
          materialIdx: mCream,
        },
        {
          geo: mergeGeos([
            makeBox(2.60, 0.30, 0.14, 0, 2.31, 0.88),
            makeBox(0.56, 2.10, 0.10, -1.02, 1.11, 0.88),
            makeBox(0.56, 2.10, 0.10, 1.02, 1.11, 0.88),
          ]),
          materialIdx: mSlate,
        },
      ],
    });

    const handrail = b.addNode({
      name: 'handrail',
      translation: [0, 0.92, -0.82],
      parts: [{
        geo: mergeGeos([
          rotateGeoEuler(makeCylinder(0.025, 0.025, 2.20, 10), 0, 0, Math.PI / 2),
          makeBox(0.03, 0.03, 0.08, -0.90, 0, -0.04),
          makeBox(0.03, 0.03, 0.08, 0.90, 0, -0.04),
        ]),
        materialIdx: mBrass,
      }],
    });

    const safetyCert = b.addNode({
      name: 'safety_cert',
      translation: [-1.23, 1.46, -0.10],
      parts: [
        { geo: makeBox(0.02, 0.42, 0.34, 0, 0, 0), materialIdx: mInk },
        { geo: makeBox(0.015, 0.36, 0.28, 0.01, 0, 0), materialIdx: mPaper },
      ],
    });

    const doorL = b.addNode({
      name: 'door_L',
      translation: [-1.02, 0.06, 0.88],
      parts: [{ geo: makeGroundedBox(0.48, 2.08, 0.04, 0, 0), materialIdx: mSteel }],
    });

    const doorR = b.addNode({
      name: 'door_R',
      translation: [1.02, 0.06, 0.88],
      parts: [{ geo: makeGroundedBox(0.48, 2.08, 0.04, 0, 0), materialIdx: mSteel }],
    });

    const floorDisplay = b.addNode({
      name: 'floor_display',
      translation: [0, 2.30, 0.955],
      parts: [{ geo: makeScreenQuad(0.68, 0.17), materialIdx: mScreen }],
    });

    const root = b.addNode({
      name: 'elevator_cabin_root',
      children: [cabinShell, handrail, safetyCert, doorL, doorR, floorDisplay],
    });
    return { builder: b, root };
  },

  lounge_sofa_tv() {
    const b = new GlbBuilder('lounge_sofa_tv');
    const mWalnut = b.useMaterial('walnut');
    const mSage = b.useMaterial('sage');
    const mInk = b.useMaterial('ink');
    const mRust = b.useMaterial('rust');
    const mPaper = b.useMaterial('paper');
    const mOchre = b.useMaterial('ochre');
    const mScreen = b.useMaterial('screen_dark');

    const sofaLegs = mergeGeos([
      makeGroundedCylinder(0.025, 0.018, 0.12, 8, -0.86, -0.32),
      makeGroundedCylinder(0.025, 0.018, 0.12, 8, 0.86, -0.32),
      makeGroundedCylinder(0.025, 0.018, 0.12, 8, -0.86, 0.32),
      makeGroundedCylinder(0.025, 0.018, 0.12, 8, 0.86, 0.32),
    ]);
    const sofaBody = mergeGeos([
      makeChamferBox(1.92, 0.16, 0.80, 0.02, 0, 0.20, 0),
      makeChamferBox(0.58, 0.15, 0.68, 0.03, -0.60, 0.355, 0.04),
      makeChamferBox(0.58, 0.15, 0.68, 0.03, 0, 0.355, 0.04),
      makeChamferBox(0.58, 0.15, 0.68, 0.03, 0.60, 0.355, 0.04),
      makeChamferBox(1.88, 0.42, 0.18, 0.03, 0, 0.61, -0.31),
      makeChamferBox(0.16, 0.32, 0.78, 0.025, -0.88, 0.44, 0),
      makeChamferBox(0.16, 0.32, 0.78, 0.025, 0.88, 0.44, 0),
    ]);
    const sofa = b.addNode({
      name: 'sofa',
      parts: [
        { geo: sofaLegs, materialIdx: mWalnut },
        { geo: sofaBody, materialIdx: mSage },
      ],
    });

    const tableGeos = [
      makeGroundedCylinder(0.02, 0.014, 0.50, 8, -0.19, -0.19),
      makeGroundedCylinder(0.02, 0.014, 0.50, 8, 0.19, -0.19),
      makeGroundedCylinder(0.02, 0.014, 0.50, 8, -0.19, 0.19),
      makeGroundedCylinder(0.02, 0.014, 0.50, 8, 0.19, 0.19),
      makeChamferBox(0.50, 0.03, 0.50, 0.008, 0, 0.515, 0),
    ];
    const sideTable = b.addNode({
      name: 'side_table',
      translation: [1.34, 0, 0.06],
      parts: [{ geo: mergeGeos(tableGeos), materialIdx: mWalnut }],
    });

    // Extractable sub-props: local min.y = 0
    const remoteControl = b.addNode({
      name: 'remote_control',
      translation: [1.26, 0.53, 0.12],
      parts: [
        { geo: makeChamferBox(0.065, 0.024, 0.18, 0.005, 0, 0.012, 0), materialIdx: mInk },
        { geo: makeBox(0.016, 0.006, 0.016, 0, 0.025, -0.06), materialIdx: mRust },
      ],
    });

    const magazine = b.addNode({
      name: 'magazine',
      translation: [1.42, 0.53, -0.02],
      parts: [
        { geo: makeBox(0.22, 0.016, 0.28, 0, 0.008, 0), materialIdx: mPaper },
        { geo: makeBox(0.18, 0.004, 0.05, 0, 0.017, -0.09), materialIdx: mOchre },
      ],
    });

    const tvScreen = b.addNode({
      name: 'tv_screen',
      translation: [0, 1.14, 0.045],
      parts: [{ geo: makeScreenQuad(0.88, 0.50), materialIdx: mScreen }],
    });

    const tvFrame = b.addNode({
      name: 'tv_frame',
      translation: [-1.46, 0, -0.24],
      parts: [{
        geo: mergeGeos([
          makeGroundedBox(0.46, 0.04, 0.28, 0, 0),
          makeGroundedCylinder(0.035, 0.04, 0.84, 10, 0, 0),
          makeChamferBox(0.98, 0.60, 0.08, 0.018, 0, 1.14, 0),
        ]),
        materialIdx: mInk,
      }],
      children: [tvScreen],
    });

    const root = b.addNode({
      name: 'lounge_sofa_tv_root',
      children: [sofa, sideTable, remoteControl, magazine, tvFrame],
    });
    return { builder: b, root };
  },

  smartphone() {
    const b = new GlbBuilder('smartphone');
    const mInk = b.useMaterial('ink');
    const mSlate = b.useMaterial('slate');
    const mScreen = b.useMaterial('screen_dark');

    const phoneChassis = b.addNode({
      name: 'phone_chassis',
      parts: [
        { geo: makeChamferBox(0.26, 0.52, 0.030, 0.008, 0, 0.26, 0), materialIdx: mInk },
        { geo: makeChamferBox(0.08, 0.10, 0.010, 0.004, -0.06, 0.43, -0.018), materialIdx: mSlate },
        { geo: makeBox(0.010, 0.06, 0.010, 0.132, 0.34, 0), materialIdx: mSlate },
      ],
    });

    const screenMesh = b.addNode({
      name: 'screen_mesh',
      translation: [0, 0.26, 0.016],
      parts: [{ geo: makeScreenQuad(0.23, 0.46), materialIdx: mScreen }],
    });

    const root = b.addNode({
      name: 'smartphone_root',
      children: [phoneChassis, screenMesh],
    });
    return { builder: b, root };
  },

  laptop() {
    const b = new GlbBuilder('laptop');
    const mSteel = b.useMaterial('steel');
    const mInk = b.useMaterial('ink');
    const mScreen = b.useMaterial('screen_dark');

    const baseChassis = b.addNode({
      name: 'base_chassis',
      parts: [{ geo: makeChamferBox(0.48, 0.024, 0.34, 0.006, 0, 0.012, 0), materialIdx: mSteel }],
    });

    const keyboardDeck = b.addNode({
      name: 'keyboard_deck',
      parts: [{
        geo: mergeGeos([
          makeBox(0.40, 0.004, 0.14, 0, 0.024, -0.05),
          makeBox(0.14, 0.003, 0.09, 0, 0.024, 0.09),
        ]),
        materialIdx: mInk,
      }],
    });

    const screenMesh = b.addNode({
      name: 'screen_mesh',
      translation: [0, 0.16, 0.009],
      parts: [{ geo: makeScreenQuad(0.44, 0.27), materialIdx: mScreen }],
    });

    const lidPivot = b.addNode({
      name: 'lid_pivot',
      translation: [0, 0.024, -0.165],
      rotation: eulerToQuat(-0.20, 0, 0),
      parts: [{ geo: makeChamferBox(0.48, 0.31, 0.016, 0.005, 0, 0.155, 0), materialIdx: mSteel }],
      children: [screenMesh],
    });

    const root = b.addNode({
      name: 'laptop_root',
      children: [baseChassis, keyboardDeck, lidPivot],
    });
    return { builder: b, root };
  },

  checkout_kiosk() {
    const b = new GlbBuilder('checkout_kiosk');
    const mPlinth = b.useMaterial('plinth');
    const mSlate = b.useMaterial('slate');
    const mSteel = b.useMaterial('steel');
    const mInk = b.useMaterial('ink');
    const mScreen = b.useMaterial('screen_dark');

    const kioskBody = b.addNode({
      name: 'kiosk_body',
      parts: [
        { geo: makeChamferBox(0.78, 0.86, 0.56, 0.02, 0, 0.43, 0), materialIdx: mPlinth },
        { geo: makeBox(0.78, 0.08, 0.56, 0, 0.04, 0), materialIdx: mSlate },
        { geo: makeBox(0.08, 0.50, 0.08, 0.18, 1.11, -0.06), materialIdx: mSteel },
        {
          geo: translateGeo(rotateGeoEuler(makeChamferBox(0.50, 0.38, 0.08, 0.015), -0.18, 0, 0), 0.18, 1.32, 0.04),
          materialIdx: mInk,
        },
      ],
    });

    const baggingScale = b.addNode({
      name: 'bagging_scale',
      translation: [-0.36, 0.86, 0],
      parts: [{ geo: makeChamferBox(0.44, 0.03, 0.44, 0.008, 0, 0.015, 0), materialIdx: mSteel }],
    });

    const scannerGlass = b.addNode({
      name: 'scanner_glass',
      translation: [0.18, 0.865, 0.06],
      parts: [{ geo: makeBox(0.30, 0.01, 0.30, 0, 0, 0), materialIdx: mInk }],
    });

    const screenMesh = b.addNode({
      name: 'screen_mesh',
      translation: [0.18, 1.32, 0.082],
      rotation: eulerToQuat(-0.18, 0, 0),
      parts: [{ geo: makeScreenQuad(0.44, 0.32), materialIdx: mScreen }],
    });

    const receiptSlot = b.addNode({
      name: 'receipt_slot',
      translation: [0.36, 0.94, 0.295],
      parts: [{ geo: makeChamferBox(0.14, 0.05, 0.06, 0.008, 0, 0, 0), materialIdx: mInk }],
    });

    const root = b.addNode({
      name: 'checkout_kiosk_root',
      children: [kioskBody, baggingScale, scannerGlass, screenMesh, receiptSlot],
    });
    return { builder: b, root };
  },

  pastry_plate_props() {
    const b = new GlbBuilder('pastry_plate_props');
    const mPink = b.useMaterial('bakery_pink');
    const mPaper = b.useMaterial('paper');
    const mOchre = b.useMaterial('ochre');
    const mCream = b.useMaterial('cream');
    const mSage = b.useMaterial('sage');
    const mSteel = b.useMaterial('steel');
    const mWalnut = b.useMaterial('walnut');
    const mInk = b.useMaterial('ink');
    const mBrass = b.useMaterial('brass');
    const mRust = b.useMaterial('rust');
    const mScreen = b.useMaterial('screen_dark');

    // 1. bakery_box (local min.y = 0)
    const boxWalls = mergeGeos([
      makeGroundedBox(0.42, 0.015, 0.42, 0, 0),
      makeGroundedBox(0.42, 0.08, 0.015, 0, 0.2025),
      makeGroundedBox(0.42, 0.08, 0.015, 0, -0.2025),
      makeGroundedBox(0.015, 0.08, 0.42, -0.2025, 0),
      makeGroundedBox(0.015, 0.08, 0.42, 0.2025, 0),
    ]);
    const lidOpen = translateGeo(rotateGeoEuler(makeBox(0.42, 0.014, 0.42, 0, 0, 0.21), -1.95, 0, 0), 0, 0.08, -0.20);
    const bakeryBox = b.addNode({
      name: 'bakery_box',
      translation: [-1.35, 0, 0],
      parts: [{ geo: mergeGeos([boxWalls, lidOpen]), materialIdx: mPink }],
    });

    // 2. plate (local min.y = 0)
    const plateProfile = [
      [0, 0], [0.14, 0], [0.22, 0.030], [0.22, 0.030], [0.21, 0.032], [0.13, 0.018], [0, 0.018],
    ];
    const plate = b.addNode({
      name: 'plate',
      translation: [-0.55, 0, 0],
      parts: [{ geo: makeLathe(plateProfile, 18), materialIdx: mPaper }],
    });

    // 3 & 4. pastry_half_A & pastry_half_B (local min.y = 0, join flush at theta=0)
    const pastryHalfA = b.addNode({
      name: 'pastry_half_A',
      translation: [-0.55, 0.018, 0],
      parts: [
        { geo: makePieWedge(0.16, 0.055, 0, Math.PI / 8, 5), materialIdx: mOchre },
        { geo: translateGeo(makePieWedge(0.145, 0.012, 0.02, Math.PI / 8 - 0.02, 4), 0, 0.055, 0), materialIdx: mCream },
      ],
    });
    const pastryHalfB = b.addNode({
      name: 'pastry_half_B',
      translation: [-0.55, 0.018, 0],
      parts: [
        { geo: makePieWedge(0.16, 0.055, -Math.PI / 8, 0, 5), materialIdx: mOchre },
        { geo: translateGeo(makePieWedge(0.145, 0.012, -Math.PI / 8 + 0.02, -0.02, 4), 0, 0.055, 0), materialIdx: mCream },
      ],
    });

    // 5. plastic_knife (local min.y = 0)
    const plasticKnife = b.addNode({
      name: 'plastic_knife',
      translation: [-0.12, 0, 0],
      parts: [{
        geo: mergeGeos([
          makeGroundedBox(0.020, 0.012, 0.13, 0, -0.065),
          makeGroundedBox(0.028, 0.008, 0.13, 0, 0.065),
        ]),
        materialIdx: mPaper,
      }],
    });

    // 6. shopping_basket (local min.y = 0)
    const basketBase = mergeGeos([
      makeGroundedBox(0.36, 0.02, 0.24, 0, 0),
      makeGroundedBox(0.40, 0.22, 0.02, 0, -0.13),
      makeGroundedBox(0.40, 0.22, 0.02, 0, 0.13),
      makeGroundedBox(0.02, 0.22, 0.28, -0.19, 0),
      makeGroundedBox(0.02, 0.22, 0.28, 0.19, 0),
    ]);
    const handles = mergeGeos([
      makeBox(0.36, 0.018, 0.018, 0, 0.23, -0.11),
      makeBox(0.36, 0.018, 0.018, 0, 0.23, 0.11),
    ]);
    const shoppingBasket = b.addNode({
      name: 'shopping_basket',
      translation: [0.55, 0, 0],
      parts: [
        { geo: basketBase, materialIdx: mSage },
        { geo: handles, materialIdx: mSteel },
      ],
    });

    // 7. alarm_clock (local min.y = 0) with clock_screen and snooze_btn inside
    const clockScreen = b.addNode({
      name: 'clock_screen',
      translation: [0, 0.10, 0.072],
      parts: [{ geo: makeScreenQuad(0.21, 0.095), materialIdx: mScreen }],
    });
    const snoozeBtn = b.addNode({
      name: 'snooze_btn',
      translation: [0, 0.180, 0],
      parts: [{ geo: makeChamferBox(0.14, 0.032, 0.055, 0.008, 0, 0.016, 0), materialIdx: mRust }],
    });
    const alarmClock = b.addNode({
      name: 'alarm_clock',
      translation: [1.25, 0, 0],
      parts: [
        {
          geo: mergeGeos([
            makeGroundedCylinder(0.02, 0.02, 0.02, 8, -0.10, 0),
            makeGroundedCylinder(0.02, 0.02, 0.02, 8, 0.10, 0),
          ]),
          materialIdx: mBrass,
        },
        { geo: makeChamferBox(0.28, 0.16, 0.14, 0.025, 0, 0.10, 0), materialIdx: mInk },
      ],
      children: [clockScreen, snoozeBtn],
    });

    // 8. olive_oil_shelf (local min.y = 0)
    const shelfWood = mergeGeos([
      makeGroundedBox(1.10, 0.04, 0.40, 0, 0),
      makeBox(1.10, 0.04, 0.40, 0, 0.40, 0),
      makeBox(1.10, 0.04, 0.40, 0, 0.90, 0),
      makeBox(1.10, 0.04, 0.40, 0, 1.40, 0),
    ]);
    const shelfPosts = mergeGeos([
      makeGroundedBox(0.04, 1.54, 0.04, -0.53, -0.18),
      makeGroundedBox(0.04, 1.54, 0.04, 0.53, -0.18),
      makeGroundedBox(0.04, 1.54, 0.04, -0.53, 0.18),
      makeGroundedBox(0.04, 1.54, 0.04, 0.53, 0.18),
    ]);
    const bottleProfile = [
      [0, 0], [0.045, 0], [0.048, 0.17], [0.022, 0.22], [0.020, 0.28], [0, 0.28],
    ];
    const bottleBase = makeLathe(bottleProfile, 10);
    const greenBottles = [];
    const goldBottles = [];
    const neckCaps = [];
    for (const sy of [0.42, 0.92, 1.42]) {
      for (let i = 0; i < 4; i++) {
        const bx = -0.36 + i * 0.24;
        const bz = (i % 2 === 0 ? -0.05 : 0.06);
        const placed = translateGeo(bottleBase, bx, sy, bz);
        if ((i + Math.round(sy)) % 2 === 0) greenBottles.push(placed);
        else goldBottles.push(placed);
        neckCaps.push(translateGeo(makeGroundedCylinder(0.022, 0.022, 0.04, 8, bx, bz), 0, sy + 0.26, 0));
      }
    }
    const oliveOilShelf = b.addNode({
      name: 'olive_oil_shelf',
      translation: [2.35, 0, 0],
      parts: [
        { geo: shelfWood, materialIdx: mWalnut },
        { geo: shelfPosts, materialIdx: mSteel },
        { geo: mergeGeos(greenBottles), materialIdx: mSage },
        { geo: mergeGeos(goldBottles), materialIdx: mOchre },
        { geo: mergeGeos(neckCaps), materialIdx: mBrass },
      ],
    });

    const root = b.addNode({
      name: 'pastry_plate_props_root',
      children: [
        bakeryBox,
        plate,
        pastryHalfA,
        pastryHalfB,
        plasticKnife,
        shoppingBasket,
        alarmClock,
        oliveOilShelf,
      ],
    });
    return { builder: b, root };
  },
};

// ---------------------------------------------------------------------------
// Required Nodes & Extractable Sub-Prop Contracts for Built-in Self-Validation
// ---------------------------------------------------------------------------
const REQUIRED_NODES = {
  human_standard: ['torso', 'head', 'armL', 'armR', 'legL', 'legR'],
  human_heavy: ['torso', 'head', 'armL', 'armR', 'legL', 'legR'],
  human_child: ['torso', 'head', 'armL', 'armR', 'legL', 'legR'],
  vintage_tram: ['wheels_front', 'wheels_rear', 'pantograph', 'roof_sign_socket'],
  switch_lever: ['lever_arm', 'signal_lamp'],
  footbridge: ['deck', 'railing_front'],
  medical_bed_monitor: ['screen_mesh'],
  interrogation_desk_chair: ['lamp_cone'],
  pharmacy_cabinet: ['glass_pane'],
  radium_vial: ['vial_glass', 'radium_core', 'cap_cork'],
  crowbar: ['shaft', 'claw_hook'],
  experience_vat: ['brain_core', 'cable_plug_L', 'cable_plug_R'],
  time_bomb_crate: ['lid_open', 'timer_screen'],
  gyges_ring_pedestal: ['gold_ring', 'coin_stack'],
  utopia_tree_bench: ['grass_mound', 'tree_trunk', 'tree_canopy', 'park_bench', 'classical_column'],
  cubicle_desk: ['partition_walls', 'desk_surface', 'chair_stool', 'potato_plate'],
  elevator_cabin: ['door_L', 'door_R', 'floor_display'],
  lounge_sofa_tv: ['tv_screen', 'remote_control', 'magazine'],
  smartphone: ['screen_mesh'],
  laptop: ['lid_pivot', 'screen_mesh'],
  checkout_kiosk: ['screen_mesh', 'receipt_slot'],
  pastry_plate_props: [
    'bakery_box', 'plate', 'pastry_half_A', 'pastry_half_B',
    'plastic_knife', 'shopping_basket', 'olive_oil_shelf', 'alarm_clock', 'snooze_btn', 'clock_screen',
  ],
};

const EXTRACTABLE_LOCAL_GROUNDED = {
  interrogation_desk_chair: ['desk', 'chair', 'lamp_stand'],
  gyges_ring_pedestal: ['coin_stack'],
  lounge_sofa_tv: ['sofa', 'side_table', 'remote_control', 'magazine', 'tv_frame'],
  pastry_plate_props: [
    'bakery_box', 'plate', 'pastry_half_A', 'pastry_half_B',
    'plastic_knife', 'shopping_basket', 'alarm_clock', 'olive_oil_shelf',
  ],
};

function countTriangles(gltf) {
  let tris = 0;
  for (const m of gltf.meshes || []) {
    for (const p of m.primitives || []) {
      const acc = gltf.accessors[p.indices];
      tris += acc.count / 3;
    }
  }
  return tris;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const modelNames = Object.keys(MODEL_BUILDERS);
  if (modelNames.length !== 22) {
    throw new Error(`Expected 22 model builders, got ${modelNames.length}`);
  }

  let totalBytes = 0;
  const allFoundRequired = new Set();

  for (const name of modelNames) {
    const { builder, root } = MODEL_BUILDERS[name]();

    // 1. Validate world AABB min.y === 0
    const [rootMin, rootMax] = builder.computeSubtreeAABB(root);
    if (!Number.isFinite(rootMin[1]) || !Number.isFinite(rootMax[1]) || Math.abs(rootMin[1]) > 0.001) {
      throw new Error(`${name}: root min.y=${rootMin[1]} violates |min.y| <= 0.001`);
    }

    // 2. Validate extractable sub-props local min.y === 0
    for (const propName of EXTRACTABLE_LOCAL_GROUNDED[name] || []) {
      const idx = builder.nodes.findIndex((n) => n.name === propName);
      if (idx === -1) throw new Error(`${name}: missing extractable prop '${propName}'`);
      const [localMin] = builder.computeSubtreeAABB(idx, mat4Identity(), true);
      if (Math.abs(localMin[1]) > 0.001) {
        throw new Error(`${name}.${propName}: local min.y=${localMin[1]} violates |min.y| <= 0.001`);
      }
    }

    // 3. Validate footbridge deck top ~ 2.200
    if (name === 'footbridge') {
      const deckIdx = builder.nodes.findIndex((n) => n.name === 'deck');
      const [, deckMax] = builder.computeSubtreeAABB(deckIdx, mat4Identity());
      if (Math.abs(deckMax[1] - 2.20) > 0.002) {
        throw new Error(`footbridge.deck max.y=${deckMax[1]} != 2.200`);
      }
    }

    // 4. Validate required nodes
    const nodeNames = new Set(builder.nodes.map((n) => n.name).filter(Boolean));
    for (const req of REQUIRED_NODES[name] || []) {
      if (!nodeNames.has(req)) {
        throw new Error(`${name}: missing required node '${req}'`);
      }
      allFoundRequired.add(req);
    }

    // 5. Build binary GLB & write to disk
    const { buffer } = builder.buildBuffer(root);
    if (buffer.byteLength % 4 !== 0) {
      throw new Error(`${name}: GLB byteLength ${buffer.byteLength} not 4-byte aligned`);
    }
    const outPath = path.join(OUT_DIR, `${name}.glb`);
    await writeFile(outPath, buffer);

    // 6. Re-read & verify binary header + JSON chunk + POSITION min/max
    const diskBuf = await readFile(outPath);
    if (diskBuf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${name}: bad magic`);
    if (diskBuf.readUInt32LE(4) !== 2) throw new Error(`${name}: bad version`);
    if (diskBuf.readUInt32LE(8) !== diskBuf.byteLength) throw new Error(`${name}: bad totalLength`);
    const jsonLen = diskBuf.readUInt32LE(12);
    if (diskBuf.readUInt32LE(16) !== 0x4E4F534A) throw new Error(`${name}: bad JSON chunk type`);
    const parsed = JSON.parse(diskBuf.subarray(20, 20 + jsonLen).toString('utf8'));
    const binHeaderOff = 20 + jsonLen;
    if (diskBuf.readUInt32LE(binHeaderOff + 4) !== 0x004E4942) throw new Error(`${name}: bad BIN chunk type`);
    for (const acc of parsed.accessors) {
      if (acc.min && acc.min.some((v) => !Number.isFinite(v))) throw new Error(`${name}: non-finite accessor min`);
      if (acc.max && acc.max.some((v) => !Number.isFinite(v))) throw new Error(`${name}: non-finite accessor max`);
    }

    const tris = countTriangles(parsed);
    totalBytes += diskBuf.byteLength;
    console.log(
      `[OK] ${name.padEnd(26)} ${String(diskBuf.byteLength).padStart(6)} B | ${String(tris).padStart(4)} tris | minY=${rootMin[1].toFixed(4)} maxY=${rootMax[1].toFixed(3)}`,
    );
  }

  console.log(`\nGenerated ${modelNames.length} GLBs (${(totalBytes / 1024).toFixed(1)} KB total), verified ${allFoundRequired.size} required node types.`);
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
