/**
 * 统一美术语言：核心里所有「颜色与手感」的决定都在这里，着色器代码只引用、不自带颜色。
 * 按材质家族定义，不按角色定义；要为某个角色改这里的值，必须对全部测试角色成立。
 */

/** 每行一种材质家族。脸与身体皮肤必须用同一行，这是脖子不穿帮的前提。 */
export const RAMP_ROWS = ['skin', 'hair', 'cloth', 'hard', 'stocking', 'eye', 'neutral', 'spare'] as const;
export type RampRow = (typeof RAMP_ROWS)[number];

export interface RowSpec { shadow: string; deep: string; soft: number; bias?: number; sss?: string; sssWidth?: number }

/** 手调色阶。改后重新 bakeRamp 即可，不重编译着色器 */
export const RAMP_SPEC: Record<RampRow, RowSpec> = {
  skin: { shadow: '#e0a294', deep: '#c98a84', soft: 0.04, sss: '#e87860', sssWidth: 0.14 },
  hair: { shadow: '#9088b8', deep: '#7c74a4', soft: 0.04 },
  cloth: { shadow: '#747eae', deep: '#5f689a', soft: 0.62, bias: 0.32 }, // 纤维多次散射：过渡带宽且偏向受光侧，正对光处仍到 1（不发灰）
  hard: { shadow: '#8f98c0', deep: '#767fa8', soft: 0.03 },
  stocking: { shadow: '#8a7f98', deep: '#6f6580', soft: 0.16 },
  eye: { shadow: '#c8c0d8', deep: '#c8c0d8', soft: 0.9 },
  neutral: { shadow: '#ffffff', deep: '#ffffff', soft: 0.1 },
  spare: { shadow: '#9aa2c6', deep: '#7f87b0', soft: 0.1 },
};

/** 线性 RGB */
type Rgb = readonly [number, number, number];

export const STYLE = {
  /** 皮肤掠射边的次表面暖光 */
  skinGlow: { color: [0.9, 0.3, 0.2] as Rgb, power: 2.5, amount: 0.45 },
  /** 绒光在深色布上的下限，否则像落灰 */
  fuzzDarkFloor: 0.12,
  /** 织物 sheen */
  sheen: { color: '#d8dcf0', roughness: 0.5 },
  /** 漆皮清漆：F0 高于物理值 0.04，要更亮的正视反射 */
  lacquer: { f0: 0.12, roughness: 0.08 },
  /** 薄织物正视透出的肤色 */
  skinThrough: { color: [0.75, 0.45, 0.36] as Rgb, power: 2.5, amount: 0.55 },
  /** 薄纱没有描边壳，用掠射压暗 + 增厚统一线稿感 */
  sheetEdge: { power: 3, darken: 0.45, thicken: 0.5 },
  /** 描边：固有色提饱和后乘墨色。皮肤偏深棕红而不是黑 */
  ink: { saturation: 1.35, tint: 0.5, skin: { color: '#c8604c', value: 0.42 }, other: { color: '#8088a8', value: 0.28 } },
} as const;
