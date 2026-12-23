import { clamp, dot, float, max, min, mix, length, screenSize, smoothstep, sqrt, step, vec2, type N } from '../compat';
import { U } from '../uniforms';
import { linearDepth } from './space';

/** 屏幕空间等宽深度边缘光（2-tap）。返回未乘材质遮罩的 0..1。 */
export function depthRim(depthTex: any, suv: N, nView: N, z: N): N {
  const len = length(nView.xy);
  const dir = nView.xy.div(max(len, 1e-3));
  // 偏移要越过外侧描边壳，否则采到的还是角色自己
  const px = U.rimPx.mul(sqrt(clamp(float(2.5).div(max(z, 0.1)), 0.4, 1.6))).mul(U.pxScale).add(max(U.outlinePx.mul(U.pxScale), U.outlineMin.mul(step(1e-4, U.outlinePx))));
  const duv = vec2(dir.x, dir.y.negate()).mul(px).div(screenSize);
  const tap = (k: number) => smoothstep(0.08, 0.2, linearDepth(depthTex, suv.add(duv.mul(k))).sub(z));
  const edge = mix(tap(1), tap(0.75), 0.35).mul(smoothstep(0.25, 0.55, len));
  const L = U.keyDirView;
  // 正背光时可见面的 N·L 恒 ≤0，按背光程度放宽，否则剪影光会整圈消失
  const light = smoothstep(-0.1, 0.35, dot(nView, L).add(max(L.z.negate(), 0).mul(0.7)));
  return min(edge.mul(light), 1);
}
