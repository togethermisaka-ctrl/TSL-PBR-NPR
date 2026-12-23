import {
  attribute, bitangentView, dot, length, max, normalView, normalize, positionViewDirection, refract, saturate,
  smoothstep, tangentView, uv, vec2, vec3, type N,
} from '../compat';
import { U } from '../uniforms';

/** aIris = (中心u, 中心v, 半径, 是否有效)，由加载期按 UV 连通块写入。 */
export function eyeParallax(): { uv: N; caustic: N } {
  const iris = attribute('aIris', 'vec4');
  const r = max(iris.z, 1e-4);
  const toTangent = (d: N) => vec3(dot(d, tangentView), dot(d, bitangentView), dot(d, normalView));
  const Vt = toTangent(refract(positionViewDirection.negate(), normalView, 1 / 1.336).negate()).toVar();
  const p = uv().sub(iris.xy).div(r); // [-1,1] 虹膜局部
  const h = saturate(dot(p, p).oneMinus());
  // 减号 = 内凹；depthScale 以虹膜直径为单位
  const offset = Vt.xy.div(max(Vt.z, 0.3)).mul(h).mul(U.irisDepth).mul(r.mul(2)).mul(iris.w);
  const uvI = uv().sub(offset).toVar();

  const pi = uvI.sub(iris.xy).div(r).toVar();
  const rr = length(pi);
  const Lt = toTangent(U.keyDirView).toVar();
  const facing = saturate(dot(pi.div(max(rr, 1e-3)), normalize(Lt.xy.add(vec2(1e-3, 1e-3)))).negate());
  const ring = smoothstep(0.2, 0.45, rr).mul(smoothstep(0.62, 0.9, rr).oneMinus());
  const caustic = facing.pow(2.5).mul(ring).mul(smoothstep(-0.2, 0.3, Lt.z)).mul(iris.w);
  return { uv: uvI, caustic };
}
