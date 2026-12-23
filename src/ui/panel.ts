import { Pane } from 'tweakpane';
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

  setInterval(() => { if (engine.light.spin) light.refresh(); }, 200);
  return pane;
}
