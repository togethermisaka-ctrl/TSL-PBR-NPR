import { describe, expect, it } from 'vitest';
import { GT, gtTonemapRgb, gtTonemapScalar as f } from '../../src/tsl/nodes/gtTonemap';

type V = [number, number, number];
const toOklab = ([r, g, b]: V): V => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.4072456426 * m - 0.6477321 * s];
};
const fromOklch = (L: number, C: number, h: number): V => {
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
};
const hue = (c: V) => { const [, a, b] = toOklab(c); return Math.atan2(b, a) * 180 / Math.PI; };
const maxShift = (C: number, E: number) => {
  let worst = 0;
  for (let i = 0; i < 36; i++) {
    const c = fromOklch(0.65, C, (i * 10 * Math.PI) / 180).map((v) => Math.max(0, v) * E) as V;
    const d = Math.abs(hue(gtTonemapRgb(c)) - hue(c));
    worst = Math.max(worst, Math.min(d, 360 - d));
  }
  return worst;
};

describe('GT tonemap', () => {
  it('单调且不超过峰值', () => {
    let prev = -1;
    for (let x = 0; x <= 100; x += x < 2 ? 0.0005 : 0.05) {
      const y = f(x);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-6);
      expect(y).toBeLessThanOrEqual(GT.P + 1e-9);
      prev = y;
    }
  });
  it('线性段保持斜率', () => expect(f(0.5) - f(0.4)).toBeCloseTo(0.1, 6));
  it.each([0.1, 0.16])('36 色相偏移（OKLCH，彩度 %f）：E=1 <3°，E=4 <12°', (C) => {
    expect(maxShift(C, 1)).toBeLessThan(3);
    expect(maxShift(C, 4)).toBeLessThan(12);
  });
});
