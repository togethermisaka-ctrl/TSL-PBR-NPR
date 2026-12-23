import type { RampRow } from './style';

/**
 * 统一材质语义：一种材质是什么、对光怎么反应，全部写在这张表里。
 * 着色器、描边、装配、阴影都只读这里的字段，不判断材质名。加一种材质 = 加一行。
 * 加载器负责把任意来源的模型归到这些语义上；表里不出现角色或游戏名。
 */
export type MatKind =
  | 'face' | 'skin' | 'hair' | 'iris' | 'eye' | 'sclera' | 'eyeHighlight' | 'brow'
  | 'cloth' | 'metal' | 'patent' | 'stocking' | 'glass' | 'veil';

export interface Surface {
  /** 写进 MRT 的材质编号，1..14；15 留给描边 */
  id: number;

  // ── 物理基础：源模型没有给出时的默认值 ──
  roughness: number;
  metalness: number;
  sheen?: number;
  clearcoat?: number;
  /** 直接高光 / 环境反射权重，缺省 1 = 不压制 */
  specular?: number;
  ibl?: number;
  /** 漫反射权重：常数，或随视角从掠射到正视变化（薄织物掠射处纱线密度高） */
  diffuse?: number | { graze: number; facing: number; power: number };

  // ── 风格响应 ──
  ramp: RampRow;
  /** 深度边缘光权重 */
  rim: number;
  /** 掠射绒光 */
  fuzz?: { amount: number; power: number };
  /** 皮肤：次表面暖边、忽略法线贴图、描边用皮肤墨色 */
  skin?: boolean;
  /** 限制最高亮度，防止过曝与 Bloom 糊脸 */
  clamp?: boolean;
  /** 明暗坐标来源，缺省为 N·L。faceSdf = 脸部阈值场；head = 随头部朝向整体变化 */
  shade?: 'faceSdf' | 'head';
  /** 接收前发的屏幕空间投影 */
  hairShadow?: boolean;
  /** 发丝高光 */
  strands?: boolean;
  /** 内凹视差与焦散（只作用在加载时认出的虹膜上，同一材质里的睫毛等不受影响） */
  parallax?: boolean;
  /** 正视透出肤色 */
  skinThrough?: boolean;
  /** 掠射压暗并增厚 */
  sheetEdge?: boolean;
  /** 把固有色作为自发光送入 Bloom 的比例 */
  glow?: number;
  /** 忽略源模型的自发光（常把手绘高光存进去，会与我们的高光重复） */
  ignoreEmissive?: boolean;

  // ── 绘制 ──
  /** 接收 ShadowMap */
  shadowMap?: boolean;
  /** 反向外扩描边：宽度权重与深度后推倍数。不写 = 不描边 */
  outline?: { width: number; push: number };
  /** 前发：写 Hair Depth，并让下层的 overlay 透出来 */
  veilsFace?: boolean;
  /** 透过前发显示（眉眼） */
  overlay?: boolean;
  /** 半透明画法：tips = 实心先写深度 + 柔边混合；sheet = 先背面后正面 */
  blend?: 'tips' | 'sheet';
  /** 可能与脸共用图集，需要逐像素区分裸露皮肤 */
  mayContainSkin?: boolean;
}

/** 脸与身体皮肤共用的一组：任何一项不同都会在脖子处出接缝 */
const SKIN = { roughness: 0.6, metalness: 0, specular: 0.15, ibl: 0.1, ramp: 'skin', clamp: true, skin: true, ignoreEmissive: true } as const;
const LINE = { width: 1, push: 1 };

export const SURFACES: Record<MatKind, Surface> = {
  face: { id: 1, ...SKIN, rim: 0.7, shade: 'faceSdf', hairShadow: true, outline: { width: 0.55, push: 6 } },
  skin: { id: 2, ...SKIN, rim: 0.8, shadowMap: true, outline: { width: 0.8, push: 1 } },
  // 头发自投影太碎，不接收 ShadowMap
  hair: {
    id: 3, roughness: 0.65, metalness: 0, specular: 0.1, ibl: 0.15, ramp: 'hair', rim: 1, strands: true, ignoreEmissive: true,
    veilsFace: true, blend: 'tips', outline: { width: 0.9, push: 4 },
  },
  // iris = 只有虹膜的材质；eye = 虹膜与睫毛、高光画在一起；sclera = 单独的眼白
  iris: { id: 4, roughness: 0.3, metalness: 0, specular: 0, ibl: 0.05, ramp: 'eye', rim: 0, shade: 'head', parallax: true, overlay: true },
  eye: { id: 5, roughness: 0.5, metalness: 0, specular: 0, ibl: 0.05, ramp: 'eye', rim: 0, clamp: true, shade: 'head', parallax: true, overlay: true },
  sclera: { id: 14, roughness: 0.5, metalness: 0, specular: 0, ibl: 0.05, ramp: 'eye', rim: 0, clamp: true, shade: 'head', overlay: true },
  eyeHighlight: { id: 6, roughness: 0.5, metalness: 0, specular: 0, ibl: 0, ramp: 'neutral', rim: 0, shade: 'head', glow: 0.8, overlay: true },
  brow: { id: 7, roughness: 0.8, metalness: 0, specular: 0, ibl: 0, ramp: 'eye', rim: 0, shade: 'head', overlay: true },
  cloth: {
    id: 8, roughness: 0.88, metalness: 0, specular: 0.6, ibl: 0.3, sheen: 0.3, diffuse: 0.85, ramp: 'cloth', rim: 1,
    fuzz: { amount: 0.8, power: 2.5 }, shadowMap: true, outline: LINE, mayContainSkin: true,
  },
  metal: { id: 9, roughness: 0.25, metalness: 1, ramp: 'hard', rim: 1, shadowMap: true, outline: LINE },
  patent: { id: 10, roughness: 0.45, metalness: 0, ibl: 0.8, clearcoat: 1, diffuse: 0.6, ramp: 'hard', rim: 1, shadowMap: true, outline: LINE },
  stocking: {
    id: 11, roughness: 0.7, metalness: 0, specular: 0.5, ibl: 0.3, sheen: 0.2, diffuse: { graze: 0.08, facing: 0.9, power: 1.6 }, ramp: 'stocking', rim: 1,
    fuzz: { amount: 0.9, power: 7 }, skinThrough: true, shadowMap: true, outline: LINE,
  },
  glass: { id: 12, roughness: 0.1, metalness: 0, ramp: 'neutral', rim: 0 },
  veil: {
    id: 13, roughness: 0.9, metalness: 0, specular: 0.3, ibl: 0.2, sheen: 0.5, ramp: 'cloth', rim: 0,
    fuzz: { amount: 0.25, power: 2.5 }, sheetEdge: true, blend: 'sheet',
  },
};

/** 加载器写、描边读的平滑法线属性名（xyz = 切线空间方向，w = 宽度） */
export const SMOOTH_NORMAL = '_SMOOTH_NORMAL';

/** 描边在 MRT 里的编号 */
export const OUTLINE_ID = 15;
