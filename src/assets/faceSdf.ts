import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, NoColorSpace, RGBAFormat } from 'three/webgpu';

const gauss = (x: number, y: number, cx: number, cy: number, sx: number, sy: number) =>
  Math.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2);

/**
 * 光从 +x 侧照来时，脸上 (x,y)∈[-1,1]² 处「仍受光」的最大归一化角 θ/π。
 * 底子是竖直圆柱的解析解 0.5 + φ/π，再叠鼻影与远侧脸颊三角光。
 * 正投影参数化，不依赖模型 UV，所以任何脸都能用。
 */
export function faceThreshold(x: number, y: number, back: boolean): number {
  const phi = Math.asin(Math.min(1, Math.max(-1, x * 0.98)));
  let s = 0.5 + (phi / Math.PI) * 1.02; // 解析解为 1；过窄会让整片脸在相邻几帧内同时入影
  const style = back ? 0.35 : 1;
  // 鼻侧投影：鼻翼高度上的小楔形，越往下越向远侧拉开。放高了会在眼角旁边变成一块圆斑
  s -= style * 0.085 * gauss(x, y, -0.07 - 0.22 * Math.max(0, -0.4 - y), -0.49, 0.07, 0.1);
  s += style * 0.06 * gauss(x, y, -0.45, -0.36, 0.17, 0.2); // 远侧脸颊三角光
  s -= style * 0.03 * gauss(x, y, 0, -0.85, 0.6, 0.18); // 下颌略早入影
  return Math.min(0.94, Math.max(0.05, s));
}

const SIZE = 512;

function makeTexture(data: Uint16Array): DataTexture {
  const t = new DataTexture(data, SIZE, SIZE, RGBAFormat, HalfFloatType);
  t.colorSpace = NoColorSpace;
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/**
 * R=前向(0~90°) G=背向(90~180°)。贴图约定：存的是光从 u=0 一侧来的阈值，另一侧用 1-u 镜像。
 * 传 target 则原地改写（尺寸不变，不触发着色器重编译）。
 */
export function bakeFaceSdf(target?: DataTexture): DataTexture {
  const data = target ? (target.image.data as unknown as Uint16Array) : new Uint16Array(SIZE * SIZE * 4);
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const x = ((i + 0.5) / SIZE) * 2 - 1, y = ((j + 0.5) / SIZE) * 2 - 1, o = (j * SIZE + i) * 4;
    data[o] = DataUtils.toHalfFloat(faceThreshold(-x, y, false));
    data[o + 1] = DataUtils.toHalfFloat(faceThreshold(-x, y, true));
    data[o + 3] = DataUtils.toHalfFloat(1);
  }
  if (!target) return makeTexture(data);
  target.needsUpdate = true;
  return target;
}

/** 导入图允许的最陡坡度（每像素）。皮肤色阶的过渡宽 0.04，坡度 0.004 即交界线至少 10/512 脸宽 */
export const MAX_SLOPE = 0.004;

function blur(src: Float32Array, radius: number): Float32Array {
  let a: Float32Array = src, b: Float32Array = new Float32Array(src.length);
  for (let pass = 0; pass < 6; pass++) { // 横竖各三次盒式模糊 ≈ 高斯
    const step = pass % 2 ? SIZE : 1, line = pass % 2 ? 1 : SIZE, at = (l: number, k: number) => a[l * line + Math.min(SIZE - 1, Math.max(0, k)) * step];
    for (let l = 0; l < SIZE; l++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += at(l, k);
      for (let k = 0; k < SIZE; k++) { b[l * line + k * step] = sum / (2 * radius + 1); sum += at(l, k + radius + 1) - at(l, k - radius); }
    }
    [a, b] = [b, a === src ? new Float32Array(src.length) : a];
  }
  return a;
}

/**
 * 手绘图常把几十度的变化挤在几个像素里：主光转过这段角度时，交界线停在原地并变成一条硬缝（最常见于脸中线）。
 * 只在过陡处换成模糊后的场，平缓处一个值都不改。
 */
