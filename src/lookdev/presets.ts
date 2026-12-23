import { Color } from 'three/webgpu';

export interface TodPreset {
  name: string; az: number; el: number; kelvin: number; key: number; ibl: number; hdri: string;
  bg: [string, string];
  fills?: { az: number; el: number; color: string; intensity: number }[];
}

export const PRESETS: Record<string, TodPreset> = {
  noon: { name: 'TOD-01 正午强光', az: 15, el: 72, kelvin: 5800, key: 3.2, ibl: 1.0, hdri: 'sunflowers_puresky', bg: ['#a8c4e0', '#6d8fb8'] },
  classic: { name: 'TOD-02 经典主光', az: 35, el: 30, kelvin: 5200, key: 2.2, ibl: 0.85, hdri: 'studio_small_09', bg: ['#c3c6d2', '#8a8fa6'] },
  rim: { name: 'TOD-03 侧逆光', az: 140, el: 22, kelvin: 3600, key: 2.8, ibl: 0.75, hdri: 'kiara_1_dawn', bg: ['#8a7080', '#3a3348'] },
  back: { name: 'TOD-04 正背光', az: 180, el: 15, kelvin: 4200, key: 3.0, ibl: 0.65, hdri: 'kloppenheim_06_puresky', bg: ['#5a5c78', '#262a40'] },
  neon: {
    name: 'TOD-05 赛博霓虹', az: -45, el: 25, kelvin: 7500, key: 0.8, ibl: 0.55, hdri: 'neon_photostudio', bg: ['#2c2250', '#0c0d1e'],
    fills: [{ az: 75, el: 10, color: '#ff2aa8', intensity: 2.5 }, { az: -100, el: 15, color: '#1fd8ff', intensity: 2.5 }],
  },
};

/** 色温 → 线性 RGB，亮度归一到绿通道不偏移太多（Tanner Helland 拟合，再按 6500K 归一）。 */
export function kelvinToColor(k: number): Color {
  const raw = (K: number) => {
    const t = K / 100;
    const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
    const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
    const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    return new Color().setRGB(...([r, g, b].map((v) => Math.min(255, Math.max(0, v)) / 255) as [number, number, number]), 'srgb');
  };
  const c = raw(k), w = raw(6500);
  c.setRGB(c.r / w.r, c.g / w.g, c.b / w.b);
  // 单位亮度，这样调色温不会改变曝光
  return c.multiplyScalar(1 / (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b));
}

/** 方位角 0°=正面(+Z)，正值朝 +X；返回指向光源的单位向量 */
export function dirFromAzEl(az: number, el: number): [number, number, number] {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}
