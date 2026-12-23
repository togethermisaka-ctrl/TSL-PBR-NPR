import { BackSide, Color, DoubleSide, FrontSide, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, type DataTexture, type Side, type Texture, type Vector2 } from 'three/webgpu';
import type { MatKind } from '../../assets/classifier';
import {
  Fn, If, dot, emissive, float, luminance, max, metalness, min, mix, mrt, normalView, output, positionViewDirection,
  roughness, screenUV, smoothstep, step, texture, uniform, uv, vec3, vec4, directionToColor, diffuseColor, saturate, type N,
} from '../compat';
import { StylizedPhysicalLightingModel, dbgAllDiffuse, dbgDiffuse, dbgDirectSpecular, dbgSpecular, type StylizedOptions } from '../lighting/StylizedPhysicalLightingModel';
import { bangsShadow } from '../nodes/bangsShadow';
import { eyeParallax } from '../nodes/eyeParallax';
import { faceSdf } from '../nodes/faceSdf';
import { hairKajiyaKay } from '../nodes/hairKajiyaKay';
import { skinMask } from '../nodes/skinMask';
import type { RampRow } from '../nodes/toonRamp';
import { characterClipPos, linearDepth } from '../nodes/space';
import { U } from '../uniforms';

/** 渲染期共享的纹理资源（管线与烘焙产物）。 */
export interface SharedTextures {
  faceSdf: DataTexture;
  ramp: DataTexture;
  strandNoise: DataTexture;
  hairDepth: Texture;
  eyeColor: Texture;
  eyeDepth: Texture;
  /** 不透明场景色 + 背景，带 mip，供透射采样 */
  backdrop: Texture;
}

/** 从任意源材质（MToon / Standard）抽取的最小贴图集 */
export interface SourceMaps {
  name: string;
  color: Color;
  map?: Texture | null;
  normalMap?: Texture | null;
  /** GLTFLoader 对没有切线的网格用 y=-1 翻转绿通道，丢掉它凹凸会反 */
  normalScale?: Vector2;
  /** 只作用于间接光（glTF 规定），不压直接光高光 */
  aoMap?: Texture | null;
  aoMapIntensity?: number;
  /** 源材质声明的 KHR 扩展参数，原样交给 MeshPhysicalNodeMaterial */
  physical?: PhysicalParams;
  roughnessMap?: Texture | null;
  metalnessMap?: Texture | null;
  emissiveMap?: Texture | null;
  emissive?: Color;
  roughness?: number;
  metalness?: number;
  alphaTest?: number;
  transparent?: boolean;
  opacity?: number;
  side?: Side;
}

/** 清漆 / 绒面 / 各向异性 / 透射 / IOR / 高光扩展的属性名，与 MeshPhysicalMaterial 一致 */
export const PHYSICAL_KEYS = [
  'clearcoat', 'clearcoatMap', 'clearcoatRoughness', 'clearcoatRoughnessMap', 'clearcoatNormalMap', 'clearcoatNormalScale',
  'sheen', 'sheenColor', 'sheenColorMap', 'sheenRoughness', 'sheenRoughnessMap',
  'anisotropy', 'anisotropyRotation', 'anisotropyMap',
  'transmission', 'transmissionMap', 'ior', 'thickness', 'thicknessMap', 'attenuationColor', 'attenuationDistance',
  'specularIntensity', 'specularIntensityMap', 'specularColor', 'specularColorMap',
] as const;
export type PhysicalParams = Partial<Pick<MeshPhysicalNodeMaterial, (typeof PHYSICAL_KEYS)[number]>>;

interface KindParams {
  id: number; row: RampRow; rough: number; metal: number; specular?: number; ibl?: number;
  rim: number; sheen?: number; fuzz?: number; clearcoat?: number; clamp?: boolean;
}

