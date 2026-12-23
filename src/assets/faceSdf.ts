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

/** R=前向(0~90°) G=背向(90~180°)。贴图约定：存的是光从 u=0 一侧来的阈值，另一侧用 1-u 镜像。 */
export function bakeFaceSdf(size = 256): DataTexture {
  const data = new Uint16Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = ((i + 0.5) / size) * 2 - 1, y = ((j + 0.5) / size) * 2 - 1, o = (j * size + i) * 4;
    data[o] = DataUtils.toHalfFloat(faceThreshold(-x, y, false));
    data[o + 1] = DataUtils.toHalfFloat(faceThreshold(-x, y, true));
    data[o + 3] = DataUtils.toHalfFloat(1);
  }
  const t = new DataTexture(data, size, size, RGBAFormat, HalfFloatType);
  t.colorSpace = NoColorSpace;
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
