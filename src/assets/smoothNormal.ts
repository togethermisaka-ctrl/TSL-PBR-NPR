import { SMOOTH_NORMAL } from '../tsl/semantics';
import { BufferAttribute, BufferGeometry } from 'three/webgpu';

const CLUSTER_COS = -0.17;

/** 由法线构造任意稳定的正交切线（Duff et al. 2017）。 */
export function tangentFromNormal(x: number, y: number, z: number): [number, number, number] {
  const s = z >= 0 ? 1 : -1;
  const a = -1 / (s + z);
  const b = x * y * a;
  return [1 + s * x * x * a, s * b, -s * x];
}

export interface SmoothNormalResult {
  /** 物体空间平滑法线，xyz */
  object: Float32Array;
  /** 切线空间平滑法线 xyz + 描边权重 w */
  tangentSpace: Float32Array;
  tangent: Float32Array;
}

/** 空间焊点 + 顶角加权 + 法线半球聚类。双面薄片等抵消归零的点回退到原法线并衰减描边。 */
export function computeSmoothNormals(geo: BufferGeometry, weldEps = 1e-5): SmoothNormalResult {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  if (!nor) throw new Error('computeSmoothNormals 需要 normal 属性');
  const index = geo.getIndex();
  const n = pos.count;
  const triN = (index ? index.count : n) / 3;

  const groupOf = new Int32Array(n);
  const keys = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) / weldEps)},${Math.round(pos.getY(i) / weldEps)},${Math.round(pos.getZ(i) / weldEps)}`;
    let g = keys.get(k);
    if (g === undefined) keys.set(k, (g = keys.size));
    groupOf[i] = g;
  }

  // 每个焊点收集 (面法线, 顶角)
  const corners: number[][] = Array.from({ length: keys.size }, () => []);
  const p = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];
  for (let t = 0; t < triN; t++) {
    const id = [0, 1, 2].map((k) => (index ? index.getX(t * 3 + k) : t * 3 + k));
    id.forEach((v, k) => { p[k][0] = pos.getX(v); p[k][1] = pos.getY(v); p[k][2] = pos.getZ(v); });
    const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-16) continue; // 退化三角形
    nx /= len; ny /= len; nz /= len;
    for (let k = 0; k < 3; k++) {
      const a = p[k], b = p[(k + 1) % 3], c = p[(k + 2) % 3];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const d = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
      corners[groupOf[id[k]]].push(nx, ny, nz, Math.acos(Math.min(1, Math.max(-1, d))));
    }
  }

  const srcTan = geo.getAttribute('tangent');
  const object = new Float32Array(n * 3), tangentSpace = new Float32Array(n * 4), tangent = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let ox = nor.getX(i), oy = nor.getY(i), oz = nor.getZ(i);
    const ol = Math.hypot(ox, oy, oz);
    if (ol > 1e-8) { ox /= ol; oy /= ol; oz /= ol; } else { ox = 0; oy = 0; oz = 1; }
    let sx = 0, sy = 0, sz = 0;
    const c = corners[groupOf[i]];
    for (let k = 0; k < c.length; k += 4) {
      if (c[k] * ox + c[k + 1] * oy + c[k + 2] * oz <= CLUSTER_COS) continue;
      sx += c[k] * c[k + 3]; sy += c[k + 1] * c[k + 3]; sz += c[k + 2] * c[k + 3];
    }
    const sl = Math.hypot(sx, sy, sz);
    let w = 1;
    if (sl < 1e-4) { sx = ox; sy = oy; sz = oz; w = 0.35; } else { sx /= sl; sy /= sl; sz /= sl; }
    // 聚类后仍可能与原法线近乎反向（极端尖角），同样回退
    if (sx * ox + sy * oy + sz * oz <= CLUSTER_COS) { sx = ox; sy = oy; sz = oz; w = 0.35; }

    let tx: number, ty: number, tz: number, tw = 1;
    if (srcTan) { tx = srcTan.getX(i); ty = srcTan.getY(i); tz = srcTan.getZ(i); tw = srcTan.getW(i) < 0 ? -1 : 1; }
    else [tx, ty, tz] = tangentFromNormal(ox, oy, oz);
    // 对 N 正交化，保证编码/解码用同一组正交基
    const nt = tx * ox + ty * oy + tz * oz;
    tx -= nt * ox; ty -= nt * oy; tz -= nt * oz;
    const tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-6) [tx, ty, tz] = tangentFromNormal(ox, oy, oz); else { tx /= tl; ty /= tl; tz /= tl; }
    const bx = (oy * tz - oz * ty) * tw, by = (oz * tx - ox * tz) * tw, bz = (ox * ty - oy * tx) * tw;

    object.set([sx, sy, sz], i * 3);
    tangent.set([tx, ty, tz, tw], i * 4);
    tangentSpace.set([sx * tx + sy * ty + sz * tz, sx * bx + sy * by + sz * bz, sx * ox + sy * oy + sz * oz, w], i * 4);
  }
  return { object, tangentSpace, tangent };
}

/** 描边专用几何：与原几何共享全部 buffer，只追加切线与平滑法线（不影响主材质）。 */
export function createOutlineGeometry(geo: BufferGeometry): BufferGeometry {
  const out = new BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) out.setAttribute(name, attr as BufferAttribute);
  out.setIndex(geo.getIndex());
  out.morphAttributes = geo.morphAttributes;
  out.morphTargetsRelative = geo.morphTargetsRelative;
  out.boundingBox = geo.boundingBox;
  out.boundingSphere = geo.boundingSphere;
  const r = computeSmoothNormals(geo);
  out.setAttribute('tangent', new BufferAttribute(r.tangent, 4));
  out.setAttribute(SMOOTH_NORMAL, new BufferAttribute(r.tangentSpace, 4));
  return out;
}
