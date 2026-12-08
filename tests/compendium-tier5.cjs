#!/usr/bin/env node
/**
 * Tier 5 Adversarial White-Box Test Suite for The Existential Compendium (3D & GLB Upgrade)
 *
 * Covers:
 *  - Suite 1 (Node ESM): compendium-glb-loader.js white-box branches (T5-1.1 .. T5-1.12),
 *    including BUG-4 (scene.nodes validation) and BUG-5 (acc.count validation).
 *  - Suite 2A (Chrome SwiftShader WebGL Harness): compendium-3d.js & 20-scene white-box
 *    determinism, NaN/0-scale, GPU memory invariance, p2_5 material isolation,
 *    setObjectOpacity baseline preservation, BUG-1/BUG-2/BUG-3, resize, reduced-motion,
 *    dispose idempotency, and helper boundaries (T5-2.1 .. T5-2.12, T5.1, T5.2).
 *  - Suite 2B (Chrome SwiftShader Live App): 6 missing pngSetup!=pngB, cleanUrl & mirror
 *    22/22 GLB deck launches, all 4 non-tied computeArchetype branches, soundEngine resilience,
 *    BUG-1 mid-play context-loss recovery, sync/async selectChoice error paths & rapid
 *    switches, #btn-prev-case boundaries, and copyDossierReport double-click/fallback
 *    (T5-2.8b, T5.3 .. T5.9).
 *
 * Usage:
 *   node tests/compendium-tier5.cjs [--suite=node|browser|all] [--url=<baseUrl>] [--cdp-port=<port>] [--timeout-ms=<ms>]
 *
 * Exit codes:
 *   0: All selected checks passed
 *   1: One or more assertions or runtime gates failed
 *   2: Invalid CLI flag or missing prerequisite
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { spawn, execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const WS_PATH = path.join(REPO_ROOT, 'chess2', 'node_modules', 'ws');

let WebSocket;
try {
    WebSocket = require(WS_PATH);
} catch (err) {
    console.error(`ERROR: Missing WebSocket dependency at ${WS_PATH}: ${err.message}`);
    process.exit(2);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const COMPENDIUM_PATH = '/games/puzzles/existential_philosophical_game_compendium.html';
const COMPENDIUM_CLEAN_PATH = '/games/puzzles/existential_philosophical_game_compendium';
const COMPENDIUM_MIRROR_PATH = '/existential_philosophical_game_compendium.html';
const HARNESS_PATH = '/__tier5_harness__.html';

const ALL_SCENARIO_IDS = [
    'p1_1', 'p1_2', 'p1_3', 'p1_4', 'p1_5', 'p1_6', 'p1_7', 'p1_8', 'p1_9', 'p1_10',
    'p2_1', 'p2_2', 'p2_3', 'p2_4', 'p2_5', 'p2_6', 'p2_7', 'p2_8', 'p2_9', 'p2_10'
];

const MODEL_MANIFEST = [
    'human_standard', 'human_heavy', 'human_child', 'vintage_tram', 'switch_lever',
    'footbridge', 'medical_bed_monitor', 'interrogation_desk_chair', 'pharmacy_cabinet',
    'radium_vial', 'crowbar', 'experience_vat', 'time_bomb_crate', 'gyges_ring_pedestal',
    'utopia_tree_bench', 'cubicle_desk', 'elevator_cabin', 'lounge_sofa_tv', 'smartphone',
    'laptop', 'checkout_kiosk', 'pastry_plate_props'
];

// ============================================================================
// CLI PARSING
// ============================================================================

function parseCliArgs(argv) {
    const opts = {
        suite: 'all',
        url: null,
        cdpPort: null,
        timeoutMs: 20000
    };

    for (const arg of argv) {
        if (arg === '--help' || arg === '-h') {
            console.log('Usage: node tests/compendium-tier5.cjs [--suite=node|browser|all] [--url=<baseUrl>] [--cdp-port=<port>] [--timeout-ms=<ms>]');
            process.exit(0);
        } else if (arg.startsWith('--suite=')) {
            const val = arg.slice('--suite='.length).trim();
            if (!['node', 'browser', 'all'].includes(val)) {
                console.error(`ERROR: Invalid --suite value "${val}". Expected node, browser, or all.`);
                process.exit(2);
            }
            opts.suite = val;
        } else if (arg.startsWith('--url=')) {
            const rawUrl = arg.slice('--url='.length).trim().replace(/\/+$/, '');
            if (!/^https?:\/\/.+/.test(rawUrl)) {
                console.error(`ERROR: Invalid --url value "${rawUrl}".`);
                process.exit(2);
            }
            opts.url = rawUrl;
        } else if (arg.startsWith('--cdp-port=')) {
            const port = Number(arg.slice('--cdp-port='.length).trim());
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
                console.error('ERROR: Invalid --cdp-port value.');
                process.exit(2);
            }
            opts.cdpPort = port;
        } else if (arg.startsWith('--timeout-ms=')) {
            const ms = Number(arg.slice('--timeout-ms='.length).trim());
            if (!Number.isInteger(ms) || ms < 500) {
                console.error('ERROR: Invalid --timeout-ms value (must be integer >= 500).');
                process.exit(2);
            }
            opts.timeoutMs = ms;
        } else {
            console.error(`ERROR: Unknown CLI argument "${arg}".`);
            process.exit(2);
        }
    }
    return opts;
}

function makeRunner(suiteName) {
    const results = [];
    async function check(name, fn) {
        const t0 = Date.now();
        try {
            await fn();
            const dt = Date.now() - t0;
            results.push({ name, passed: true, ms: dt });
            console.log(`  [PASS] ${name} (${dt}ms)`);
        } catch (err) {
            const dt = Date.now() - t0;
            results.push({ name, passed: false, ms: dt, error: err });
            console.error(`  [FAIL] ${name} (${dt}ms): ${err && err.stack ? err.stack : err}`);
        }
    }
    function printSummary() {
        const passed = results.filter((r) => r.passed).length;
        const failed = results.length - passed;
        console.log(`\n=== ${suiteName} Summary: ${passed}/${results.length} passed, ${failed} failed ===\n`);
    }
    return { check, results, printSummary };
}

// ============================================================================
// GLB BINARY TEST BUILDER & SUITE 1 (NODE ESM)
// ============================================================================

function makeGLB(jsonInput, binBytes = null, opts = {}) {
    const magic = opts.magic ?? 0x46546c67;
    const version = opts.version ?? 2;

    let jsonBytes = null;
    if (!opts.omitJson) {
        const jsonStr = typeof jsonInput === 'string' ? jsonInput : JSON.stringify(jsonInput);
        const rawJson = Buffer.from(jsonStr, 'utf8');
        const paddedLen = Math.ceil(rawJson.length / 4) * 4;
        jsonBytes = Buffer.alloc(paddedLen, 0x20);
        rawJson.copy(jsonBytes);
    }

    let paddedBin = null;
    if (binBytes) {
        const rawBin = Buffer.isBuffer(binBytes) ? binBytes : Buffer.from(binBytes);
        const paddedLen = Math.ceil(rawBin.length / 4) * 4;
        paddedBin = Buffer.alloc(paddedLen, 0x00);
        rawBin.copy(paddedBin);
    }

    const chunks = [];
    if (jsonBytes) {
        chunks.push({ type: opts.jsonChunkType ?? 0x4E4F534A, data: jsonBytes, declaredLength: opts.jsonChunkLength ?? jsonBytes.length });
    }
    if (opts.duplicateJson && jsonBytes) {
        chunks.push({ type: 0x4E4F534A, data: jsonBytes, declaredLength: jsonBytes.length });
    }
    if (opts.unknownChunk) {
        const uData = Buffer.from('TEST');
        chunks.push({ type: 0x54534554, data: uData, declaredLength: uData.length });
    }
    if (paddedBin) {
        chunks.push({ type: 0x004E4942, data: paddedBin, declaredLength: opts.binChunkLength ?? paddedBin.length });
    }
    if (opts.duplicateBin && paddedBin) {
        chunks.push({ type: 0x004E4942, data: paddedBin, declaredLength: paddedBin.length });
    }

    let bodyLen = 0;
    for (const c of chunks) {
        bodyLen += 8 + c.data.length;
    }
    const trailingBytes = opts.trailingBytes ?? 0;
    const actualTotal = 12 + bodyLen;
    const buf = Buffer.alloc(actualTotal + trailingBytes);
    buf.writeUInt32LE(magic >>> 0, 0);
    buf.writeUInt32LE(version >>> 0, 4);
    buf.writeUInt32LE((opts.declaredTotalLength ?? actualTotal) >>> 0, 8);

    let off = 12;
    for (const c of chunks) {
        buf.writeUInt32LE(c.declaredLength >>> 0, off);
        buf.writeUInt32LE(c.type >>> 0, off + 4);
        c.data.copy(buf, off + 8);
        off += 8 + c.data.length;
    }

    if (opts.truncateTo !== undefined) {
        return buf.subarray(0, opts.truncateTo);
    }
    return buf;
}

function makeTriangleBin(opts = {}) {
    const pos = opts.positions || [0, 0, 0, 1, 0, 0, 0, 1, 0];
    const norm = opts.normals || null;
    const idx = opts.indices || null;
    const parts = [];

    const posBuf = Buffer.alloc(pos.length * 4);
    pos.forEach((v, i) => posBuf.writeFloatLE(v, i * 4));
    parts.push({ buf: posBuf, byteOffset: 0, byteLength: posBuf.length });

    let cursor = posBuf.length;
    let normView = null;
    if (norm) {
        const normBuf = Buffer.alloc(norm.length * 4);
        norm.forEach((v, i) => normBuf.writeFloatLE(v, i * 4));
        parts.push({ buf: normBuf, byteOffset: cursor, byteLength: normBuf.length });
        normView = { byteOffset: cursor, byteLength: normBuf.length };
        cursor += normBuf.length;
    }
    let idxView = null;
    if (idx) {
        const idxBuf = Buffer.alloc(idx.length * 2);
        idx.forEach((v, i) => idxBuf.writeUInt16LE(v, i * 2));
        parts.push({ buf: idxBuf, byteOffset: cursor, byteLength: idxBuf.length });
        idxView = { byteOffset: cursor, byteLength: idxBuf.length };
        cursor += idxBuf.length;
    }
    return { bin: Buffer.concat(parts.map((p) => p.buf)), posView: { byteOffset: 0, byteLength: posBuf.length }, normView, idxView };
}

function toArrayBuffer(buf) {
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

async function runNodeGlbSuite() {
    const runner = makeRunner('Tier 5 Suite 1 (Node ESM GLB Loader)');
    const { check } = runner;

    const THREE = await import(pathToFileURL(path.join(REPO_ROOT, 'games/zen/cloud-hop/vendor/three.module.js')).href);
    const { parseGLB, loadGLB, cloneModel } = await import(pathToFileURL(path.join(REPO_ROOT, 'games/puzzles/compendium-glb-loader.js')).href);

    await check('T5-1.1 parseGLB input types (ArrayBuffer, Uint8Array offset subarray, DataView, invalid types)', async () => {
        const { bin, posView } = makeTriangleBin();
        const valid = makeGLB({
            asset: { version: '2.0' },
            buffers: [{ byteLength: bin.length }],
            bufferViews: [{ buffer: 0, ...posView }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
            nodes: [{ name: 'tri', mesh: 0 }],
            scenes: [{ nodes: [0] }],
        }, bin);

        const g1 = parseGLB(toArrayBuffer(valid));
        assert(g1.getObjectByName('tri')?.isMesh);

        const padded = Buffer.alloc(valid.length + 11, 0xaa);
        valid.copy(padded, 7);
        const u8Sub = new Uint8Array(padded.buffer, padded.byteOffset + 7, valid.length);
        const g2 = parseGLB(u8Sub);
        assert(g2.getObjectByName('tri')?.isMesh);

        const dv = new DataView(padded.buffer, padded.byteOffset + 7, valid.length);
        const g3 = parseGLB(dv);
        assert(g3.getObjectByName('tri')?.isMesh);

        for (const bad of [null, undefined, 'glb', {}, 42]) {
            assert.throws(() => parseGLB(bad), /Invalid GLB input/);
        }
    });

    await check('T5-1.2 parseGLB header validation (short, bad magic, version!=2, totalLength bounds, trailing padding)', async () => {
        const minValid = makeGLB({ asset: { version: '2.0' } });
        assert.throws(() => parseGLB(new ArrayBuffer(8)), /shorter than 12-byte/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { magic: 0x12345678 }))), /Invalid GLB magic/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { version: 1 }))), /Unsupported glTF version: 1/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { version: 3 }))), /Unsupported glTF version: 3/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { declaredTotalLength: 8 }))), /Invalid GLB length/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { declaredTotalLength: minValid.length + 16 }))), /Invalid GLB length/);

        const withTrailing = makeGLB({ asset: { version: '2.0' } }, null, { trailingBytes: 12 });
        const g = parseGLB(toArrayBuffer(withTrailing));
        assert(g instanceof THREE.Group);
    });

    await check('T5-1.3 parseGLB chunk parsing (truncated header, unaligned length, truncated payload, dup JSON/BIN, bad JSON, unknown chunk)', async () => {
        const base = makeGLB({ asset: { version: '2.0' } });
        // Declared totalLength stops 4 bytes into a chunk header
        const truncHdr = makeGLB({ asset: { version: '2.0' } }, null, { trailingBytes: 4, declaredTotalLength: base.length + 4 });
        assert.throws(() => parseGLB(toArrayBuffer(truncHdr)), /truncated chunk header/);

        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { jsonChunkLength: 17 }))), /not 4-byte aligned/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { jsonChunkLength: 9996 }))), /truncated chunk payload/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { duplicateJson: true }))), /duplicate JSON chunk/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, Buffer.from([1, 2, 3, 4]), { duplicateBin: true }))), /duplicate BIN chunk/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB('{bad json'))), /Invalid GLB JSON chunk/);

        const unknownOk = parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.0' } }, null, { unknownChunk: true })));
        assert(unknownOk instanceof THREE.Group);
    });

    await check('T5-1.4 parseGLB JSON & asset.version validation (missing JSON, non-object JSON, bad/valid versions)', async () => {
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB(null, Buffer.from([1, 2, 3, 4]), { omitJson: true }))), /missing JSON chunk/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB('null'))), /missing JSON chunk/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB('123'))), /missing JSON chunk/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '1.0' } }))), /Unsupported glTF asset\.version/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: { version: '20.0' } }))), /Unsupported glTF asset\.version/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({ asset: {} }))), /Unsupported glTF asset\.version/);

        const g21 = parseGLB(toArrayBuffer(makeGLB({ asset: { version: '2.1' } })));
        assert(g21 instanceof THREE.Group);
    });

    await check('T5-1.5 Accessor & bufferView validation including BUG-5 (negative/float/undefined acc.count)', async () => {
        const { bin, posView } = makeTriangleBin();
        const mkScene = (json) => toArrayBuffer(makeGLB(json, bin));

        assert.throws(() => parseGLB(mkScene({
            asset: { version: '2.0' }, accessors: [], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        })), /missing accessor\[0\]/);

        assert.throws(() => parseGLB(mkScene({
            asset: { version: '2.0' }, accessors: [{ componentType: 9999, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        })), /Unsupported glTF accessor componentType/);

        assert.throws(() => parseGLB(mkScene({
            asset: { version: '2.0' }, accessors: [{ componentType: 5126, count: 3, type: 'BAD' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        })), /Unsupported glTF accessor type/);

        assert.throws(() => parseGLB(mkScene({
            asset: { version: '2.0' },
            bufferViews: [{ buffer: 0, ...posView }],
            accessors: [
                { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
                { bufferView: 0, componentType: 5123, count: 3, type: 'VEC3' },
            ],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
            nodes: [{ mesh: 0 }]
        })), /Invalid index accessor type/);

        for (const badIdxType of [5126, 5120, 5122]) {
            assert.throws(() => parseGLB(mkScene({
                asset: { version: '2.0' },
                bufferViews: [{ buffer: 0, ...posView }],
                accessors: [
                    { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
                    { bufferView: 0, componentType: badIdxType, count: 3, type: 'SCALAR' },
                ],
                meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
                nodes: [{ mesh: 0 }]
            })), /Unsupported index componentType/);
        }

        // BUG-5: negative / non-integer / missing count must throw glTF validation Error (not RangeError)
        for (const badCount of [-1, 1.5, undefined]) {
            assert.throws(
                () => parseGLB(toArrayBuffer(makeGLB({
                    asset: { version: '2.0' },
                    accessors: [{ componentType: 5126, count: badCount, type: 'VEC3' }],
                    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
                    nodes: [{ mesh: 0 }]
                }))),
                (err) => err instanceof Error && !(err instanceof RangeError) && /Invalid glTF accessor\[0\] count/.test(err.message)
            );
        }

        // bufferView === undefined zero-fill
        const zeroFilled = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            accessors: [{ componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
            nodes: [{ name: 'zero', mesh: 0 }]
        })));
        const zeroPos = zeroFilled.getObjectByName('zero').geometry.attributes.position.array;
        assert.deepEqual(Array.from(zeroPos), new Array(9).fill(0));

        assert.throws(() => parseGLB(mkScene({
            asset: { version: '2.0' }, bufferViews: [], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        })), /missing bufferView\[0\]/);

        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' }, bufferViews: [{ buffer: 0, byteLength: 36 }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        }))), /without BIN chunk/);

        assert.throws(() => parseGLB(mkScene({
            asset: { version: '2.0' }, bufferViews: [{ buffer: 1, byteLength: 36 }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        })), /external glTF buffer index/);

        assert.throws(() => parseGLB(mkScene({
            asset: { version: '2.0' }, bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length + 100 }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        })), /out of BIN bounds/);

        assert.throws(() => parseGLB(mkScene({
            asset: { version: '2.0' }, bufferViews: [{ buffer: 0, ...posView, byteStride: 4 }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        })), /byteStride 4 < element size 12/);
    });

    await check('T5-1.6 Unaligned packed slice, interleaved fast-path, tight-tail DataView fallback, and count=0', async () => {
        // Unaligned packed: 1-byte pad before 3*VEC3 floats
        const unalignedBin = Buffer.alloc(1 + 36);
        const pts = [1, 2, 3, 4, 5, 6, 7, 8, 9];
        pts.forEach((v, i) => unalignedBin.writeFloatLE(v, 1 + i * 4));
        const gUnaligned = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [{ buffer: 0, byteOffset: 1, byteLength: 36 }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
            nodes: [{ name: 'u', mesh: 0 }]
        }, unalignedBin)));
        assert.deepEqual(Array.from(gUnaligned.getObjectByName('u').geometry.attributes.position.array), pts);

        // Interleaved fast-path: stride 16 = VEC3 float (12) + Uint8 VEC4 normalized (4)
        const fastBin = Buffer.alloc(3 * 16);
        for (let i = 0; i < 3; i++) {
            fastBin.writeFloatLE(i + 1, i * 16);
            fastBin.writeFloatLE(0, i * 16 + 4);
            fastBin.writeFloatLE(0, i * 16 + 8);
            fastBin.writeUInt8(255, i * 16 + 12);
            fastBin.writeUInt8(128, i * 16 + 13);
            fastBin.writeUInt8(0, i * 16 + 14);
            fastBin.writeUInt8(255, i * 16 + 15);
        }
        const gFast = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [
                { buffer: 0, byteOffset: 0, byteLength: 48, byteStride: 16 },
                { buffer: 0, byteOffset: 0, byteLength: 48, byteStride: 16 }
            ],
            accessors: [
                { bufferView: 0, byteOffset: 0, componentType: 5126, count: 3, type: 'VEC3' },
                { bufferView: 0, byteOffset: 12, componentType: 5121, count: 3, type: 'VEC4', normalized: true }
            ],
            meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 } }] }],
            nodes: [{ name: 'fast', mesh: 0 }]
        }, fastBin)));
        const fastMesh = gFast.getObjectByName('fast');
        assert(fastMesh.geometry.attributes.position.isInterleavedBufferAttribute);
        assert(fastMesh.geometry.attributes.color.isInterleavedBufferAttribute);
        assert.equal(fastMesh.geometry.attributes.color.normalized, true);

        // Tight-tail DataView fallback: bvLength=44 < 3*16=48, plus interleaved indices fallback
        const tightBin = Buffer.alloc(44 + 12);
        for (let i = 0; i < 3; i++) {
            tightBin.writeFloatLE(i + 1, i * 16);
        }
        // Interleaved Uint16 indices at offset 44, stride 4
        [0, 1, 2].forEach((idxVal, i) => tightBin.writeUInt16LE(idxVal, 44 + i * 4));
        const gTight = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [
                { buffer: 0, byteOffset: 0, byteLength: 44, byteStride: 16 },
                { buffer: 0, byteOffset: 44, byteLength: 10, byteStride: 4 }
            ],
            accessors: [
                { bufferView: 0, byteOffset: 0, componentType: 5126, count: 3, type: 'VEC3' },
                { bufferView: 1, byteOffset: 0, componentType: 5123, count: 3, type: 'SCALAR' }
            ],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
            nodes: [{ name: 'tight', mesh: 0 }]
        }, tightBin)));
        const tightMesh = gTight.getObjectByName('tight');
        assert(!tightMesh.geometry.attributes.position.isInterleavedBufferAttribute);
        assert.deepEqual(Array.from(tightMesh.geometry.attributes.position.array), [1, 0, 0, 2, 0, 0, 3, 0, 0]);
        assert.deepEqual(Array.from(tightMesh.geometry.getIndex().array), [0, 1, 2]);

        // count === 0 interleaved fallback
        const gZero = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 16, byteStride: 16 }],
            accessors: [{ bufferView: 0, byteOffset: 0, componentType: 5126, count: 0, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
            nodes: [{ name: 'empty', mesh: 0 }]
        }, fastBin)));
        assert.equal(gZero.getObjectByName('empty').geometry.attributes.position.count, 0);
    });

    await check('T5-1.7 Materials (default, missing, OPAQUE clamp, MASK alphaCutoff/doubleSided, BLEND, emissive)', async () => {
        const { bin, posView } = makeTriangleBin();
        const mkMatTest = (materials, materialIdx) => toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [{ buffer: 0, ...posView }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            materials,
            meshes: [{ primitives: [{ attributes: { POSITION: 0 }, ...(materialIdx !== undefined ? { material: materialIdx } : {}) }] }],
            nodes: [{ name: 'm', mesh: 0 }]
        }, bin));

        const gDef = parseGLB(mkMatTest(undefined, undefined));
        assert.equal(gDef.getObjectByName('m').material.color.getHex(), 0xffffff);

        assert.throws(() => parseGLB(mkMatTest([], 0)), /missing material\[0\]/);

        const gAll = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [{ buffer: 0, ...posView }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            materials: [
                { name: 'opq', alphaMode: 'OPAQUE', pbrMetallicRoughness: { baseColorFactor: [1, 0.5, 0.2, 0.2] } },
                { name: 'msk', alphaMode: 'MASK', alphaCutoff: 0.35, doubleSided: true, emissiveFactor: [0.5, 0.1, 0] },
                { name: 'bld', alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 0.4] } }
            ],
            meshes: [
                { primitives: [{ attributes: { POSITION: 0 }, material: 0 }] },
                { primitives: [{ attributes: { POSITION: 0 }, material: 1 }] },
                { primitives: [{ attributes: { POSITION: 0 }, material: 2 }] }
            ],
            nodes: [{ name: 'n0', mesh: 0 }, { name: 'n1', mesh: 1 }, { name: 'n2', mesh: 2 }]
        }, bin)));
        const m0 = gAll.getObjectByName('n0').material;
        const m1 = gAll.getObjectByName('n1').material;
        const m2 = gAll.getObjectByName('n2').material;
        assert.equal(m0.opacity, 1);
        assert.equal(m0.transparent, false);
        assert.equal(m1.alphaTest, 0.35);
        assert.equal(m1.side, THREE.DoubleSide);
        assert(m1.emissive.r > 0);
        assert.equal(m2.transparent, true);
        assert.equal(m2.depthWrite, false);
        assert(Math.abs(m2.opacity - 0.4) < 1e-6);
    });

    await check('T5-1.8 Primitives (mode!==4, missing POSITION, missing NORMAL auto-compute, non-indexed, COLOR_0)', async () => {
        const { bin, posView } = makeTriangleBin();
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' }, bufferViews: [{ buffer: 0, ...posView }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ mode: 0, attributes: { POSITION: 0 } }] }], nodes: [{ mesh: 0 }]
        }, bin))), /Unsupported glTF primitive mode/);

        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' }, meshes: [{ primitives: [{ attributes: {} }] }], nodes: [{ mesh: 0 }]
        }))), /missing POSITION/);

        const colBytes = Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
        const fullBin = Buffer.concat([bin, colBytes]);
        const g = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [
                { buffer: 0, byteOffset: 0, byteLength: bin.length },
                { buffer: 0, byteOffset: bin.length, byteLength: colBytes.length }
            ],
            accessors: [
                { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
                { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4', normalized: true }
            ],
            meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 } }] }],
            nodes: [{ name: 'col', mesh: 0 }]
        }, fullBin)));
        const mesh = g.getObjectByName('col');
        assert(mesh.geometry.attributes.normal, 'computeVertexNormals should populate normal');
        assert.equal(mesh.geometry.index, null);
        assert.equal(mesh.material.vertexColors, true);
    });

    await check('T5-1.9 Nodes (missing/empty mesh, multi-primitive naming, 16-element matrix vs TRS, meshless Group)', async () => {
        const { bin, posView } = makeTriangleBin();
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' }, meshes: [], nodes: [{ mesh: 0 }]
        }))), /missing or empty mesh\[0\]/);

        const g = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [{ buffer: 0, ...posView }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 } }, { attributes: { POSITION: 0 } }] }],
            nodes: [
                { name: 'multi', mesh: 0, matrix: [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 3, 4, 5, 1] },
                { name: 'grp', translation: [1, 2, 3], scale: [1, 2, 1] }
            ]
        }, bin)));
        const multi = g.getObjectByName('multi');
        assert(multi.isGroup);
        assert(multi.getObjectByName('multi_prim_0')?.isMesh);
        assert(multi.getObjectByName('multi_prim_1')?.isMesh);
        assert.deepEqual(multi.position.toArray(), [3, 4, 5]);
        assert(Math.abs(multi.scale.x - 2) < 1e-6);

        const grp = g.getObjectByName('grp');
        assert(grp.isGroup);
        assert.deepEqual(grp.position.toArray(), [1, 2, 3]);
    });

    await check('T5-1.10 Hierarchy (bad child, multi-parent, cycles, scene.nodes OOB/null BUG-4, missing scenes)', async () => {
        for (const badChild of [-1, 5, 1.5, 0]) {
            assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
                asset: { version: '2.0' }, nodes: [{ children: [badChild] }, {}]
            }))), /bad child index/);
        }
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' }, nodes: [{ children: [1] }, {}, { children: [1] }]
        }))), /multiple parents/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' }, nodes: [{ children: [1] }, { children: [0] }]
        }))), /cycle detected/);
        assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' }, nodes: [{ children: [1] }, { children: [2] }, { children: [0] }]
        }))), /cycle detected/);
        for (const badRoot of [-1, 2, null, 0.5]) {
            assert.throws(() => parseGLB(toArrayBuffer(makeGLB({
                asset: { version: '2.0' }, nodes: [{ name: 'n0' }], scenes: [{ nodes: [badRoot] }]
            }))), /Invalid glTF scene node index/);
        }

        const gNoScene = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' }, nodes: [{ name: 'parent', children: [1] }, { name: 'child' }]
        })));
        assert.equal(gNoScene.children.length, 1);
        assert.equal(gNoScene.children[0].name, 'parent');
    });

    await check('T5-1.11 loadGLB HTTP 404/500 & network failure + cloneModel material isolation/deduplication', async () => {
        const srv = http.createServer((req, res) => {
            if (req.url === '/404.glb') { res.writeHead(404); res.end('no'); }
            else { res.writeHead(500); res.end('err'); }
        });
        await new Promise((r) => srv.listen(0, '127.0.0.1', r));
        const { port } = srv.address();
        try {
            await assert.rejects(() => loadGLB(`http://127.0.0.1:${port}/404.glb`), /HTTP 404/);
            await assert.rejects(() => loadGLB(`http://127.0.0.1:${port}/500.glb`), /HTTP 500/);
        } finally {
            srv.close();
        }
        await assert.rejects(() => loadGLB('http://127.0.0.1:1/unreachable.glb'));

        // cloneModel isolation + deduplication
        const { bin, posView } = makeTriangleBin();
        const tpl = parseGLB(toArrayBuffer(makeGLB({
            asset: { version: '2.0' },
            bufferViews: [{ buffer: 0, ...posView }],
            accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
            materials: [{ name: 'shared', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } }],
            meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
            nodes: [{ name: 'a', mesh: 0 }, { name: 'b', mesh: 0 }]
        }, bin)));
        const c1 = cloneModel(tpl, { cloneMaterials: true });
        const c2 = cloneModel(tpl, { cloneMaterials: true });
        const cShared = cloneModel(tpl, { cloneMaterials: false });
        assert.equal(c1.getObjectByName('a').geometry, tpl.getObjectByName('a').geometry);
        assert.equal(c1.getObjectByName('a').material, c1.getObjectByName('b').material, 'Within one clone, shared material is deduplicated');
        assert.notEqual(c1.getObjectByName('a').material, c2.getObjectByName('a').material, 'Across clones, materials are isolated');
        assert.equal(cShared.getObjectByName('a').material, tpl.getObjectByName('a').material);
        c1.getObjectByName('a').material.opacity = 0.25;
        assert.equal(c2.getObjectByName('a').material.opacity, 1);
    });

    await check('T5-1.12 All 22 production .glb files parse cleanly with min.y grounded and triangles > 0', async () => {
        assert.equal(MODEL_MANIFEST.length, 22);
        for (const name of MODEL_MANIFEST) {
            const fp = path.join(REPO_ROOT, 'games/puzzles/assets/compendium-glb', `${name}.glb`);
            const buf = fs.readFileSync(fp);
            const g = parseGLB(toArrayBuffer(buf), { name });
            const box = new THREE.Box3().setFromObject(g);
            assert(Math.abs(box.min.y) <= 1e-3, `${name}.glb min.y=${box.min.y} outside [-1e-3, 1e-3]`);
            let meshCount = 0;
            g.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position?.count > 0) meshCount++; });
            assert(meshCount > 0, `${name}.glb yielded 0 meshes`);
        }
    });

    runner.printSummary();
    return runner.results;
}

// ============================================================================
// HTTP SERVER & CHROME CDP HARNESS (SHARED BY SUITE 2A & 2B)
// ============================================================================

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.glb': 'model/gltf-binary',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.txt': 'text/plain; charset=utf-8'
};

const HARNESS_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Tier 5 White-Box Engine Harness</title>
<style>
  body { margin: 0; background: #deded8; }
  #svg-stage-wrapper { width: 590px; height: 336px; position: relative; }
  #svg-canvas-container { width: 100%; height: 100%; }
</style>
</head>
<body>
  <div id="svg-stage-wrapper" aria-busy="false">
    <div id="svg-canvas-container"></div>
  </div>
</body>
</html>`;

function startTier5Server(rootDir) {
    const state = {
        failAllGlbs: false,
        mockTramRequests: 0
    };

    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            try {
                const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
                let pathname = decodeURIComponent(reqUrl.pathname);

                if (pathname === '/favicon.ico') {
                    res.writeHead(204);
                    res.end();
                    return;
                }

                if (pathname === HARNESS_PATH) {
                    const data = Buffer.from(HARNESS_HTML, 'utf8');
                    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
                    res.end(data);
                    return;
                }

                if (pathname.startsWith('/__tier5_mock_glb__/')) {
                    const file = pathname.slice('/__tier5_mock_glb__/'.length);
                    if (file === 'vintage_tram.glb') {
                        state.mockTramRequests += 1;
                        if (state.mockTramRequests === 1) {
                            res.writeHead(500, { 'Content-Type': 'text/plain' });
                            res.end('Simulated transient GLB 500');
                            return;
                        }
                    }
                    const realPath = path.resolve(rootDir, 'games/puzzles/assets/compendium-glb', file);
                    if (!realPath.startsWith(path.join(rootDir, 'games/puzzles/assets/compendium-glb') + path.sep) || !fs.existsSync(realPath)) {
                        res.writeHead(404);
                        res.end('Not Found');
                        return;
                    }
                    const data = fs.readFileSync(realPath);
                    res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
                    res.end(data);
                    return;
                }

                if (state.failAllGlbs && pathname.endsWith('.glb')) {
                    res.writeHead(500, { 'Content-Type': 'text/plain' });
                    res.end('Simulated GLB preload failure');
                    return;
                }

                if (pathname === '/') pathname = '/index.html';
                let filePath = path.resolve(rootDir, '.' + pathname);
                if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
                    res.writeHead(403);
                    res.end('Forbidden');
                    return;
                }
                if (!fs.existsSync(filePath) && path.extname(filePath) === '' && fs.existsSync(filePath + '.html')) {
                    filePath = filePath + '.html';
                }
                if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
                    const idxPath = path.join(filePath, 'index.html');
                    if (fs.existsSync(idxPath)) filePath = idxPath;
                }
                if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
                    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                    res.end('Not Found');
                    return;
                }

                const ext = path.extname(filePath).toLowerCase();
                const data = fs.readFileSync(filePath);
                res.writeHead(200, {
                    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
                    'Content-Length': data.length,
                    'Cache-Control': 'no-store'
                });
                res.end(data);
            } catch (err) {
                res.writeHead(500);
                res.end(err.message);
            }
        });

        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, state });
        });
    });
}

function findChromeBinary() {
    try {
        const out = execFileSync('which', ['google-chrome'], { encoding: 'utf8' }).trim();
        if (out) return out;
    } catch (_) {}
    if (fs.existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome';
    return null;
}

async function launchEphemeralChrome() {
    const chromeBin = findChromeBinary();
    if (!chromeBin) {
        console.error('ERROR: google-chrome binary not found.');
        process.exit(2);
    }

    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'compendium-chrome-'));
    const args = [
        '--headless=new',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--window-size=1440,900',
        '--no-first-run',
        '--no-default-browser-check',
        'about:blank'
    ];

    const child = spawn(chromeBin, args, {
        env: { ...process.env, HOME: '/tmp' },
        stdio: ['ignore', 'pipe', 'pipe']
    });

    let stderrLog = '';
    child.stderr.on('data', (chunk) => { stderrLog += chunk.toString(); });

    const activePortFile = path.join(userDataDir, 'DevToolsActivePort');
    let port = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
        if (child.exitCode !== null) {
            throw new Error(`Chrome exited prematurely with code ${child.exitCode}: ${stderrLog}`);
        }
        if (fs.existsSync(activePortFile)) {
            const lines = fs.readFileSync(activePortFile, 'utf8').trim().split('\n');
            const parsed = Number(lines[0]);
            if (Number.isInteger(parsed) && parsed > 0) { port = parsed; break; }
        }
        const m = stderrLog.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) { port = Number(m[1]); break; }
        await delay(60);
    }

    if (!port) {
        try { child.kill('SIGKILL'); } catch (_) {}
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        throw new Error(`Timed out waiting for Chrome DevTools port. stderr: ${stderrLog}`);
    }

    async function cleanup() {
        try {
            if (child.exitCode === null) {
                child.kill('SIGTERM');
                const end = Date.now() + 1500;
                while (child.exitCode === null && Date.now() < end) {
                    await delay(50);
                }
                if (child.exitCode === null) {
                    child.kill('SIGKILL');
                    const killEnd = Date.now() + 500;
                    while (child.exitCode === null && Date.now() < killEnd) {
                        await delay(40);
                    }
                }
            }
        } catch (_) {}
        try {
            fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        } catch (_) {}
    }

    return { port, child, cleanup };
}

async function connectCdp(port, baseUrl, defaultTimeoutMs) {
    let pageTarget = null;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
        try {
            const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
            pageTarget = targets.find((t) => t.type === 'page');
            if (pageTarget && pageTarget.webSocketDebuggerUrl) break;
        } catch (_) {}
        await delay(50);
    }
    if (!pageTarget) throw new Error(`No CDP page target found on port ${port}`);

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
    });

    let nextId = 0;
    const pending = new Map();
    const requestUrlMap = new Map();

    const gate = {
        exceptions: [],
        loadingFailed: [],
        httpErrors: [],
        externalRequests: [],
        consoleErrors: [],
        observedGlbUrls: new Map(),
        reset() {
            this.exceptions.length = 0;
            this.loadingFailed.length = 0;
            this.httpErrors.length = 0;
            this.externalRequests.length = 0;
            this.consoleErrors.length = 0;
            this.observedGlbUrls.clear();
        }
    };

    ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.id) {
            const entry = pending.get(msg.id);
            if (entry) {
                pending.delete(msg.id);
                if (msg.error) entry.reject(new Error(`CDP ${entry.method}: ${JSON.stringify(msg.error)}`));
                else entry.resolve(msg.result);
            }
            return;
        }
        if (msg.method === 'Runtime.exceptionThrown') {
            const det = msg.params.exceptionDetails || {};
            gate.exceptions.push(det.exception?.description || det.text || JSON.stringify(det));
        } else if (msg.method === 'Network.requestWillBeSent') {
            const url = msg.params.request?.url || '';
            requestUrlMap.set(msg.params.requestId, url);
            if ((url.startsWith('http://') || url.startsWith('https://')) && !url.startsWith(baseUrl)) {
                gate.externalRequests.push(url);
            }
        } else if (msg.method === 'Network.loadingFailed') {
            const url = requestUrlMap.get(msg.params.requestId) || msg.params.requestId;
            gate.loadingFailed.push(`${url} (${msg.params.errorText || 'failed'})`);
        } else if (msg.method === 'Network.responseReceived') {
            const resp = msg.params.response || {};
            const url = resp.url || '';
            const status = resp.status;
            let pathname = '';
            try { pathname = new URL(url).pathname; } catch (_) {}
            if (status >= 400 && pathname !== '/favicon.ico') {
                gate.httpErrors.push(`${status} ${url}`);
            }
            const ct = (resp.headers?.['content-type'] || resp.headers?.['Content-Type'] || '').toLowerCase();
            if (pathname.endsWith('.glb') || ct.includes('model/gltf-binary')) {
                gate.observedGlbUrls.set(url, status);
            }
        } else if (msg.method === 'Runtime.consoleAPICalled') {
            if (msg.params.type === 'error') {
                const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
                gate.consoleErrors.push(`console.error: ${text}`);
            }
        } else if (msg.method === 'Log.entryAdded') {
            const entry = msg.params.entry || {};
            if (entry.level === 'error') {
                gate.consoleErrors.push(`Log.error: ${entry.text || ''}`);
            }
        }
    });

    function call(method, params = {}) {
        return new Promise((resolve, reject) => {
            const id = ++nextId;
            pending.set(id, { resolve, reject, method });
            ws.send(JSON.stringify({ id, method, params }));
        });
    }

    async function js(expression) {
        const res = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (res.exceptionDetails) {
            throw new Error(`JS eval error: ${JSON.stringify(res.exceptionDetails)}`);
        }
        return res.result ? res.result.value : undefined;
    }

    async function until(predicateExpr, timeoutMs = defaultTimeoutMs, pollMs = 50) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            const ok = await js(predicateExpr);
            if (ok) return true;
            await delay(pollMs);
        }
        throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${predicateExpr}`);
    }

    async function navigate(urlPath) {
        const target = urlPath.startsWith('http') ? urlPath : `${baseUrl}${urlPath}`;
        const loadDone = new Promise((resolve) => {
            const onMsg = (raw) => {
                const msg = JSON.parse(raw.toString());
                if (msg.method === 'Page.loadEventFired') {
                    ws.off('message', onMsg);
                    resolve();
                }
            };
            ws.on('message', onMsg);
        });
        await call('Page.navigate', { url: target });
        await loadDone;
        await delay(80);
    }

    async function setViewport(width, height, isMobile = false) {
        await call('Emulation.setDeviceMetricsOverride', {
            width, height, deviceScaleFactor: isMobile ? 2 : 1, mobile: isMobile
        });
        await delay(80);
    }

    async function setReducedMotion(enabled) {
        await call('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-reduced-motion', value: enabled ? 'reduce' : 'no-preference' }]
        });
        await delay(80);
    }

    async function captureStageCanvasPng() {
        const box = await js(`(() => {
            const el = document.querySelector('#svg-canvas-container canvas') || document.getElementById('svg-stage-wrapper');
            const r = el.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
        })()`);
        assert(box.width > 10 && box.height > 10, `Invalid stage canvas rect: ${JSON.stringify(box)}`);
        const res = await call('Page.captureScreenshot', {
            format: 'png',
            clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 }
        });
        return Buffer.from(res.data, 'base64');
    }

    function assertCleanGate(label) {
        assert.equal(gate.exceptions.length, 0, `${label}: exceptions: ${JSON.stringify(gate.exceptions)}`);
        assert.equal(gate.loadingFailed.length, 0, `${label}: loadingFailed: ${JSON.stringify(gate.loadingFailed)}`);
        assert.equal(gate.externalRequests.length, 0, `${label}: externalRequests: ${JSON.stringify(gate.externalRequests)}`);
        assert.equal(gate.httpErrors.length, 0, `${label}: httpErrors: ${JSON.stringify(gate.httpErrors)}`);
        assert.equal(gate.consoleErrors.length, 0, `${label}: consoleErrors: ${JSON.stringify(gate.consoleErrors)}`);
    }

    await call('Page.enable');
    await call('Runtime.enable');
    await call('Network.enable');
    await call('Log.enable');

    return {
        call, js, until, navigate, setViewport, setReducedMotion,
        captureStageCanvasPng, assertCleanGate, gate, delay,
        close() { try { ws.close(); } catch (_) {} }
    };
}

// ============================================================================
// SUITE 2A: CHROME SWIFTSHADER WHITE-BOX ENGINE & 20-SCENE TESTS
// ============================================================================

async function runBrowserEngineSuite(cdp, baseUrl, serverState) {
    const runner = makeRunner('Tier 5 Suite 2A (Engine & 20-Scene White-Box)');
    const { check } = runner;

    cdp.gate.reset();
    await cdp.setViewport(1440, 900, false);
    await cdp.setReducedMotion(false);
    await cdp.navigate(HARNESS_PATH);

    await cdp.js(`(async () => {
        const mod3d = await import('/games/puzzles/compendium-3d.js');
        const { scenesP1 } = await import('/games/puzzles/compendium-scenes-p1.js');
        const { scenesP2 } = await import('/games/puzzles/compendium-scenes-p2.js');
        window.__t5 = {
            mod3d,
            builders: { ...scenesP1, ...scenesP2 },
            THREE: mod3d.THREE
        };
    })()`);

    await check('T5-2.1 + T5.1 20-scene determinism, NaN/0-scale, idle(), p2_5 material isolation, & 3-pass GPU memory invariance', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d, builders, THREE } = window.__t5;
            const ids = ${JSON.stringify(ALL_SCENARIO_IDS)};
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);
            await director.init(builders, '/games/puzzles/assets/compendium-glb');

            const snapVisible = (root) => {
                const out = [];
                root.traverse((o) => {
                    if (!o.visible) return;
                    const p = o.position, r = o.rotation, s = o.scale;
                    if (![p.x, p.y, p.z, r.x, r.y, r.z, s.x, s.y, s.z].every(Number.isFinite)) {
                        throw new Error('Non-finite transform on ' + (o.name || o.type));
                    }
                    if (Math.abs(s.x) < 1e-6 || Math.abs(s.y) < 1e-6 || Math.abs(s.z) < 1e-6) {
                        throw new Error('Zero-scale visible object ' + (o.name || o.type));
                    }
                    let op = null;
                    if (o.isMesh && o.material) {
                        const m = Array.isArray(o.material) ? o.material[0] : o.material;
                        if (m) {
                            if (!Number.isFinite(m.opacity)) throw new Error('NaN opacity on ' + o.name);
                            op = m.opacity;
                        }
                    }
                    out.push([o.name || o.type, p.x, p.y, p.z, r.x, r.y, r.z, s.x, s.y, s.z, op]);
                });
                return out;
            };

            const closeSnap = (a, b) => {
                if (a.length !== b.length) return false;
                for (let i = 0; i < a.length; i++) {
                    if (a[i][0] !== b[i][0]) return false;
                    for (let j = 1; j < a[i].length; j++) {
                        if (a[i][j] === null && b[i][j] === null) continue;
                        if (a[i][j] === null || b[i][j] === null) return false;
                        if (Math.abs(a[i][j] - b[i][j]) > 1e-4) return false;
                    }
                }
                return true;
            };

            const buildDirect = (id) => {
                const root = new THREE.Group();
                const tex = new Set();
                const ctx = {
                    THREE,
                    scenario: { id, title: id },
                    getModel: director.getModel,
                    models: { get: director.getModel, has: () => true },
                    helpers: {
                        ...mod3d,
                        setLighting: (o) => engine.applyLighting(o),
                        createScreenTexture: (o) => { const r = mod3d.createScreenTexture(o); tex.add(r.texture); return r; },
                        applyScreenTexture: (t, s, o) => mod3d.applyScreenTexture(t, s, o, (x) => tex.add(x)),
                        makeLabelCard: (t, o) => mod3d.makeLabelCard(t, o, (x) => tex.add(x)),
                    },
                    root,
                    camera: engine.camera,
                };
                const ctrl = builders[id](ctx);
                engine.stageGroup.add(root);
                if (ctrl.cameraPos) engine.camera.position.set(...ctrl.cameraPos);
                if (ctrl.cameraTarget) engine.camera.lookAt(...ctrl.cameraTarget);
                engine.applyLighting(ctrl.lighting || { mood: 'warm' });
                return {
                    root, ctrl,
                    cleanup() {
                        engine.stageGroup.remove(root);
                        root.traverse((o) => {
                            if (o.isInstancedMesh && o.dispose) o.dispose();
                            if (o.geometry && !o.geometry.userData?.isGlbTemplateGeometry) o.geometry.dispose();
                            if (o.material) {
                                const ms = Array.isArray(o.material) ? o.material : [o.material];
                                ms.forEach((m) => m?.dispose?.());
                            }
                        });
                        tex.forEach((t) => t?.dispose?.());
                    }
                };
            };

            const scrubFailures = [];
            const transformFailures = [];
            let p25Check = null;

            for (const id of ids) {
                for (const choice of ['A', 'B']) {
                    // Fresh reference snapshots at t=0, 0.5, 1
                    const refSnaps = {};
                    for (const tVal of [0, 0.5, 1]) {
                        const r = buildDirect(id);
                        const p = r.ctrl.prepare(choice);
                        p.draw(tVal);
                        refSnaps[tVal] = snapVisible(r.root);
                        r.cleanup();
                    }

                    // Idle stability + non-monotonic scrub + pixel check
                    const testObj = buildDirect(id);
                    if (typeof testObj.ctrl.idle === 'function') {
                        for (const sec of [0, 5, 100]) {
                            testObj.ctrl.idle(sec);
                            snapVisible(testObj.root);
                        }
                    }
                    testObj.cleanup();

                    const scrubObj = buildDirect(id);
                    const prep = scrubObj.ctrl.prepare(choice);
                    prep.draw(0);
                    engine.renderFrame();
                    const d0a = engine.canvas.toDataURL();

                    prep.draw(1);
                    engine.renderFrame();
                    const d1a = engine.canvas.toDataURL();
                    const s1 = snapVisible(scrubObj.root);

                    if (id === 'p2_5' && choice === 'B') {
                        const pa = scrubObj.root.getObjectByName('pastry_half_A');
                        const pb = scrubObj.root.getObjectByName('pastry_half_B');
                        const ops = (obj) => {
                            const arr = [];
                            obj.traverse((c) => { if (c.isMesh) arr.push(c.material.opacity); });
                            return arr;
                        };
                        p25Check = { opA: ops(pa), opB: ops(pb) };
                    }

                    prep.draw(0);
                    engine.renderFrame();
                    const d0b = engine.canvas.toDataURL();
                    const s0 = snapVisible(scrubObj.root);

                    prep.draw(0.5);
                    const s05 = snapVisible(scrubObj.root);

                    prep.draw(1);
                    engine.renderFrame();
                    const d1b = engine.canvas.toDataURL();

                    if (d0a !== d0b || d1a !== d1b || d0a === d1a) {
                        scrubFailures.push({ id, choice, eq0: d0a === d0b, eq1: d1a === d1b, diff01: d0a !== d1a });
                    }
                    if (!closeSnap(s0, refSnaps[0]) || !closeSnap(s05, refSnaps[0.5]) || !closeSnap(s1, refSnaps[1])) {
                        transformFailures.push({ id, choice });
                    }
                    scrubObj.cleanup();
                }
            }

            // 3 full passes through createSceneDirector + 25 dirty rebuilds
            const passMem = [[], [], []];
            for (let pass = 0; pass < 3; pass++) {
                for (const id of ids) {
                    await director.mount({ id, title: id });
                    for (const ch of ['A', 'B']) {
                        const h = director.prepare({ id }, ch);
                        h.draw(0);
                        h.draw(0.5);
                        h.draw(1);
                    }
                    passMem[pass].push({
                        id,
                        g: engine.renderer.info.memory.geometries,
                        t: engine.renderer.info.memory.textures
                    });
                }
            }
            for (let i = 0; i < 25; i++) {
                const h = director.prepare({ id: 'p1_1' }, i % 2 === 0 ? 'A' : 'B');
                h.draw(0.5);
            }
            const memDiffs = [];
            for (let i = 0; i < ids.length; i++) {
                if (passMem[1][i].g !== passMem[2][i].g || passMem[1][i].t !== passMem[2][i].t) {
                    memDiffs.push({ id: ids[i], p1: passMem[1][i], p2: passMem[2][i] });
                }
            }
            const lostCount = engine.getMetrics().contextLostCount;
            director.dispose();
            engine.dispose();
            return { scrubFailures, transformFailures, p25Check, memDiffs, lostCount };
        })()`);

        assert.deepEqual(res.scrubFailures, [], `Non-monotonic scrub pixel mismatch: ${JSON.stringify(res.scrubFailures)}`);
        assert.deepEqual(res.transformFailures, [], `Visible transform mismatch vs fresh draw: ${JSON.stringify(res.transformFailures)}`);
        assert(res.p25Check && res.p25Check.opA.length > 0 && res.p25Check.opA.every((v) => v < 0.05), `p2_5 pastryA opacity expected <0.05 at t=1, got ${JSON.stringify(res.p25Check)}`);
        assert(res.p25Check.opB.length > 0 && res.p25Check.opB.every((v) => v === 1), `p2_5 pastryB opacity expected 1 at t=1, got ${JSON.stringify(res.p25Check)}`);
        assert.deepEqual(res.memDiffs, [], `GPU memory grew between pass 1 and 2: ${JSON.stringify(res.memDiffs)}`);
        assert.equal(res.lostCount, 0);
    });

    await check('T5.2 setObjectOpacity edge values (0, 0.5, 1) & transparent/depthWrite baseline preservation', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d, builders, THREE } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);
            await director.init(builders, '/games/puzzles/assets/compendium-glb');

            // p1_6 has translucent glass window + opaque crowbar/vial; p2_5 has opaque pastries + bakeryBox
            const checks = [];
            for (const [id, choice] of [['p1_6', 'A'], ['p1_9', 'B'], ['p2_2', 'A'], ['p2_5', 'B'], ['p2_6', 'B']]) {
                await director.mount({ id, title: id });
                const h = director.prepare({ id }, choice);
                h.draw(0);
                const snap0 = [];
                engine.stageGroup.traverse((o) => {
                    if (o.isMesh && o.material) {
                        const m = Array.isArray(o.material) ? o.material[0] : o.material;
                        snap0.push({ op: m.opacity, tr: m.transparent, dw: m.depthWrite });
                    }
                });
                h.draw(0.5);
                let anyNaN = false;
                engine.stageGroup.traverse((o) => {
                    if (o.isMesh && o.material) {
                        const m = Array.isArray(o.material) ? o.material[0] : o.material;
                        if (!Number.isFinite(m.opacity)) anyNaN = true;
                    }
                });
                h.draw(1);
                h.draw(0);
                // Re-prepare clean t=0 should restore exact initial opacity/transparent/depthWrite flags
                const h2 = director.prepare({ id }, choice);
                h2.draw(0);
                const snapReset = [];
                engine.stageGroup.traverse((o) => {
                    if (o.isMesh && o.material) {
                        const m = Array.isArray(o.material) ? o.material[0] : o.material;
                        snapReset.push({ op: m.opacity, tr: m.transparent, dw: m.depthWrite });
                    }
                });
                checks.push({ id, anyNaN, countMatch: snap0.length === snapReset.length, same0: JSON.stringify(snap0) === JSON.stringify(snapReset) });
            }
            director.dispose();
            engine.dispose();
            return checks;
        })()`);

        for (const c of res) {
            assert.equal(c.anyNaN, false, `${c.id} produced NaN opacity`);
            assert.equal(c.countMatch, true, `${c.id} mesh count mismatch`);
            assert.equal(c.same0, true, `${c.id} baseline opacity/transparent/depthWrite not restored at t=0`);
        }
    });

    await check('T5-2.3 Async mountToken rapid-switch cancellation & stale lighting guard', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const origApply = engine.applyLighting.bind(engine);
            const lightingCalls = [];
            engine.applyLighting = (opts) => { lightingCalls.push(opts?.mood || 'none'); return origApply(opts); };
            const director = mod3d.createSceneDirector(engine);

            const resolvers = {};
            let disposedStale = 0;
            const mkBuilder = (id, mood) => () => new Promise((resolve) => {
                resolvers[id] = () => resolve({
                    cameraPos: [0, 2, 5],
                    cameraTarget: [0, 0, 0],
                    lighting: { mood },
                    prepare() { return { outcome: id, draw() {} }; },
                    dispose() { if (id !== 's3') disposedStale += 1; }
                });
            });
            await director.init({ s1: mkBuilder('s1', 'bunker'), s2: mkBuilder('s2', 'clinical'), s3: mkBuilder('s3', 'dusk') }, '/games/puzzles/assets/compendium-glb');

            const p1 = director.mount({ id: 's1', title: 's1' });
            const p2 = director.mount({ id: 's2', title: 's2' });
            const p3 = director.mount({ id: 's3', title: 's3' });
            resolvers.s3();
            await p3;
            resolvers.s1();
            await p1;
            resolvers.s2();
            await p2;

            const diag = director.getDiagnostics();
            const lastMood = lightingCalls[lightingCalls.length - 1];
            director.dispose();
            engine.dispose();
            return { activeScenario: diag.activeScenario, disposedStale, lastMood };
        })()`);

        assert.equal(res.activeScenario, 's3');
        assert.equal(res.disposedStale, 2);
        assert.equal(res.lastMood, 'dusk');
    });

    await check('T5-2.4 Preload promise deduplication & transient GLB HTTP 500 retry recovery', async () => {
        serverState.mockTramRequests = 0;
        const res = await cdp.js(`(async () => {
            const { mod3d, builders } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);

            const pA = director.init(builders, '/__tier5_mock_glb__');
            const pB = director.init(builders, '/__tier5_mock_glb__');
            const samePromise = (pA === pB);

            let firstFailed = false;
            try { await pA; } catch (_) { firstFailed = true; }

            const loaded = await director.init(builders, '/__tier5_mock_glb__');
            director.dispose();
            engine.dispose();
            return { samePromise, firstFailed, loadedCount: loaded.length };
        })()`);

        assert.equal(res.samePromise, true);
        assert.equal(res.firstFailed, true);
        assert.equal(res.loadedCount, 22);
        // Clear expected 500 error from gate after intentional transient 500 test
        cdp.gate.reset();
    });

    await check('T5-2.5 Dirty same-scenario remount microtask, sync prepare() cancellation & post-play fast-path', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);

            let buildCount = 0;
            let drawLog = [];
            const builder = () => {
                buildCount += 1;
                return {
                    cameraPos: [0, 2, 5],
                    cameraTarget: [0, 0, 0],
                    prepare(choiceKey) {
                        return {
                            outcome: 'ok_' + choiceKey,
                            draw(t) { drawLog.push(t); }
                        };
                    }
                };
            };
            await director.init({ s1: builder }, '/games/puzzles/assets/compendium-glb');
            await director.mount({ id: 's1', title: 's1' });
            const bAfterMount1 = buildCount;

            // 1. Dirty then await mount -> microtask rebuilds once
            let h = director.prepare({ id: 's1' }, 'A');
            h.draw(0.5);
            const e1 = await director.mount({ id: 's1', title: 's1' });
            const tAfterRemount = e1.lastT;
            const bAfterRemount = buildCount;

            // 2. Dirty, call mount without await then sync prepare -> microtask cancelled (only 1 rebuild)
            h = director.prepare({ id: 's1' }, 'A');
            h.draw(0.5);
            const pRemount = director.mount({ id: 's1', title: 's1' });
            const h2 = director.prepare({ id: 's1' }, 'A');
            await pRemount;
            const bAfterSyncCancel = buildCount;

            // 3. Post-play fast-path: reach t=1, prepare, draw(1) skips rebuild; draw(0.5) rebuilds once
            h2.draw(1);
            const bBeforeFast = buildCount;
            drawLog = [];
            const hFast = director.prepare({ id: 's1' }, 'A');
            hFast.draw(1);
            const bAfterFast1 = buildCount;
            const logAfterFast1 = drawLog.slice();

            hFast.draw(0.5);
            const bAfterBack = buildCount;

            director.dispose();
            engine.dispose();
            return {
                bAfterMount1, tAfterRemount, bAfterRemount,
                bAfterSyncCancel, bBeforeFast, bAfterFast1, logAfterFast1, bAfterBack
            };
        })()`);

        assert.equal(res.bAfterMount1, 1);
        assert.equal(res.tAfterRemount, 0);
        assert.equal(res.bAfterRemount, 2);
        assert.equal(res.bAfterSyncCancel, res.bAfterRemount + 1); // Only sync prepare rebuilds; the remount microtask is cancelled.
        assert.equal(res.bAfterFast1, res.bBeforeFast, 'draw(1) fast-path should not rebuild');
        assert.deepEqual(res.logAfterFast1, [], 'draw(1) fast-path should not call controller.draw');
        assert.equal(res.bAfterBack, res.bBeforeFast + 1, 'scrubbing backward from t=1 must rebuild once');
    });

    await check('T5-2.6 Deferred prepare() + play() async mount state preservation & live outcome getter (BUG-2)', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);

            let resolveBuilder = null;
            const builders = {
                async_scen: () => new Promise((resolve) => {
                    resolveBuilder = () => resolve({
                        cameraPos: [0, 2, 5],
                        cameraTarget: [0, 0, 0],
                        prepare(choiceKey) {
                            return { outcome: 'Resolved_' + choiceKey, draw() {} };
                        }
                    });
                })
            };
            await director.init(builders, '/games/puzzles/assets/compendium-glb');

            const prep = director.prepare({ id: 'async_scen', title: 'Async' }, 'A');
            let completed = false;
            director.play(prep, () => { completed = true; });
            const stateBeforeResolve = container.dataset.state;
            await new Promise((r) => setTimeout(r, 60));
            resolveBuilder();
            await new Promise((r) => setTimeout(r, 60));
            const stateAfterResolve = container.dataset.state;
            const outcomeAfterResolve = prep.outcome;

            const deadline = Date.now() + 3500;
            while (!completed && Date.now() < deadline) {
                await new Promise((r) => setTimeout(r, 50));
            }
            const stateAfterComplete = container.dataset.state;
            director.dispose();
            engine.dispose();
            return { stateBeforeResolve, stateAfterResolve, outcomeAfterResolve, completed, stateAfterComplete };
        })()`);

        assert.equal(res.stateBeforeResolve, 'playing');
        assert.equal(res.stateAfterResolve, 'playing', 'completeMount must not overwrite playing state');
        assert.equal(res.outcomeAfterResolve, 'Resolved_A', 'deferred prepare() handle must expose resolved outcome');
        assert.equal(res.completed, true);
        assert.equal(res.stateAfterComplete, 'complete');
    });

    await check('T5-2.7 Mid-build throw & async Promise rejection in rebuildActiveSync dispose partial allocations (BUG-3)', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d, THREE } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);

            let attempt = 0;
            const disposedThings = [];
            const builders = {
                fail_sync: (ctx) => {
                    attempt += 1;
                    const card = ctx.helpers.makeLabelCard('CARD_' + attempt);
                    ctx.root.add(card);
                    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
                    const origGeoDispose = box.geometry.dispose.bind(box.geometry);
                    box.geometry.dispose = () => { disposedThings.push('geo_' + attempt); origGeoDispose(); };
                    const origMatDispose = box.material.dispose.bind(box.material);
                    box.material.dispose = () => { disposedThings.push('mat_' + attempt); origMatDispose(); };
                    const origTexDispose = card.material.map.dispose.bind(card.material.map);
                    card.material.map.dispose = () => { disposedThings.push('tex_' + attempt); origTexDispose(); };
                    ctx.root.add(box);
                    if (attempt === 2) throw new Error('Simulated mid-build failure');
                    return {
                        cameraPos: [0, 2, 5],
                        cameraTarget: [0, 0, 0],
                        prepare() { return { outcome: 'ok', draw() {} }; }
                    };
                },
                fail_async: async () => ({
                    cameraPos: [0, 2, 5],
                    cameraTarget: [0, 0, 0],
                    prepare() { return { outcome: 'async', draw() {} }; }
                })
            };

            await director.init(builders, '/games/puzzles/assets/compendium-glb');
            await director.mount({ id: 'fail_sync', title: 'fail_sync' });
            const h1 = director.prepare({ id: 'fail_sync' }, 'A');
            h1.draw(0.5);

            let syncErr = '';
            try {
                director.prepare({ id: 'fail_sync' }, 'B');
            } catch (e) {
                syncErr = e.message;
            }
            const activeAfterSyncFail = director.getDiagnostics().activeScenario;

            // Async builder invoked via rebuildActiveSync
            await director.mount({ id: 'fail_async', title: 'fail_async' });
            director.prepare({ id: 'fail_async' }, 'A').draw(0.5);
            let asyncRebuildErr = '';
            try {
                director.prepare({ id: 'fail_async' }, 'B');
            } catch (e) {
                asyncRebuildErr = e.message;
            }

            director.dispose();
            engine.dispose();
            return { syncErr, disposedThings, activeAfterSyncFail, asyncRebuildErr };
        })()`);

        assert(res.syncErr.includes('Simulated mid-build failure'));
        assert(res.disposedThings.includes('geo_2'), 'Partial BoxGeometry must be disposed on throw');
        assert(res.disposedThings.includes('mat_2'), 'Partial Material must be disposed on throw');
        assert(res.disposedThings.includes('tex_2'), 'Partial CanvasTexture must be disposed on throw');
        assert.equal(res.activeAfterSyncFail, 'fail_sync');
        assert(res.asyncRebuildErr.includes('must be synchronous'));
    });

    await check('T5-2.8a WebGL context loss & restoration during idle re-warms shaders and restarts idle loop', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d, builders } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);
            await director.init(builders, '/games/puzzles/assets/compendium-glb');
            await director.mount({ id: 'p1_1', title: 'p1_1' });

            const gl = engine.renderer.getContext();
            const ext = gl.getExtension('WEBGL_lose_context');
            ext.loseContext();
            await new Promise((r) => setTimeout(r, 80));
            const lostDiag = director.getDiagnostics();
            const lostFlag = engine.getMetrics().contextLost;
            ext.restoreContext();
            await new Promise((r) => setTimeout(r, 150));
            const restoredDiag = director.getDiagnostics();
            const restoredFlag = engine.getMetrics().contextLost;
            const stateAfter = container.dataset.state;
            director.dispose();
            engine.dispose();
            return { lostDiag, lostFlag, restoredDiag, restoredFlag, stateAfter };
        })()`);

        assert.equal(res.lostDiag.contextLostCount, 1);
        assert.equal(res.lostFlag, true);
        assert.equal(res.restoredFlag, false);
        assert.equal(res.restoredDiag.contextLostCount, 1);
        assert.equal(res.stateAfter, 'mounted');
    });

    await check('T5-2.9 Zero-dimension (0x0, 1x1, 0x100) & rapid ResizeObserver transitions', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d, builders } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);
            await director.init(builders, '/games/puzzles/assets/compendium-glb');
            await director.mount({ id: 'p1_1', title: 'p1_1' });

            const dims = [[0, 0], [1, 1], [360, 205], [0, 100], [590, 336], [330, 188], [590, 336]];
            const snaps = [];
            for (const [w, h] of dims) {
                wrapper.style.width = w + 'px';
                wrapper.style.height = h + 'px';
                engine.syncSize();
                engine.renderFrame();
                const m = engine.getMetrics();
                snaps.push({ w, h, mw: m.width, mh: m.height, aspectFinite: Number.isFinite(engine.camera.aspect) });
                await new Promise((r) => setTimeout(r, 20));
            }
            director.dispose();
            engine.dispose();
            return snaps;
        })()`);

        for (const s of res) {
            assert(s.mw >= 2 && s.mh >= 2, `Metrics dropped below 2px on ${s.w}x${s.h}: ${s.mw}x${s.mh}`);
            assert.equal(s.aspectFinite, true, `Non-finite aspect on ${s.w}x${s.h}`);
        }
    });

    await check('T5-2.10 Dynamic prefers-reduced-motion media change halts idle & mid-play cancel() prevents onComplete', async () => {
        const res1 = await cdp.js(`(async () => {
            const { mod3d } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);

            let idleCount = 0;
            await director.init({
                s1: () => ({
                    cameraPos: [0, 2, 5],
                    cameraTarget: [0, 0, 0],
                    idle() { idleCount += 1; },
                    prepare() { return { outcome: 'ok', draw() {} }; }
                })
            }, '/games/puzzles/assets/compendium-glb');
            await director.mount({ id: 's1', title: 's1' });
            await new Promise((r) => setTimeout(r, 120));
            const before = idleCount;
            window.__t5_director = director;
            window.__t5_engine = engine;
            window.__t5_getIdleCount = () => idleCount;
            return { before };
        })()`);
        assert(res1.before > 0, 'idle() should tick before reduced-motion');

        await cdp.setReducedMotion(true);
        const afterEmulate = await cdp.js(`(async () => {
            const c1 = window.__t5_getIdleCount();
            await new Promise((r) => setTimeout(r, 140));
            const c2 = window.__t5_getIdleCount();
            return { c1, c2 };
        })()`);
        assert.equal(afterEmulate.c2, afterEmulate.c1, 'idle() must halt when prefers-reduced-motion becomes reduce');

        await cdp.setReducedMotion(false);
        const cancelRes = await cdp.js(`(async () => {
            const director = window.__t5_director;
            const engine = window.__t5_engine;
            const container = document.getElementById('svg-canvas-container');
            let completed = false;
            const prep = director.prepare({ id: 's1' }, 'A');
            director.play(prep, () => { completed = true; });
            await new Promise((r) => setTimeout(r, 60));
            director.cancel();
            const stateAfterCancel = container.dataset.state;
            await new Promise((r) => setTimeout(r, 2400));
            director.dispose();
            engine.dispose();
            return { completed, stateAfterCancel };
        })()`);
        assert.equal(cancelRes.completed, false);
        assert.equal(cancelRes.stateAfterCancel, 'idle');
    });

    await check('T5-2.11 director.dispose() and engine.dispose() idempotency & post-dispose mount() recovery', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d, builders } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);
            await director.init(builders, '/games/puzzles/assets/compendium-glb');
            await director.mount({ id: 'p1_1', title: 'p1_1' });

            director.dispose();
            director.dispose();
            engine.dispose();
            engine.dispose();
            const afterDispose = director.getDiagnostics();

            // Fresh director mount recovery on clean container
            const director2 = mod3d.createSceneDirector({ container, wrapper });
            await director2.init(builders, '/games/puzzles/assets/compendium-glb');
            await director2.mount({ id: 'p1_2', title: 'p1_2' });
            const afterRecover = director2.getDiagnostics();
            director2.dispose();
            return { afterDispose, afterRecover };
        })()`);

        assert.equal(res.afterDispose.hasCanvas, false);
        assert.equal(res.afterDispose.activeScenario, null);
        assert.equal(res.afterRecover.hasCanvas, true);
        assert.equal(res.afterRecover.activeScenario, 'p1_2');
    });

    await check('T5-2.12 Helper boundary invariants & controller.dispose() error resilience', async () => {
        const res = await cdp.js(`(async () => {
            const { mod3d, THREE } = window.__t5;
            const wrapper = document.getElementById('svg-stage-wrapper');
            const container = document.getElementById('svg-canvas-container');
            const engine = mod3d.createStageEngine({ container, wrapper });
            const director = mod3d.createSceneDirector(engine);

            const finiteSubProgress = Number.isFinite(mod3d.subProgress(0.5, 0.5, 0.5));
            const finiteSmoothstep = Number.isFinite(mod3d.smoothstep(0.5, 0.5, 0.5));
            mod3d.snapToY(null, 0);
            mod3d.snapToY(new THREE.Group(), 0);
            mod3d.poseHuman(null, { preset: 'stand' });
            mod3d.tintHuman(null, { jacket: 0xff0000 });

            // applyScreenTexture missing node throws & screen_dark fallback works
            const gNoScreen = new THREE.Group();
            let missingScreenErr = '';
            try { mod3d.applyScreenTexture(gNoScreen, { text: 'hi' }); } catch (e) { missingScreenErr = e.message; }

            const gDark = new THREE.Group();
            const darkMat = new THREE.MeshStandardMaterial();
            darkMat.userData.materialName = 'screen_dark';
            const darkMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), darkMat);
            darkMesh.userData.materialName = 'screen_dark';
            gDark.add(darkMesh);
            const appliedTex = mod3d.applyScreenTexture(gDark, { title: 'FALLBACK' });

            const card = mod3d.makeLabelCard('INIT');
            card.userData.updateText('UPDATED');
            card.geometry.dispose();
            card.material.map.dispose();
            card.material.dispose();

            const spEmpty = mod3d.makeTrackSpline([[0, 0, 0]], { sleeperCount: 0 });
            const spClosed = mod3d.makeTrackSpline([[0, 0, 0], [1, 0, 0], [1, 0, 1]], { sleeperCount: 1, closed: true });
            const burstBox = mod3d.makeParticleBurst({ shape: 'box', count: 0, fadeOut: false });
            const burstShard = mod3d.makeParticleBurst({ shape: 'shard', count: 3 });
            const burstSphere = mod3d.makeParticleBurst({ shape: 'sphere', count: 3 });
            burstShard.update(0.5);
            burstSphere.update(0.5);

            engine.applyLighting({ mood: 'unknown_mood', fog: false });

            // controller.dispose() throwing inside disposeSceneEntry must not break next mount
            await director.init({
                bad_disp: () => ({
                    cameraPos: [0, 2, 5],
                    cameraTarget: [0, 0, 0],
                    prepare() { return { outcome: 'x', draw() {} }; },
                    dispose() { throw new Error('boom in dispose'); }
                }),
                next_ok: () => ({
                    cameraPos: [0, 2, 5],
                    cameraTarget: [0, 0, 0],
                    prepare() { return { outcome: 'y', draw() {} }; }
                })
            }, '/games/puzzles/assets/compendium-glb');
            await director.mount({ id: 'bad_disp', title: 'bad_disp' });
            await director.mount({ id: 'next_ok', title: 'next_ok' });
            const nextActive = director.getDiagnostics().activeScenario;

            appliedTex.screenTex.texture.dispose();
            darkMesh.geometry.dispose();
            darkMat.dispose();
            director.dispose();
            engine.dispose();
            return {
                finiteSubProgress, finiteSmoothstep, missingScreenErr,
                spEmptyChildren: spEmpty.group.children.length,
                spClosedChildren: spClosed.group.children.length,
                burstBoxZero: burstBox.mesh.count,
                nextActive
            };
        })()`);

        assert.equal(res.finiteSubProgress, true);
        assert.equal(res.finiteSmoothstep, true);
        assert(res.missingScreenErr.length > 0, 'applyScreenTexture must throw when no screen node/material matches');
        assert.equal(res.spEmptyChildren, 0);
        assert(res.spClosedChildren > 0);
        assert.equal(res.burstBoxZero, 0);
        assert.equal(res.nextActive, 'next_ok');
        // Clear intentional controller.dispose() console.error logged during bad_disp test
        cdp.gate.reset();
    });

    cdp.assertCleanGate('Suite 2A');
    runner.printSummary();
    return runner.results;
}

// ============================================================================
// SUITE 2B: LIVE COMPENDIUM APP WHITE-BOX & ADVERSARIAL EDGE TESTS
// ============================================================================

async function runBrowserAppSuite(cdp, baseUrl, serverState, timeoutMs) {
    const runner = makeRunner('Tier 5 Suite 2B (Live App Adversarial Edge Tests)');
    const { check } = runner;

    await cdp.setViewport(1440, 900, false);
    await cdp.setReducedMotion(false);

    async function bootAndLaunch(urlPath, deckKey = 'part1', idx = 0) {
        await cdp.navigate(urlPath);
        await cdp.js(`window.app.startDeck('${deckKey}', ${idx})`);
        await cdp.until(`(() => {
            const d = window.__compendium3d?.();
            return d && d.hasCanvas && d.triangles > 0 && d.loadedModels?.length === 22;
        })()`, timeoutMs);
    }

    await check('T5-2.8b WebGL context loss mid-play() cleanly unlocks UI & allows subsequent choice (BUG-1)', async () => {
        cdp.gate.reset();
        await bootAndLaunch(COMPENDIUM_PATH, 'part1', 0);

        // Start playback by clicking Option A
        await cdp.js(`document.querySelectorAll('#choices-grid button')[0].click()`);
        await delay(200);
        const mid = await cdp.js(`({
            animating: window.app.animating,
            busy: document.getElementById('svg-stage-wrapper').getAttribute('aria-busy'),
            btnsDisabled: [...document.querySelectorAll('#choices-grid button')].map(b => b.disabled)
        })`);
        assert.equal(mid.animating, true);
        assert.equal(mid.busy, 'true');
        assert.deepEqual(mid.btnsDisabled, [true, true]);

        // Lose and restore WebGL context mid-playback
        await cdp.js(`(() => {
            const canvas = document.querySelector('#svg-canvas-container canvas');
            const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
            window.__t5_ext = gl.getExtension('WEBGL_lose_context');
            window.__t5_ext.loseContext();
        })()`);
        await delay(120);
        await cdp.js(`window.__t5_ext.restoreContext()`);
        await delay(2600);

        const after = await cdp.js(`({
            animating: window.app.animating,
            busy: document.getElementById('svg-stage-wrapper').getAttribute('aria-busy'),
            btnsDisabled: [...document.querySelectorAll('#choices-grid button')].map(b => b.disabled),
            state: document.getElementById('svg-canvas-container').dataset.state,
            diag: window.__compendium3d()
        })`);
        assert.equal(after.animating, false, 'app.animating must unlock after context loss');
        assert.equal(after.busy, 'false', 'aria-busy must reset to false');
        assert.deepEqual(after.btnsDisabled, [false, false], 'Choice buttons must re-enable');
        assert.notEqual(after.state, 'playing', 'directorState must not remain playing');
        assert.equal(after.diag.contextLostCount, 1);

        // Verify restored WebGL remains functional for a real choice
        await cdp.js(`document.querySelectorAll('#choices-grid button')[0].click()`);
        await cdp.until(`!window.app.animating && !document.getElementById('debrief-panel').classList.contains('hidden')`, timeoutMs);
        assert.equal(cdp.gate.exceptions.length, 0);
        cdp.gate.reset();
    });

    await check('T5.3 All 6 omitted scenarios (p1_5, p1_8, p2_2, p2_6, p2_7, p2_8) satisfy pngSetup != pngB', async () => {
        cdp.gate.reset();
        await bootAndLaunch(COMPENDIUM_PATH, 'part1', 0);
        const targets = [
            ['part1', 4, 'p1_5'],
            ['part1', 7, 'p1_8'],
            ['part2', 1, 'p2_2'],
            ['part2', 5, 'p2_6'],
            ['part2', 6, 'p2_7'],
            ['part2', 7, 'p2_8'],
        ];
        for (const [deck, idx, id] of targets) {
            await cdp.js(`window.app.startDeck('${deck}', ${idx})`);
            await cdp.until(`window.__compendium3d()?.activeScenario === '${id}' && window.__compendium3d()?.progress === 0`, timeoutMs);
            await delay(100);
            const pngSetup = await cdp.captureStageCanvasPng();
            assert(pngSetup.length > 5000, `${id} pngSetup too small`);
            await cdp.js(`document.querySelectorAll('#choices-grid button')[1].click()`);
            await cdp.until(`!window.app.animating && window.__compendium3d()?.progress === 1`, timeoutMs);
            await delay(100);
            const pngB = await cdp.captureStageCanvasPng();
            assert(pngB.length > 5000, `${id} pngB too small`);
            assert.notEqual(Buffer.compare(pngSetup, pngB), 0, `${id}: pngSetup must differ from pngB`);
        }
        cdp.assertCleanGate('T5.3');
    });

    await check('T5.4 Clean URL and root mirror lazy 22/22 GLB deck launch (Deck I & Deck II)', async () => {
        for (const route of [COMPENDIUM_CLEAN_PATH, COMPENDIUM_MIRROR_PATH]) {
            cdp.gate.reset();
            await cdp.navigate(route);
            await cdp.js(`document.querySelector('#view-hub button[onclick*="startDeck"]').click()`);
            await cdp.until(`window.__compendium3d()?.activeScenario === 'p1_1' && window.__compendium3d()?.loadedModels?.length === 22`, timeoutMs);
            const d1 = await cdp.js(`window.__compendium3d()`);
            assert(d1.triangles > 0 && d1.loadedModels.length === 22);

            await cdp.js(`document.getElementById('dock-part2').click()`);
            await cdp.until(`window.__compendium3d()?.activeScenario === 'p2_1'`, timeoutMs);
            const d2 = await cdp.js(`window.__compendium3d()`);
            assert(d2.triangles > 0 && d2.loadedModels.length === 22);
            assert.equal(cdp.gate.observedGlbUrls.size, 22, `${route}: expected 22 GLB requests, got ${cdp.gate.observedGlbUrls.size}`);
            cdp.assertCleanGate(`T5.4 ${route}`);
        }
    });

    await check('T5.5 All 4 computeArchetype() branches without saturation ties via UI clicks', async () => {
        cdp.gate.reset();
        const cases = [
            ['part1', 0, 'p1_1', 0, 'Cold-Blooded Act Utilitarian'],
            ['part1', 3, 'p1_4', 1, 'Sovereign Kantian Deontologist'],
            ['part2', 3, 'p2_4', 0, 'Hyper-Vigilant Conflict Avoider'],
            ['part2', 1, 'p2_2', 1, 'Lucid Camusian Absurdist'],
        ];
        for (const [deck, idx, id, btnIdx, expectedTitle] of cases) {
            await bootAndLaunch(COMPENDIUM_PATH, deck, idx);
            await cdp.until(`window.__compendium3d()?.activeScenario === '${id}'`, timeoutMs);
            await cdp.js(`document.querySelectorAll('#choices-grid button')[${btnIdx}].click()`);
            await cdp.until(`!window.app.animating && !document.getElementById('debrief-panel').classList.contains('hidden')`, timeoutMs);
            await cdp.js(`document.getElementById('dock-dossier').click()`);
            await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`, timeoutMs);
            const ui = await cdp.js(`({
                name: document.getElementById('dossier-archetype-name').textContent.trim(),
                sub: document.getElementById('dossier-sub-archetype').textContent.trim(),
                desc: document.getElementById('dossier-archetype-desc').textContent.trim(),
                hub: document.getElementById('hub-current-archetype').textContent.trim()
            })`);
            assert.equal(ui.name, expectedTitle);
            assert(ui.sub.length > 0);
            assert(ui.desc.length > 0);
            assert.equal(ui.hub, expectedTitle.toUpperCase());
        }
        cdp.assertCleanGate('T5.5');
    });

    await check('T5.6 soundEngine WebAudio missing/throwing & suspended rejecting-resume resilience', async () => {
        cdp.gate.reset();
        await cdp.navigate(COMPENDIUM_PATH);
        const ok1 = await cdp.js(`(() => {
            window.soundEngine.ctx = null;
            window.AudioContext = function() { throw new Error('AudioContext disabled'); };
            window.webkitAudioContext = window.AudioContext;
            window.soundEngine.playRelayClick();
            window.soundEngine.playChoiceLock(true);
            window.soundEngine.playDossierTone();
            window.soundEngine.toggleMute();
            window.soundEngine.toggleMute();
            return { muted: window.soundEngine.muted };
        })()`);
        assert.equal(ok1.muted, false);

        const ok2 = await cdp.js(`(async () => {
            window.soundEngine.ctx = {
                state: 'suspended',
                currentTime: 0,
                resume: () => Promise.reject(new Error('autoplay blocked')),
                createOscillator: () => { throw new Error('oscillator error'); },
                createGain: () => { throw new Error('gain error'); }
            };
            window.soundEngine.playRelayClick();
            window.soundEngine.playChoiceLock(false);
            window.soundEngine.playDossierTone();
            await new Promise((r) => setTimeout(r, 50));
            return { muted: window.soundEngine.muted };
        })()`);
        assert.equal(ok2.muted, false);
        cdp.assertCleanGate('T5.6');
    });

    await check('T5.7 selectChoice() async 500 failure, sync prepare() throw (Bug #2), rapid mid-playback & pre-preload switches', async () => {
        // 1. Async GLB 500 failure (assetsReady === false)
        cdp.gate.reset();
        serverState.failAllGlbs = true;
        try {
            await cdp.navigate(COMPENDIUM_PATH);
            await cdp.js(`window.app.startDeck('part1', 0)`);
            await delay(80);
            await cdp.js(`document.querySelectorAll('#choices-grid button')[0].click()`);
            await cdp.until(`!window.app.animating && document.getElementById('svg-stage-wrapper').getAttribute('aria-busy') === 'false'`, timeoutMs);
            const asyncRec = await cdp.js(`({
                btnsDisabled: [...document.querySelectorAll('#choices-grid button')].map(b => b.disabled),
                status: document.getElementById('scene-status').textContent.trim()
            })`);
            assert.deepEqual(asyncRec.btnsDisabled, [false, false]);
            assert.equal(asyncRec.status, 'Choose an action to see what happens.');
        } finally {
            serverState.failAllGlbs = false;
        }
        assert.equal(cdp.gate.exceptions.length, 0);
        cdp.gate.reset();

        // 2. Sync prepare() throw when assetsReady === true (Bug #2 fix verification)
        await bootAndLaunch(COMPENDIUM_PATH, 'part1', 0);
        await cdp.js(`(() => {
            const origPrep = window.sceneDirector.prepare;
            window.sceneDirector.prepare = () => { throw new Error('Simulated sync prepare error'); };
            window.__t5_origPrep = origPrep;
        })()`);
        await cdp.js(`document.querySelectorAll('#choices-grid button')[0].click()`);
        await delay(80);
        const syncRec = await cdp.js(`({
            animating: window.app.animating,
            busy: document.getElementById('svg-stage-wrapper').getAttribute('aria-busy'),
            btnsDisabled: [...document.querySelectorAll('#choices-grid button')].map(b => b.disabled),
            status: document.getElementById('scene-status').textContent.trim()
        })`);
        assert.equal(cdp.gate.exceptions.length, 0, 'Sync startPlayback() throw must not escape uncaught');
        assert.equal(syncRec.animating, false);
        assert.equal(syncRec.busy, 'false');
        assert.deepEqual(syncRec.btnsDisabled, [false, false]);
        assert.equal(syncRec.status, 'Choose an action to see what happens.');
        cdp.gate.reset();

        // 3. Rapid mid-playback switches (to Deck II, Hub, Dossier)
        await bootAndLaunch(COMPENDIUM_PATH, 'part1', 0);
        await cdp.js(`document.querySelectorAll('#choices-grid button')[0].click()`);
        await delay(150);
        await cdp.js(`document.getElementById('dock-part2').click()`);
        await delay(2500);
        const afterSwitchP2 = await cdp.js(`({
            scen: window.__compendium3d()?.activeScenario,
            recKeys: Object.keys(window.app.records),
            animating: window.app.animating,
            busy: document.getElementById('svg-stage-wrapper').getAttribute('aria-busy')
        })`);
        assert.equal(afterSwitchP2.scen, 'p2_1');
        assert.deepEqual(afterSwitchP2.recKeys, []);
        assert.equal(afterSwitchP2.animating, false);
        assert.equal(afterSwitchP2.busy, 'false');

        // 4. Pre-preload switch (assetsReady === false): click Option A then immediately switch to Deck II
        await cdp.navigate(COMPENDIUM_PATH);
        await cdp.js(`(() => {
            window.app.startDeck('part1', 0);
            document.querySelectorAll('#choices-grid button')[0].click();
            document.getElementById('dock-part2').click();
        })()`);
        await cdp.until(`window.__compendium3d()?.activeScenario === 'p2_1' && window.__compendium3d()?.loadedModels?.length === 22`, timeoutMs);
        await delay(2500);
        const preRes = await cdp.js(`({
            scen: window.__compendium3d()?.activeScenario,
            recKeys: Object.keys(window.app.records),
            animating: window.app.animating
        })`);
        assert.equal(preRes.scen, 'p2_1');
        assert.deepEqual(preRes.recKeys, []);
        assert.equal(preRes.animating, false);
        cdp.assertCleanGate('T5.7');
    });

    await check('T5.8 #btn-prev-case boundary disabled at index 0 & direct backward click navigation', async () => {
        cdp.gate.reset();
        await bootAndLaunch(COMPENDIUM_PATH, 'part1', 0);
        const at0 = await cdp.js(`(() => {
            const disabled = document.getElementById('btn-prev-case').disabled;
            window.app.prevScenario();
            return { disabled, scen: window.__compendium3d()?.activeScenario };
        })()`);
        assert.equal(at0.disabled, true);
        assert.equal(at0.scen, 'p1_1');

        await cdp.js(`document.getElementById('btn-next-case').click()`);
        await cdp.until(`window.__compendium3d()?.activeScenario === 'p1_2'`, timeoutMs);
        await cdp.js(`document.getElementById('btn-next-case').click()`);
        await cdp.until(`window.__compendium3d()?.activeScenario === 'p1_3'`, timeoutMs);

        const prevDisabledAt2 = await cdp.js(`document.getElementById('btn-prev-case').disabled`);
        assert.equal(prevDisabledAt2, false);

        await cdp.js(`document.getElementById('btn-prev-case').click()`);
        await cdp.until(`window.__compendium3d()?.activeScenario === 'p1_2'`, timeoutMs);
        await cdp.js(`document.getElementById('btn-prev-case').click()`);
        await cdp.until(`window.__compendium3d()?.activeScenario === 'p1_1'`, timeoutMs);

        const backAt0 = await cdp.js(`document.getElementById('btn-prev-case').disabled`);
        assert.equal(backAt0, true);
        cdp.assertCleanGate('T5.8');
    });

    await check('T5.9 copyDossierReport() double-click label restoration & clipboard rejection fallback (Bug #3)', async () => {
        cdp.gate.reset();
        await cdp.navigate(COMPENDIUM_PATH);
        await cdp.js(`document.getElementById('dock-dossier').click()`);
        await cdp.until(`!document.getElementById('view-dossier').classList.contains('hidden')`, timeoutMs);

        // Rapid double-click 100ms apart
        await cdp.js(`document.getElementById('copy-report-btn').click()`);
        await delay(100);
        await cdp.js(`document.getElementById('copy-report-btn').click()`);
        await delay(2450);

        const labelAfter = await cdp.js(`document.getElementById('copy-report-btn').textContent.trim().toLowerCase()`);
        assert.equal(labelAfter, 'copy your portrait', `Expected reverted label after double-click, got "${labelAfter}"`);

        // Failing execCommand + rejecting navigator.clipboard.writeText
        await cdp.js(`(() => {
            document.execCommand = () => { throw new Error('execCommand blocked'); };
            Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: { writeText: () => Promise.reject(new Error('clipboard denied')) }
            });
            document.getElementById('copy-report-btn').click();
        })()`);
        await delay(100);
        cdp.assertCleanGate('T5.9');
    });

    runner.printSummary();
    return runner.results;
}

// ============================================================================
// MAIN
// ============================================================================

async function main() {
    const opts = parseCliArgs(process.argv.slice(2));
    const allResults = [];

    if (opts.suite === 'node' || opts.suite === 'all') {
        console.log('\n--- Running Tier 5 Suite 1: Node ESM GLB Loader White-Box Tests ---');
        allResults.push(...(await runNodeGlbSuite()));
    }

    if (opts.suite === 'browser' || opts.suite === 'all') {
        let serverInfo = null;
        let chromeInfo = null;
        let cdp = null;
        try {
            let baseUrl = opts.url;
            let serverState = { failAllGlbs: false, mockTramRequests: 0 };
            if (!baseUrl) {
                serverInfo = await startTier5Server(REPO_ROOT);
                baseUrl = serverInfo.baseUrl;
                serverState = serverInfo.state;
            }
            let cdpPort = opts.cdpPort;
            if (!cdpPort) {
                chromeInfo = await launchEphemeralChrome();
                cdpPort = chromeInfo.port;
            }
            cdp = await connectCdp(cdpPort, baseUrl, opts.timeoutMs);

            console.log('\n--- Running Tier 5 Suite 2A: Chrome SwiftShader Engine & 20-Scene White-Box Tests ---');
            allResults.push(...(await runBrowserEngineSuite(cdp, baseUrl, serverState)));

            console.log('\n--- Running Tier 5 Suite 2B: Live Compendium App Adversarial Edge Tests ---');
            allResults.push(...(await runBrowserAppSuite(cdp, baseUrl, serverState, opts.timeoutMs)));
        } finally {
            if (cdp) cdp.close();
            if (chromeInfo) await chromeInfo.cleanup();
            if (serverInfo) serverInfo.server.close();
        }
    }

    const total = allResults.length;
    const passed = allResults.filter((r) => r.passed).length;
    const failed = total - passed;
    console.log(`============================================================`);
    console.log(`TIER 5 TOTAL: ${passed}/${total} passed, ${failed} failed`);
    console.log(`============================================================`);
    process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
    console.error(`FATAL: ${err && err.stack ? err.stack : err}`);
    process.exit(1);
});
