// 跨角色准入门禁：核心里每条风格化算法，用同一组参数在全部测试角色上逐个关掉，读回 HDR 比较。
//   独立性：关掉它只改变它声明的材质，其余像素逐位不变
//   适用性：在每个拥有该材质的角色上都有可测的效果，且至少两个角色能测到
// 结论写进 docs/CORE_ADMISSION.md；tests/unit/charter.test.ts 保证表里每条都在这里有对应测试。
import { frame } from './harness.mjs';

const W = 512, H = 512; // 行字节 4096，天然 256 对齐
const FACE = 1, SKIN = 2, HAIR = 3, IRIS = 4, EYE = 5, CLOTH = 8, METAL = 9, PATENT = 10, STOCKING = 11, OUTLINE = 15;

/** off = 关掉的方式；ids = 允许改变的材质；rt = 在哪张缓冲上比较 */
export const PRIMITIVES = {
  faceSdf: { off: { faceContrast: 0 }, ids: [FACE], cfg: { light: { az: 60, el: 20 } } },
  bangsShadow: { off: { bangsStrength: 0 }, ids: [FACE], cfg: { light: { az: 20, el: 45 } } },
  hairKajiyaKay: { off: { hairSpec: 0 }, ids: [HAIR] },
  // 前发没有盖住眉眼的发型，这条本来就无事可做（beneath = 前发后面有眉眼的像素数）
  seeThrough: { off: { seeThrough: 0 }, ids: [HAIR, OUTLINE], beneath: true },
  // 虹膜与睫毛可能在同一材质里（EYE）；虹膜会经“透视刘海”显示在前发上，所以前发也允许变
  eyeParallax: { off: { irisDepth: 0, irisCaustic: 0 }, ids: [IRIS, EYE, HAIR, OUTLINE] },
  outline: { off: { outlinePx: 0 }, ids: [OUTLINE] },
  depthRim: { off: { rimStrength: 0 }, ids: [FACE, SKIN, HAIR, CLOTH, METAL, PATENT, STOCKING], rt: 'backdrop', cfg: { preset: 'back' } },
  toonRamp: { off: { ramp: true }, ids: 'lit' },
  lighting: { off: { giEqualization: 0 }, ids: 'lit' },
};

/** 前发（及其描边）正后方有眉眼的像素数：由眼部缓冲独立得出，与被测算法无关 */
const beneath = (page) => page.evaluate(async ([W, H]) => {
  const { engine } = window.__app, r = engine.renderer;
  const eye = await r.readRenderTargetPixelsAsync(engine.pipeline.eye, 0, 0, W, H, 0);
  let n = 0;
  for (let i = 0; i < W * H; i++) if ([3, 15].includes(window.__grab.id[i]) && eye[i * 4 + 3] >= 0x3800) n++; // 半精度 0.5
  return n;
}, [W, H]);

async function grab(page, rt) {
  return page.evaluate(async ([W, H, rt]) => {
    const { engine } = window.__app, r = engine.renderer;
    const c = await r.readRenderTargetPixelsAsync(engine.pipeline[rt], 0, 0, W, H, 0);
    const e = await r.readRenderTargetPixelsAsync(engine.pipeline.opaque, 0, 0, W, H, 2);
    const half = (h) => { const e = (h >> 10) & 31, f = h & 1023; return (h & 0x8000 ? -1 : 1) * (e === 31 ? NaN : e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024)); };
    const px = window.__grab ? [window.__grab] : [];
    window.__grab = { c: Float32Array.from(c, half), id: Array.from({ length: W * H }, (_, i) => Math.round(half(e[i * 4 + 3]) * 16)) };
    if (!px.length) return null;
    const [a] = px, b = window.__grab, by = {};
    window.__grab = null;
    for (let i = 0; i < W * H; i++) {
      // 两帧里任一帧属于该材质即可：描边关掉后，底下会露出别的材质
      const ids = [a.id[i], b.id[i]], id = ids.includes(15) ? 15 : ids[0];
      const d = Math.max(...[0, 1, 2].map((k) => Math.abs(a.c[i * 4 + k] - b.c[i * 4 + k])));
      const s = (by[id] ??= { n: 0, changed: 0, any: 0, sum: 0 });
      s.n++;
      if (!(d === 0)) s.any++; // NaN 也算
      if (!(d <= 1 / 255)) { s.changed++; s.sum += d; }
    }
    return by;
  }, [W, H, rt]);
}

