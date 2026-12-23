import type { DataTexture, Texture } from 'three/webgpu';
import {
  PhysicalLightingModel, attenuationColor, attenuationDistance, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, clearcoat,
  clearcoatNormalView, diffuseContribution, float, ior, length, log2, luminance, max, min, mix, modelWorldMatrix, normalView, normalWorld,
  normalize, positionViewDirection, F_Schlick, dot, exp, sheen, sheenRoughness, positionWorld, property, refract, roughness, saturate, screenSize, screenUV, select, specularColorBlended,
  specularF90, textureBicubicLevel, texture, thickness, transmission, vec2, vec3, vec4, type N,
} from '../compat';
import { rampLit, sampleRamp } from '../nodes/toonRamp';
import type { RampRow } from '../style';
import { U } from '../uniforms';

/** 供 Debug View 09 读取 */
export const dbgDiffuse = property('vec3', 'dbgDiffuse');
export const dbgSpecular = property('vec3', 'dbgSpecular');
/** 直接光高光（含清漆、绒光，不含 IBL）与全部漫反射，供 PBR 门禁读取 */
export const dbgDirectSpecular = property('vec3', 'dbgDirectSpecular');
export const dbgAllDiffuse = property('vec3', 'dbgAllDiffuse');

export interface StylizedOptions {
  clearcoat?: boolean;
  sheen?: boolean;
  ramp: DataTexture;
  row: RampRow;
  /** 0..1，混向皮肤行（图集材质里的裸露皮肤） */
  skinMask?: N;
  specular?: N;
  iblSpecular?: N;
  anisotropy?: boolean;
  /** 透射：带 mip 的不透明场景色（含背景） */
  backdrop?: Texture;
  /** 清漆层 F0。二次元漆皮需要比物理值 0.04 更亮的正视反射；抬 F0 而不是乘增益，掠射处仍不超过 1 */
  coatF0?: number;
  /** 替换主光的明暗坐标（Face SDF / 眼睛），0.5 为交界 */
  shadeOverride?: (lambert: N) => N;
  /** 额外遮蔽，1=不遮 */
  occlusion?: () => N;
  /** 漫反射整体调制（丝袜透肉） */
  diffuseMod?: N;
  /** 额外高光（Kajiya-Kay / 绒光） */
  extraSpecular?: (L: N, lightColor: N, lit: N, visible: N) => N;
  /** 亮度上限，保色相；weight 控制作用范围 */
  luminanceClamp?: { max: N; weight: N };
}

export class StylizedPhysicalLightingModel extends PhysicalLightingModel {
  constructor(private o: StylizedOptions) {
    // 透射不交给 three：它从当前渲染目标抓背景，而半透明 Pass 的目标里没有不透明物体
    super(o.clearcoat ?? false, o.sheen ?? false, false, o.anisotropy ?? false);
  }

  start(builder: any) {
    super.start(builder);
    if (!this.o.backdrop) return;
    builder.context.backdrop = refractScene(this.o.backdrop, (this as any).dfg);
    builder.context.backdropAlpha = transmission;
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

    // 界面反射与绒毛先拿走的能量，漫反射不能再用。背光面没有直接高光，不扣；
    // 高光被材质语义压低多少，就少扣多少，保证「没反射出去的」仍留给漫反射
    const H = normalize(L.add(positionViewDirection));
    const F = F_Schlick({ f0: specularColorBlended, f90: specularF90, dotVH: saturate(dot(positionViewDirection, H)) });
    const fiber: N = (this as any).sheen
      ? max(sheen.r, max(sheen.g, sheen.b)).mul(max(sheenAlbedo(positionViewDirection), sheenAlbedo(L))) : float(0);
    const left = (lit: N) => F.mul(o.specular ?? 1).mul(lit).oneMinus().mul(fiber.mul(lit).oneMinus());

    // 补光：不参与二分阴影，只给柔和的色彩包裹
    if (lightNode?.light?.userData.role === 'fill') {
      const wrap = clamp(dotNL.mul(0.6).add(0.4), 0, 1);
      reflectedLight.directDiffuse.assign(diffuse0.add(diffuseContribution.mul(lightColor).mul(left(rampLit(dotNL.mul(0.5).add(0.5)))).mul(mod.mul(wrap.mul(wrap)).mul(1 / Math.PI))));
      return;
    }

    // three 的 lightColor 已乘投影。漫反射要的是「落进暗部色」而不是变黑，所以拆开用
    const shadowed = builder.object.receiveShadow && lightNode?.shadowNode && lightNode?.baseColorNode;
    const irradiance = (shadowed ? lightNode.baseColorNode : lightColor).mul(1 / Math.PI);

    let u: N = dotNL.sub(U.celMid).mul(0.5).add(0.5);
    if (o.shadeOverride) u = o.shadeOverride(u);
    let occ: N = float(1), visible: N = float(1);
    if (shadowed) visible = vec3(lightNode.shadowNode).x;
    if (shadowed) occ = min(occ, mix(float(1), visible, U.selfShadow));
    if (o.occlusion) occ = min(occ, o.occlusion());
    // 遮蔽只把坐标压进暗部，与自身背光取较暗者，绝不相乘叠黑
    u = min(u, mix(float(0.3), float(1), occ)).toVar();

    let term: N = sampleRamp(o.ramp, u, o.row);
    if (o.skinMask) term = mix(term, sampleRamp(o.ramp, u, 'skin'), o.skinMask);
    reflectedLight.directDiffuse.assign(diffuse0.add(diffuseContribution.mul(irradiance).mul(term).mul(left(rampLit(u))).mul(mod)));
    if (o.extraSpecular) reflectedLight.directSpecular.addAssign(o.extraSpecular(L, irradiance, rampLit(u), visible));
  }