const SKIN = { rough: 0.6, specular: 0.15, ibl: 0.1 };
export const KINDS: Record<MatKind, KindParams> = {
  // 脸与身体皮肤：同一行 Ramp、同一组高光/IBL 权重
  face: { id: 1, row: 'skin', metal: 0, ...SKIN, rim: 0.7, clamp: true },
  skin: { id: 2, row: 'skin', metal: 0, ...SKIN, rim: 0.8, clamp: true },
  hair: { id: 3, row: 'hair', rough: 0.65, metal: 0, specular: 0.1, ibl: 0.15, rim: 1 },
  iris: { id: 4, row: 'eye', rough: 0.3, metal: 0, specular: 0, ibl: 0.05, rim: 0 },
  eye: { id: 5, row: 'eye', rough: 0.5, metal: 0, specular: 0, ibl: 0.05, rim: 0, clamp: true },
  eyeHighlight: { id: 6, row: 'neutral', rough: 0.5, metal: 0, specular: 0, ibl: 0, rim: 0 },
  brow: { id: 7, row: 'eye', rough: 0.8, metal: 0, specular: 0, ibl: 0, rim: 0 },
  cloth: { id: 8, row: 'cloth', rough: 0.88, metal: 0, specular: 0.6, ibl: 0.3, rim: 1, sheen: 0.3, fuzz: 0.8 },
  metal: { id: 9, row: 'hard', rough: 0.25, metal: 1, rim: 1 },
  patent: { id: 10, row: 'hard', rough: 0.45, metal: 0, ibl: 0.8, rim: 1, clearcoat: 1 },
  stocking: { id: 11, row: 'stocking', rough: 0.7, metal: 0, specular: 0.5, ibl: 0.3, rim: 1, sheen: 0.2, fuzz: 0.9 },
  glass: { id: 12, row: 'neutral', rough: 0.1, metal: 0, rim: 0 },
  veil: { id: 13, row: 'cloth', rough: 0.9, metal: 0, specular: 0.3, ibl: 0.2, rim: 0, sheen: 0.5, fuzz: 0.25 },
};

/** 这些材质接收 ShadowMap；脸用 SDF、头发自投影太碎，都不接收 */
export const receivesShadow = (k: MatKind) => ['skin', 'cloth', 'metal', 'patent', 'stocking'].includes(k);

export interface MaterialOptions {
  hasIris?: boolean;
  /** 与脸共用图集时的参考肤色，启用逐像素皮肤判定 */
  skinReference?: Color;
  /** 半透明双 Pass 的角色 */
  pass?: 'prepass' | 'blend' | 'back' | 'front';
}

const isDebug = (mode: number): N => U.debugMode.equal(mode).and(screenUV.x.lessThan(U.splitX));

export class CharacterMaterial extends MeshPhysicalNodeMaterial {
  private stylized: StylizedOptions;
  /** 供模板导出复用源贴图 */
  readonly sourceMap: Texture | null;
  readonly sourceEmissiveMap: Texture | null;
  readonly sourceColor: Color;

