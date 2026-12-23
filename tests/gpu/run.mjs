// GPU 门禁：真实 WebGPU 渲染 + HDR 缓冲读回断言。用法：npm run test:gpu [-- suite ...]
import { frame, shot, start } from './harness.mjs';

const W = 256, H = 256; // 宽 256 → 行字节天然对齐
const FACE = 1, SKIN = 2, CLOTH = 8, OUTLINE = 15;

/** 渲染一帧并在页面内统计各材质 ID 的 HDR 亮度 / 自发光 / 非有限值 */
async function stats(page, cfg) {
  await frame(page, { sceneOnly: true, ...cfg });
  return page.evaluate(async ([W, H]) => {
    const { engine } = window.__app, rt = engine.pipeline.opaque;
    const half = (h) => {
      const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
      return e === 31 ? (f ? NaN : s * Infinity) : e ? s * 2 ** (e - 15) * (1 + f / 1024) : s * 2 ** -14 * (f / 1024);
    };
    const c = await engine.renderer.readRenderTargetPixelsAsync(rt, 0, 0, W, H, 0);
    const e = await engine.renderer.readRenderTargetPixelsAsync(rt, 0, 0, W, H, 2);
    if (!(c instanceof Uint16Array) || c.length < W * H * 4) throw new Error(`读回格式异常 ${c.constructor.name} ${c.length}`);
    const ids = {}; let bad = 0;
    for (let i = 0; i < W * H * 4; i += 4) {
      const p = [c[i], c[i + 1], c[i + 2], e[i], e[i + 1], e[i + 2]].map(half);
      if (!p.every(Number.isFinite)) { bad++; continue; }
      const id = Math.round(half(e[i + 3]) * 16), y = 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
      const s = (ids[id] ??= { n: 0, sum: 0, max: 0, min: 1e9, emissive: 0, ys: [], rb: [] });
      s.n++; s.sum += y; s.max = Math.max(s.max, y); s.min = Math.min(s.min, y); s.emissive += p[3] + p[4] + p[5]; s.ys.push(y); s.rb.push(p[0] / Math.max(p[2], 1e-4));
    }
    for (const s of Object.values(ids)) { const med = (a) => a.sort((x, y) => x - y)[a.length >> 1]; s.mean = s.sum / s.n; s.median = med(s.ys); s.warm = med(s.rb); delete s.ys; delete s.rb; }
    return { ids, bad };
  }, [W, H]);
}

/** 五联球球面等距采样，近似 gamma 后的颜色向量。整帧一次读回（768×8 字节，行天然 256 对齐） */
const grayBalls = (page) => page.evaluate(async () => {
  const { engine } = window.__app, out = {}, G = 15, W = 768, H = 384;
  const from = (h) => { const e = (h >> 10) & 31, f = h & 1023; return e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024); };
  const px = await engine.renderer.readRenderTargetPixelsAsync(engine.pipeline.opaque, 0, 0, W, H, 0);
  const meshes = [];
  engine.scene.traverse((o) => { if (/^ball-(skin|metal|stocking|patent|cloth)$/.test(o.name) && o.position.x > 0) meshes.push(o); });
  for (const o of meshes) {
    const c = o.getWorldPosition(o.position.clone()), e = c.clone(); e.y += o.geometry.parameters.radius;
    c.project(engine.camera); e.project(engine.camera);
    const r = Math.abs(e.y - c.y) * 0.5 * H * 0.92, x = (c.x * 0.5 + 0.5) * W, y = (0.5 - c.y * 0.5) * H, v = [];
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const u = (i / (G - 1)) * 2 - 1, w = (j / (G - 1)) * 2 - 1;
      if (u * u + w * w > 1) continue;
      const p = (Math.round(y + w * r) * W + Math.round(x + u * r)) * 4;
      v.push(...[0, 1, 2].map((k) => Math.min(1.5, from(px[p + k])) ** (1 / 2.2)));
    }
    out[o.name.slice(5)] = v;
  }
  return out;
});