  indirect(builder: any) {
    const { iblIrradiance, reflectedLight } = builder.context;
    // GI 均一化：把方向性 IBL 漫反射拉向球面平均
    iblIrradiance.assign(mix(iblIrradiance, U.envIrradiance, U.giEqualization));
    super.indirect(builder);
    // 暗部补光：是美术补光，不是物理项。随场景实际光照归零（黑场景必须是黑的），并且同样受 AO 遮蔽
    const fill = diffuseContribution.mul(U.indirectMin).mul(U.sceneLight).mul(builder.context.ambientOcclusion);
    reflectedLight.indirectDiffuse.assign(max(reflectedLight.indirectDiffuse, fill).mul(this.o.diffuseMod ?? 1));
    if (this.o.iblSpecular !== undefined) reflectedLight.indirectSpecular.mulAssign(this.o.iblSpecular);
  }

  finish(builder: any) {
    const self = this as any;
    let direct: N = builder.context.reflectedLight.directSpecular;
    if (self.sheen) direct = direct.add(self.sheenSpecularDirect);
    if (self.clearcoat) direct = direct.add(self.clearcoatSpecularDirect.mul(clearcoat));
    if (self.clearcoat && this.o.coatF0) {
      // three 把 F0 写死为 0.04。按 Schlick 比值换算到新 F0，底层也按新的 Fresnel 让出能量
      const g = saturate(clearcoatNormalView.dot(positionViewDirection)).oneMinus().pow(5);
      const F = (f0: number) => g.mul(1 - f0).add(f0);
      const k = F(this.o.coatF0).div(F(0.04)).toVar();
      self.clearcoatSpecularDirect.mulAssign(k);
      self.clearcoatSpecularIndirect.mulAssign(k);
      const out = builder.context.outgoingLight;
      out.mulAssign(clearcoat.mul(F(this.o.coatF0)).oneMinus().div(clearcoat.mul(F(0.04)).oneMinus().max(1e-3)));
    }
    super.finish(builder);
    dbgDirectSpecular.assign(direct);
    dbgAllDiffuse.assign(builder.context.reflectedLight.directDiffuse.add(builder.context.reflectedLight.indirectDiffuse));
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

/** 绒毛层的方向反照率：Estevez & Kulla 2017 的拟合，与 three 内部用的是同一条（three 没有导出） */
function sheenAlbedo(dir: N): N {
  const x = saturate(dot(normalView, dir)), r = sheenRoughness, inv = float(1).div(r.add(0.1));
  const a = r.mul(1.0678).add(r.mul(r).mul(0.4573)).sub(inv.mul(0.8469)).sub(1.9362);
  const b = r.mul(0.5538).sub(r.mul(r).mul(0.467)).sub(inv.mul(0.1255)).sub(0.6014);
  return saturate(exp(a.mul(x).add(b)));
}

/**
 * 屏幕空间折射（KHR_materials_transmission / volume / ior）。
 * 出射点按未做去透视的投影求偏移再加到 screenUV 上，与角色的去透视顶点变换不冲突。
 */
function refractScene(scene: Texture, dfg: N): N {
  const V = normalize(cameraPosition.sub(positionWorld));
  const scale = vec3(length(modelWorldMatrix[0].xyz), length(modelWorldMatrix[1].xyz), length(modelWorldMatrix[2].xyz));
  const ray = normalize(refract(V.negate(), normalize(normalWorld), float(1).div(ior))).mul(thickness).mul(scale).toVar();
  const project = (p: N) => { const c = cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(p, 1))); return c.xy.div(c.w).mul(vec2(0.5, -0.5)); };
  const at = clamp(screenUV.add(project(positionWorld.add(ray)).sub(project(positionWorld))), 0, 1);
  const lod = log2(screenSize.x).mul(roughness).mul(clamp(ior.mul(2).sub(2), 0, 1)); // ior=1 时没有微表面折射
  const behind = textureBicubicLevel(texture(scene, at), lod).rgb;
  // Beer 定律；attenuationDistance=0 表示不衰减
  const beer = attenuationColor.max(1e-4).pow(vec3(length(ray).div(attenuationDistance.max(1e-6))));
  const T = diffuseContribution.mul(select(attenuationDistance.greaterThan(0), beer, vec3(1)));
  const F = specularColorBlended.mul(dfg.x).add(specularF90.mul(dfg.y));
  return behind.mul(T).mul(F.oneMinus());
}
