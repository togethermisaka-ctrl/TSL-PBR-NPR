import {
  AddEquation, BackSide, CustomBlending, DoubleSide, LessDepth, MeshBasicNodeMaterial, OneFactor, SrcColorFactor, Vector4, ZeroFactor, type Texture,
} from 'three/webgpu';
import {
  attribute, clamp, dot, float, floor, max, min, mix, mrt, normalize, output, pow, saturate,
  uv, vec2, vec3, vec4, cameraPosition, positionLocal, positionWorld, type N,
} from '../../../src/tsl/compat';
import { faceDirection, frontFacing, textureLevel, uniformArray } from './tsl';
import { bicubic } from './bicubic';
import { faceMapSdf } from './faceMapSdf';
import { characterClipPos } from '../../../src/tsl/nodes/space';
import { U } from '../../../src/tsl/uniforms';


/**
 * 社区 HSR Shader 1.07 节点图的 TSL 对照分支，只供 Blender 对照研究，核心（src/）不得引用。
 * 公式逐条来自节点图；数值参数由导出清单传入，不在这里写死某个角色。
 */
export interface HsrMaps { color: Texture; lightMap?: Texture; ramp: Texture; faceMap?: Texture }
export type HsrParams = Record<string, number | number[]>;

const BACK = 0.877362; // 节点 “BackColor”，背面整体压暗
const doubleUv = (): N => frontFacing.select(uv(0), uv(1)); // 正面 UV0，背面 UV1
const faceNormal = (): N => normalize(attribute('normal', 'vec3')).mul(faceDirection);

/** LightMap.A 的 8 级材质分区，0..7 */
const region = (a: N): N => clamp(floor(a.mul(8)), 0, 7);

/** Ramp：最近邻，行 = 2×分区 + 1（自下而上）。偏四分之一行避开行边界的取整歧义 */
function rampAt(ramp: Texture, x: N, reg: N): N {
  const h = (ramp.image as { height: number }).height;
  const row = min(reg.mul(2).add(1).div(16), 1).mul(h).add(0.25).floor().add(0.5).div(h);
  return textureLevel(ramp, vec2(x.clamp(0.5 / 256, 1 - 0.5 / 256), row), 0).rgb;
}

/** 节点组 “Shadow Calc”：4·AO·顶点色·半兰伯特，压到 0.25..1.1 作为 Ramp 横坐标 */
function shadowX(ao: N): N {
  const half = saturate(dot(faceNormal(), U.keyDirWorld).mul(0.5).add(0.5));
  return clamp(ao.mul(4).mul(attribute('color', 'vec4').r).mul(half), 0.001, 1).mul(0.85).add(0.25);
}

const perRegion = (p: HsrParams, key: string): number[] => Array.from({ length: 8 }, (_, i) => p[`${key}${i}`] as number);
const pick = (values: number[], reg: N): N => uniformArray(values, 'float').element(reg.toInt());
const pickColor = (values: number[][], reg: N): N =>
  uniformArray(values.map((v) => new Vector4(...(v as [number, number, number, number]))), 'vec4').element(reg.toInt()).rgb;

/** 节点组 “Specular Calc”。NdotH 用未归一化的 V+L，与节点图一致 */
function specular(kind: 'hair' | 'body', p: HsrParams, sh: N, mask: N, reg: N): N {
  const V = normalize(cameraPosition.sub(positionWorld));
  const ndh = dot(faceNormal(), V.add(U.keyDirWorld)).toVar();
  const shin = pick(perRegion(p, '_SpecularShininess'), reg), rough = pick(perRegion(p, '_SpecularRoughness'), reg);
  const hide = mask.oneMinus();
  const broad = saturate(pow(max(ndh.add(0.5).mul(0.6), 0.01), shin).mul(rough));
  const area = saturate(broad.sub(hide.sub(sh)).mul(saturate(float(1).div(sh.mul(2)))));
  const tight = saturate(saturate(pow(max(ndh, 0.01), shin).mul(saturate(rough.add(1)))).sub(hide));
  // 头发用 5 倍、身体用 1.85 倍后取 50 次方，得到硬边高光
  const hard = kind === 'hair' ? pow(saturate(area.mul(tight)).mul(5), 50) : pow(area.mul(1.85), 50);
  return saturate(saturate(hard).mul(pick(perRegion(p, '_SpecularIntensity'), reg)));
}

