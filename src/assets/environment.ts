import { Color, DataTexture, DataUtils, EquirectangularReflectionMapping, FloatType, HalfFloatType } from 'three/webgpu';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const TARGET_LUM = 0.28, SUN_CLAMP = 20;

/**
 * 载入 HDRI 并归一曝光：先钳掉太阳（主光由 DirectionalLight 负责，避免双太阳），
 * 再把球面平均亮度统一到同一水平，切换环境时才不需要逐张改参数。
 * average 是归一后的球面平均辐射度，供 GI 均一化使用。
 */
export async function loadEnvironment(url: string): Promise<{ texture: DataTexture; average: Color }> {
  const tex = (await new HDRLoader().setDataType(FloatType).loadAsync(url)) as DataTexture;
  const { width: w, height: h } = tex.image, src = tex.image.data as Float32Array;
  const { data, average } = normalizeEnvironment(src, w, h);
  tex.image.data = data as any;
  tex.type = HalfFloatType;
  tex.mapping = EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return { texture: tex, average };
}

/** 四面八方等亮的环境（白炉测试）：反照率 1 的材质应与背景等亮 */
export function uniformEnvironment(radiance: number): { texture: DataTexture; average: Color } {
  const h = DataUtils.toHalfFloat(radiance), one = DataUtils.toHalfFloat(1), w = 64;
  const data = new Uint16Array(w * (w / 2) * 4).map((_, i) => (i % 4 === 3 ? one : h));
  const texture = new DataTexture(data as any, w, w / 2, undefined, HalfFloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return { texture, average: new Color(radiance, radiance, radiance) };
}

export function normalizeEnvironment(src: Float32Array, w: number, h: number) {
  const sum = [0, 0, 0];
  let weight = 0;
  for (let y = 0; y < h; y++) {
    const s = Math.sin(((y + 0.5) / h) * Math.PI); // 立体角
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) sum[c] += Math.min(src[(y * w + x) * 4 + c], SUN_CLAMP) * s;
    weight += s * w;
  }
  const avg = sum.map((v) => v / weight);
  const k = TARGET_LUM / Math.max(1e-6, 0.2126 * avg[0] + 0.7152 * avg[1] + 0.0722 * avg[2]);
  const data = new Uint16Array(src.length);
  for (let i = 0; i < src.length; i++)
    data[i] = DataUtils.toHalfFloat(i % 4 === 3 ? 1 : Math.min(src[i], SUN_CLAMP) * k);
  return { data, average: new Color(avg[0] * k, avg[1] * k, avg[2] * k) };
}
