/**
 * Zero-dependency glTF 2.0 binary (.glb) loader for Three.js r160.
 * Used by the Existential Philosophical Game Compendium 3D stage engine.
 */

import * as THREE from '../zen/cloud-hop/vendor/three.module.js';

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4E4F534A; // 'JSON'
const CHUNK_BIN = 0x004E4942; // 'BIN\0'

const COMPONENT_TYPES = {
  5120: { ArrayCtor: Int8Array, bytes: 1, getter: 'getInt8' },
  5121: { ArrayCtor: Uint8Array, bytes: 1, getter: 'getUint8' },
  5122: { ArrayCtor: Int16Array, bytes: 2, getter: 'getInt16' },
  5123: { ArrayCtor: Uint16Array, bytes: 2, getter: 'getUint16' },
  5125: { ArrayCtor: Uint32Array, bytes: 4, getter: 'getUint32' },
  5126: { ArrayCtor: Float32Array, bytes: 4, getter: 'getFloat32' },
};

const TYPE_SIZES = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

/**
 * Fetches and parses a binary .glb asset into a Three.js Group.
 * @param {string} url
 * @param {object} [options]
 * @returns {Promise<THREE.Group>}
 */
export async function loadGLB(url, options = {}) {
  const response = await fetch(url, options.fetchOptions);
  if (!response.ok) {
    throw new Error(`Failed to fetch GLB '${url}': HTTP ${response.status} ${response.statusText}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return parseGLB(arrayBuffer, { name: url, ...options });
}

/**
 * Parses an in-memory glTF 2.0 binary (.glb) ArrayBuffer/ArrayBufferView into a Three.js Group.
 * @param {ArrayBuffer|ArrayBufferView} arrayBuffer
 * @param {object} [options]
 * @returns {THREE.Group}
 */
export function parseGLB(arrayBuffer, options = {}) {
  let buffer;
  if (ArrayBuffer.isView(arrayBuffer)) {
    buffer = arrayBuffer.buffer.slice(
      arrayBuffer.byteOffset,
      arrayBuffer.byteOffset + arrayBuffer.byteLength,
    );
  } else if (arrayBuffer instanceof ArrayBuffer) {
    buffer = arrayBuffer;
  } else {
    throw new Error('Invalid GLB input: expected ArrayBuffer or TypedArray');
  }

  if (buffer.byteLength < 12) {
    throw new Error(`Invalid GLB: file shorter than 12-byte header (${buffer.byteLength} bytes)`);
  }

  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) {
    throw new Error(`Invalid GLB magic: 0x${magic.toString(16).padStart(8, '0')}`);
  }

  const version = view.getUint32(4, true);
  if (version !== 2) {
    throw new Error(`Unsupported glTF version: ${version}`);
  }

  const totalLength = view.getUint32(8, true);
  if (totalLength < 12 || totalLength > buffer.byteLength) {
    throw new Error(`Invalid GLB length: ${totalLength} (buffer ${buffer.byteLength} bytes)`);
  }

  let json = null;
  let binStart = null;
  let binLength = 0;

  let offset = 12;
  while (offset < totalLength) {
    if (offset + 8 > totalLength) {
      throw new Error(`Invalid GLB: truncated chunk header at offset ${offset}`);
    }
    const chunkLength = view.getUint32(offset, true);
    const chunkType = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkLength;

    if (chunkLength % 4 !== 0) {
      throw new Error(`Invalid GLB: chunk length ${chunkLength} at offset ${offset} is not 4-byte aligned`);
    }
    if (dataEnd > totalLength) {
      throw new Error(`Invalid GLB: truncated chunk payload (${dataEnd} > ${totalLength})`);
    }

    if (chunkType === CHUNK_JSON) {
      if (json !== null) {
        throw new Error('Invalid GLB: duplicate JSON chunk');
      }
      const jsonText = new TextDecoder('utf-8').decode(new Uint8Array(buffer, dataStart, chunkLength));
      try {
        json = JSON.parse(jsonText);
      } catch (err) {
        throw new Error(`Invalid GLB JSON chunk: ${err.message}`);
      }
    } else if (chunkType === CHUNK_BIN) {
      if (binStart !== null) {
        throw new Error('Invalid GLB: duplicate BIN chunk');
      }
      binStart = dataStart;
      binLength = chunkLength;
    }
    // Unknown chunk types are ignored per glTF 2.0 forward-compatibility rules.
    offset = dataEnd;
  }

  if (!json || typeof json !== 'object') {
    throw new Error('Invalid GLB: missing JSON chunk');
  }
  const assetVersion = String(json.asset?.version || '');
  if (!assetVersion.startsWith('2.')) {
    throw new Error(`Unsupported glTF asset.version: '${assetVersion}'`);
  }

  const interleavedCache = new Map();
  const materialCache = new Map();

  function readAccessor(accessorIndex, asIndex = false) {
    const acc = json.accessors?.[accessorIndex];
    if (!acc) {
      throw new Error(`Invalid glTF: missing accessor[${accessorIndex}]`);
    }
    const comp = COMPONENT_TYPES[acc.componentType];
    if (!comp) {
      throw new Error(`Unsupported glTF accessor componentType: ${acc.componentType}`);
    }
    const itemSize = TYPE_SIZES[acc.type];
    if (!itemSize) {
      throw new Error(`Unsupported glTF accessor type: ${acc.type}`);
    }
    if (asIndex) {
      if (acc.type !== 'SCALAR') {
        throw new Error(`Invalid index accessor type: ${acc.type}`);
      }
      if (acc.componentType !== 5121 && acc.componentType !== 5123 && acc.componentType !== 5125) {
        throw new Error(`Unsupported index componentType: ${acc.componentType}`);
      }
    }

    if (!Number.isInteger(acc.count) || acc.count < 0) {
      throw new Error(`Invalid glTF accessor[${accessorIndex}] count: ${acc.count}`);
    }
    const count = acc.count;
    const normalized = Boolean(acc.normalized);

    if (acc.bufferView === undefined) {
      const zeroArr = new comp.ArrayCtor(count * itemSize);
      return new THREE.BufferAttribute(zeroArr, itemSize, normalized);
    }

    const bv = json.bufferViews?.[acc.bufferView];
    if (!bv) {
      throw new Error(`Invalid glTF: missing bufferView[${acc.bufferView}]`);
    }
    if (binStart === null) {
      throw new Error('Invalid GLB: accessor references bufferView without BIN chunk');
    }
    if ((bv.buffer ?? 0) !== 0) {
      throw new Error(`Unsupported external glTF buffer index: ${bv.buffer}`);
    }

    const bvOffset = bv.byteOffset ?? 0;
    const bvLength = bv.byteLength ?? 0;
    const accOffset = acc.byteOffset ?? 0;
    const elemBytes = itemSize * comp.bytes;
    const byteStride = bv.byteStride ?? 0;

    if (bvOffset < 0 || bvLength < 0 || bvOffset + bvLength > binLength) {
      throw new Error(`Invalid glTF bufferView[${acc.bufferView}] out of BIN bounds`);
    }
    if (byteStride !== 0 && byteStride < elemBytes) {
      throw new Error(`Invalid glTF byteStride ${byteStride} < element size ${elemBytes}`);
    }

    // Case A: Packed (or single-element stride)
    if (byteStride === 0 || byteStride === elemBytes) {
      const byteCount = count * elemBytes;
      if (accOffset < 0 || accOffset + byteCount > bvLength) {
        throw new Error(`Invalid glTF accessor[${accessorIndex}] exceeds bufferView bounds`);
      }
      const totalOffset = binStart + bvOffset + accOffset;
      let typedArray;
      if (totalOffset % comp.bytes === 0) {
        typedArray = new comp.ArrayCtor(buffer, totalOffset, count * itemSize);
      } else {
        const sliced = buffer.slice(totalOffset, totalOffset + byteCount);
        typedArray = new comp.ArrayCtor(sliced);
      }
      return new THREE.BufferAttribute(typedArray, itemSize, normalized);
    }

    // Case B: Interleaved (byteStride > elemBytes)
    if (accOffset < 0 || (count > 0 && accOffset + (count - 1) * byteStride + elemBytes > bvLength)) {
      throw new Error(`Invalid interleaved glTF accessor[${accessorIndex}] exceeds bufferView bounds`);
    }

    const blockOffset = Math.floor(accOffset / byteStride) * byteStride;
    const fieldOffset = accOffset % byteStride;

    // Interleaved indices must be packed for BufferGeometry.setIndex;
    // tight tails (bvLength < blockOffset + count * byteStride) fall back to DataView de-interleaving.
    const canUseInterleavedFastPath =
      !asIndex &&
      count > 0 &&
      byteStride % comp.bytes === 0 &&
      (binStart + bvOffset) % comp.bytes === 0 &&
      accOffset % comp.bytes === 0 &&
      fieldOffset + elemBytes <= byteStride &&
      blockOffset + count * byteStride <= bvLength;

    if (canUseInterleavedFastPath) {
      const ibKey = `${acc.bufferView}:${acc.componentType}:${blockOffset}:${count}`;
      let ib = interleavedCache.get(ibKey);
      if (!ib) {
        const strideElems = byteStride / comp.bytes;
        const elemCount = count * strideElems;
        const backing = new comp.ArrayCtor(buffer, binStart + bvOffset + blockOffset, elemCount);
        ib = new THREE.InterleavedBuffer(backing, strideElems);
        interleavedCache.set(ibKey, ib);
      }
      return new THREE.InterleavedBufferAttribute(ib, itemSize, fieldOffset / comp.bytes, normalized);
    }

    // Alignment-safe / mixed-type DataView de-interleave fallback
    const out = new comp.ArrayCtor(count * itemSize);
    const baseByte = binStart + bvOffset + accOffset;
    const isMultiByte = comp.bytes > 1;
    for (let i = 0; i < count; i++) {
      const rowBase = baseByte + i * byteStride;
      for (let j = 0; j < itemSize; j++) {
        const elemByte = rowBase + j * comp.bytes;
        out[i * itemSize + j] = isMultiByte
          ? view[comp.getter](elemByte, true)
          : view[comp.getter](elemByte);
      }
    }
    return new THREE.BufferAttribute(out, itemSize, normalized);
  }

  function getMaterial(materialIndex, hasVertexColors) {
    const cacheKey = `${materialIndex ?? 'default'}:${hasVertexColors ? 1 : 0}`;
    if (materialCache.has(cacheKey)) {
      return materialCache.get(cacheKey);
    }

    let mat;
    if (materialIndex === undefined) {
      mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 1.0,
        metalness: 0.0,
        vertexColors: hasVertexColors,
      });
      mat.userData.materialName = '';
    } else {
      const matDef = json.materials?.[materialIndex];
      if (!matDef) {
        throw new Error(`Invalid glTF: missing material[${materialIndex}]`);
      }
      const pbr = matDef.pbrMetallicRoughness || {};
      const base = pbr.baseColorFactor || [1, 1, 1, 1];
      const emissive = matDef.emissiveFactor || [0, 0, 0];
      const alphaMode = matDef.alphaMode || 'OPAQUE';

      const color = new THREE.Color().setRGB(base[0], base[1], base[2], THREE.LinearSRGBColorSpace);
      const emissiveColor = new THREE.Color().setRGB(
        emissive[0],
        emissive[1],
        emissive[2],
        THREE.LinearSRGBColorSpace,
      );

      mat = new THREE.MeshStandardMaterial({
        name: matDef.name || '',
        color,
        roughness: pbr.roughnessFactor ?? 1.0,
        metalness: pbr.metallicFactor ?? 1.0,
        emissive: emissiveColor,
        emissiveIntensity: 1.0,
        side: matDef.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
        vertexColors: hasVertexColors,
        opacity: base[3] ?? 1.0,
      });

      if (alphaMode === 'BLEND') {
        mat.transparent = true;
        mat.depthWrite = false;
      } else if (alphaMode === 'MASK') {
        mat.transparent = false;
        mat.alphaTest = matDef.alphaCutoff ?? 0.5;
        mat.depthWrite = true;
      } else {
        mat.transparent = false;
        mat.alphaTest = 0;
        mat.depthWrite = true;
        mat.opacity = 1.0;
      }
      mat.userData.materialName = matDef.name || '';
    }

    materialCache.set(cacheKey, mat);
    return mat;
  }

  function buildPrimitiveMesh(prim, nodeName) {
    const mode = prim.mode ?? 4;
    if (mode !== 4) {
      throw new Error(`Unsupported glTF primitive mode: ${mode} (expected 4 TRIANGLES)`);
    }
    if (!prim.attributes || prim.attributes.POSITION === undefined) {
      throw new Error(`Invalid glTF primitive on node '${nodeName || ''}': missing POSITION attribute`);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', readAccessor(prim.attributes.POSITION));

    if (prim.attributes.NORMAL !== undefined) {
      geometry.setAttribute('normal', readAccessor(prim.attributes.NORMAL));
    }
    if (prim.attributes.TEXCOORD_0 !== undefined) {
      geometry.setAttribute('uv', readAccessor(prim.attributes.TEXCOORD_0));
    }
    const hasColor = prim.attributes.COLOR_0 !== undefined;
    if (hasColor) {
      geometry.setAttribute('color', readAccessor(prim.attributes.COLOR_0));
    }
    if (prim.indices !== undefined) {
      geometry.setIndex(readAccessor(prim.indices, true));
    }
    if (prim.attributes.NORMAL === undefined) {
      geometry.computeVertexNormals();
    }

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const material = getMaterial(prim.material, hasColor);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.gltfName = nodeName || '';
    mesh.userData.materialName = material.userData.materialName || '';
    return mesh;
  }

  const nodeDefs = json.nodes || [];
  const nodeObjects = new Array(nodeDefs.length);

  for (let i = 0; i < nodeDefs.length; i++) {
    const nodeDef = nodeDefs[i];
    const nodeName = nodeDef.name || '';
    let obj;

    if (nodeDef.mesh !== undefined) {
      const meshDef = json.meshes?.[nodeDef.mesh];
      if (!meshDef || !Array.isArray(meshDef.primitives) || meshDef.primitives.length === 0) {
        throw new Error(`Invalid glTF: missing or empty mesh[${nodeDef.mesh}]`);
      }
      if (meshDef.primitives.length === 1) {
        obj = buildPrimitiveMesh(meshDef.primitives[0], nodeName);
      } else {
        obj = new THREE.Group();
        for (let p = 0; p < meshDef.primitives.length; p++) {
          const primMesh = buildPrimitiveMesh(meshDef.primitives[p], nodeName);
          primMesh.name = nodeName ? `${nodeName}_prim_${p}` : `prim_${p}`;
          obj.add(primMesh);
        }
      }
    } else {
      obj = new THREE.Group();
    }

    obj.name = nodeName;
    obj.userData.gltfName = nodeName;

    if (Array.isArray(nodeDef.matrix) && nodeDef.matrix.length === 16) {
      const mat4 = new THREE.Matrix4().fromArray(nodeDef.matrix);
      mat4.decompose(obj.position, obj.quaternion, obj.scale);
    } else {
      if (Array.isArray(nodeDef.translation)) obj.position.fromArray(nodeDef.translation);
      if (Array.isArray(nodeDef.rotation)) obj.quaternion.fromArray(nodeDef.rotation);
      if (Array.isArray(nodeDef.scale)) obj.scale.fromArray(nodeDef.scale);
    }

    nodeObjects[i] = obj;
  }

  const hasParent = new Array(nodeDefs.length).fill(false);
  for (let i = 0; i < nodeDefs.length; i++) {
    const children = nodeDefs[i].children;
    if (!children) continue;
    for (const childIdx of children) {
      if (!Number.isInteger(childIdx) || childIdx < 0 || childIdx >= nodeDefs.length || childIdx === i) {
        throw new Error(`Invalid glTF node hierarchy: bad child index ${childIdx} on node ${i}`);
      }
      if (hasParent[childIdx]) {
        throw new Error(`Invalid glTF node hierarchy: node ${childIdx} has multiple parents`);
      }
      hasParent[childIdx] = true;
    }
  }

  // Iterative 3-color DFS cycle check (0 = unvisited, 1 = visiting, 2 = visited)
  const visitState = new Uint8Array(nodeDefs.length);
  for (let start = 0; start < nodeDefs.length; start++) {
    if (visitState[start] !== 0) continue;
    const stack = [[start, 0]];
    visitState[start] = 1;
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const nodeIdx = top[0];
      const children = nodeDefs[nodeIdx].children;
      if (!children || top[1] >= children.length) {
        visitState[nodeIdx] = 2;
        stack.pop();
        continue;
      }
      const childIdx = children[top[1]++];
      if (visitState[childIdx] === 1) {
        throw new Error(`Invalid glTF node hierarchy: cycle detected at node ${childIdx}`);
      }
      if (visitState[childIdx] === 0) {
        visitState[childIdx] = 1;
        stack.push([childIdx, 0]);
      }
    }
  }

  for (let i = 0; i < nodeDefs.length; i++) {
    const children = nodeDefs[i].children;
    if (!children) continue;
    for (const childIdx of children) {
      nodeObjects[i].add(nodeObjects[childIdx]);
    }
  }

  const sceneIdx = json.scene ?? 0;
  const sceneDef = json.scenes?.[sceneIdx];
  const root = new THREE.Group();
  root.name = sceneDef?.name || options.name || '';

  if (sceneDef && Array.isArray(sceneDef.nodes)) {
    for (const nIdx of sceneDef.nodes) {
      if (!Number.isInteger(nIdx) || nIdx < 0 || nIdx >= nodeObjects.length) {
        throw new Error(`Invalid glTF scene node index: ${nIdx}`);
      }
      root.add(nodeObjects[nIdx]);
    }
  } else {
    for (let i = 0; i < nodeObjects.length; i++) {
      if (!hasParent[i]) root.add(nodeObjects[i]);
    }
  }

  return root;
}

/**
 * Clones a loaded GLB template Group while sharing immutable BufferGeometries and
 * cloning materials per instance so color/opacity animations remain isolated.
 * @param {THREE.Object3D} template
 * @param {{ cloneMaterials?: boolean }} [opts]
 * @returns {THREE.Object3D}
 */
export function cloneModel(template, { cloneMaterials = true } = {}) {
  const clone = template.clone(true);
  if (!cloneMaterials) return clone;

  const matMap = new Map();
  const cloneMat = (src) => {
    if (!src) return src;
    if (matMap.has(src)) return matMap.get(src);
    const copy = src.clone();
    copy.userData = { ...src.userData };
    matMap.set(src, copy);
    return copy;
  };

  clone.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    if (Array.isArray(node.material)) {
      node.material = node.material.map(cloneMat);
    } else {
      node.material = cloneMat(node.material);
    }
  });

  return clone;
}
