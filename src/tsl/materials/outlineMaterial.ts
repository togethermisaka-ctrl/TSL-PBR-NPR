import { BackSide, Color, MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, If, attribute, cameraProjectionMatrix, clamp, cross, float, length, luminance, max, min, mix, modelViewMatrix, mrt, normalLocal, normalize,
  output, saturate, screenSize, screenUV, sqrt, step, tangentGeometry, tangentLocal, texture, uniform, uv, varying, varyingProperty, vec3, vec4, type N,
} from '../compat';
import { skinMask } from '../nodes/skinMask';
import { characterClipPos } from '../nodes/space';
import { OUTLINE_ID, SMOOTH_NORMAL, SURFACES, type MatKind } from '../semantics';
import { STYLE } from '../style';
import { U } from '../uniforms';
import { seeThrough, type SharedTextures, type SourceMaps } from './characterMaterial';

/**
 * 反向外扩描边。切线空间平滑法线随蒙皮后的 TBN 还原，外扩在裁剪空间按像素进行。
 * 细线按覆盖率补偿（Persson 2012, Phone-wire AA）：几何不窄于 U.outlineMin，差的部分让墨色向固有色淡出，看起来仍是原来的粗细。
 */
export class OutlineMaterial extends MeshBasicNodeMaterial {
  /** 除贴图外决定外观的参数；相同才允许合批 */
  readonly batchKey: string;

  constructor(kind: MatKind, src: SourceMaps, shared: SharedTextures, skinReference?: Color) {
    super();
    const self = this as any;
    const k = SURFACES[kind], line = k.outline!;
    this.name = `${src.name}:outline`;
    this.side = BackSide;
    this.batchKey = [line.width, line.push, !!k.skin, !!k.veilsFace, skinReference?.getHexString()].join();
    this.alphaTest = src.alphaTest ?? 0;

    const enc = attribute(SMOOTH_NORMAL, 'vec4');
    const Nn = normalize(normalLocal), Tn = normalize(tangentLocal);
    const Bn = cross(Nn, Tn).mul(tangentGeometry.w);
    const smooth = normalize(Tn.mul(enc.x).add(Bn.mul(enc.y)).add(Nn.mul(enc.z)));
    const nView = normalize(modelViewMatrix.mul(vec4(smooth, 0)).xyz);

    const ink01 = varyingProperty('float', 'vInk');
    self.vertexNode = Fn(() => {
      const clip = characterClipPos().toVar();
      const nv = nView.toVar();
      const d = max(clip.w, 0.05).toVar();
      const width = U.outlinePx.mul(U.pxScale).mul(line.width).mul(enc.w)
        .mul(clamp(sqrt(float(1.8).div(d)), 0.35, 1.4)).toVar();
      // 补宽不超过角色身上的 16 mm：远景里角色只有几十像素高，固定 2 px 会盖掉本体
      const perMeter = screenSize.y.mul(0.5).mul(cameraProjectionMatrix[1].y).div(d);
      const drawn = max(width, min(U.outlineMin, perMeter.mul(0.016)).mul(step(1e-4, width))).toVar(); // 宽度调到 0 时仍然没有描边
      ink01.assign(drawn.sub(width).div(max(drawn, 1e-4)).oneMinus()); // 没有补宽时恒为 1，包括宽度 0
      // 朝向相机的法线 xy 很短，直接归一化会抖动，按长度淡出
      const dir = nv.xy.div(max(length(nv.xy), 0.2));
      const xy = clip.xy.add(dir.mul(drawn).mul(2).div(screenSize).mul(d));
      // NiloZOffset：只推远深度，xy/w 不变
      const zOff = U.outlineZ.mul(line.push);
      const zv = clip.w.negate().sub(zOff);
      const z = zv.mul(cameraProjectionMatrix[2].z).add(cameraProjectionMatrix[3].z).mul(clip.w.div(zv.negate()));
      return vec4(xy, z, clip.w);
    })();

    const tex: N = src.map ? texture(src.map, uv(src.map.channel)) : vec4(1);
    const base = mix(tex.rgb.mul(uniform(src.color.clone())), vec3(0.5), U.gray);
    const y = luminance(base);
    const sat = saturate(mix(vec3(y), base, STYLE.ink.saturation));
    const ink = ({ color, value }: { color: string; value: number }) => { const c = new Color(color); return mix(vec3(1), vec3(c.r, c.g, c.b), STYLE.ink.tint).mul(value); };
    const skinInk = ink(STYLE.ink.skin), otherInk = ink(STYLE.ink.other);
    const styled = k.skin ? skinInk
      : skinReference ? mix(otherInk, skinInk, skinMask(base, skinReference)) : otherInk;
    const col = mix(base, sat.mul(styled), ink01).mul(U.outlineLight);
    self.colorNode = vec4(col, tex.a.mul(src.opacity ?? 1));

    const nVary = varying(nView);
    self.outputNode = Fn(() => {
      const c = vec4(output).toVar();
      if (k.veilsFace) c.rgb.assign(seeThrough(c.rgb, shared));
      const left = screenUV.x.lessThan(U.splitX);
      If(U.debugMode.equal(3).and(left), () => { c.rgb.assign(normalize(nVary).mul(0.5).add(0.5)); });
      If(U.debugMode.equal(1).or(U.debugMode.equal(4)).or(U.debugMode.equal(5)).or(U.debugMode.equal(9)).or(U.debugMode.equal(11)).and(left),
        () => { c.rgb.assign(vec3(0)); });
      return c;
    })();
    self.mrtNode = mrt({ output, normal: vec4(0.5, 0.5, 1, 0), emissive: vec4(0, 0, 0, OUTLINE_ID / 16) });
  }

  customProgramCacheKey() {
    return super.customProgramCacheKey() + this.uuid;
  }
}
