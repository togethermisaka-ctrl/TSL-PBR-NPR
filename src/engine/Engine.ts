import CameraControls from 'camera-controls';
import { VRMUtils } from '@pixiv/three-vrm';
import * as THREE from 'three/webgpu';
import { Fn, float, length, mix, mrt, output, positionWorld, smoothstep, vec3, vec4 } from '../tsl/compat';
import { loadCharacter, type Character, type CharacterProfiles } from '../assets/CharacterLoader';
import { loadEnvironment, uniformEnvironment } from '../assets/environment';
import { bakeFaceSdf, decodeRaw, importFaceSdf, type FaceSdfImport } from '../assets/faceSdf';
import { renderFaceTemplate, toPng } from '../assets/faceTemplate';
import { headToWorld } from '../assets/headAxis';
import { createCalibrationRig } from '../lookdev/calibration';
import { loadPbrAsset } from '../lookdev/pbrAsset';
import { PRESETS, dirFromAzEl, kelvinToColor, type TodPreset } from '../lookdev/presets';
import { Life } from '../presentation/Life';
import { sceneTextures, textureBytes } from './textureMemory';
import type { SharedTextures } from '../tsl/materials/characterMaterial';
import { createStrandNoise } from '../tsl/nodes/hairKajiyaKay';
import { bakeRamp, rampParams } from '../tsl/nodes/toonRamp';
import { AnimePipeline, LAYER } from '../tsl/pipeline/AnimePipeline';
import { U } from '../tsl/uniforms';

CameraControls.install({ THREE });

export interface EngineOptions { ci: boolean; forceWebGL: boolean; lookdev: boolean; perf: boolean; profiles?: CharacterProfiles }

export class Engine {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  readonly pipeline: AnimePipeline;
  controls!: CameraControls;
  character?: Character;
  life?: Life;
  light = { az: 35, el: 30, intensity: 2.2, kelvin: 5200, ibl: 0.85, spin: 0 };

  private key = new THREE.DirectionalLight(0xffffff, 1);
  private fills = [new THREE.DirectionalLight(), new THREE.DirectionalLight()];
  readonly shared: SharedTextures;
  private envAverage = new THREE.Color(0.4, 0.4, 0.4);
  private envCache = new Map<string, ReturnType<typeof loadEnvironment>>();
  private loadTicket = 0;
  private headM = new THREE.Matrix4();
  private headPos = new THREE.Vector3(0, 1.4, 0);
  private forward = new THREE.Vector3(0, 0, 1);

