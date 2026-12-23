import { Color, DataUtils, HalfFloatType, MeshBasicNodeMaterial, NoColorSpace, QuadMesh, RenderTarget, type BufferGeometry, type Texture, type WebGPURenderer } from 'three/webgpu';
import { screenUV, texture, vec4 } from '../tsl/compat';

const N = 256;

/** 在 GPU 上把任意贴图（含 KTX2 压缩格式）缩到 256² 再读回线性 RGB。第 0 行对应 v=0。 */
async function readTexture(renderer: WebGPURenderer, map: Texture): Promise<Float32Array> {
  const rt = new RenderTarget(N, N, { type: HalfFloatType, depthBuffer: false });
  rt.texture.colorSpace = NoColorSpace;
  const mat = new MeshBasicNodeMaterial();
  // alpha 写入 v：两个后端读回的行序不同，据此判断是否需要翻转
  (mat as any).fragmentNode = vec4(texture(map, screenUV).rgb, screenUV.y);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  new QuadMesh(mat).render(renderer);
  renderer.setRenderTarget(prev);
  const raw = (await renderer.readRenderTargetPixelsAsync(rt, 0, 0, N, N)) as Uint16Array;
  rt.dispose();
  mat.dispose();
  const h = DataUtils.fromHalfFloat, flip = h(raw[3]) > h(raw[(N - 1) * N * 4 + 3]);
  const out = new Float32Array(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const src = ((flip ? N - 1 - j : j) * N + i) * 4;
    for (let c = 0; c < 3; c++) out[(j * N + i) * 3 + c] = h(raw[src + c]);
  }
  return out;
}

/** 几何体实际用到的贴图颜色的逐通道中位数：对唇色、眉毛等少数像素不敏感 */
export async function medianAlbedo(renderer: WebGPURenderer, map: Texture, geo: BufferGeometry): Promise<Color> {
  const px = await readTexture(renderer, map), uv = geo.getAttribute('uv'), idx = geo.getIndex();
  const ch: number[][] = [[], [], []], count = idx ? idx.count : uv.count;
  for (let i = 0; i < count; i++) {
    const v = idx ? idx.getX(i) : i, wrap = (x: number) => Math.min(N - 1, Math.floor((x - Math.floor(x)) * N));
    const o = (wrap(uv.getY(v)) * N + wrap(uv.getX(v))) * 3;
    ch.forEach((a, c) => a.push(px[o + c]));
  }
  const [r, g, b] = ch.map((a) => a.sort((x, y) => x - y)[a.length >> 1]);
  return new Color(r, g, b);
}
