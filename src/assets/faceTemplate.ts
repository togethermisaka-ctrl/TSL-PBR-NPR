import { SURFACES } from '../tsl/semantics';
import { HalfFloatType, Matrix4, MeshBasicNodeMaterial, NoColorSpace, OrthographicCamera, RenderTarget, Vector3, DataUtils, type WebGPURenderer, type Scene } from 'three/webgpu';
import { Fn, float, normalView, texture, uniform, uv, vec3, vec4 } from '../tsl/compat';
import type { Character } from './CharacterLoader';
import { headToWorld } from './headAxis';

const LAYER_TEMPLATE = 7;

/**
 * 导出 Face SDF 绘制模板：头部椭球归一化空间 x,y ∈ [-1,1] 的正投影，与 faceSdf 节点的采样坐标逐像素对应。
 * 图像上方 = 头顶，左侧 = 贴图 u=0。返回 sRGB RGBA8（脸外 alpha=0）。
 */
export async function renderFaceTemplate(renderer: WebGPURenderer, scene: Scene, c: Character, size = 1024): Promise<ImageData> {
  const headM = headToWorld(c.head, new Matrix4()), { center, radii } = c.head;
  const cam = new OrthographicCamera(-radii.x, radii.x, radii.y, -radii.y, 0.01, 2);
  const right = new Vector3(), up = new Vector3(), fwd = new Vector3();
  headM.extractBasis(right, up, fwd);
  cam.position.copy(center).applyMatrix4(headM).addScaledVector(fwd, 1);
  cam.up.copy(up);
  cam.lookAt(center.clone().applyMatrix4(headM));
  cam.layers.set(LAYER_TEMPLATE);
  cam.updateMatrixWorld();

  const restore: (() => void)[] = [];
  for (const { mesh, kind } of c.parts) {
    const k = SURFACES[kind], isFace = k.shade === 'faceSdf';
    if (!isFace && !k.overlay) continue;
    const old = mesh.material as any, mask = mesh.layers.mask, m = new MeshBasicNodeMaterial();
    const map = old.sourceMap;
    m.side = old.side;
    m.transparent = old.transparent;
    m.alphaTest = old.alphaTest;
    m.depthWrite = old.depthWrite;
    // 叠一点侧向明暗，让鼻梁、嘴唇的位置看得出来
    (m as any).colorNode = Fn(() => {
      const t = map ? texture(map, uv(map.channel)) : vec4(1);
      const shade = isFace ? normalView.z.mul(0.35).add(0.65) : float(1);
      return vec4(t.rgb.mul(uniform(old.sourceColor)).mul(vec3(shade)), t.a);
    })();
    const children = mesh.children.map((o) => [o, o.visible] as const); // 描边等同位网格不参与
    children.forEach(([o]) => { o.visible = false; });
    mesh.material = m;
    mesh.layers.set(LAYER_TEMPLATE);
    restore.push(() => { mesh.material = old; mesh.layers.mask = mask; children.forEach(([o, v]) => { o.visible = v; }); m.dispose(); });
  }

  const rt = new RenderTarget(size, size, { type: HalfFloatType });
  rt.texture.colorSpace = NoColorSpace;
  const prev = renderer.getRenderTarget(), bg = scene.background;
  try {
    scene.background = null;
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    const px = (await renderer.readRenderTargetPixelsAsync(rt, 0, 0, size, size)) as Uint16Array;
    const out = new ImageData(size, size), h = DataUtils.fromHalfFloat, stride = px.length / size;
    const srgb = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    // WebGL2 读回自下而上，WebGPU 自上而下
    const flip = !(renderer.backend as any).isWebGPUBackend;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const s = (flip ? size - 1 - y : y) * stride + x * 4, d = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) out.data[d + k] = srgb(Math.max(0, h(px[s + k])));
      out.data[d + 3] = 255 * Math.min(1, h(px[s + 3]));
    }
    return out;
  } finally {
    renderer.setRenderTarget(prev);
    scene.background = bg;
    restore.forEach((f) => f());
    rt.dispose();
  }
}

export function toPng(img: ImageData): Promise<Blob> {
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}
