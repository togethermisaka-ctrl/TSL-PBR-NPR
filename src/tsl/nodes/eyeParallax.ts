import {
  attribute, bitangentView, dot, length, max, normalView, positionViewDirection, refract, saturate,
  smoothstep, step, tangentView, uv, vec3, type N,
} from '../compat';
import { U } from '../uniforms';

/** aIris = (中心 uv, UV 半径 xy)，由加载期写入；半径 0 = 不是虹膜，不做视差。两轴分开是因为贴图可以不是正方形。 */
export function eyeParallax(): { uv: N; caustic: N } {
  const iris = attribute('aIris', 'vec4');
  const r = max(iris.zw, 1e-4), valid = step(1e-4, iris.z);
  const toTangent = (d: N) => vec3(dot(d, tangentView), dot(d, bitangentView), dot(d, normalView));
  const Vt = toTangent(refract(positionViewDirection.negate(), normalView, 1 / 1.336).negate()).toVar();
  const p = uv().sub(iris.xy).div(r); // [-1,1] 虹膜局部
  const h = saturate(dot(p, p).oneMinus());
  // 减号 = 内凹；depthScale 以虹膜直径为单位
  const offset = Vt.xy.div(max(Vt.z, 0.3)).mul(h).mul(U.irisDepth).mul(r.mul(2)).mul(valid);
  const uvI = uv().sub(offset).toVar();

  const pi = uvI.sub(iris.xy).div(r).toVar();
  const rr = length(pi);
  const Lt = toTangent(U.keyDirView).toVar();
  const facing = saturate(dot(pi.div(max(rr, 1e-3)), Lt.xy.div(max(length(Lt.xy), 1e-3))).negate());
  const ring = smoothstep(0.2, 0.45, rr).mul(smoothstep(0.62, 0.9, rr).oneMinus());
  const caustic = facing.pow(2.5).mul(ring).mul(smoothstep(-0.2, 0.3, Lt.z)).mul(valid);
  return { uv: uvI, caustic };
}
