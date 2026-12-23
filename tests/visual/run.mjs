// 视觉回归：渲染固定机位 → NVIDIA FLIP 比对 tests/visual/golden。
// npm run test:visual            比对（报告在 tests/visual/out）
// npm run test:visual -- --update 重新生成基线；提交前必须人工看过新图
// npm run test:visual -- --cross  用跨硬件/驱动门槛（VERIFICATION 4.2）
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { frame, start } from '../gpu/harness.mjs';

const update = process.argv.includes('--update'), cross = process.argv.includes('--cross');
const here = new URL('./', import.meta.url).pathname, dir = `${here}${update ? 'golden' : 'out'}/`;
// 只用允许再分发的模型：pixiv 示例、Seed-san (c) VirtualCast, Inc.、Khronos glTF Sample Assets（CC-BY 4.0 / CC0）。
// Alicia 的截图不入库
const seed = 'model=seed-san', pixiv = 'model=pixiv-sample';

/** 每组共用一个页面，按顺序渲染；每个视图写全自己依赖的状态 */
const groups = [
  { q: seed, views: {
    'lt01-noon': { preset: 'noon', view: ['bust', 35] },
    'lt01-neon': { preset: 'neon', view: ['bust', 35] },
    'lt03-near': { preset: 'rim', view: ['face', 0, 0.5] },
    'lt03-far': { preset: 'rim', view: ['full', 0, 12] },
  } },
  { q: pixiv, views: {
    'lt02-az45': { preset: 'classic', view: ['face', 0], light: { az: 45, el: 25 } },
    'lt02-az90': { light: { az: 90, el: 25 } },
    'lt02-az225': { light: { az: 225, el: -15 } },
    'lt02-az330': { light: { az: 330, el: 65 } },
    'lt04-white': { preset: 'classic', view: ['bust', 0], light: { intensity: 3.5 } },
    'lt06-left': { preset: 'classic', view: ['eye', -45, 0.6], light: { az: 0, el: 50 } },
    'lt06-right': { view: ['eye', 45, 0.6], light: { az: 0, el: 0 } },
    'lt07-back': { preset: 'back', view: ['face', 0], light: { ibl: 0.15 } },
  } },
  { q: 'mode=lookdev', size: [640, 384], views: {
    'lookdev': { preset: 'classic', view: ['full', 0, 4.6] },
    'lt05-gray': { u: { gray: 1 } },
  } },
  { q: seed, views: Object.fromEntries([1, 2, 5, 7, 11].map((d) =>
    [`lt08-debug${String(d).padStart(2, '0')}`, { preset: 'classic', view: ['bust', 20], debug: d }])) },
  ...[['pbr01', 'MetalRoughSpheres', 4], ['pbr02', 'NormalTangentMirrorTest', 2.6], ['pbr04', 'ClearCoatTest', 3], ['pbr05', 'CompareSheen', 2.6], ['pbr06', 'AnisotropyStrengthTest', 3], ['pbr07', 'TransmissionTest', 2.6]]
    .map(([n, asset, d]) => ({ q: `mode=pbr&asset=${asset}`, views: { [n]: { preset: 'classic', look: [0, 1, d, 0, 1, 0], u: { outlinePx: 0 } } } })),
  { q: 'forceWebGL=1&mode=pbr&asset=TransmissionTest', views: { 'pbr07-webgl2': { preset: 'classic', look: [0, 1, 2.6, 0, 1, 0], u: { outlinePx: 0 } } } },
  { q: 'forceWebGL=1&' + pixiv, views: { 'lt08-webgl2': { preset: 'classic', view: ['bust', 20] } } },
];

rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const h = await start();
try {
  const queue = [...groups];
  const next = async () => {
    const { q, size = [384, 384], views } = queue.shift();
    const { page, errors } = await h.open(q, size);
    await page.addStyleTag({ content: '#status { display: none }' }); // 系统字体因机器而异
    for (const [name, cfg] of Object.entries(views)) {
      await frame(page, cfg);
      await frame(page); // 首帧里新建的环境贴图、阴影到第二帧才稳定
      await page.screenshot({ path: `${dir}${name}.png`, timeout: 120000 });
    }
    const real = errors.filter((e) => !e.includes('robo_face'));
    if (real.length) throw new Error(`${q}: ${real[0]}`);
    await page.close();
  };
  // 软件渲染吃 CPU，同时最多 4 页
  await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await next(); }));
  writeFileSync(`${dir}env.json`, JSON.stringify({ chromium: h.browser.version(), adapter: 'swiftshader' }, null, 2) + '\n');
} finally { await h.close(); }

if (update) { console.log(`基线已写入 ${dir}，请逐张看过再提交`); process.exit(0); }
const r = spawnSync(process.env.PYTHON ?? 'python3', [`${here}flip.py`, ...(cross ? ['--cross'] : [])], { stdio: 'inherit' });
process.exit(r.status ?? 1);
