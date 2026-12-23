// KTX2 (UASTC) + Meshopt 压缩 VRM / GLB。
// 用法：node scripts/compress-assets.mjs <输入.vrm> [输出.vrm]   默认输出 public/assets/compressed/<同名>
//
// 直接改 GLB 容器而不经过 gltf-transform：它不认识 VRM / VRMC_* / springBone 扩展，读写一遍就丢了。
// 这里除贴图来源与 bufferView 存放方式外，JSON 一个字段都不动。
import { fork } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';

const COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
/** 名字像数据表的贴图不做有损压缩：块压缩会在 Ramp 色阶、SDF 阈值、ID 边界上产生可见错误 */
const LOSSLESS_NAME = /ramp|sdf|mask|(^|[_-])id($|[_-])|lut/i;

// ── 子进程：编码单张贴图 ──
async function encodeWorker() {
  const [{ encodeToKTX2 }, { default: sharp }] = await Promise.all([import('ktx2-encoder'), import('sharp')]);
  const imageDecoder = async (b) => {
    const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(data), width: info.width, height: info.height };
  };
  process.on('message', async ({ id, png, usage, mips }) => {
    try {
      const out = await encodeToKTX2(new Uint8Array(Buffer.from(png, 'base64')), {
        imageDecoder, isUASTC: true, needSupercompression: true, generateMipmap: mips, isKTX2File: true,
        uastcLDRQualityLevel: 2, enableRDO: false, // 不开 RDO：高 RDO 会让打包通道互相串色
        isSetKTX2SRGBTransferFunc: usage === 'color', isPerceptual: usage === 'color', isNormalMap: usage === 'normal',
      });
      process.send({ id, ktx: Buffer.from(out).toString('base64') });
    } catch (e) { process.send({ id, error: String(e?.message ?? e) }); }
  });
  process.send({ ready: true });
}

async function encodeAll(jobs) {
  const out = new Map(); let next = 0;
  const n = Math.min(jobs.length, Math.max(1, availableParallelism()));
  await Promise.all(Array.from({ length: n }, () => new Promise((ok, no) => {
    const w = fork(fileURLToPath(import.meta.url), ['--worker'], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const feed = () => { if (next < jobs.length) w.send(jobs[next++]); else { w.kill(); ok(); } };
    w.on('error', no);
    w.on('message', (m) => {
      if (m.error) { w.kill(); return no(new Error(`贴图 ${m.id}: ${m.error}`)); }
      if (m.ktx) out.set(m.id, Buffer.from(m.ktx, 'base64'));
      feed();
    });
  })));
  return out;
}

/** image 下标 → 用途集合。VRM1 的 MToon 与 VRM0 的 materialProperties 都要看 */
export function textureUsage(json) {
  const use = new Map();
  const mark = (tex, u) => { const s = json.textures?.[tex]?.source; if (s !== undefined) (use.get(s) ?? use.set(s, new Set()).get(s)).add(u); };
  const kind = (key) => (/normal|bump/i.test(key) ? 'normal' : /shift|width|mask|occlusion|roughness|grading|thickness/i.test(key) ? 'data' : 'color');
  const walk = (o, key) => {
    if (!o || typeof o !== 'object') return;
    if (/Texture$/.test(key) && Number.isInteger(o.index)) mark(o.index, kind(key));
    for (const [k, v] of Object.entries(o)) walk(v, k);
  };
  (json.materials ?? []).forEach((m) => walk(m, ''));
  for (const p of json.extensions?.VRM?.materialProperties ?? []) for (const [k, t] of Object.entries(p.textureProperties ?? {})) mark(t, kind(k));
  return use;
}

export function readGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('不是 GLB / VRM 文件');
  const n = buf.readUInt32LE(12);
  return { json: JSON.parse(buf.subarray(20, 20 + n).toString()), bin: buf.subarray(28 + n) };
}
const pad = (b, c) => Buffer.concat([b, Buffer.alloc(-b.length & 3, c)]);
export function writeGlb(json, bin) {
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20), b = pad(bin, 0), h = Buffer.alloc(20), h2 = Buffer.alloc(8);
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + b.length, 8); h.writeUInt32LE(j.length, 12); h.writeUInt32LE(0x4e4f534a, 16);
  h2.writeUInt32LE(b.length, 0); h2.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([h, j, h2, b]);
}

