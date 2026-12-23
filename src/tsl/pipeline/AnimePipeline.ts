import {
  Color, DepthFormat, DepthTexture, FloatType, HalfFloatType, LinearMipmapLinearFilter, NearestFilter, NodeMaterial, NoToneMapping, QuadMesh, RenderPipeline,
  RenderTarget, SRGBColorSpace, UnsignedByteType, Vector2, type Camera, type Scene, type WebGPURenderer,
} from 'three/webgpu';
import {
  Fn, If, bloom, colorToDirection, directionToColor, emissive, floatBitsToUint, float, fxaa, int, length, luminance, mix, mrt,
  normalView, output, renderOutput, screenUV, select, smoothstep, texture, uniform, vec2, vec3, vec4, type N,
} from '../compat';
import { PerfMonitor, type PassName } from '../../engine/PerfMonitor';
import { depthRim } from '../nodes/depthRim';
import { gtTonemap } from '../nodes/gtTonemap';
import { linearDepth } from '../nodes/space';
import { U } from '../uniforms';

export const LAYER = { OPAQUE: 0, HAIR: 1, EYE: 2, TRANSPARENT: 3, SHADOW: 4 } as const;

function depthTex() {
  const d = new DepthTexture(1, 1, FloatType);
  d.format = DepthFormat;
  d.minFilter = d.magFilter = NearestFilter;
  return d;
}

/**
 * 物理分离的多 Pass 管线：
 *   0a Hair Depth → 0b Eye Overlay → 1 Opaque MRT → （有透射材质时）背景快照 → 2 Transparent Forward → 3 合成
 * 手工编排 RenderTarget 而不用 PassNode：材质要采样前序 Pass，且透明 Pass 要与
 * Opaque 共享同一张深度，显式顺序最不容易踩嵌套渲染的坑。
 */
export class AnimePipeline {
  readonly hair = new RenderTarget(1, 1, { type: UnsignedByteType, depthTexture: depthTex() });
  readonly eye = new RenderTarget(1, 1, { type: HalfFloatType, depthTexture: depthTex() });
  readonly opaque = new RenderTarget(1, 1, { count: 3, type: HalfFloatType, depthTexture: depthTex() });
  readonly transparent = new RenderTarget(1, 1, { type: HalfFloatType, depthTexture: this.opaque.depthTexture });

  /** 合成了背景与 Rim 的不透明画面，带 mip，供透射采样。没有透射材质时保持 1×1、不渲染 */
  readonly backdrop = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  private _refraction = false;
  private backdropQuad: QuadMesh;

  readonly u = {
    bgTop: uniform(new Color()), bgBottom: uniform(new Color()),
    bloom: uniform(1), exposure: uniform(0.9), tonemap: uniform(1, 'int'),
  };

  readonly perf: PerfMonitor;
  private sceneMRT: N;
  private post: RenderPipeline;
  private resized = true;
  private size = new Vector2();

  constructor(private renderer: WebGPURenderer, private scene: Scene, private camera: Camera) {
    this.perf = new PerfMonitor(renderer);
    (['output', 'normal', 'emissive'] as const).forEach((n, i) => { this.opaque.textures[i].name = n; });
    // 材质自带 mrtNode，单附件 Pass 也按名字匹配输出
    this.hair.texture.name = this.eye.texture.name = this.transparent.texture.name = 'output';
    this.opaque.textures[1].type = UnsignedByteType; // rgb=法线 a=Rim 遮罩

    this.sceneMRT = mrt({ output, normal: vec4(directionToColor(normalView), 0), emissive: vec4(emissive, 0) });
    for (const n of ['normal', 'emissive']) this.sceneMRT.setClearColor(n, new Color(0, 0, 0), 0);

    renderer.toneMapping = NoToneMapping;
    renderer.setClearColor(0x000000, 0);
    this.post = new RenderPipeline(renderer);
    this.post.outputColorTransform = false; // 自己负责 Tonemap → sRGB → FXAA 的顺序
    this.post.outputNode = this.compose() as any;
    const m = new NodeMaterial();
    (m as any).fragmentNode = Fn(() => vec4(this.opaqueColor(screenUV).hdr, 1))();
    this.backdropQuad = new QuadMesh(m);
  }

  get refraction() { return this._refraction; }
  set refraction(on: boolean) {
    this._refraction = on;
    this.backdrop.setSize(on ? this.size.x : 1, on ? this.size.y : 1);
  }

  /** 不透明画面：背景 + 材质色 + Depth Rim，未乘曝光 */
  private opaqueColor(suv: N) {
    const [cT, nT] = this.opaque.textures, depth = this.opaque.depthTexture!;
    const col = texture(cT, suv).toVar(), nrm = texture(nT, suv).toVar();
    const rim = depthRim(depth, suv, colorToDirection(nrm.rgb).toVar(), linearDepth(depth, suv).toVar()).mul(nrm.a).toVar();
    const hdr = mix(this.background(), col.rgb, col.a).toVar();
    hdr.addAssign(U.keyColor.mul(col.rgb.mul(0.7).add(0.3)).mul(rim).mul(U.rimStrength).mul(col.a));
    return { col, nrm, rim, hdr };
  }

