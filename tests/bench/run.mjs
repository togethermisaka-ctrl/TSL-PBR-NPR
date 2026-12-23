// 下界对照：MToon 与我们，同模型 / 姿势 / 机位 / 灯光。用法：PYTHON=<装好 tests/visual/requirements.txt 的 python> npm run bench:lower
// 结果写到 tests/bench/out（不入库）。软件渲染约 4 分钟，切换 HDRI 时的着色器重编译占大头。
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { start } from '../gpu/harness.mjs';

const OUT = new URL('./out/', import.meta.url).pathname, N = 256;
mkdirSync(OUT, { recursive: true });
const h = await start();
try {
  await Promise.all(['pixiv-sample', 'seed-san'].flatMap((m) => ['ours', 'mtoon', 'mtoon-matched'].map((w) => [m, w])).map(async ([model, who]) => {
    const { page, errors } = await h.open(`model=${model}`, [N, N]);
    await page.evaluate(async ([m, w]) => {
      __app.U.perspRemoval.value = 0; // 让材质 ID 遮罩对两边都成立
      if (w !== 'ours') window.__mtoon = await (await import('/tests/bench/mtoon.ts')).mountMToon(__app.engine, `/assets/${m}.vrm`, w === 'mtoon-matched');
    }, [model, who]);
    const go = async (name, c = {}) => {
      await page.evaluate(async (c) => {
        const { engine: e } = __app;
        if (c.preset) await e.applyPreset(c.preset);
        if (c.env) await e.setEnvironment(c.env);
        if (c.light) Object.assign(e.light, c.light);
        if (c.view) e.view(...c.view);
        e.step(0);
        if (window.__mtoon) window.__mtoon.render(); else e.render();
        await e.renderer.backend.device.queue.onSubmittedWorkDone();
      }, c);
      await page.screenshot({ path: `${OUT}${model}_${name}_${who}.png` });
    };
    const mask = async (name) => {
      if (who !== 'ours') return;
      writeFileSync(`${OUT}${model}_${name}.json`, JSON.stringify(await page.evaluate(async (N) => {
        const e = __app.engine; e.pipeline.renderScene();
        const p = await e.renderer.readRenderTargetPixelsAsync(e.pipeline.opaque, 0, 0, N, N, 2);
        const f = (v) => { const x = (v >> 10) & 31, m = v & 1023; return x ? 2 ** (x - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024); };
        return Array.from({ length: N * N }, (_, i) => Math.round(f(p[i * 4 + 3]) * 16));
      }, N)));
    };
    await go('bust', { preset: 'classic', view: ['bust', 20] });
    await mask('bust');
    for (const env of ['sunflowers_puresky', 'neon_photostudio', 'kiara_1_dawn']) await go(`env_${env}`, { env, light: { ibl: 0.85 } });
    await go('white', { preset: 'classic', light: { intensity: 3.5 } });
    for (const p of ['noon', 'rim', 'back', 'neon']) await go(`p_${p}`, { preset: p });
    await go('face', { preset: 'classic', view: ['face', 0] });
    await mask('face');
    for (let a = 0; a < 360; a += 15) await go(`t_${String(a).padStart(3, '0')}`, { light: { az: a, el: 25 } });
    const real = errors.filter((e) => !e.includes('robo_face')); // three-vrm 对被替换材质的无害提示
    if (real.length) throw new Error(`${model} ${who}: ${real[0]}`);
    await page.close();
  }));
} finally { await h.close(); }
execFileSync(process.env.PYTHON ?? 'python3', [new URL('./score.py', import.meta.url).pathname], { stdio: 'inherit' });
