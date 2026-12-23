import { Pane } from 'tweakpane';
import type { PassName } from '../engine/PerfMonitor';
import type { Engine } from '../engine/Engine';
import { PRESETS } from '../lookdev/presets';
import { rampParams } from '../tsl/nodes/toonRamp';
import { DEBUG_VIEWS, U } from '../tsl/uniforms';

export const MODELS = { 'pixiv 示例': 'pixiv-sample', 'Seed-san': 'seed-san', 'Alicia (VRM0)': 'alicia' };

export function createPanel(engine: Engine, state: { model: string; preset: string }, onError: (e: unknown) => void) {
  const pane = new Pane({ title: 'TSL PBR-NPR', container: document.getElementById('panel')! }) as any;
  const run = (p: Promise<unknown>) => p.catch(onError);
  pane.addBinding(state, 'model', { label: '角色', options: MODELS })
    .on('change', (e: any) => run(engine.load(`/assets/${e.value}.vrm`)));
  pane.addBinding(state, 'preset', { label: '光照', options: Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [p.name, k])) })
    .on('change', (e: any) => run(engine.applyPreset(e.value).then(() => pane.refresh())));

  const cam = pane.addBlade({ view: 'list', label: '机位', options: { 全身: 'full', 半身: 'bust', 面部: 'face', 眼部: 'eye' }, value: 'bust' });
  cam.on('change', (e: any) => engine.view(e.value));

  const u = (f: any, node: any, label: string, min: number, max: number, step = 0.001) => f.addBinding(node, 'value', { label, min, max, step });
  const ramp = (f: any, key: keyof typeof rampParams, label: string, min: number, max: number) =>
    f.addBinding(rampParams, key, { label, min, max }).on('change', () => engine.rebakeRamp());
  const light = pane.addFolder({ title: '主光' });
  light.addBinding(engine.light, 'az', { label: '方位', min: -180, max: 360, step: 1 });
  light.addBinding(engine.light, 'el', { label: '俯仰', min: -60, max: 89, step: 1 });
  light.addBinding(engine.light, 'intensity', { label: '强度', min: 0, max: 5 });
  light.addBinding(engine.light, 'ibl', { label: '环境光', min: 0, max: 2 });
  light.addBinding(engine.light, 'spin', { label: '自转 °/s', min: 0, max: 90, step: 1 });

  const look = pane.addFolder({ title: '风格', expanded: false });
  u(look, U.celMid, '明暗中点', -0.4, 0.3); ramp(look, 'softness', '明暗软度', 0.2, 4);
  ramp(look, 'sssStrength', '交界血色', 0, 1); ramp(look, 'shadowDepth', '阴影深度', 0, 1.6);
  u(look, U.selfShadow, '自阴影', 0, 1); u(look, U.giEqualization, 'GI 均一', 0, 1);
  u(look, U.bangsStrength, '刘海投影', 0, 1); u(look, U.bangsOffset, '投影距离 m', 0, 0.03, 0.0005);
  u(look, U.seeThrough, '透视刘海', 0, 1);
  u(look, U.hairSpec, '天使环', 0, 1.5); u(look, U.ringLift, '环高度', 0, 1.2);
  u(look, U.irisDepth, '虹膜深度', 0, 0.12); u(look, U.irisCaustic, '虹膜焦散', 0, 1.5);
  u(look, U.outlinePx, '描边 px', 0, 4, 0.1); u(look, U.rimPx, 'Rim px', 0, 6, 0.1); u(look, U.rimStrength, 'Rim 强度', 0, 1.5);
  u(look, engine.pipeline.u.bloom, 'Bloom', 0, 2); u(look, U.perspRemoval, '去透视', 0, 1);

  const dbg = pane.addFolder({ title: '诊断', expanded: false });
  const d = { mode: 0, alt: false };
  const set = () => engine.setDebug(d.mode, d.alt ? 1 : 0);
  dbg.addBinding(d, 'mode', { label: '视图', options: Object.fromEntries(DEBUG_VIEWS.map((n, i) => [n, i])) }).on('change', set);
  dbg.addBinding(d, 'alt', { label: '09 看高光' }).on('change', set);
  u(dbg, U.splitX, 'A/B 分屏', 0, 1); u(dbg, U.gray, '灰模', 0, 1, 1);

  const sdf = pane.addFolder({ title: '脸部阴影 SDF', expanded: false });
  const imp = { range: 180 as 90 | 180, invert: false, mirror: false };
  let picked: Blob | null = null;
  const apply = () => { if (picked) run(engine.setFaceSdf(picked, imp)); };
  sdf.addButton({ title: '导出绘制模板 PNG' }).on('click', () => run(engine.exportFaceTemplate().then((b) => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: `face_template_${state.model}.png` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  })));
  sdf.addButton({ title: '导入 SDF 图…' }).on('click', () => {
    const f = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/png,image/webp' });
    f.onchange = () => { picked = f.files?.[0] ?? null; apply(); };
    f.click();
  });
  sdf.addBinding(imp, 'range', { label: '白 = 主光', options: { '180°（全程）': 180, '90°（半程）': 90 } }).on('change', apply);
  sdf.addBinding(imp, 'invert', { label: '反相' }).on('change', apply);
  sdf.addBinding(imp, 'mirror', { label: '左右翻转' }).on('change', apply);
  sdf.addButton({ title: '恢复程序化阴影' }).on('click', () => { picked = null; run(engine.setFaceSdf(null)); });

  createPerfFolder(pane, engine);
  setInterval(() => { if (engine.light.spin) light.refresh(); }, 200);
  return pane;
}