  constructor(readonly kind: MatKind, src: SourceMaps, shared: SharedTextures, opts: MaterialOptions = {}) {
    super();
    const k = KINDS[kind];
    const self = this as any;
    this.name = `${src.name}:${kind}`;
    this.sourceMap = src.map ?? null;
    this.sourceEmissiveMap = src.emissiveMap ?? null;
    this.sourceColor = src.color.clone();
    if (src.side !== undefined) this.side = src.side;
    this.alphaTest = src.alphaTest ?? 0;
    this.transparent = src.transparent ?? false;
    if (opts.pass === 'prepass') { this.transparent = false; this.alphaTest = 0.72; } // 实心主体先写深度
    if (opts.pass === 'back') this.side = BackSide;
    if (opts.pass === 'front') this.side = FrontSide;
    this.depthWrite = !this.transparent;

    // ── 固有色 ──
    const tint = uniform(src.color.clone());
    let uvNode: N = null, caustic: N = null;
    if (kind === 'iris' && opts.hasIris) ({ uv: uvNode, caustic } = eyeParallax());
    const tex: N = src.map ? texture(src.map, uvNode ?? uv(src.map.channel)) : vec4(1);
    let albedo: N = tex.rgb.mul(tint);
    if (caustic) albedo = albedo.add(albedo.mul(caustic).mul(U.irisCaustic).mul(2));
    const ndv = saturate(dot(normalView, positionViewDirection));
    if (kind === 'stocking') albedo = mix(albedo, vec3(0.75, 0.45, 0.36), ndv.pow(2.5).mul(0.55)); // 正视透肉
    const skin: N = opts.skinReference ? skinMask(albedo, opts.skinReference) : null;
    let alpha: N = tex.a.mul(src.opacity ?? 1);
    // 薄纱不能用反向外扩壳，改为掠射压暗 + 增厚来统一线稿感
    if (kind === 'veil') {
      const edge = ndv.oneMinus().pow(3);
      albedo = albedo.mul(mix(float(1), float(0.45), edge));
      alpha = saturate(alpha.add(edge.mul(0.5).mul(alpha)));
    }
    self.colorNode = vec4(mix(albedo, vec3(0.5), U.gray), alpha);

    // ── PBR 参数：有贴图用贴图，否则用材质类默认值 ──
    this.roughness = src.roughness ?? k.rough;
    this.metalness = src.metalness ?? k.metal;
    this.roughnessMap = src.roughnessMap ?? null;
    this.metalnessMap = src.metalnessMap ?? null;
    if (src.normalMap && kind !== 'face' && kind !== 'skin') {
      this.normalMap = src.normalMap;
      if (src.normalScale) this.normalScale.copy(src.normalScale);
    }
    this.aoMap = src.aoMap ?? null;
    this.aoMapIntensity = src.aoMapIntensity ?? 1;
    if (k.sheen) { this.sheen = k.sheen; this.sheenRoughness = 0.5; this.sheenColor.set('#d8dcf0'); }
    if (k.clearcoat) { this.clearcoat = k.clearcoat; this.clearcoatRoughness = 0.08; }
    // 源材质明确声明的扩展参数优先于材质类默认值
    const p = src.physical ?? {};
    const ownCoat = (p.clearcoat ?? 0) > 0, ownSheen = (p.sheen ?? 0) > 0, glass = (p.transmission ?? 0) > 0;
    for (const key of PHYSICAL_KEYS) {
      if (key.startsWith('clearcoat') && !ownCoat || key.startsWith('sheen') && !ownSheen) continue;
      if (p[key] !== undefined) (this as any)[key] = p[key];
    }

    // ── 自发光：Bloom 的唯一来源，只有源贴图声明或眼部高光可写 ──
    if (kind === 'eyeHighlight') self.emissiveNode = albedo.mul(tex.a).mul(0.8);
    else if (src.emissive && src.emissive.r + src.emissive.g + src.emissive.b > 0 && !['face', 'skin', 'hair'].includes(kind)) {
      // VRoid 把手绘头发高光存进 emissive，会与 Kajiya-Kay 重复并污染 Bloom，所以头发也排除
      const e = uniform(src.emissive.clone());
      self.emissiveNode = src.emissiveMap ? texture(src.emissiveMap, uv(src.emissiveMap.channel)).rgb.mul(e) : e;
    }

    // ── 光照 ──
    const toSkin = (v: number | undefined, sk: number): N => (skin ? mix(float(v ?? 1), float(sk), skin) : v === undefined ? undefined : float(v));
    this.stylized = {
      clearcoat: !!k.clearcoat || ownCoat, sheen: !!k.sheen || ownSheen, anisotropy: (p.anisotropy ?? 0) > 0, ramp: shared.ramp, row: k.row,
      coatF0: k.clearcoat && !ownCoat ? 0.12 : undefined, backdrop: glass ? shared.backdrop : undefined,
      specular: toSkin(k.specular, SKIN.specular), iblSpecular: toSkin(k.ibl, SKIN.ibl),
    };
    if (skin) {
      this.stylized.skinMask = skin;
      if (k.sheen) self.sheenNode = vec3(this.sheenColor.r, this.sheenColor.g, this.sheenColor.b).mul(k.sheen).mul(skin.oneMinus());
    }
    if (k.clamp || skin) this.stylized.luminanceClamp = { max: U.faceClamp, weight: k.clamp ? float(1) : skin };
    if (kind === 'stocking') this.stylized.diffuseMod = mix(float(0.08), float(0.9), ndv.pow(1.6)); // 掠射处纱线密度高
    if (kind === 'patent') this.stylized.diffuseMod = float(0.6);
    if (kind === 'cloth') this.stylized.diffuseMod = skin ? mix(float(0.85), float(1), skin) : float(0.85); // 纤维自遮挡
    // 掠射边：布料是中性绒光（深色布上要收敛，否则像落灰），皮肤是暖色次表面透光
    const isSkin = kind === 'face' || kind === 'skin';
    if ((k.fuzz && !ownSheen) || isSkin) { // 源材质自带 sheen 时不再叠风格化绒光
      const graze = ndv.oneMinus();
      const fuzz = k.fuzz ? vec3(graze.pow(kind === 'stocking' ? 7 : 2.5).mul(k.fuzz).mul(mix(float(0.12), float(1), luminance(diffuseColor.rgb).mul(2).min(1)))) : vec3(0);
      const glow = vec3(0.9, 0.3, 0.2).mul(graze.pow(2.5)).mul(0.45);
      const edge: N = isSkin ? glow : skin ? mix(fuzz, glow, skin) : fuzz;
      this.stylized.extraSpecular = (_L, c, lit, visible) => c.mul(edge).mul(lit.mul(0.7).add(0.3)).mul(visible); // 投影里归零
    }

    let sdfView: N = null;
    if (kind === 'face') {
      const f = faceSdf(shared.faceSdf);
      this.stylized.shadeOverride = (u) => mix(u, f.shade, f.mask);
      this.stylized.occlusion = () => bangsShadow(shared.hairDepth);
      const line = smoothstep(0, 0.012, f.field.sub(f.threshold).abs()).oneMinus();
      sdfView = mix(vec3(0.05), mix(vec3(f.field), vec3(0.1, 1, 0.3), line), f.mask);
    } else if (kind === 'iris' || kind === 'eye' || kind === 'brow' || kind === 'eyeHighlight') {
      // 眼部不吃脸部阴影，只随头部朝向整体柔和变化
      this.stylized.shadeOverride = () => smoothstep(-0.7, 0.4, dot(U.headForward, U.keyDirWorld));
    } else if (kind === 'hair') {
      this.stylized.extraSpecular = (L, c, lit) => hairKajiyaKay(shared.strandNoise, L, c, diffuseColor.rgb, lit);
    }

    // ── 顶点：与描边 / Hair Depth 共用去透视 ──
    self.vertexNode = characterClipPos();

    // ── 输出：透视刘海 + 材质级诊断视图 ──
    self.outputNode = Fn(() => {
      const c = vec4(output).toVar();
      if (kind === 'hair') c.rgb.assign(seeThrough(c.rgb, shared));
      If(isDebug(1), () => { c.rgb.assign(diffuseColor.rgb); });
      If(isDebug(4), () => { c.rgb.assign(vec3(1, roughness, metalness)); });
      If(isDebug(5), () => { c.rgb.assign(sdfView ?? vec3(0.02)); });
      If(isDebug(9), () => { c.rgb.assign(U.debugAlt.equal(0).select(dbgDiffuse, U.debugAlt.equal(1).select(dbgSpecular, U.debugAlt.equal(2).select(dbgAllDiffuse, dbgDirectSpecular)))); });
      If(isDebug(11), () => { c.rgb.assign(skin ? mix(idColor(k.id), idColor(KINDS.skin.id), skin) : idColor(k.id)); });
      return c;
    })();
    self.mrtNode = mrt({ output, normal: vec4(directionToColor(normalView), k.rim), emissive: vec4(emissive, skin ? mix(float(k.id), float(KINDS.skin.id), step(0.5, skin)).div(16) : k.id / 16) });
  }

