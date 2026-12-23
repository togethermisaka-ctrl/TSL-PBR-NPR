// 流萤 Blender ↔ TSL 逐模块对照。每轮只换一个模块，输出三联图与参数。素材和成片都在忽略目录里，不入库。
// 用法：PYTHON=<装好 tests/visual/requirements.txt 的 python> node tests/bench/study-run.mjs <surface 目录> <Blender 十视图目录> <新输出目录> [轮次,逗号分隔] [视图,逗号分隔]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { start } from '../gpu/harness.mjs';

const [surface, blender, dest, only, viewList] = process.argv.slice(2);
if (!dest) throw new Error('参数不足，见文件头');
const out = resolve(dest);
mkdirSync(out, { recursive: true });
const rel = relative(process.cwd(), resolve(surface));
if (rel.startsWith('..')) throw new Error('surface 要放在项目内被忽略的目录，例如 tests/bench/out/');

const MODULES = ['face', 'hair', 'body', 'outline', 'post'];
const rounds = { ids: { ids: true } };
for (let i = 0; i <= MODULES.length; i++) {
  rounds[`r${i}-${i ? MODULES[i - 1] : 'baseline'}`] = Object.fromEntries(MODULES.map((m, k) => [m, k < i ? 'hsr' : 'ours']));
}
// 诊断：全部模块与参考后处理对齐，只把脸换回程序化 Face SDF
rounds['x-program-sdf'] = { face: 'ours', hair: 'hsr', body: 'hsr', outline: 'hsr', post: 'hsr' };
const names = Object.keys(rounds).filter(n => !only || only.split(',').some(o => n.startsWith(o)));

const h = await start(), meta = {};
try {
  const queue = [...names];
  await Promise.all([0, 1, 2].map(async () => {
    for (let name; (name = queue.shift());) {
      const { page, errors } = await h.open('mode=pbr', [1024, 1024]);
      const info = await page.evaluate(async ([base, stage]) => {
        window.__study = await (await import('/tests/bench/study.ts')).mountStudy(window.__app.engine, base);
        window.__study.build(stage);
        const { device, views, source, skin } = window.__study;
        return { device, views, source, skin };
      }, [`/${rel}/`, rounds[name]]);
      if (!info.device.webgpu) throw new Error('回退到了 WebGL2');
      const params = {};
      for (const v of viewList ? viewList.split(',') : info.views) {
        params[v] = await page.evaluate(v => window.__study.draw(v), v);
        const s = params[v].size;
        await page.screenshot({ path: `${out}/${name}_${v}.png`, clip: { x: 0, y: 0, width: s, height: s }, timeout: 120000 });
      }
      const finite = await page.evaluate(() => window.__study.nonFinite());
      if (finite.bad) throw new Error(`${name} 有 ${finite.bad} 个非有限值`);
      if (errors.length) throw new Error(`${name}: ${errors.join('\n')}`);
      meta[name] = { stage: rounds[name], finite, params };
      Object.assign(meta, { device: info.device, source: info.source, browser: h.browser.version(), three: JSON.parse(readFileSync('node_modules/three/package.json')).version });
      console.log('完成', name);
      await page.close();
    }
  }));
} finally { await h.close(); }
const ref = JSON.parse(readFileSync(`${blender}/qa.json`));
writeFileSync(`${out}/run.json`, JSON.stringify({ ...meta, blender: { version: ref.blender, device: ref.device, source: ref.source_sha256 } }, null, 2));
execFileSync(process.env.PYTHON ?? 'python3', [new URL('./study-score.py', import.meta.url).pathname, blender, out], { stdio: 'inherit' });