const PASS_LABEL: Record<PassName | 'shadow' | 'other', string> = {
  shadow: '阴影贴图', hairDepth: '头发深度', eye: '眼部叠加', opaque: '不透明', backdrop: '透射背景', transparent: '半透明', post: '后处理', other: '其他',
};

/** GPU 耗时取滑动平均；浏览器默认把时间戳量化到 100 µs，单帧读数会跳 */
function createPerfFolder(pane: any, engine: Engine) {
  const f = pane.addFolder({ title: '性能', expanded: false });
  const v: Record<string, string> = { fps: '–', gpu: '–', draws: '–', tris: '–', vram: '–' };
  const row = (key: string, label: string) => f.addBinding(v, key, { label, readonly: true });
  row('fps', '帧率'); row('gpu', 'GPU 合计');
  const passes = Object.keys(PASS_LABEL) as (keyof typeof PASS_LABEL)[];
  for (const p of passes) { v[p] = '–'; row(p, `· ${PASS_LABEL[p]}`); }
  row('draws', 'DrawCall'); row('tris', '三角形'); row('vram', '角色贴图');

  const avg: Record<string, number> = {};
  let frames = 0, last = performance.now();
  const count = () => { frames++; requestAnimationFrame(count); };
  requestAnimationFrame(count);
  setInterval(async () => {
    const now = performance.now(), dt = now - last, n = frames;
    last = now; frames = 0;
    if (!f.expanded) return;
    const s = await engine.pipeline.perf.sample();
    if (!s) return;
    v.fps = `${((n * 1000) / dt).toFixed(0)} FPS`;
    const ms = (k: string, x: number) => `${(avg[k] = avg[k] === undefined ? x : avg[k] * 0.8 + x * 0.2).toFixed(2)} ms`;
    v.gpu = s.gpu ? ms('total', s.gpu.total) : '浏览器不提供 GPU 计时';
    for (const p of passes) {
      const d = p in s.draws ? ` / ${s.draws[p as PassName]} 次` : '';
      v[p] = (s.gpu ? ms(p, s.gpu[p] ?? 0) : '–') + d;
    }
    v.draws = `${s.draws.total}（含阴影）`;
    v.tris = `${(s.triangles / 1000).toFixed(1)} k`;
    v.vram = `${(engine.characterTextureBytes() / 1048576).toFixed(1)} MB`;
    f.refresh();
  }, 250);
}