  /** 背景渐变，地面也用它淡出 */
  background(): N {
    const v = length(screenUV.sub(vec2(0.5, 0.42)).mul(vec2(1.1, 1)));
    return mix(this.u.bgTop, this.u.bgBottom, smoothstep(0.05, 0.85, v));
  }

  private compose(): N {
    const eT = this.opaque.textures[2];
    const suv = screenUV;
    const bloomNode = bloom(texture(eT), 0.38, 0.4, 0.1);

    const composed = Fn(() => {
      const { col, nrm, rim, hdr } = this.opaqueColor(suv);
      const tr = texture(this.transparent.texture, suv).toVar();
      hdr.assign(hdr.mul(tr.a.oneMinus()).add(tr.rgb)); // tr 已是预乘
      hdr.addAssign(bloomNode.rgb.mul(this.u.bloom));
      hdr.mulAssign(this.u.exposure);
      const ldr = select(this.u.tonemap.equal(int(1)), gtTonemap(hdr), hdr.clamp(0, 1)).toVar();

      // 数据类视图绕过 Tonemap
      const m = U.debugMode;
      If(m.greaterThan(int(0)).and(suv.x.lessThan(U.splitX)), () => {
        const data = col.rgb.mul(col.a).toVar(); // 01/03/04/05/09/11 由材质直接写入
        If(m.equal(2), () => { data.assign(nrm.rgb.mul(col.a)); });
        If(m.equal(6), () => { data.assign(vec3(linearDepth(this.hair.depthTexture!, suv).sub(U.anchorViewZ).add(0.3).div(0.6).clamp(0, 1))); });
        If(m.equal(7), () => { data.assign(vec3(rim)); });
        If(m.equal(8), () => { data.assign(texture(eT, suv).rgb); });
        If(m.equal(10), () => { data.assign(heat(luminance(hdr))); });
        If(m.equal(12), () => {
          const bad = nonFinite(col).or(nonFinite(texture(eT, suv))).or(nonFinite(tr));
          data.assign(select(bad, vec3(1, 0, 1), vec3(0.08)));
        });
        ldr.assign(data);
      });
      return vec4(ldr, 1);
    })();
    return fxaa(renderOutput(composed, NoToneMapping, SRGBColorSpace));
  }

  setSize(w: number, h: number) {
    if (this.size.x === w && this.size.y === h) return;
    this.size.set(w, h);
    for (const rt of [this.hair, this.eye, this.opaque, this.transparent]) rt.setSize(w, h);
    if (this._refraction) this.backdrop.setSize(w, h);
    this.resized = true;
    U.pxScale.value = Math.max(0.7, h / 1080);
  }

  render() {
    this.renderScene();
    this.perf.mark('post', () => this.post.render());
  }

  /** 只跑几何 Pass（测试读回 HDR 缓冲时不需要后处理） */
  renderScene() {
    const { renderer: r, scene, camera } = this;
    const layers = camera.layers.mask;
    const pass = (name: PassName, rt: RenderTarget, layer: number) => { camera.layers.set(layer); r.setRenderTarget(rt); this.perf.mark(name, () => r.render(scene, camera)); };
    this.perf.begin();

    if (this.resized) {
      // three 会在 RT 首次使用时插入一次清屏，连共享的 Opaque 深度一起清掉（表现为缩放后闪一帧穿透）。
      // 在 Opaque 之前先让它发生。共享深度归 opaque 所有，必须由 opaque 先建到新尺寸，否则附件尺寸不一致
      for (const rt of [this.opaque, this.transparent]) { r.setRenderTarget(rt); r.clear(); }
      this.resized = false;
    }
    pass('hairDepth', this.hair, LAYER.HAIR); // 层内只有 HairDepthMaterial
    pass('eye', this.eye, LAYER.EYE);

    r.setMRT(this.sceneMRT);
    pass('opaque', this.opaque, LAYER.OPAQUE);
    r.setMRT(null);
    if (this._refraction) {
      r.setRenderTarget(this.backdrop);
      this.perf.mark('backdrop', () => this.backdropQuad.render(r));
    }

    r.autoClearDepth = false; // 复用 Opaque 深度
    pass('transparent', this.transparent, LAYER.TRANSPARENT);
    r.autoClearDepth = true;

    r.setRenderTarget(null);
    camera.layers.mask = layers;
  }
}

/** 位级判断 Inf/NaN：WGSL 允许假设不存在 NaN，`x != x` 会被优化掉 */
function nonFinite(v: N): N {
  const f = (x: N) => floatBitsToUint(float(x)).bitAnd(0x7f800000).equal(0x7f800000);
  return f(v.x).or(f(v.y)).or(f(v.z));
}

function heat(y: N): N {
  const ramp = mix(vec3(0.05, 0.05, 0.4), vec3(0, 0.75, 0.3), smoothstep(0, 0.35, y));
  return select(y.greaterThan(1), vec3(1, 0, 1), mix(ramp, vec3(1, 0.85, 0), smoothstep(0.35, 0.95, y)));
}
