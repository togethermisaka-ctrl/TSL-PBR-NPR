import { BackSide, Color, MeshBasicNodeMaterial } from 'three/webgpu';
import type { MatKind } from '../../assets/classifier';
import { SMOOTH_NORMAL } from '../../assets/smoothNormal';
import {
  Fn, If, attribute, cameraProjectionMatrix, clamp, cross, float, length, luminance, max, mix, modelViewMatrix, mrt, normalLocal, normalize,
  output, saturate, screenSize, screenUV, sqrt, tangentGeometry, tangentLocal, texture, uniform, uv, varying, vec3, vec4, type N,
} from '../compat';
import { skinMask } from '../nodes/skinMask';
import { characterClipPos } from '../nodes/space';
import { U } from '../uniforms';
import { seeThrough, type SharedTextures, type SourceMaps } from './characterMaterial';

const WEIGHT: Partial<Record<MatKind, number>> = { face: 0.55, skin: 0.8, hair: 0.9 };

/** 该类材质是否需要描边壳（眼部、玻璃不要） */
export const wantsOutline = (k: MatKind) => !['iris', 'eye', 'eyeHighlight', 'brow', 'glass', 'veil'].includes(k);

/** 反向外扩描边。切线空间平滑法线随蒙皮后的 TBN 还原，外扩在裁剪空间按像素进行。 */
export class OutlineMaterial extends MeshBasicNodeMaterial {
  /** 除贴图外决定外观的参数；相同才允许合批 */
  readonly batchKey: string;

  constructor(kind: MatKind, src: SourceMaps, shared: SharedTextures, skinReference?: Color) {
    super();
    const self = this as any;
    this.name = `${src.name}:outline`;
    this.side = BackSide;
    this.batchKey = [WEIGHT[kind] ?? 1, ['face', 'hair', 'skin'].includes(kind) ? kind : 'other', skinReference?.getHexString()].join();
    this.alphaTest = src.alphaTest ?? 0;

    const enc = attribute(SMOOTH_NORMAL, 'vec4');
    const Nn = normalize(normalLocal), Tn = normalize(tangentLocal);
    const Bn = cross(Nn, Tn).mul(tangentGeometry.w);
    const smooth = normalize(Tn.mul(enc.x).add(Bn.mul(enc.y)).add(Nn.mul(enc.z)));
    const nView = normalize(modelViewMatrix.mul(vec4(smooth, 0)).xyz);

    self.vertexNode = Fn(() => {
      const clip = characterClipPos().toVar();
      const nv = nView.toVar();
      const d = max(clip.w, 0.05).toVar();
      const width = U.outlinePx.mul(U.pxScale).mul(WEIGHT[kind] ?? 1).mul(enc.w)
        .mul(clamp(sqrt(float(1.8).div(d)), 0.35, 1.4));
      // 朝向相机的法线 xy 很短，直接归一化会抖动，按长度淡出
      const dir = nv.xy.div(max(length(nv.xy), 0.2));
      const xy = clip.xy.add(dir.mul(width).mul(2).div(screenSize).mul(d));
      // NiloZOffset：只推远深度，xy/w 不变
      const zOff = U.outlineZ.mul(kind === 'face' ? 6 : kind === 'hair' ? 4 : 1);
      const zv = clip.w.negate().sub(zOff);
      const z = zv.mul(cameraProjectionMatrix[2].z).add(cameraProjectionMatrix[3].z).mul(clip.w.div(zv.negate()));
      return vec4(xy, z, clip.w);
    })();

    const tex: N = src.map ? texture(src.map, uv(src.map.channel)) : vec4(1);
    const base = mix(tex.rgb.mul(uniform(src.color.clone())), vec3(0.5), U.gray);
    // 提饱和 + 压明度；皮肤偏深棕红而不是黑
    const y = luminance(base);
    const sat = saturate(mix(vec3(y), base, 1.35));
    const style = (hex: string, v: number) => { const c = new Color(hex); return mix(vec3(1), vec3(c.r, c.g, c.b), 0.5).mul(v); };
    const skinStyle = style('#c8604c', 0.42), otherStyle = style('#8088a8', 0.28);
    const styled = kind === 'face' || kind === 'skin' ? skinStyle
      : skinReference ? mix(otherStyle, skinStyle, skinMask(base, skinReference)) : otherStyle;
    const col = sat.mul(styled).mul(U.outlineLight);
    self.colorNode = vec4(col, tex.a);

    const nVary = varying(nView);
    self.outputNode = Fn(() => {
      const c = vec4(output).toVar();
      if (kind === 'hair') c.rgb.assign(seeThrough(c.rgb, shared));
      const left = screenUV.x.lessThan(U.splitX);
      If(U.debugMode.equal(3).and(left), () => { c.rgb.assign(normalize(nVary).mul(0.5).add(0.5)); });
      If(U.debugMode.equal(1).or(U.debugMode.equal(4)).or(U.debugMode.equal(5)).or(U.debugMode.equal(9)).or(U.debugMode.equal(11)).and(left),
        () => { c.rgb.assign(vec3(0)); });
      return c;
    })();
    self.mrtNode = mrt({ output, normal: vec4(0.5, 0.5, 1, 0), emissive: vec4(0, 0, 0, 15 / 16) });
  }

  customProgramCacheKey() {
    return super.customProgramCacheKey() + this.uuid;
  }
}