export function limitSlope(f: Float32Array): Float32Array {
  const steep = new Float32Array(f.length);
  for (let j = 1; j < SIZE - 1; j++) for (let i = 1; i < SIZE - 1; i++) {
    const p = j * SIZE + i, g = Math.hypot(f[p + 1] - f[p - 1], f[p + SIZE] - f[p - SIZE]) / 2;
    steep[p] = Math.min(1, Math.max(0, g / MAX_SLOPE - 1));
  }
  const soft = blur(f, 10), w = blur(steep, 24); // 权重要盖住模糊的全部影响范围，否则接缝处又会变陡
  return f.map((v, p) => v + (soft[p] - v) * Math.min(1, w[p] * 60));
}

export interface FaceSdfImport {
  /** 白 = 早入影（部分工具的输出与本项目相反） */
  invert?: boolean;
  /** 光从图像右侧来时画的图，需要左右翻转 */
  mirror?: boolean;
  /** 灰度值 1 对应的主光偏角。常见的单通道 SDF 只画到 90°，此时背向半圈沿用程序化场 */
  range?: 90 | 180;
}

/**
 * 导入手绘的正投影 SDF（尺寸不限，坐标与导出的模板逐像素对应，上=头顶、左=光源侧）。
 * 灰度图：值 = 该点变暗时的 θ/range。彩色图：R=前向、G=背向，均按 180° 归一。
 * 像素不经颜色管理，原值即数据，所以源图必须无损（PNG / WebP lossless）。
 */
export function importFaceSdf(img: { width: number; height: number; data: Uint8ClampedArray | Uint8Array }, target: DataTexture, o: FaceSdfImport = {}): DataTexture {
  const { width: w, height: h, data: src } = img, out = target.image.data as unknown as Uint16Array;
  let gray = true;
  for (let i = 0; i < src.length && gray; i += 4) gray = Math.abs(src[i] - src[i + 1]) <= 2;
  const at = (x: number, y: number, c: number) => src[(Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4 + c] / 255;
  // 3×3 高斯 + 双线性：8 bit 量化每级 0.7°，不滤会在交界线上看到台阶
  const K = [0.25, 0.5, 0.25];
  const soft = (x: number, y: number, c: number) => { let s = 0; for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) s += K[i] * K[j] * at(x + i - 1, y + j - 1, c); return s; };
  const sample = (u: number, v: number, c: number) => {
    const x = u * w - 0.5, y = v * h - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    return (soft(x0, y0, c) * (1 - fx) + soft(x0 + 1, y0, c) * fx) * (1 - fy) + (soft(x0, y0 + 1, c) * (1 - fx) + soft(x0 + 1, y0 + 1, c) * fx) * fy;
  };
  const half = gray && o.range === 90;
  const read = (u: number, v: number, c: number) => {
    let t = sample(o.mirror ? 1 - u : u, v, c);
    if (o.invert) t = 1 - t;
    return Math.min(0.97, Math.max(0.03, half ? t * 0.5 : t)); // 0° 必须全亮、180° 必须全暗
  };
  const field = (c: number) => limitSlope(Float32Array.from({ length: SIZE * SIZE }, (_, p) => read((p % SIZE + 0.5) / SIZE, 1 - (Math.floor(p / SIZE) + 0.5) / SIZE, c))); // 第 0 行是 v=0（下巴）
  const front = field(0), rear = gray ? front : field(1);
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const u = (i + 0.5) / SIZE, v = 1 - (j + 0.5) / SIZE, q = j * SIZE + i, p = q * 4;
    const f = front[q];
    // 半程图里值为 1 的点到 90° 仍未入影，之后由程序化场接管
    out[p] = DataUtils.toHalfFloat(half && f > 0.485 ? Math.max(0.52, f) : f);
    out[p + 1] = DataUtils.toHalfFloat(half ? faceThreshold(-(u * 2 - 1), 1 - 2 * v, true) : rear[q]);
    out[p + 3] = DataUtils.toHalfFloat(1);
  }
  target.needsUpdate = true;
  return target;
}

/** 浏览器端解码为未经颜色管理、未预乘的原始像素 */
export async function decodeRaw(blob: Blob): Promise<ImageData> {
  const b = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(b, 0, 0);
  return g.getImageData(0, 0, b.width, b.height);
}
