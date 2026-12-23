import { Color, MeshPhysicalNodeMaterial, type DataTexture, type Side, type Texture } from 'three/webgpu';
import type { MatKind } from '../../assets/classifier';
import {
  Fn, If, dot, emissive, float, max, metalness, min, mix, mrt, normalView, output, positionViewDirection,
  roughness, screenUV, smoothstep, texture, uniform, uv, vec3, vec4, directionToColor, diffuseColor, saturate, type N,
} from '../compat';
import { StylizedPhysicalLightingModel, dbgDiffuse, dbgSpecular, type StylizedOptions } from '../lighting/StylizedPhysicalLightingModel';
import { bangsShadow } from '../nodes/bangsShadow';
import { eyeParallax } from '../nodes/eyeParallax';
import { faceSdf } from '../nodes/faceSdf';
import { hairKajiyaKay } from '../nodes/hairKajiyaKay';
import { characterClipPos, headQ, linearDepth } from '../nodes/space';
import { U } from '../uniforms';

/** 渲染期共享的纹理资源（管线与烘焙产物）。 */
export interface SharedTextures {
  faceSdf: DataTexture;
  strandNoise: DataTexture;
  hairDepth: Texture;
  eyeColor: Texture;
  eyeDepth: Texture;
}

/** 从任意源材质（MToon / Standard）抽取的最小贴图集 */
export interface SourceMaps {
  name: string;
  color: Color;
  map?: Texture | null;
  normalMap?: Texture | null;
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

interface KindParams {
  id: number; rough: number; metal: number; specular?: number; ibl?: number;
  shadow: string; sss?: string; rim: number; sheen?: number; clearcoat?: number; clamp?: boolean;
}

const SKIN_SHADOW = '#e0a294', CLOTH_SHADOW = '#8f98c0';
export const KINDS: Record<MatKind, KindParams> = {
  // 脸与身体皮肤共用同一套暗部色 / SSS / 高光权重，这是消除插头感的前提
  face: { id: 1, rough: 0.6, metal: 0, specular: 0.15, ibl: 0.1, shadow: SKIN_SHADOW, sss: '#e87860', rim: 0.7, clamp: true },
  skin: { id: 2, rough: 0.6, metal: 0, specular: 0.15, ibl: 0.1, shadow: SKIN_SHADOW, sss: '#e87860', rim: 0.8, clamp: true },
  hair: { id: 3, rough: 0.65, metal: 0, specular: 0.1, ibl: 0.15, shadow: '#9088b8', rim: 1 },
  iris: { id: 4, rough: 0.3, metal: 0, specular: 0, ibl: 0.05, shadow: '#c8c0d8', rim: 0 },
  eye: { id: 5, rough: 0.5, metal: 0, specular: 0, ibl: 0.05, shadow: '#c8c0d8', rim: 0, clamp: true },
  eyeHighlight: { id: 6, rough: 0.5, metal: 0, specular: 0, ibl: 0, shadow: '#ffffff', rim: 0 },
  brow: { id: 7, rough: 0.8, metal: 0, specular: 0, ibl: 0, shadow: '#c0b0c0', rim: 0 },
  cloth: { id: 8, rough: 0.88, metal: 0, specular: 0.6, ibl: 0.3, shadow: CLOTH_SHADOW, rim: 1, sheen: 0.35 },
  metal: { id: 9, rough: 0.25, metal: 1, shadow: CLOTH_SHADOW, rim: 1 },
  patent: { id: 10, rough: 0.45, metal: 0, ibl: 0.8, shadow: CLOTH_SHADOW, rim: 1, clearcoat: 1 },
  stocking: { id: 11, rough: 0.7, metal: 0, specular: 0.5, ibl: 0.3, shadow: '#8a7f98', rim: 1, sheen: 0.8 },
  glass: { id: 12, rough: 0.1, metal: 0, shadow: '#ffffff', rim: 0 },
};

const isDebug = (mode: number): N => U.debugMode.equal(mode).and(screenUV.x.lessThan(U.splitX));

export class CharacterMaterial extends MeshPhysicalNodeMaterial {
  private stylized: StylizedOptions;