function setup(m: MeshBasicNodeMaterial, rgb: N, alpha: N = float(1)) {
  const self = m as any;
  self.vertexNode = characterClipPos();
  self.colorNode = vec4(rgb, alpha);
  // 不参与本仓库的 Rim 与 Bloom
  self.mrtNode = mrt({ output, normal: vec4(0.5, 0.5, 1, 0), emissive: vec4(0) });
}

abstract class Study extends MeshBasicNodeMaterial {
  customProgramCacheKey() { return super.customProgramCacheKey() + this.uuid; }
}

export class HsrFaceMaterial extends Study {
  constructor(maps: HsrMaps, p: HsrParams, view: 'final' | 'lit' | 'field' = 'final') {
    super();
    this.side = DoubleSide;
    const f = faceMapSdf(maps.faceMap!, uv(0));
    let c: N = bicubic(maps.color, doubleUv()).rgb.mul(frontFacing.select(1, BACK)).toVar();
    // 鼻线：先混鼻线色，再混“色相转 180°、明度取负”的颜色，效果是把线压黑
    const n = p._NoseLineColor as number[];
    c = mix(c, vec3(n[0], n[1], n[2]), f.map.b).toVar();
    const hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b));
    c = mix(c, c.sub(hi.add(lo)), f.map.b).toVar();
    // 眼部提亮：G−R 区域按 x/0.35 拉亮
    const eye = f.map.g.sub(f.map.r).mul(p['Eye Emission / 0 = Off, 10 = Max'] as number);
    c = mix(c, min(c.div(0.35), 1), eye);
    const shade = rampAt(maps.ramp, mix(float(0.542395), 1, f.lit), float(0));
    setup(this, view === 'lit' ? vec3(f.lit) : view === 'field' ? vec3(f.field) : c.mul(shade));
  }
}

export class HsrSurfaceMaterial extends Study {
  constructor(kind: 'hair' | 'body', maps: HsrMaps, p: HsrParams) {
    super();
    this.side = DoubleSide;
    const at = doubleUv();
    const tex = bicubic(maps.color, at).toVar(), lm = bicubic(maps.lightMap!, at).toVar();
    const base = tex.rgb.mul(frontFacing.select(1, BACK)).toVar();
    const reg = region(lm.a).toVar(), sh = shadowX(lm.g).toVar();
    let c: N = base.mul(rampAt(maps.ramp, sh, reg));
    const spec = Array.from({ length: 8 }, (_, i) => p[`_SpecularColor${i}`] as number[]);
    if (spec.some((s) => s[0] + s[1] + s[2] > 0)) c = c.add(base.mul(pickColor(spec, reg)).mul(specular(kind, p, sh, lm.b, reg)));
    const alpha = (p['Use Alpha'] as number) > 0;
    this.transparent = alpha;
    this.depthWrite = true;
    setup(this, c, alpha ? tex.a : float(1));
  }
}

/** 眼上阴影片：把后面的画面乘上一个颜色 */
export class HsrEyeShadowMaterial extends Study {
  constructor(p: HsrParams) {
    super();
    this.side = DoubleSide;
    this.transparent = true;
    this.depthWrite = false;
    Object.assign(this, { blending: CustomBlending, blendEquation: AddEquation, blendSrc: ZeroFactor, blendDst: SrcColorFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor });
    const c = p._ExEyeColor as number[], t = p['_ExEye Transparency'] as number;
    const k = c.map((v) => v + (1 - v) * t);
    setup(this, vec3(k[0], k[1], k[2]));
  }
}

/** 反向外扩壳：位移由导出清单给出（Blender 几何节点的实际结果，焊接后法线 × 宽度 × 顶点色 A），颜色按 LightMap.A 分区 */
export class HsrOutlineMaterial extends Study {
  constructor(p: HsrParams, lightMap?: Texture) {
    super();
    this.side = BackSide;
    this.depthFunc = LessDepth; // 宽度为 0 处壳与表面重合，深度相等时保留表面
    const colors = Array.from({ length: 8 }, (_, i) => p[`Outline Color ${i}`] as number[]);
    const reg = lightMap ? region(bicubic(lightMap, uv(0)).a) : float(0);
    setup(this, pickColor(colors, reg));
    (this as any).positionNode = positionLocal.add(attribute('outlineOffset', 'vec3'));
  }
}
