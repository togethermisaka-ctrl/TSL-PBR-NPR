import { CompressedTexture, FloatType, HalfFloatType, Object3D, RedFormat, RGFormat, Texture, type Material, type Mesh } from 'three/webgpu';

/**
 * 贴图显存字节数。renderer.info 把压缩贴图一律记成 1 字节，不能用来比较 KTX2 的效果。
 * 按实际上传的格式算：压缩格式取各级 mip 的数据量，RGBA8 等按像素大小并计入完整 mip 链。
 */
export function textureBytes(t: Texture): number {
  const c = t as CompressedTexture;
  if (c.isCompressedTexture) return (c.mipmaps ?? []).reduce((s, m) => s + ((m as any).data?.byteLength ?? 0), 0);
  const { width = 0, height = 0 } = (t.image ?? {}) as { width?: number; height?: number };
  const ch = t.format === RedFormat ? 1 : t.format === RGFormat ? 2 : 4; // GPU 没有 RGB8，RGB 图也占 4 通道
  const bytes = width * height * ch * (t.type === HalfFloatType ? 2 : t.type === FloatType ? 4 : 1);
  return Math.round(t.generateMipmaps ? (bytes * 4) / 3 : bytes);
}

/** 对象树里材质实际用到的贴图（按 source 去重：同一张图多次引用只上传一次） */
export function sceneTextures(root: Object3D): Texture[] {
  const seen = new Map<unknown, Texture>();
  const add = (v: any) => { if (v?.isTexture && !v.isRenderTargetTexture) seen.set(v.source, v); };
  root.traverse((o) => {
    const m = (o as Mesh).material;
    for (const mat of (Array.isArray(m) ? m : m ? [m] : []) as Material[]) {
      for (const v of Object.values(mat)) add(v);
      add((mat as any).sourceMap); add((mat as any).sourceEmissiveMap);
    }
  });
  return [...seen.values()];
}