  constructor(readonly kind: MatKind, src: SourceMaps, shared: SharedTextures, opts: { hasIris?: boolean } = {}) {
    super();
    const k = KINDS[kind];
    const self = this as any;
    this.name = `${src.name}:${kind}`;
    if (src.side !== undefined) this.side = src.side;
    this.alphaTest = src.alphaTest ?? 0;
    this.transparent = src.transparent ?? false;
    this.depthWrite = !this.transparent;

    // ── 固有色 ──
    const tint = uniform(src.color.clone());
    let uvNode: N = null, caustic: N = null;
    if (kind === 'iris' && opts.hasIris) ({ uv: uvNode, caustic } = eyeParallax());
    const tex: N = src.map ? texture(src.map, uvNode ?? uv(src.map.channel)) : vec4(1);
    let albedo: N = tex.rgb.mul(tint);
    if (caustic) albedo = albedo.add(albedo.mul(caustic).mul(U.irisCaustic).mul(2));
    if (kind === 'stocking') {
      // 单层不透明：正视透肉，掠射变深
      const ndv = saturate(dot(normalView, positionViewDirection));
      albedo = mix(albedo, vec3(0.75, 0.45, 0.36), ndv.pow(2.5).mul(0.55));
    }
    self.colorNode = vec4(mix(albedo, vec3(0.5), U.gray), tex.a.mul(src.opacity ?? 1));

    // ── PBR 参数：有贴图用贴图，否则用材质类默认值 ──
    this.roughness = src.roughness ?? k.rough;
    this.metalness = src.metalness ?? k.metal;
    this.roughnessMap = src.roughnessMap ?? null;
    this.metalnessMap = src.metalnessMap ?? null;
    if (src.normalMap && kind !== 'face' && kind !== 'skin') this.normalMap = src.normalMap;
    if (k.sheen) { this.sheen = k.sheen; this.sheenRoughness = 0.5; this.sheenColor.set('#d8dcf0'); }
    if (k.clearcoat) { this.clearcoat = k.clearcoat; this.clearcoatRoughness = 0.08; }

    // ── 自发光：Bloom 的唯一来源，只有源贴图声明或眼部高光可写 ──
    if (kind === 'eyeHighlight') self.emissiveNode = albedo.mul(tex.a).mul(0.8);
    else if (src.emissive && src.emissive.r + src.emissive.g + src.emissive.b > 0 && !['face', 'skin', 'hair'].includes(kind)) {
      // VRoid 把手绘头发高光存进 emissive，会与 Kajiya-Kay 重复并污染 Bloom，所以头发也排除
      const e = uniform(src.emissive.clone());
      self.emissiveNode = src.emissiveMap ? texture(src.emissiveMap, uv(src.emissiveMap.channel)).rgb.mul(e) : e;
    }

    // ── 光照 ──
    const shadowTint = uniform(new Color(k.shadow));
    this.stylized = { clearcoat: !!k.clearcoat, sheen: !!k.sheen, shadowTint, specular: k.specular, iblSpecular: k.ibl };
    if (k.sss) this.stylized.sssColor = uniform(new Color(k.sss));
    if (k.clamp) this.stylized.luminanceClamp = U.faceClamp;

    let sdfView: N = null;
    if (kind === 'face') {
      const f = faceSdf(shared.faceSdf);
      this.stylized.litOverride = (lit, band) => ({ lit: mix(lit, f.lit, f.mask), band: mix(band, f.band, f.mask) });
      this.stylized.occlusion = () => bangsShadow(shared.hairDepth);
      const line = smoothstep(0, 0.012, f.field.sub(f.threshold).abs()).oneMinus();
      sdfView = mix(vec3(0.05), mix(vec3(f.field), vec3(0.1, 1, 0.3), line), f.mask);
    } else if (kind === 'skin') {
      // 下颌在脖子上的投影：高度随主光俯仰变化
      const q = headQ();
      const el = saturate(dot(U.keyDirWorld, U.headUp));
      const len = mix(float(0.25), float(1.1), el);
      const near = smoothstep(1.0, 1.4, q.xz.length()).oneMinus();
      const below = q.y.add(1).negate();
      const neck = smoothstep(len.mul(0.75), len, below).oneMinus().mul(smoothstep(-0.3, -0.1, below));
      this.stylized.occlusion = () => neck.mul(near).mul(smoothstep(-0.2, 0.2, dot(U.headForward, U.keyDirWorld))).oneMinus();
    } else if (kind === 'iris' || kind === 'eye' || kind === 'brow' || kind === 'eyeHighlight') {
      // 眼部不吃脸部阴影，只随头部朝向整体柔和变化
      const lit = smoothstep(-0.7, 0.4, dot(U.headForward, U.keyDirWorld));
      this.stylized.litOverride = () => ({ lit, band: float(0) });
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
      If(isDebug(9), () => { c.rgb.assign(mix(dbgDiffuse, dbgSpecular, float(U.debugAlt))); });
      If(isDebug(11), () => { c.rgb.assign(idColor(k.id)); });
      return c;
    })();
    self.mrtNode = mrt({ output, normal: vec4(directionToColor(normalView), k.rim), emissive: vec4(emissive, k.id / 16) });
  }

  setupLightingModel(): any {
    return new StylizedPhysicalLightingModel(this.stylized);
  }

  // 光照选项不在节点图里，必须显式进缓存键，否则不同 kind 会共用着色器
  customProgramCacheKey() {
    return super.customProgramCacheKey() + this.uuid;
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
