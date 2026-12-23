import type { Color } from 'three/webgpu';
import { luminance, max, smoothstep, uniform, type N } from '../compat';

/** 参考肤色与固有色的色度比较。只用于与脸共用图集的材质，避免把米色衣服误判成皮肤。 */
export function skinMask(albedo: N, reference: Color): N {
  const chroma = (c: { r: number; b: number }) => (c.r - c.b) / Math.max(c.r, 1e-4);
  const c0 = uniform(Math.max(0.05, chroma(reference)));
  const y0 = uniform(Math.max(1e-3, 0.2126 * reference.r + 0.7152 * reference.g + 0.0722 * reference.b));
  const c = albedo.r.sub(albedo.b).div(max(albedo.r, 1e-3));
  return smoothstep(c0.mul(0.3), c0.mul(0.65), c)
    .mul(smoothstep(-0.02, 0.03, albedo.r.sub(albedo.g))) // 暖色：R ≥ G
    .mul(smoothstep(y0.mul(0.2), y0.mul(0.45), luminance(albedo)));
}
