// 软件渲染（SwiftShader）测试夹具。启动参数只用于无 GPU 的测试环境。
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
export const OUT = new URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

export async function start() {
  const server = await createServer({ server: { port: 0, host: 'localhost', hmr: false }, logLevel: 'error' });
  await server.listen();
  const base = `http://localhost:${server.httpServer.address().port}`;
  // HW_GPU=1：在有 NVIDIA/Vulkan 的机器上跑真硬件（见 COLAB_BENCHMARK.md）。默认是软件渲染
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: process.env.HW_GPU ? [
    '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-vulkan-surface', '--no-sandbox',
  ] : [
    '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader',
    `--use-angle=${process.env.CHROMIUM_ANGLE ?? 'vulkan'}`, '--use-webgpu-adapter=swiftshader', '--disable-vulkan-surface',
  ] });

  let adapter;
  async function open(query = '', size = [480, 640]) {
    const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
    const errors = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(`[${m.type()}] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
    await page.goto(`${base}/?ci=1&${query}`);
    await page.waitForFunction(() => window.__app || window.__error, null, { timeout: 180000 });
    const err = await page.evaluate(() => window.__error);
    if (err) throw new Error(`${err}\n${errors.join('\n')}`);
    const webgpu = await page.evaluate(() => window.__app.engine.isWebGPU);
    if (!webgpu && !query.includes('forceWebGL=1')) throw new Error('回退到了 WebGL2');
    adapter ??= webgpu ? await page.evaluate(async () => { const { vendor, architecture } = (await navigator.gpu.requestAdapter()).info; return [vendor, architecture].filter(Boolean).join(' '); }) : undefined;
    if (process.env.HW_GPU && /swiftshader/i.test(adapter ?? '')) throw new Error(`要求真硬件，实际是 ${adapter}`);
    return { page, errors, webgpu };
  }
  return { browser, adapter: () => adapter, open, close: async () => { await browser.close(); await server.close(); } };
}

/** 在页面里应用状态并渲染一帧。cfg 见 run.mjs */
export async function frame(page, cfg = {}) {
  await page.evaluate(async (c) => {
    const { engine, U } = window.__app;
    if (c.preset) await engine.applyPreset(c.preset, c.hdri);
    if (c.light) Object.assign(engine.light, c.light);
    if (c.view) engine.view(c.view[0], c.view[1] ?? 0, c.view[2]);
    if (c.look) engine.controls.setLookAt(...c.look, false); // [相机 xyz, 目标 xyz]
    for (const [k, v] of Object.entries(c.u ?? {})) U[k].value = v;
    if (c.debug !== undefined) engine.setDebug(c.debug, c.alt ?? 0);
    engine.step(0);
    if (c.sceneOnly) engine.pipeline.renderScene(); else engine.render();
    if (engine.isWebGPU) await engine.renderer.backend.device.queue.onSubmittedWorkDone();
  }, cfg);
}

export async function shot(page, name, cfg) {
  await frame(page, cfg);
  await page.screenshot({ path: `${OUT}${name}.png`, timeout: 120000 });
}