  constructor(readonly canvas: HTMLCanvasElement, readonly opt: EngineOptions) {
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: opt.forceWebGL, trackTimestamp: opt.perf });
    this.renderer.shadowMap.enabled = true;
    this.renderer.setPixelRatio(opt.ci ? 1 : Math.min(devicePixelRatio, 2));
    this.pipeline = new AnimePipeline(this.renderer, this.scene, this.camera);
    this.shared = {
      faceSdf: bakeFaceSdf(), ramp: bakeRamp(), strandNoise: createStrandNoise(),
      hairDepth: this.pipeline.hair.depthTexture!, eyeColor: this.pipeline.eye.texture, eyeDepth: this.pipeline.eye.depthTexture!,
      backdrop: this.pipeline.backdrop.texture,
    };

    const { key } = this;
    key.userData.role = 'key';
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 4;
    key.shadow.normalBias = 0.02;
    Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 12 });
    // 显式指定，否则会沿用当前 Pass 的 layer；SHADOW 层放合批后的投影体
    key.shadow.camera.layers.set(LAYER.OPAQUE);
    key.shadow.camera.layers.enable(LAYER.SHADOW);
    key.target.position.set(0, 0.85, 0);
    this.scene.add(key, key.target);
    for (const f of this.fills) { f.userData.role = 'fill'; this.scene.add(f, f.target); }
    // 各 Pass 用不同 camera layer，灯光必须在每一层都可见
    for (const l of [key, ...this.fills]) l.layers.enableAll();

    this.scene.add(this.createFloor());
  }

  async init() {
    await this.renderer.init();
    if (this.opt.lookdev) this.scene.add(await createCalibrationRig(this.shared));
    this.controls = new CameraControls(this.camera, this.canvas);
    Object.assign(this.controls, { minDistance: 0.35, maxDistance: 16, smoothTime: this.opt.ci ? 0 : 0.2 });
    this.resize();
  }

  get isWebGPU(): boolean { return (this.renderer.backend as any).isWebGPUBackend === true; }

  private createFloor() {
    const mat = new THREE.MeshStandardNodeMaterial({ color: '#c9ccd8', roughness: 0.95 });
    const fade = smoothstep(0.6, 3.2, length(positionWorld.xz)).oneMinus();
    const isData = U.debugMode.greaterThan(0).and(U.debugMode.notEqual(10)).and(U.debugMode.notEqual(12));
    (mat as any).outputNode = Fn(() => vec4(mix(this.pipeline.background(), output.rgb, fade.mul(0.85)).mul(isData.select(0, 1)), 1))();
    (mat as any).mrtNode = mrt({ emissive: vec4(vec3(0), float(0)) });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 64).rotateX(-Math.PI / 2), mat);
    floor.receiveShadow = true;
    floor.name = 'floor';
    return floor;
  }

  async load(url: string) {
    const ticket = ++this.loadTicket;
    const c = await loadCharacter(url, this.shared, this.renderer, this.opt.profiles);
    if (ticket !== this.loadTicket) return VRMUtils.deepDispose(c.root); // 期间又选了别的角色
    await this.setFaceSdf(c.profile.faceSdf ?? null);
    if (this.character) {
      this.scene.remove(this.character.root);
      VRMUtils.deepDispose(this.character.root);
    }
    this.character = c;
    this.scene.add(c.root);
    this.syncRefraction();
    U.headCenter.value.copy(c.head.center);
    U.headRadii.value.copy(c.head.radii);
    this.life = new Life(c.vrm, () => this.forward);
    this.life.enabled = !this.opt.ci;
    this.step(0);
  }

  /** 载入 glTF 材质校准资产（PBR-01~08），居中摆放、不带角色与地面 */
  async loadAsset(url: string) {
    const g = await loadPbrAsset(url, this.shared);
    this.scene.getObjectByName('floor')!.visible = false;
    this.scene.getObjectByName('pbr-asset')?.removeFromParent();
    this.scene.add(g);
    this.syncRefraction();
  }

  /** 场景里有透射材质时才渲染背景快照 */
  syncRefraction() {
    let on = false;
    this.scene.traverse((o) => { on ||= ((o as THREE.Mesh).material as any)?.transmission > 0; });
    if (on !== this.pipeline.refraction) this.pipeline.refraction = on;
  }

  async applyPreset(id: string, hdri?: string) {
    const p = PRESETS[id];
    if (!p) throw new Error(`未知光照预设 ${id}`);
    Object.assign(this.light, { az: p.az, el: p.el, intensity: p.key, kelvin: p.kelvin, ibl: p.ibl });
    this.pipeline.u.bgTop.value.set(p.bg[0]);
    this.pipeline.u.bgBottom.value.set(p.bg[1]);
    this.applyFills(p);
    await this.setEnvironment(hdri ?? p.hdri);
  }

  private applyFills(p: TodPreset) {
    this.fills.forEach((l, i) => {
      const f = p.fills?.[i];
      l.intensity = f?.intensity ?? 0; // 不切 visible：灯数变化会触发着色器重编译
      if (f) { l.color.set(f.color); l.position.set(...dirFromAzEl(f.az, f.el)).multiplyScalar(5); }
    });
  }

  /** HDRI 名，或 `uniform:0.5` 这样的均匀环境 */
  async setEnvironment(name: string) {
    const uni = name.match(/^uniform:([\d.]+)$/);
    if (!this.envCache.has(name)) this.envCache.set(name, uni ? Promise.resolve(uniformEnvironment(+uni[1])) : loadEnvironment(`/assets/${name}.hdr`));
    const env = await this.envCache.get(name)!;
    this.scene.environment = env.texture;
    this.envAverage.copy(env.average);
  }

  view(name: 'full' | 'bust' | 'face' | 'eye', azimuth = 0, distance?: number) {
    const h = this.headPos.clone().add(this.headOffset());
    const eyeY = h.y;
    const [y, d] = { full: [eyeY * 0.54, eyeY * 2.55], bust: [eyeY - 0.13, 1.45], face: [eyeY - 0.01, 0.75], eye: [eyeY - 0.01, 0.45] }[name];
    const a = (azimuth * Math.PI) / 180, r = distance ?? d;
    void this.controls.setLookAt(Math.sin(a) * r, y + r * 0.03, Math.cos(a) * r, 0, y, 0, !this.opt.ci);
  }
  private headOffset() { return this.character ? this.character.head.center.clone() : new THREE.Vector3(); }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.pipeline.setSize(s.x, s.y);
  }

  /** 严格帧内顺序：相机 → 程序动画 → SpringBone(vrm.update) → 头部基与锚点 → 渲染，全部取同一帧结果 */
  step(rawDt: number) {
    const dt = Math.min(rawDt, 1 / 30);
    this.controls.update(rawDt);
    this.camera.updateMatrixWorld();
    if (this.light.spin) this.light.az = (this.light.az + this.light.spin * dt) % 360;
    const c = this.character;
    if (c) {
      this.life?.update(dt, this.camera, this.headPos);
      c.vrm.update(dt);
      c.root.updateMatrixWorld(true);
      this.syncHead(c);
    }
    this.syncLight();
  }

  private syncHead(c: Character) {
    headToWorld(c.head, this.headM);
    this.headPos.setFromMatrixPosition(this.headM);
    this.headM.extractBasis(U.headRight.value, U.headUp.value, U.headForward.value);
    this.forward.copy(U.headForward.value);
    U.worldToHead.value.copy(this.headM).invert();
    U.viewHead.value.copy(this.camera.position).applyMatrix4(U.worldToHead.value).sub(c.head.center).normalize();
    U.anchorViewZ.value = -c.head.center.clone().applyMatrix4(this.headM).applyMatrix4(this.camera.matrixWorldInverse).z;
  }

  private syncLight() {
    const { az, el, intensity, kelvin, ibl } = this.light;
    const d = U.keyDirWorld.value.set(...dirFromAzEl(az, el));
    U.keyDirView.value.copy(d).transformDirection(this.camera.matrixWorldInverse);
    U.near.value = this.camera.near;
    U.far.value = this.camera.far;
    this.key.position.copy(d).multiplyScalar(5).add(this.key.target.position);
    this.key.color.copy(kelvinToColor(kelvin));
    this.key.intensity = intensity;
    U.keyColor.value.copy(this.key.color).multiplyScalar(intensity / Math.PI);
    this.scene.environmentIntensity = ibl;
    // iblIrradiance 约定为 π × 辐射度
    U.envIrradiance.value.copy(this.envAverage).multiplyScalar(ibl * Math.PI);
    // 主光与环境的反射亮度（白色漫反射）。乘 4：标准预设都饱和到 1，补光始终少于实际入射光（0.18×4 < 1）
    const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    U.sceneLight.value = Math.min(1, 4 * (lum(U.keyColor.value) + lum(this.envAverage) * ibl));
    U.outlineLight.value.copy(U.keyColor.value).multiplyScalar(0.7).add(this.envAverage.clone().multiplyScalar(ibl));
  }

  /** 改过 rampParams 后原地重烘 */
  rebakeRamp() { bakeRamp(rampParams, this.shared.ramp); }

  /** Face SDF 绘制模板（正投影 PNG） */
  async exportFaceTemplate(size = 1024): Promise<Blob> {
    if (!this.character) throw new Error('还没有载入角色');
    return toPng(await renderFaceTemplate(this.renderer, this.scene, this.character, size));
  }

  /** 换用手绘 Face SDF；传 null 恢复程序化阈值场。原地改写贴图，不重编译 */
  async setFaceSdf(src: string | Blob | null, opt?: FaceSdfImport) {
    if (!src) return void bakeFaceSdf(this.shared.faceSdf);
    if (typeof src === 'string') {
      const res = await fetch(src);
      if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw new Error(`读不到 Face SDF：${src}`);
      src = await res.blob();
    }
    importFaceSdf(await decodeRaw(src), this.shared.faceSdf, opt);
  }

  setDebug(mode: number, alt = 0) {
    U.debugMode.value = mode;
    U.debugAlt.value = alt;
    // 03：把描边壳翻成正面并隐藏本体，直接看平滑法线
    for (const p of this.character?.parts ?? []) {
      if (!p.outline) continue;
      const side = mode === 3 ? THREE.FrontSide : THREE.BackSide, m = p.outline.material as THREE.Material;
      if (m.side !== side) { m.side = side; m.needsUpdate = true; }
      (p.mesh.material as THREE.Material).colorWrite = mode !== 3;
      (p.mesh.material as THREE.Material).depthWrite = mode !== 3;
    }
  }

  /** 当前角色贴图占用的显存（字节） */
  characterTextureBytes(): number {
    return this.character ? sceneTextures(this.character.root).reduce((s, t) => s + textureBytes(t), 0) : 0;
  }

  render() { this.pipeline.render(); }
}
