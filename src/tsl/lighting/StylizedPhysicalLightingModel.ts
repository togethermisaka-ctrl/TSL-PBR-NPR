import {
  PhysicalLightingModel, clamp, diffuseContribution, float, fwidth, luminance, max, min, mix,
  normalView, property, smoothstep, vec3, type N,
} from '../compat';
import { U } from '../uniforms';

/** 供 Debug View 09 读取 */
export const dbgDiffuse = property('vec3', 'dbgDiffuse');
export const dbgSpecular = property('vec3', 'dbgSpecular');

export interface StylizedOptions {
  clearcoat?: boolean;
  sheen?: boolean;
  shadowTint: N;
  sssColor?: N;
  specular?: number;
  iblSpecular?: number;
  /** 替换主光的 Lambert 受光判定（Face SDF / 眼睛） */
  litOverride?: (lambertLit: N, lambertBand: N) => { lit: N; band: N };
  /** 额外遮蔽，用 min 合并 */
  occlusion?: () => N;
  /** 额外高光（Kajiya-Kay） */
  extraSpecular?: (L: N, lightColor: N, lit: N) => N;
  /** 亮度上限，保色相 */
  luminanceClamp?: N;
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
    super.direct(data, builder); // 保留 GGX / Sheen / Clearcoat
    if (o.specular !== undefined)
      reflectedLight.directSpecular.assign(mix(specular0, reflectedLight.directSpecular, o.specular));

    // three 的 lightColor 未除 π；diffuseContribution 已剔除金属部分
    const irradiance = lightColor.mul(1 / Math.PI);
    const dotNL = normalView.dot(L).toVar();

    // 补光：不参与二分阴影，只给柔和的色彩包裹
    if (lightNode?.light?.userData.role === 'fill') {
      const wrap = clamp(dotNL.mul(0.6).add(0.4), 0, 1);
      reflectedLight.directDiffuse.assign(diffuse0.add(diffuseContribution.mul(irradiance).mul(wrap.mul(wrap))));
      return;
    }

    const soft = max(U.celSoft, fwidth(dotNL).mul(0.75));
    let lit: N = smoothstep(U.celMid.sub(soft), U.celMid.add(soft), dotNL);
    let band: N = clamp(dotNL.sub(U.celMid).abs().div(0.14).oneMinus(), 0, 1);
    if (o.litOverride) ({ lit, band } = o.litOverride(lit, band));
    if (o.occlusion) lit = min(lit, o.occlusion());
    lit = lit.toVar();

    // 二阶阴影：背光深处再压一档，避免整片平涂
    const deep = smoothstep(-0.75, -0.35, dotNL).oneMinus().mul(0.22).oneMinus();
    let term: N = mix(o.shadowTint.mul(deep), vec3(1), lit);
    if (o.sssColor) term = mix(term, term.mul(o.sssColor), band.mul(U.sssStrength));
    reflectedLight.directDiffuse.assign(diffuse0.add(diffuseContribution.mul(irradiance).mul(term)));
    if (o.extraSpecular) reflectedLight.directSpecular.addAssign(o.extraSpecular(L, irradiance, lit));
  }

  indirect(builder: any) {
    const { iblIrradiance, reflectedLight } = builder.context;
    // GI 均一化：把方向性 IBL 漫反射拉向球面平均
    iblIrradiance.assign(mix(iblIrradiance, U.envIrradiance, U.giEqualization));
    super.indirect(builder);
    reflectedLight.indirectDiffuse.assign(max(reflectedLight.indirectDiffuse, diffuseContribution.mul(U.indirectMin)));
    if (this.o.iblSpecular !== undefined) reflectedLight.indirectSpecular.mulAssign(this.o.iblSpecular);
  }

  finish(builder: any) {
    super.finish(builder);
    const { outgoingLight, reflectedLight } = builder.context;
    dbgDiffuse.assign(reflectedLight.directDiffuse);
    dbgSpecular.assign(outgoingLight.sub(reflectedLight.directDiffuse).sub(reflectedLight.indirectDiffuse).max(0));
    if (this.o.luminanceClamp) {
      const y = luminance(outgoingLight);
      outgoingLight.mulAssign(min(float(1), this.o.luminanceClamp.div(max(y, 1e-4))));
    }
  }
}