const ONLY = process.env.CROSS; // CROSS=outline 只跑一项

export async function cross(open, { check, clean }) {
  const found = Object.fromEntries(Object.keys(PRIMITIVES).map((k) => [k, []]));
  await Promise.all(['pixiv-sample', 'seed-san', 'alicia'].map(async (model) => {
    const { page, errors } = await open(`model=${model}&sdf=none`, [W, H]);
    await page.evaluate(() => { window.__app.engine.pipeline.refraction = true; window.__app.engine.syncRefraction = () => {}; });
    for (const [name, p] of Object.entries(PRIMITIVES).filter(([k]) => !ONLY || k === ONLY)) {
      const rt = p.rt ?? 'opaque';
      await frame(page, { sceneOnly: true, preset: 'classic', view: ['face', 15], ...p.cfg });
      await frame(page, { sceneOnly: true });
      await grab(page, rt);
      const covered = p.beneath ? await beneath(page) : null;
      const saved = await page.evaluate(async (off) => {
        const { U, engine } = window.__app, old = {};
        if (off.ramp) {
          const { rampParams } = await import('/src/tsl/nodes/toonRamp.ts');
          rampParams.shadowDepth = 0; engine.rebakeRamp(); rampParams.shadowDepth = 1;
          return null;
        }
        for (const [k, v] of Object.entries(off)) { old[k] = U[k].value; U[k].value = v; }
        return old;
      }, p.off);
      await frame(page, { sceneOnly: true });
      const by = await grab(page, rt);
      await page.evaluate((old) => {
        const { U, engine } = window.__app;
        if (old) for (const [k, v] of Object.entries(old)) U[k].value = v; else engine.rebakeRamp();
      }, saved);

      const lit = Object.keys(by).map(Number).filter((id) => id > 0 && id !== OUTLINE);
      const ids = p.ids === 'lit' ? lit : p.ids;
      const size = (list) => list.reduce((s, id) => s + (by[id]?.n ?? 0), 0);
      if (covered !== null && covered < 50) { found[name].skip = `${model} 前发后没有眉眼（${covered} 像素），不适用`; await page.evaluate(() => { window.__grab = null; }); continue; }
      const leak = Object.entries(by).filter(([id]) => !ids.includes(+id)).reduce((s, [, v]) => s + v.any, 0);
      const changed = ids.reduce((s, id) => s + (by[id]?.changed ?? 0), 0);
      const mean = ids.reduce((s, id) => s + (by[id]?.sum ?? 0), 0) / Math.max(1, changed);
      found[name].push({ model, changed, leak, area: size(ids), mean });
    }
    clean(`跨角色 ${model}`, errors.filter((e) => !e.includes('robo_face')));
    await page.close();
  }));
  for (const [name, r] of Object.entries(found).filter(([, r]) => !ONLY || r.length || r.skip)) {
    const detail = (r.skip ? `${r.skip}；` : '') + r.map((x) => `${x.model} 改变 ${((100 * x.changed) / x.area).toFixed(1)}% 均值 ${x.mean.toFixed(3)} 越界 ${x.leak}`).join('；');
    // 50 像素 = 512² 画面的 0.02%，只用来排除“完全没生效”；效果是否好看由 FLIP 基线和人工看图负责
    check(`准入 ${name}：至少两个角色可测、每个都生效、越界为 0`, r.length >= 2 && r.every((x) => x.changed >= 50 && x.leak === 0), detail);
  }
}
