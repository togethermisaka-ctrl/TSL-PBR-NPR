import { ClampToEdgeWrapping, Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, NoColorSpace, RGBAFormat } from 'three/webgpu';
import { clamp, float, fwidth, smoothstep, texture, vec2, type N } from '../compat';
import { RAMP_ROWS, RAMP_SPEC, type RampRow } from '../style';

/** 整体微调，改后调用 bakeRamp(params, 旧纹理) 原地重烘，不触发着色器重编译 */
export const rampParams = { softness: 1, sssStrength: 0.35, shadowDepth: 1 };

const W = 256;
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 横轴 u=0.5+(N·L−mid)/2，明暗交界恒在 0.5。返回线性 RGB。 */
export function rampColor(row: RampRow, u: number, p = rampParams): [number, number, number] {
  const s = RAMP_SPEC[row], d = (u - 0.5) * 2, b = s.bias ?? 0;
  const lit = sm(b - s.soft * p.softness, b + s.soft * p.softness, d);
  const deep = 1 - sm(-0.75, -0.35, d);
  const cs = new Color(s.shadow), cd = new Color(s.deep), sss = new Color(s.sss ?? '#ffffff');
  const band = s.sss ? Math.max(0, 1 - Math.abs(d) / s.sssWidth!) * p.sssStrength : 0;
  return (['r', 'g', 'b'] as const).map((k) => {
    const shade = (cs[k] + (cd[k] - cs[k]) * deep) ** p.shadowDepth; // 指数调深浅：任何参数下都在 0..1，深度 1 时就是原色
    const c = shade + (1 - shade) * lit;
    return c * (1 + (sss[k] - 1) * band);
  }) as [number, number, number];
}

export function bakeRamp(p = rampParams, target?: DataTexture): DataTexture {
  const data = target ? (target.image.data as Uint16Array) : new Uint16Array(W * RAMP_ROWS.length * 4);
  RAMP_ROWS.forEach((row, j) => {
    for (let i = 0; i < W; i++) {
      const c = rampColor(row, (i + 0.5) / W, p), o = (j * W + i) * 4;
      c.forEach((v, k) => { data[o + k] = DataUtils.toHalfFloat(v); });
      data[o + 3] = DataUtils.toHalfFloat(1);
    }
  });
  const t = target ?? new DataTexture(data as any, W, RAMP_ROWS.length, RGBAFormat, HalfFloatType);
  t.colorSpace = NoColorSpace;
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** 两抽头覆盖像素足迹：远景里交界线窄于一个像素时不起锯齿 */
export function sampleRamp(ramp: DataTexture, u: N, row: RampRow): N {
  const v = (RAMP_ROWS.indexOf(row) + 0.5) / RAMP_ROWS.length;
  const w = clamp(fwidth(u), 0, 0.1).mul(0.35);
  const tap = (x: N) => texture(ramp, vec2(clamp(x, 0.002, 0.998), float(v))).rgb;
  return tap(u.sub(w)).add(tap(u.add(w))).mul(0.5);
}

/** 标量受光度，供高光等非漫反射项使用 */
export const rampLit = (u: N): N => smoothstep(0.46, 0.54, u);
