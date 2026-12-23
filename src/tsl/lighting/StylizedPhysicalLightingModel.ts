import type { DataTexture } from 'three/webgpu';
import {
  PhysicalLightingModel, clamp, diffuseContribution, float, luminance, max, min, mix, normalView, property, vec3, type N,
} from '../compat';
import { rampLit, sampleRamp, type RampRow } from '../nodes/toonRamp';
import { U } from '../uniforms';

/** 供 Debug View 09 读取 */
export const dbgDiffuse = property('vec3', 'dbgDiffuse');
export const dbgSpecular = property('vec3', 'dbgSpecular');

export interface StylizedOptions {
  clearcoat?: boolean;
  sheen?: boolean;
  ramp: DataTexture;
  row: RampRow;
  /** 0..1，混向皮肤行（图集材质里的裸露皮肤） */
  skinMask?: N;
  specular?: N;
  iblSpecular?: N;
  /** 清漆层增益：二次元漆皮需要比物理 F0=0.04 更亮的反射 */
  coatGain?: number;
  /** 替换主光的明暗坐标（Face SDF / 眼睛），0.5 为交界 */
  shadeOverride?: (lambert: N) => N;
  /** 额外遮蔽，1=不遮 */
  occlusion?: () => N;
  /** 漫反射整体调制（丝袜透肉） */
  diffuseMod?: N;
  /** 额外高光（Kajiya-Kay / 绒光） */
  extraSpecular?: (L: N, lightColor: N, lit: N) => N;
  /** 亮度上限，保色相；weight 控制作用范围 */
  luminanceClamp?: { max: N; weight: N };
}

export class StylizedPhysicalLightingModel extends PhysicalLightingModel {
  constructor(private o: StylizedOptions) {
    super(o.clearcoat ?? false, o.sheen ?? false);
  }

  direct(data: any, builder: any) {
    const { lightDirection: L, lightColor, reflectedLight, lightNode } = data;
    const { o } = this;
    const diffuse0 = reflectedLight.directDiffuse.toVar();
    const specular0 = reflectedLight.directSpecular.toVar();
    super.direct(data, builder); // 保留 GGX / Sheen / Clearcoat，它们直接吃投影
    if (o.specular !== undefined)
      reflectedLight.directSpecular.assign(mix(specular0, reflectedLight.directSpecular, o.specular));

    const dotNL = normalView.dot(L).toVar();
    const mod = o.diffuseMod ?? float(1);

    // 补光：不参与二分阴影，只给柔和的色彩包裹
    if (lightNode?.light?.userData.role === 'fill') {
      const wrap = clamp(dotNL.mul(0.6).add(0.4), 0, 1);
      reflectedLight.directDiffuse.assign(diffuse0.add(diffuseContribution.mul(lightColor).mul(mod.mul(wrap.mul(wrap)).mul(1 / Math.PI))));
      return;
    }

    // three 的 lightColor 已乘投影。漫反射要的是「落进暗部色」而不是变黑，所以拆开用
    const shadowed = builder.object.receiveShadow && lightNode?.shadowNode && lightNode?.baseColorNode;
    const irradiance = (shadowed ? lightNode.baseColorNode : lightColor).mul(1 / Math.PI);

    let u: N = dotNL.sub(U.celMid).mul(0.5).add(0.5);
    if (o.shadeOverride) u = o.shadeOverride(u);
    let occ: N = float(1);
    if (shadowed) occ = min(occ, mix(float(1), vec3(lightNode.shadowNode).x, U.selfShadow));
    if (o.occlusion) occ = min(occ, o.occlusion());
    // 遮蔽只把坐标压进暗部，与自身背光取较暗者，绝不相乘叠黑
    u = min(u, mix(float(0.3), float(1), occ)).toVar();

    let term: N = sampleRamp(o.ramp, u, o.row);
    if (o.skinMask) term = mix(term, sampleRamp(o.ramp, u, 'skin'), o.skinMask);
    reflectedLight.directDiffuse.assign(diffuse0.add(diffuseContribution.mul(irradiance).mul(term).mul(mod)));
    if (o.extraSpecular) reflectedLight.directSpecular.addAssign(o.extraSpecular(L, irradiance, rampLit(u)));
  }

  indirect(builder: any) {
    const { iblIrradiance, reflectedLight } = builder.context;
    // GI 均一化：把方向性 IBL 漫反射拉向球面平均
    iblIrradiance.assign(mix(iblIrradiance, U.envIrradiance, U.giEqualization));
    super.indirect(builder);
    reflectedLight.indirectDiffuse.assign(
      max(reflectedLight.indirectDiffuse, diffuseContribution.mul(U.indirectMin)).mul(this.o.diffuseMod ?? 1));
    if (this.o.iblSpecular !== undefined) reflectedLight.indirectSpecular.mulAssign(this.o.iblSpecular);
  }

  finish(builder: any) {
    if (this.o.coatGain && this.clearcoat) {
      this.clearcoatSpecularDirect.mulAssign(this.o.coatGain);
      this.clearcoatSpecularIndirect.mulAssign(this.o.coatGain);
    }
    super.finish(builder);
    const { outgoingLight, reflectedLight } = builder.context;
    dbgDiffuse.assign(reflectedLight.directDiffuse);
    dbgSpecular.assign(outgoingLight.sub(reflectedLight.directDiffuse).sub(reflectedLight.indirectDiffuse).max(0));
    if (this.o.luminanceClamp) {
      const y = luminance(outgoingLight);
      const k = min(float(1), this.o.luminanceClamp.max.div(max(y, 1e-4)));
      outgoingLight.mulAssign(mix(float(1), k, this.o.luminanceClamp.weight));
    }
  }
}
