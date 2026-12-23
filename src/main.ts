import { PROFILES } from './characters';
import { Engine } from './engine/Engine';
import { U } from './tsl/uniforms';
import { createPanel } from './ui/panel';

const q = new URLSearchParams(location.search);
const flag = (k: string) => q.get(k) === '1';
const status = document.getElementById('status')!;
const fail = (e: unknown) => {
  console.error(e);
  status.className = 'error';
  status.textContent = `出错了：${e instanceof Error ? e.message : String(e)}`;
};

try {
  const canvas = document.createElement('canvas');
  document.body.prepend(canvas);
  const ci = flag('ci');
  const engine = new Engine(canvas, { ci, forceWebGL: flag('forceWebGL'), lookdev: q.get('mode') === 'lookdev', perf: !ci || flag('perf'), profiles: PROFILES });
  await engine.init();
  if (engine.isWebGPU) {
    (engine.renderer.backend as any).device.lost.then((i: GPUDeviceLostInfo) => fail(new Error(`GPU 设备丢失（${i.reason}）：${i.message}`)));
  }

  const state = { model: q.get('model') ?? 'pixiv-sample', preset: q.get('preset') ?? 'classic' };
  // ?mode=pbr&asset=MetalRoughSpheres：只看 glTF 材质校准资产；asset 留空则是空场景
  const pbr = q.get('mode') === 'pbr', asset = q.get('asset');
  await Promise.all([
    pbr ? asset && engine.loadAsset(`/assets/pbr/${asset}.glb`) : engine.load(`/assets/${state.model}.vrm`),
    engine.applyPreset(state.preset),
  ]);
  // ?sdf=/xx.png 换贴图，?sdf=none 强制程序化
  const sdf = q.get('sdf');
  if (sdf) await engine.setFaceSdf(sdf === 'none' ? null : sdf);
  engine.view('bust');
  engine.step(0);

  status.textContent = engine.isWebGPU ? '' : '当前浏览器不支持 WebGPU，已改用 WebGL2 渲染。';
  addEventListener('resize', () => engine.resize());

  if (ci || import.meta.env.DEV) (window as any).__app = { engine, U };
  if (ci) {
    document.getElementById('panel')!.remove(); // 测试自己推进帧，不跑实时循环
  } else {
    createPanel(engine, state, fail);
    let last = performance.now();
    engine.renderer.setAnimationLoop(() => {
      const now = performance.now();
      engine.step((now - last) / 1000);
      last = now;
      engine.render();
    });
  }
} catch (e) {
  fail(e);
  (window as any).__error = e instanceof Error ? e.stack : String(e);
}
