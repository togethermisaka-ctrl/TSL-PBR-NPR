// GPU 门禁：真实 WebGPU 渲染 + HDR 缓冲读回断言。用法：npm run test:gpu [-- suite ...]
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { frame, shot, start } from './harness.mjs';
import { pbr } from './pbr.mjs';
import { cross } from './cross.mjs';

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
    // 外轮廓连续性：与背景相邻的位置，挨着的是描边还是直接露出本体
    const id = Array.from({ length: W * H }, (_, p) => Math.round(half(e[p * 4 + 3]) * 16));
    let bare = 0, inked = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const p = y * W + x; if (id[p]) continue;
      const near = [id[p - 1], id[p + 1], id[p - W], id[p + W]];
      if (near.includes(15)) inked++; else if (near.some(Boolean)) bare++;
    }
    return { ids, bad, gap: bare / Math.max(1, bare + inked) };
  }, [W, H]);
}

/** 五联球球面等距采样，近似 gamma 后的颜色向量。整帧一次读回（768×8 字节，行天然 256 对齐） */
const grayBalls = (page) => page.evaluate(async () => {
  const { engine } = window.__app, out = {}, G = 15, W = 768, H = 384;
  const from = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 31 ? NaN : s * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024)); };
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
  const { page, errors } = await open(`model=${model}&sdf=${sdf}`, [W, H]);
  const tag = `${model}${sdf === 'none' ? '(程序化)' : ''}`;
  await stats(page, { preset: 'classic', view: ['face', 0] });
  const y = []; let bad = 0;
  for (let a = 0; a < 360; a += 5) { const s = await stats(page, { light: { az: a, el: 25 } }); bad += s.bad; y.push(s.ids[FACE].mean); }
  const N = y.length, at = (i) => y[(i + N) % N];
  const d1 = Math.max(...y.map((_, i) => Math.abs(at(i + 1) - y[i])));
  const d2 = Math.max(...y.map((_, i) => Math.abs(at(i + 1) - 2 * y[i] + at(i - 1))));
  if (process.env.CURVE) lines.push('      ' + y.map((v, i) => `${i * 5}:${v.toFixed(3)}`).join(' '));
  const loop = (await stats(page, { light: { az: 360 } })).ids[FACE].mean;
  check(`${tag} 转光一阶差分 < 0.04`, d1 < 0.04, `max=${f3(d1)} @${y.findIndex((_, i) => Math.abs(at(i + 1) - y[i]) === d1) * 5}°  亮度范围 ${f3(Math.min(...y))}~${f3(Math.max(...y))}`);
  check(`${tag} 转光二阶差分 < 0.025`, d2 < 0.025, `max=${f3(d2)}`);
  check(`${tag} 转光首尾闭环 < 1e-3`, Math.abs(loop - y[0]) < 1e-3, f3(Math.abs(loop - y[0])));
  // 正对照：脸完全不响应光照时上面三条也会通过
  check(`${tag} 正面光比背光亮，差 > 0.1，全程零 NaN/Inf`, y[0] - y[N / 2] > 0.1 && bad === 0, `正面 ${f3(y[0])} 背面 ${f3(y[N / 2])} bad=${bad}`);
  clean(`${tag} 转光`, errors.filter((e) => !e.includes('robo_face')));
  await page.close();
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
    const runs = process.env.MODEL ? [[process.env.MODEL, process.env.SDF ?? '']] : [['pixiv-sample', ''], ['pixiv-sample', 'none'], ['seed-san', ''], ['alicia', 'none']];
    await Promise.all(runs.map(([m, sdf]) => turn(open, m, sdf)));
  },

  async extremes(open) {
    const { page, errors } = await open('', [W, H]);
    const w = await stats(page, { preset: 'classic', view: ['bust', 0], light: { intensity: 3.5 } });
    const leak = [FACE, SKIN, CLOTH].reduce((s, id) => s + (w.ids[id]?.emissive ?? 0), 0);
    check('LT-04 白衣强光：脸/皮肤/布料自发光 = 0', leak === 0 && w.ids[CLOTH].n > 500, `sum=${leak} 布料像素=${w.ids[CLOTH].n}`);
    // 正对照：把自发光整体清零也能通过上一条，所以发光件必须真的在发光
    const g = await stats(page, { preset: 'classic', view: ['eye', 0, 0.35] });
    check('LT-04 正对照：眼部高光写入自发光', (g.ids[6]?.n ?? 0) > 20 && g.ids[6].emissive / g.ids[6].n > 0.5, `像素=${g.ids[6]?.n ?? 0} 平均=${f3((g.ids[6]?.emissive ?? 0) / (g.ids[6]?.n || 1))}`);
    const b = await stats(page, { preset: 'back', view: ['face', 0], light: { ibl: 0.15 } });
    check('LT-07 逆光脸部平均亮度 ≥ 0.08', b.ids[FACE].mean >= 0.08, `mean=${f3(b.ids[FACE].mean)}`);
    for (const d of [0.5, 12]) {
      const s = await stats(page, { preset: 'classic', view: [d < 1 ? 'face' : 'full', 0, d], u: { pxScale: 1 } });
      const body = Object.entries(s.ids).reduce((t, [id, v]) => t + (+id > 0 && +id < OUTLINE ? v.n : 0), 0);
      const r = (s.ids[OUTLINE]?.n ?? 0) / body;
      check(`LT-03 ${d}m 描边存在且未吞没角色`, r > 0.005 && r < 0.5, `描边/本体=${f3(r)}`);
    }
    clean('极端条件', errors);
    // 连续性，用产品在这个画幅下的真实缩放 0.7。细线断成虚线时，外轮廓会露出本体；先用关掉下限的旧做法证明这条能查出断线
    for (const m of ['pixiv-sample', 'seed-san', 'alicia']) {
      const q = m === 'pixiv-sample' ? { page, errors: [] } : await h.open(`model=${m}`, [W, H]), v = { preset: 'classic', view: ['full', 0], light: { ibl: 1 } };
      if (m === 'pixiv-sample') {
        const old = (await stats(q.page, { ...v, u: { pxScale: 0.7, outlineMin: 0 } })).gap;
        check('LT-03 正对照：没有最小线宽时能查出断线', old > 0.15, `露边=${f3(old)}`);
      }
      const gap = (await stats(q.page, { ...v, u: { pxScale: 0.7, outlineMin: 2 } })).gap;
      check(`LT-03 ${m} 全身外轮廓连续（露边 < 0.15）`, gap < 0.15, `露边=${f3(gap)}`);
      clean(`${m} 描边`, q.errors.filter((e) => !e.includes('robo_face')));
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
      const from = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 31 ? NaN : s * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024)); };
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
  async compressed(open) {
    // KTX2 + Meshopt：几何逐字节一致、VRM 数据不丢、显存降幅 ≥ 65%（VERIFICATION M0）、画面误差受控
    const models = process.env.MODEL ? [process.env.MODEL] : ['pixiv-sample', 'seed-san', 'alicia'];
    for (const m of models) if (!existsSync(`public/assets/compressed/${m}.vrm`)) execFileSync('node', ['scripts/compress-assets.mjs', `public/assets/${m}.vrm`], { stdio: 'ignore' });
    await Promise.all(models.map(async (model) => {
      const { page, errors } = await open(`model=${model}`, [W, H]);
      const r = await page.evaluate(async ({ model, W, H }) => {
        const { engine } = window.__app, { textureBytes, sceneTextures } = await import('/src/engine/textureMemory.ts');
        const grab = async () => {
          const c = engine.character, geo = [], tex = sceneTextures(c.root);
          for (const { mesh } of c.parts) {
            const g = mesh.geometry, at = Object.entries(g.attributes).filter(([n]) => n !== 'aIris').map(([n, a]) => [n, a]);
            for (const [n, l] of Object.entries(g.morphAttributes)) l.forEach((a, i) => at.push([`${n}${i}`, a]));
            // 索引编码可能轮换三角形起点（绕序不变），先规范化
            const idx = []; for (let i = 0; i < g.index.count; i += 3) { const t = [0, 1, 2].map((k) => g.index.getX(i + k)), k = t.indexOf(Math.min(...t)); idx.push(t[k], t[(k + 1) % 3], t[(k + 2) % 3]); }
            geo.push(Object.fromEntries([...at.sort((a, b) => a[0] < b[0] ? -1 : 1).map(([n, a]) => { const v = []; for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) v.push(a.getComponent(i, c)); return [n, v.join()]; }), ['index', idx.join()]]));
          }
          await engine.applyPreset('classic'); engine.view('bust', 20); engine.step(0); engine.pipeline.renderScene();
          const px = await engine.renderer.readRenderTargetPixelsAsync(engine.pipeline.opaque, 0, 0, W, H, 0);
          const f = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 31 ? NaN : s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); };
          return {
            geo, kinds: c.parts.map((p) => p.kind).join(), springs: c.vrm.springBoneManager?.joints.size ?? 0, expr: c.vrm.expressionManager?.expressions.length ?? 0, constraints: c.vrm.nodeConstraintManager?.constraints.size ?? 0,
            meta: JSON.stringify(c.vrm.meta, (k, v) => (v instanceof Object && 'nodeName' in v ? undefined : /image|texture/i.test(k) ? undefined : v)),
            bytes: tex.reduce((s, t) => s + textureBytes(t), 0), formats: [...new Set(tex.map((t) => t.isCompressedTexture ? `压缩#${t.format}` : 'RGBA8'))].join(), n: tex.length,
            px: Array.from(px, f),
          };
        };
        const a = await grab(); await engine.load(`/assets/compressed/${model}.vrm`); const b = await grab();
        let d = 0, n = 0; for (let i = 0; i < a.px.length; i += 4) if (a.px[i + 3] > 0) { n += 3; for (let k = 0; k < 3; k++) d += Math.abs(Math.min(1, a.px[i + k]) ** (1 / 2.2) - Math.min(1, b.px[i + k]) ** (1 / 2.2)); }
        return { geo: JSON.stringify(a.geo) === JSON.stringify(b.geo), attrs: Object.keys(a.geo[0]).length, same: ['kinds', 'springs', 'expr', 'constraints', 'meta'].filter((k) => a[k] !== b[k]), springs: b.springs, expr: b.expr, a: a.bytes, b: b.bytes, fa: a.formats, fb: b.formats, n: [a.n, b.n], diff: d / n };
      }, { model, W, H });
      check(`${model} 压缩后几何与 morph 逐字节一致`, r.geo, `每网格最多 ${r.attrs} 项属性`);
      check(`${model} 压缩后 VRM 数据一致`, r.same.length === 0, r.same.join() || `弹簧骨 ${r.springs} 表情 ${r.expr}`);
      check(`${model} 贴图显存降幅 ≥ 65%`, 1 - r.b / r.a >= 0.65 && r.n[0] === r.n[1], `${(r.a / 1048576).toFixed(1)} → ${(r.b / 1048576).toFixed(1)} MB (-${(100 * (1 - r.b / r.a)).toFixed(1)}%) ${r.n} 张 ${r.fa} → ${r.fb}`);
      check(`${model} 压缩前后画面平均差 < 1/255`, r.diff < 1 / 255, `${(r.diff * 255).toFixed(3)}/255`);
      clean(`${model} 压缩`, errors.filter((e) => !e.includes('robo_face')));
      await page.close();
    }));
  },
  pbr: (open) => pbr(open, { check, clean }), // PBR-01~09，PBR=04 可只跑一项
  cross: (open) => cross(open, { check, clean }), // 跨角色准入
  async perf(open) {
    // 只验证计量本身与 DrawCall 预算（≤60/角色）。软件渲染的毫秒数不代表真机，不设门槛
    const all = process.env.MODEL ? [process.env.MODEL] : ['pixiv-sample', 'seed-san', 'alicia'];
    await Promise.all(all.map(async (model) => {
      const { page, errors } = await open(`model=${model}&perf=1`, [W, H]);
      await frame(page, { preset: 'classic', view: ['bust', 20] });
      await frame(page, {});
      const s = await page.evaluate(() => window.__app.engine.pipeline.perf.sample());
      const g = s.gpu ?? {}, want = ['hairDepth', 'eye', 'shadow', 'opaque', 'transparent', 'post'];
      check(`${model} DrawCall ≤ 60`, s.draws.total > 0 && s.draws.total <= 60, JSON.stringify(s.draws));
      check(`${model} GPU 计时覆盖每个 Pass 与阴影，且没有归不进去的`, want.every((k) => g[k] > 0) && !g.other, Object.entries(g).map(([k, x]) => `${k}=${x.toFixed(1)}`).join(' '));
      clean(`${model} 性能`, errors.filter((e) => !e.includes('robo_face')));
    }));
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
