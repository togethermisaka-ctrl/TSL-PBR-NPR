import type { Texture } from 'three/webgpu';
import { clamp, dot, float, max, min, normalize, pow, smoothstep, step, vec2, type N } from '../../../src/tsl/compat';
import { U } from '../../../src/tsl/uniforms';
import { bicubic } from './bicubic';

export interface FaceMapResult {
  /** 0 = 阴影，1 = 受光 */
  lit: N;
  /** 展开后的阈值场，与 threshold 比较 */
  field: N; threshold: N;
  /** 通道原值：R 区域遮罩，G 眼部提亮，B 鼻线，A 阈值场 */
  map: N;
}

/**
 * 游戏 FaceMap 的 Face SDF，按社区 HSR Shader 1.07 的 “Face Factor” 节点组。
 * 与 faceSdf.ts 的程序化双通道图是两条独立路径：这里用模型自己的 UV，阈值场在 A 通道、只覆盖半边光照，
 * 另一半靠镜像 U 得到。两种贴图的语义不同，不能互换。
 */
export function faceMapSdf(map: Texture, uvNode: N): FaceMapResult {
  // 主光投到头部水平面。竖直光时水平分量为 0，退回正面光
  const L = U.keyDirWorld;
  const flat = L.sub(U.headUp.mul(dot(L, U.headUp)));
  const dir = normalize(flat.add(U.headForward.mul(1e-6)));
  const front = dot(dir, U.headForward), side = dot(dir, U.headRight);

  const m = bicubic(map, uvNode).toVar();
  const mirrored = bicubic(map, uvNode.mul(vec2(-1, 1))).toVar();
  // A − R + min(2R, 1)：R 为 0 或 1 时等于 A，过渡带里把阈值抬高，避免遮罩边缘漏出阴影
  const field = (t: N) => t.a.sub(t.r).add(min(t.r.mul(2), 1));
  const f = side.greaterThan(0).select(field(m), field(mirrored)).toVar();

  // 0.95³ 来自节点 Shadow Position 0.55：(2 − (0.55 + 0.5))³
  const t = pow(clamp(float(1).sub(front).mul(0.5), 0, 0.999), 0.95 ** 3).toVar();
  const lit = smoothstep(t.sub(0.001), t.add(0.001), f).mul(m.r.add(1));
  // R 遮罩区（嘴内、耳后等）不参与 SDF，另给一份随光照减弱的亮度
  const fixed = max(float(1).sub(t), 0).mul(m.r.sub(step(0.55, m.r)));
  return { lit: clamp(lit.add(fixed), 0, 1), field: f, threshold: t, map: m };
}
