import { cameraProjectionMatrix, positionView, screenSize, screenUV, smoothstep, vec2, max, type N } from '../compat';
import { U } from '../uniforms';
import { linearDepth } from './space';

/** 屏幕空间刘海投影：朝光源方向偏移采样 Hair Depth。返回受光系数，调用方用 min() 合并。 */
export function bangsShadow(hairDepthTex: any): N {
  const z = positionView.z.negate();
  const L = U.keyDirView;
  const aspect = screenSize.x.div(screenSize.y);
  // NDC→UV 乘 0.5；screenUV 原点在左上，所以 y 取反
  const k = U.bangsOffset.mul(cameraProjectionMatrix[1].y).div(max(z, 0.05)).mul(0.5);
  const duv = vec2(L.x.div(aspect), L.y.negate()).mul(k);
  const dz = z.sub(linearDepth(hairDepthTex, screenUV.add(duv)));
  const lo = smoothstep(0.004, 0.012, dz);
  const hi = smoothstep(0.14, 0.18, dz).oneMinus();
  return lo.mul(hi).mul(U.bangsStrength).oneMinus();
}
