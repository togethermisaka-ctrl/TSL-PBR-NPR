import { atan, clamp, dot, max, mix, normalize, normalView, positionViewDirection, saturate, smoothstep, sqrt, texture, vec2, vec3, vec4, type N } from '../compat';
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RedFormat, RepeatWrapping, UnsignedByteType } from 'three/webgpu';
import { U } from '../uniforms';
import { headQ, toView } from './space';

/** 沿方位角的多频发丝噪声（确定性、可平铺）。 */
export function createStrandNoise(size = 512): DataTexture {
  const data = new Uint8Array(size * 2);
  const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  for (let i = 0; i < size; i++) {
    let v = 0, amp = 0.5;
    for (let o = 0, f = 32; o < 4; o++, f *= 2, amp *= 0.55) {
      const x = (i / size) * f, i0 = Math.floor(x), t = x - i0, s = t * t * (3 - 2 * t);
      v += amp * (hash((i0 % f) + o * 997) * (1 - s) + hash(((i0 + 1) % f) + o * 997) * s);
    }
    data[i] = data[i + size] = Math.min(255, v * 255 / 1.05);
  }
  const t = new DataTexture(data, size, 2, RedFormat, UnsignedByteType);
  t.colorSpace = NoColorSpace; t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * 双层 Kajiya-Kay。野生模型没有可用的发丝切线，且竖直垂发会整条发亮，
 * 所以切线取自「头部球面法线」与真实法线的混合：天使环因此稳定落在头顶固定纬度。
 */
export function hairKajiyaKay(noise: DataTexture, L: N, lightColor: N, albedo: N, lit: N): N {
  const V = positionViewDirection;
  const q = headQ().toVar();
  const up = normalize(toView(U.headUp)).toVar();
  // 头部球面法线：头部空间方向经世界转到视空间
  const nSphere = normalize(toView(vec4(q, 0).mul(U.worldToHead).xyz));
  const n = normalize(mix(normalView, nSphere, 0.72)).toVar();
  const T = normalize(up.sub(n.mul(dot(up, n))).add(vec3(1e-4, 0, 0))).toVar();
  const az = atan(q.x, q.z).div(Math.PI * 2);
  const shift = texture(noise, vec2(az.mul(1.5), 0.5)).r.sub(0.5).toVar();
  const pitch = dot(V, up).toVar();
  const H = normalize(mix(L, V, 0.6).add(V)).toVar();
  const strand = (s: number, c: number, e: number) => {
    const Ti = normalize(T.add(n.mul(U.ringLift.add(s).add(shift.mul(c)).add(clamp(pitch, -0.7, 0.7).mul(0.35)))));
    const th = dot(Ti, H);
    return sqrt(max(th.mul(th).oneMinus(), 1e-4)).pow(e);
  };
  const primary = smoothstep(0.35, 0.75, strand(-0.08, 0.35, 96));
  const secondary = strand(0.2, 0.55, 28);
  // 只在头顶半球出环，俯视头顶淡出，掠射角淡出
  const region = smoothstep(-0.15, 0.35, q.y).mul(smoothstep(0.65, 0.95, pitch).oneMinus())
    .mul(smoothstep(0.1, 0.5, dot(nSphere, V)));
  const spec = vec3(primary.mul(0.55)).add(albedo.mul(secondary).mul(0.9)).mul(region).mul(lit.mul(0.75).add(0.25));
  const tt = saturate(dot(L, V).negate()).pow(4).mul(saturate(dot(normalView, V)).oneMinus());
  return spec.add(albedo.mul(tt).mul(1.45)).mul(U.hairSpec).mul(lightColor); // 同一个开关管住全部发丝高光
}
