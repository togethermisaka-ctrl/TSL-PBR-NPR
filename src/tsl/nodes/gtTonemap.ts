import { exp, max, mix, smoothstep, step, vec3, type N } from '../compat';

/** Uchimura 参数：P 峰值, a 对比, m 线性段起点, l 线性段长度, c 暗部幂, b 黑位 */
export const GT = { P: 1, a: 1, m: 0.22, l: 0.45, c: 1.2, b: 0 };

function consts({ P, a, m, l } = GT) {
  const l0 = ((P - m) * l) / a, S0 = m + l0, S1 = m + a * l0;
  return { S0, S1, CP: -((a * P) / (P - S1)) / P };
}

/** CPU 版本，供单测与 LUT 使用；必须与下面的节点逐项一致。 */
export function gtTonemapScalar(x: number, p = GT): number {
  const { S0, S1, CP } = consts(p);
  const k = Math.min(1, Math.max(0, x / p.m));
  const w0 = 1 - k * k * (3 - 2 * k), w2 = x >= S0 ? 1 : 0, w1 = 1 - w0 - w2;
  return (p.m * Math.pow(Math.max(x, 0) / p.m, p.c) + p.b) * w0 + (p.m + p.a * (x - p.m)) * w1
    + (p.P - (p.P - S1) * Math.exp(CP * (x - S0))) * w2;
}

/**
 * 保色相混合比。逐通道 GT 在高光区色相最多偏 39°（E=4，OKLCH），做不到还原原画色板；
 * 按最大通道等比缩放则完全不偏，但高光不会趋白。0.9 是满足 <3°/<12° 门禁的折中。
 */
export const GT_HUE_PRESERVE = 0.9;

export function gtTonemapRgb(c: [number, number, number]): [number, number, number] {
  const M = Math.max(...c, 1e-6), k = gtTonemapScalar(M) / M;
  return c.map((v) => gtTonemapScalar(v) * (1 - GT_HUE_PRESERVE) + v * k * GT_HUE_PRESERVE) as [number, number, number];
}

export function gtTonemap(color: N): N {
  const c = max(color, 0).toVar();
  const M = max(max(c.r, c.g), max(c.b, 1e-6)).toVar();
  return mix(curve(c), c.mul(curve(vec3(M)).x.div(M)), GT_HUE_PRESERVE);
}

function curve(color: N, p = GT): N {
  const { S0, S1, CP } = consts(p);
  const x = max(color, 0).toVar();
  const w0 = smoothstep(0, p.m, x).oneMinus();
  const w2 = step(S0, x);
  const w1 = w0.add(w2).oneMinus();
  return max(x, 1e-6).div(p.m).pow(p.c).mul(p.m).add(p.b).mul(w0)
    .add(x.sub(p.m).mul(p.a).add(p.m).mul(w1))
    .add(exp(x.sub(S0).mul(CP)).mul(S1 - p.P).add(p.P).mul(w2));
}
