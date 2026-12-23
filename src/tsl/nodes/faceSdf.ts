import type { DataTexture } from 'three/webgpu';
import { abs, acos, clamp, dot, float, fwidth, length, max, mix, smoothstep, texture, vec2, type N } from '../compat';
import { U } from '../uniforms';
import { headQ } from './space';

export interface FaceSdfResult { lit: N; band: N; mask: N; field: N; threshold: N }

/** 双通道 360° Face SDF。mask 之外（耳、颈、后脑）由调用方回退到 Lambert。 */
export function faceSdf(sdf: DataTexture): FaceSdfResult {
  const q = headQ().toVar();
  const L = U.keyDirWorld;
  const Lh = L.sub(U.headUp.mul(dot(L, U.headUp))).toVar();
  const horiz = length(Lh);
  const dir = Lh.div(max(horiz, 1e-4)).toVar();
  const angle = acos(clamp(dot(U.headForward, dir), -1, 1)).div(Math.PI);
  // 主光接近正顶/正底时水平方向无意义，收敛到固定的小侧光，避免方位角抖动
  const t = mix(float(0.3), angle, smoothstep(0.05, 0.35, horiz)).toVar();
  const rDot = dot(U.headRight, dir);

  const u = clamp(q.x.mul(0.5).add(0.5), 0, 1), v = clamp(q.y.mul(0.5).add(0.5), 0, 1);
  const a = texture(sdf, vec2(u, v)), b = texture(sdf, vec2(u.oneMinus(), v));
  const back = smoothstep(0.45, 0.55, t);
  const field = mix(mix(a.r, a.g, back), mix(b.r, b.g, back), smoothstep(-0.05, 0.05, rDot)).toVar();

  const w = max(U.faceSoft, fwidth(field).mul(0.75));
  const lit = smoothstep(t.sub(w), t.add(w), field);
  const band = smoothstep(0, 0.06, abs(field.sub(t))).oneMinus();
  const mask = smoothstep(0.0, 0.3, q.z)
    .mul(smoothstep(-1.08, -0.92, q.y))
    .mul(smoothstep(0.88, 1.0, abs(q.x)).oneMinus());
  return { lit, band, mask, field, threshold: t };
}
