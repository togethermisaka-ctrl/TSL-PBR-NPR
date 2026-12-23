/**
 * Blender 学习样本 → TSL 逐模块对照。只在测试页里动态引入，不进产品包。
 * 五个模块各有 ours（仓库现有实现）与 hsr（社区 1.07 节点图的 TSL 分支）两种，相机 / 光向 / 背景全程固定。
 */
import * as THREE from 'three/webgpu';
import { Fn, Loop, exp, float, int, ivec2, max, renderOutput, screenCoordinate, textureLoad, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { MatKind } from '../../src/assets/classifier';
import { setupPart } from '../../src/assets/CharacterLoader';
import { medianAlbedo } from '../../src/assets/textureReader';
import type { Engine } from '../../src/engine/Engine';
import type { SourceMaps } from '../../src/tsl/materials/characterMaterial';
import { HsrEyeShadowMaterial, HsrFaceMaterial, HsrOutlineMaterial, HsrSurfaceMaterial } from '../../src/tsl/materials/hsrStudyMaterial';
import { LAYER } from '../../src/tsl/pipeline/AnimePipeline';
import { U } from '../../src/tsl/uniforms';
import { cameraFor, loadStudy, outlineDirections } from './blender-study.mjs';

export type Impl = 'ours' | 'hsr';
export interface Stage { face: Impl; hair: Impl; body: Impl; outline: Impl; post: Impl; faceView?: 'final' | 'lit' | 'field'; ids?: boolean }

/** 正交相机换成 500 m 外的长焦：管线的深度还原只支持透视。角色厚 0.6 m，边缘误差 < 0.06% */
const DIST = 500;
/** Blender 世界背景 0.05088（线性），来自工程的 World 节点 */
const BG = 0.05087609;
/** Head Driver 在 Blender 中的位置 (0.0099, −0.0013, 1.5066) → (x, z, −y) */
const HEAD = new THREE.Vector3(0.0099, 1.5066, 0.0013);
const uSize = uniform(1024);
const SS = 4; // 参考后处理的每轴超采样

export async function mountStudy(engine: Engine, base: string) {
  const { manifest, parts } = await loadStudy(new URL(base, location.origin));
  outlineDirections(parts);
  const tex = new Map<string, THREE.Texture>();
  await Promise.all(Object.entries<any>(manifest.images).map(async ([name, info]) => {
    const blob = await (await fetch(new URL(name, new URL(base, location.origin)))).blob();
    // A 通道存的是数据：必须关掉预乘，否则 A=0 处的 RGB 会丢
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'flipY' });
    const t = new THREE.Texture(bmp as any);
    t.flipY = false;
    t.colorSpace = info.space === 'sRGB' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.needsUpdate = true;
    tex.set(name, t);
  }));
  const T = (re: RegExp) => { const k = [...tex.keys()].find((n) => re.test(n)); if (!k) throw new Error(`缺贴图 ${re}`); return tex.get(k)!; };
  const maps = {
    face: { color: T(/Face_Color/), ramp: T(/Body_Warm_Ramp/), faceMap: T(/FaceMap/) },
    hair: { color: T(/Hair_Color/), lightMap: T(/Hair_LightMap/), ramp: T(/Hair_Warm_Ramp/) },
    body: { color: T(/Body_Color/), lightMap: T(/Body_LightMap/), ramp: T(/Body_Warm_Ramp/) },
  };

  // ── 固定环境 ──
  const face = parts.find((p: any) => /Face$/.test(p.material))!;
  engine.scene.getObjectByName('floor')!.visible = false;
  await engine.applyPreset('classic', 'uniform:0.5');
  engine.light.kelvin = 6500; // 参考里没有灯光颜色
  engine.pipeline.u.bgTop.value.setRGB(BG, BG, BG);
  engine.pipeline.u.bgBottom.value.setRGB(BG, BG, BG);
  U.perspRemoval.value = 0;
  U.headForward.value.set(0, 0, 1); U.headRight.value.set(1, 0, 0); U.headUp.value.set(0, 1, 0);
  U.worldToHead.value.makeTranslation(-HEAD.x, -HEAD.y, -HEAD.z);
  { // 与 CharacterLoader.calibrateHead 相同：排除脖子后取包围盒
    const p = face.geometry.getAttribute('position'), lo = new THREE.Vector3(9, 9, 9), hi = lo.clone().negate(), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).sub(HEAD); if (v.y > -0.03) { lo.min(v); hi.max(v); } }
    U.headCenter.value.copy(lo).add(hi).multiplyScalar(0.5).setX(0);
    U.headRadii.value.copy(hi).sub(lo).multiplyScalar(0.5);
  }
  const skinReference = await medianAlbedo(engine.renderer, maps.face.color, face.geometry);

  // ── 参考后处理：Standard 视图变换 + EEVEE 胶片滤波（半径 1.5 px，σ=0.284），无 Bloom / Tonemap / FXAA ──
  const resolve = new THREE.RenderPipeline(engine.renderer);
  resolve.outputColorTransform = false;
  const uSS = uniform(SS, 'int'), uR = uniform(1.5);
  const src = (engine.pipeline as any).opaque.textures[0];
  (resolve as any).outputNode = renderOutput((Fn as any)(() => {
    const ss: any = float(uSS), c: any = (screenCoordinate as any).floor().add(0.5).mul(ss).toVar();
    const reach: any = int((uR as any).mul(ss).ceil()).toVar();
    const sum: any = vec3(0).toVar(), wsum: any = float(0).toVar();
    const dim: any = int(ss.mul(uSize as any)).sub(1);
    (Loop as any)({ start: reach.negate(), end: reach, condition: '<' }, ({ i }: any) => {
      (Loop as any)({ start: reach.negate(), end: reach, condition: '<', name: 'j' }, ({ j }: any) => {
        const q: any = (ivec2 as any)(int(c.x.floor()).add(i), int(c.y.floor()).add(j));
        const d: any = vec2(q as any).add(0.5).sub(c).div(ss).div(uR);
        const w: any = (exp as any)((d as any).dot(d).mul(-0.5 / 0.284 ** 2)).mul((d as any).dot(d).lessThanEqual(1).select(1, 0));
        const s: any = textureLoad(src, (q as any).clamp((ivec2 as any)(0), (ivec2 as any)(dim)));
        sum.addAssign(s.rgb.add(vec3(BG).mul(s.a.oneMinus())).mul(w));
        wsum.addAssign(w);
      });
    });
    return vec4((max as any)(sum.div(wsum), 0), 1);
  })() as any, THREE.NoToneMapping, THREE.SRGBColorSpace) as any;

  let group = new THREE.Group(), stage!: Stage;
  function build(s: Stage) {
    stage = s;
    group.removeFromParent();
    group = new THREE.Group();
    parts.forEach((p: any) => {
      const module = p.mesh.toLowerCase() as 'face' | 'hair' | 'body';
      const eyeShadow = /EyeShadow/.test(p.material), trans = /Trans/.test(p.material);
      const m = maps[module], mesh = new THREE.Mesh(p.geometry);
      mesh.name = p.material;
      const hull = () => {
        const o = new THREE.Mesh(p.geometry, new HsrOutlineMaterial(p.outline, p.outline_width, (m as any).lightMap));
        o.frustumCulled = false;
        return o;
      };
      if (s.ids) { // 部位遮罩：纯色编号，描边单独一类
        const id = (h: THREE.Mesh, n: number) => {
          const mat = new THREE.MeshBasicNodeMaterial({ side: (h.material as any).side ?? THREE.DoubleSide });
          mat.color.setRGB(n / 8, n / 8, n / 8, THREE.SRGBColorSpace);
          (mat as any).positionNode = (h.material as any).positionNode ?? null;
          h.material = mat;
        };
        if (eyeShadow) return;
        const h = hull();
        id(h, 4);
        id(mesh, { face: 1, hair: 2, body: 3 }[module]);
        (mesh.material as any).side = THREE.DoubleSide;
        group.add(mesh, h);
        return;
      }
      const kind: MatKind = module === 'face' ? 'face' : module === 'hair' ? 'hair' : trans ? 'veil' : 'cloth';
      const source: SourceMaps = { name: p.material, color: new THREE.Color(1, 1, 1), map: m.color, side: THREE.DoubleSide, transparent: trans };
      const made = setupPart(mesh, source, kind, engine.shared, kind === 'cloth' ? skinReference : undefined);
      if (s[module] === 'hsr') {
        for (const c of [...mesh.children]) if (c !== made.outline) c.removeFromParent();
        mesh.layers.set(LAYER.OPAQUE);
        mesh.receiveShadow = false;
        mesh.material = eyeShadow ? new HsrEyeShadowMaterial(p.params)
          : module === 'face' ? new HsrFaceMaterial(m as any, p.params, s.faceView)
            : new HsrSurfaceMaterial(module, m as any, p.params);
      } else if (eyeShadow) return; // 现有管线没有对应部件，保持缺省
      if (s.outline === 'hsr') {
        made.outline?.removeFromParent();
        group.add(hull());
      } else if (eyeShadow) made.outline?.removeFromParent();
      group.add(mesh);
    });
    engine.scene.add(group);
  }

  async function draw(viewName: string) {
    const v = manifest.views[viewName], size: number = v.size, r = engine.renderer, cam = engine.camera;
    r.setSize(size, size);
    const ortho = cameraFor(v), back = new THREE.Vector3(0, 0, 1).applyQuaternion(ortho.quaternion);
    cam.quaternion.copy(ortho.quaternion);
    cam.position.copy(ortho.position).addScaledVector(back, DIST - 4);
    cam.near = DIST - 2; cam.far = DIST + 2; cam.aspect = 1;
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(v.scale / 2 / DIST));
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    U.anchorViewZ.value = DIST;
    U.viewHead.value.copy(back);
    // 控制器绕 Z 转 θ：Blender 的 (sinθ, −cosθ, 0) → (sinθ, 0, cosθ)，即 az=θ、el=0
    engine.light.az = v.azimuth; engine.light.el = 0;
    (engine as any).syncLight();
    // 描边与 Rim 的宽度随视距缩放，按 28° 视角的等效视距补偿长焦
    const z = v.scale / 2 / Math.tan(THREE.MathUtils.degToRad(14)), cl = THREE.MathUtils.clamp;
    U.outlinePx.value = 1.6 * cl(Math.sqrt(1.8 / z), 0.35, 1.4) / 0.35;
    U.rimPx.value = 2.2 * Math.sqrt(cl(2.5 / z, 0.4, 1.6) / 0.4);

    const ref = stage.post === 'hsr' || stage.ids, n = ref && !stage.ids ? SS : 1;
    uSS.value = n; uR.value = stage.ids ? 0.5 : 1.5;
    uSize.value = size;
    engine.pipeline.setSize(size * n, size * n);
    U.pxScale.value = Math.max(0.7, size / 1080) * n;
    if (ref) { engine.pipeline.renderScene(); resolve.render(); } else engine.pipeline.render();
    await (r.backend as any).device.queue.onSubmittedWorkDone();
    return { size, azimuth: v.azimuth, outlinePx: U.outlinePx.value, rimPx: U.rimPx.value };
  }

  /** 读回 HDR 缓冲，数非有限值 */
  async function nonFinite() {
    const rt = (engine.pipeline as any).opaque, px = await engine.renderer.readRenderTargetPixelsAsync(rt, 0, 0, rt.width, rt.height, 0);
    let bad = 0;
    for (const x of px as Uint16Array) if ((x & 0x7c00) === 0x7c00) bad++;
    return { samples: px.length, bad };
  }
  const info = (engine.renderer.backend as any).device.adapterInfo ?? {};
  const device = { webgpu: engine.isWebGPU, vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description };
  return { build, draw, nonFinite, device, views: Object.keys(manifest.views), source: manifest.source, skin: skinReference.toArray() };
}