  setupLightingModel(): any {
    return new StylizedPhysicalLightingModel(this.stylized);
  }

  // 光照选项不在节点图里，必须显式进缓存键，否则不同 kind 会共用着色器
  customProgramCacheKey() {
    return super.customProgramCacheKey() + this.uuid;
  }
}

/** Hair Depth 专用：只写深度。半透明发梢用较低阈值，避免细碎发丝也投影 */
export class HairDepthMaterial extends MeshBasicNodeMaterial {
  constructor(src: SourceMaps) {
    super();
    this.name = `${src.name}:hairDepth`;
    this.side = DoubleSide;
    this.alphaTest = src.transparent ? 0.35 : src.alphaTest ?? 0;
    if (src.map) (this as any).colorNode = vec4(vec3(1), texture(src.map, uv(src.map.channel)).a);
    (this as any).vertexNode = characterClipPos();
  }
}

export function idColor(id: number): N {
  const c = new Color().setHSL((id * 0.381966) % 1, 0.75, 0.55);
  return vec3(c.r, c.g, c.b);
}

/** 眉眼透过刘海：仅当眼部在头发正后方一小段距离内才混合。 */
export function seeThrough(hair: N, s: SharedTextures): N {
  const eye = texture(s.eyeColor, screenUV);
  const dz = linearDepth(s.eyeDepth, screenUV).sub(linearDepth(s.hairDepth, screenUV));
  const near = smoothstep(0, 0.004, dz).mul(smoothstep(0.1, 0.14, dz).oneMinus());
  const angle = smoothstep(0.25, 0.65, U.viewHead.z).mul(smoothstep(0.6, 0.85, U.viewHead.y.abs()).oneMinus());
  return mix(hair, eye.rgb.div(max(eye.a, 1e-3)), min(eye.a, 1).mul(near).mul(angle).mul(U.seeThrough));
}
