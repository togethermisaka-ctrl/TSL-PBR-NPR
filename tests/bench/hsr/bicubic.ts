import type { Texture } from 'three/webgpu';
import { Fn, floor, texture, vec2, vec4, type N } from '../../../src/tsl/compat';
import { textureLevel } from './tsl';

/** 三次 B 样条采样，只取第 0 级 mip，与 Blender 图像节点的 Cubic 一致。贴图需为线性过滤。 */
export const bicubic = (map: Texture, uvNode: N): N => Fn(() => {
  const size = vec2(texture(map).size(0)).toVar();
  const p = uvNode.mul(size).toVar();
  const c = floor(p.sub(0.5)).add(0.5).toVar();
  const f = p.sub(c).toVar(), f2 = f.mul(f).toVar(), f3 = f2.mul(f).toVar();
  const w3 = f3.div(6);
  const w0 = f2.mul(0.5).sub(f3.div(6)).sub(f.mul(0.5)).add(1 / 6).toVar();
  const w1 = f3.mul(0.5).sub(f2).add(2 / 3).toVar();
  const w2 = vec2(1).sub(w0).sub(w1).sub(w3).toVar();
  const s0 = w0.add(w1).toVar(), s1 = w2.add(w3).toVar();
  const a = c.sub(1).add(w1.div(s0)).div(size).toVar(), b = c.add(1).add(w3.div(s1)).div(size).toVar();
  const at = (x: N, y: N) => textureLevel(map, vec2(x, y), 0);
  return vec4(
    at(a.x, a.y).mul(s0.x.mul(s0.y)).add(at(b.x, a.y).mul(s1.x.mul(s0.y)))
      .add(at(a.x, b.y).mul(s0.x.mul(s1.y))).add(at(b.x, b.y).mul(s1.x.mul(s1.y))),
  );
})();