let failed = 0;
const lines = [];
const check = (name, ok, detail) => { if (!ok) failed++; lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
const f3 = (x) => x.toFixed(4);
const clean = (name, errors) => check(`${name}: 控制台干净`, errors.length === 0, errors.length ? [...new Set(errors)][0].slice(0, 200) : '');

async function turn(open, model, sdf) {
  const { page } = await open(`model=${model}&sdf=${sdf}`, [W, H]);
  const tag = `${model}${sdf === 'none' ? '(程序化)' : ''}`;
  await stats(page, { preset: 'classic', view: ['face', 0] });
  const y = [];
  for (let a = 0; a < 360; a += 5) y.push((await stats(page, { light: { az: a, el: 25 } })).ids[FACE].mean);
  const N = y.length, at = (i) => y[(i + N) % N];
  const d1 = Math.max(...y.map((_, i) => Math.abs(at(i + 1) - y[i])));
  const d2 = Math.max(...y.map((_, i) => Math.abs(at(i + 1) - 2 * y[i] + at(i - 1))));
  if (process.env.CURVE) lines.push('      ' + y.map((v, i) => `${i * 5}:${v.toFixed(3)}`).join(' '));
  const loop = (await stats(page, { light: { az: 360 } })).ids[FACE].mean;
  check(`${tag} 转光一阶差分 < 0.04`, d1 < 0.04, `max=${f3(d1)} @${y.findIndex((_, i) => Math.abs(at(i + 1) - y[i]) === d1) * 5}°  亮度范围 ${f3(Math.min(...y))}~${f3(Math.max(...y))}`);
  check(`${tag} 转光二阶差分 < 0.025`, d2 < 0.025, `max=${f3(d2)}`);
  check(`${tag} 转光首尾闭环 < 1e-3`, Math.abs(loop - y[0]) < 1e-3, f3(Math.abs(loop - y[0])));
  }

const suites = {
  async presets(open) {
    for (const model of ['pixiv-sample', 'seed-san', 'alicia']) {
      const { page, errors } = await open(`model=${model}`, [W, H]);
      let bad = 0, face = 0, n = 0;
      for (const preset of ['noon', 'classic', 'rim', 'back', 'neon']) {
        const s = await stats(page, { preset, view: ['bust', 20] });
        bad += s.bad; n += s.ids[FACE]?.n ?? 0; face = Math.max(face, s.ids[FACE]?.max ?? 9);
      }
      check(`${model}: 5 预设零 NaN/Inf`, bad === 0 && n > 500, `bad=${bad} 脸部像素=${n}`);
      check(`${model}: 脸部 HDR 亮度 ≤ 0.98`, face <= 0.98, `max=${f3(face)}`);
      const real = errors.filter((e) => !e.includes('robo_face')); // three-vrm 对被替换材质的无害提示
      clean(model, real);
      await page.close();
    }
  },
  async turntable(open) {
    // MODEL=.. SDF=/xx.png|none 可单独指定
    // 自带手绘 SDF 的角色 + 程序化阈值场（无 SDF 的角色都走它）
    const runs = process.env.MODEL ? [[process.env.MODEL, process.env.SDF ?? '']] : [['pixiv-sample', ''], ['pixiv-sample', 'none']];
    await Promise.all(runs.map(([m, sdf]) => turn(open, m, sdf)));
  },

  async extremes(open) {
    const { page } = await open('', [W, H]);
    const w = await stats(page, { preset: 'classic', view: ['bust', 0], light: { intensity: 3.5 } });
    const leak = [FACE, SKIN, CLOTH].reduce((s, id) => s + (w.ids[id]?.emissive ?? 0), 0);
    check('LT-04 白衣强光：脸/皮肤/布料自发光 = 0', leak === 0 && w.ids[CLOTH].n > 500, `sum=${leak} 布料像素=${w.ids[CLOTH].n}`);
    const b = await stats(page, { preset: 'back', view: ['face', 0], light: { ibl: 0.15 } });
    check('LT-07 逆光脸部平均亮度 ≥ 0.08', b.ids[FACE].mean >= 0.08, `mean=${f3(b.ids[FACE].mean)}`);
    for (const d of [0.5, 12]) {
      const s = await stats(page, { preset: 'classic', view: [d < 1 ? 'face' : 'full', 0, d], u: { pxScale: 1 } });
      const body = Object.entries(s.ids).reduce((t, [id, v]) => t + (+id > 0 && +id < OUTLINE ? v.n : 0), 0);
      const r = (s.ids[OUTLINE]?.n ?? 0) / body;
      check(`LT-03 ${d}m 描边存在且未吞没角色`, r > 0.005 && r < 0.5, `描边/本体=${f3(r)}`);
    }
  },
  async chart(open) {
    const { page, errors } = await open('mode=lookdev', [640, 384]);
    await frame(page, { view: ['full', 0, 4.6] });
    const err = await page.evaluate(async () => {
      const { engine } = window.__app;
      const pts = [];
      engine.scene.traverse((o) => { if (o.name.startsWith('macbeth')) pts.push([o.getWorldPosition(o.position.clone()).project(engine.camera), o.material.color.clone()]); });
      let worst = 0;
      const from = (h) => { const e = (h >> 10) & 31, f = h & 1023; return e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024); };
      const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255;
      for (const [p, c] of pts) {
        const px = await engine.renderer.readRenderTargetPixelsAsync(engine.pipeline.opaque, Math.round((p.x * 0.5 + 0.5) * 640), Math.round((0.5 - p.y * 0.5) * 384), 1, 1, 0);
        [c.r, c.g, c.b].forEach((v, i) => { worst = Math.max(worst, Math.abs(srgb(v) - srgb(from(px[i])))); });
      }
      return { worst, n: pts.length };
    });
    check('M0 色卡 Unlit 误差 ≤ 1/255', err.n === 24 && err.worst <= 1, `max=${err.worst.toFixed(3)} (${err.n} 色)`);
    clean('标定场', errors);
  },
  async seam(open) {
    // 灰模消掉贴图差异，只比较光照：正背光时脸与裸露皮肤都在暗部，亮度与色调必须一致
    await Promise.all(['pixiv-sample', 'seed-san', 'alicia'].map(async (model) => {
      const { page } = await open(`model=${model}`, [W, H]);
      const s = await stats(page, { preset: 'back', view: ['bust', 0], u: { gray: 1 } });
      const a = s.ids[FACE], b = s.ids[SKIN];
      const jump = Math.abs(a.median / b.median - 1), tone = Math.abs(a.warm / b.warm - 1);
      check(`M2 ${model} 脸/脖子亮度跳变 < 8%`, b.n > 100 && jump < 0.08 && tone < 0.08, `亮度 ${(jump * 100).toFixed(1)}% 色调 ${(tone * 100).toFixed(1)}% 皮肤像素=${b.n}`);
      await page.close();
    }));
  },
  async gray(open) {
    // LT-05：统一灰 Albedo 后，五类材质仅凭光照响应就要能两两区分
    const { page } = await open('mode=lookdev', [768, 384]);
    await frame(page, { sceneOnly: true, preset: 'classic', view: ['full', 0, 4.6], u: { gray: 1 } });
    const balls = await grayBalls(page);
    const n = Object.keys(balls), pairs = [];
    for (let i = 0; i < n.length; i++) for (let j = i + 1; j < n.length; j++) {
      const a = balls[n[i]], b = balls[n[j]];
      pairs.push([`${n[i]}-${n[j]}`, Math.sqrt(a.reduce((s, x, k) => s + (x - b[k]) ** 2, 0) / a.length)]);
    }
    pairs.sort((a, b) => a[1] - b[1]);
    check('LT-05 灰模五材质两两可分（RMS > 0.08）', n.length === 5 && pairs[0][1] > 0.08, pairs.slice(0, 4).map(([k, d]) => `${k}=${d.toFixed(3)}`).join(' '));
  },
  async webgl2(open) {
    const [a, b] = await Promise.all([open('', [W, H]), open('forceWebGL=1', [W, H])]);
    const s = await Promise.all([a, b].map(({ page }) => stats(page, { preset: 'classic', view: ['bust', 20] })));
    await Promise.all([shot(a.page, 'cmp_webgpu'), shot(b.page, 'cmp_webgl2')]);
    const diffs = [FACE, SKIN, 3, CLOTH].map((id) => Math.abs((s[0].ids[id]?.mean ?? 9) - (s[1].ids[id]?.mean ?? 0)));
    check('LT-08 WebGL2 降级：实际后端为 WebGL2', b.webgpu === false, '');
    check('LT-08 各材质平均亮度与 WebGPU 相差 < 0.02', Math.max(...diffs) < 0.02, diffs.map(f3).join(' '));
    clean('WebGL2', b.errors);
  },
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(suites);
const h = await start();
try {
  await Promise.all(names.map(async (n) => {
    const t = Date.now();
    try { await suites[n](h.open); } catch (e) { check(n, false, String(e.stack ?? e).slice(0, 600)); }
    lines.push(`      ${n} 用时 ${((Date.now() - t) / 1000).toFixed(0)}s`);
  }));
} finally { await h.close(); }
console.log(lines.join('\n'));
console.log(failed ? `\n${failed} 项未通过` : '\n全部通过');
process.exit(failed ? 1 : 0);