export async function compress(input) {
  await MeshoptEncoder.ready;
  const { json, bin } = readGlb(input);
  if (json.buffers.length !== 1 || json.buffers[0].uri) throw new Error('只支持单个内嵌 buffer 的文件');
  const view = (i) => { const v = json.bufferViews[i], o = v.byteOffset ?? 0; return bin.subarray(o, o + v.byteLength); };

  // ── 贴图 ──
  // 源采样器不用 mipmap 的贴图不额外生成，否则远处采样结果会变
  const flat = new Set((json.textures ?? []).filter((t) => [9728, 9729].includes(json.samplers?.[t.sampler]?.minFilter)).map((t) => t.source));
  const usage = textureUsage(json), report = [], jobs = [];
  (json.images ?? []).forEach((im, i) => {
    const u = usage.get(i), why = !u ? '不是材质贴图（缩略图）' : u.has('data') ? '数据 / 遮罩' : u.size > 1 ? `用途冲突 ${[...u]}` : LOSSLESS_NAME.test(im.name ?? '') ? '名称属于禁压名单' : '';
    if (why) report.push({ image: im.name, action: `保留原图：${why}` });
    else jobs.push({ id: i, png: view(im.bufferView).toString('base64'), usage: [...u][0], mips: !flat.has(i) });
  });
  const ktx = await encodeAll(jobs), replaced = new Map();
  for (const { id, usage: u } of jobs) {
    const im = json.images[id];
    report.push({ image: im.name, action: `UASTC (${u})`, before: view(im.bufferView).length, after: ktx.get(id).length });
    im.mimeType = 'image/ktx2';
    replaced.set(im.bufferView, ktx.get(id));
  }
  for (const t of json.textures ?? []) if (ktx.has(t.source)) {
    t.extensions = { ...t.extensions, KHR_texture_basisu: { source: t.source } };
    delete t.source;
  }

  // ── 网格：Meshopt 无损模式（不量化、不加滤波器），自定义属性与 morph 逐字节还原 ──
  const users = json.bufferViews.map(() => []);
  const index = new Set();
  for (const m of json.meshes ?? []) for (const p of m.primitives) if (p.indices !== undefined && (p.mode ?? 4) === 4) index.add(p.indices);
  json.accessors.forEach((a, i) => { if (a.bufferView !== undefined) users[a.bufferView].push(i); if (a.sparse) for (const s of [a.sparse.indices, a.sparse.values]) users[s.bufferView].push(-1); });

  const chunks = []; let off = 0, fallback = 0, raw = 0, packed = 0;
  const push = (b) => { const o = off; chunks.push(pad(Buffer.from(b), 0)); off += chunks.at(-1).length; return o; };
  json.bufferViews.forEach((v, i) => {
    const src = replaced.get(i) ?? view(i), acc = users[i];
    const size = acc.includes(-1) || !acc.length ? 0 : COMP[json.accessors[acc[0]].componentType] * NUM[json.accessors[acc[0]].type];
    const same = acc.every((a) => a >= 0 && COMP[json.accessors[a].componentType] * NUM[json.accessors[a].type] === size);
    const isIndex = acc.length && acc.every((a) => index.has(a)), stride = v.byteStride ?? size, count = src.length / stride;
    const ok = size && (same || v.byteStride) && Number.isInteger(count) && (isIndex ? count % 3 === 0 && stride >= 2 : stride % 4 === 0 && stride <= 256);
    let enc = null;
    if (ok) {
      const mode = isIndex ? 'TRIANGLES' : 'ATTRIBUTES';
      enc = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(src), count, stride, mode);
      if (enc.length < src.length) {
        raw += src.length; packed += enc.length;
        const byteOffset = push(enc);
        Object.assign(v, { buffer: 1, byteOffset: fallback, byteLength: src.length, extensions: { ...v.extensions, EXT_meshopt_compression: { buffer: 0, byteOffset, byteLength: enc.length, byteStride: stride, mode, count } } });
        fallback += (src.length + 3) & ~3;
        return;
      }
    }
    v.byteOffset = push(src); v.byteLength = src.length;
  });
  json.buffers = [{ byteLength: off }, ...(fallback ? [{ byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }] : [])];
  const add = (e) => { for (const k of ['extensionsUsed', 'extensionsRequired']) json[k] = [...new Set([...(json[k] ?? []), e])]; };
  if (ktx.size) add('KHR_texture_basisu');
  if (fallback) add('EXT_meshopt_compression');
  return { glb: writeGlb(json, Buffer.concat(chunks)), report, geometry: { raw, packed } };
}

if (process.argv[2] === '--worker') await encodeWorker();
else if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const [, , src, dst = `public/assets/compressed/${basename(src ?? '')}`] = process.argv;
  if (!src) { console.error('用法：node scripts/compress-assets.mjs <输入.vrm> [输出.vrm]'); process.exit(1); }
  if (resolve(src) === resolve(dst)) throw new Error('不允许覆盖源文件');
  const input = readFileSync(src), t = Date.now(), r = await compress(input), kb = (n) => `${(n / 1024).toFixed(0)}KB`;
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, r.glb);
  for (const x of r.report) console.log(`  ${(x.image ?? '?').padEnd(24)} ${x.action}${x.after ? `  ${kb(x.before)} → ${kb(x.after)}` : ''}`);
  console.log(`  网格 ${kb(r.geometry.raw)} → ${kb(r.geometry.packed)}（无损）`);
  console.log(`${dst}: ${kb(input.length)} → ${kb(r.glb.length)}，用时 ${((Date.now() - t) / 1000).toFixed(0)}s`);
}
