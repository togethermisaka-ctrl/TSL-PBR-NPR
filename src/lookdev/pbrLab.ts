// PBR 门禁用的合成测试件（tests/gpu/pbr.mjs 从开发服务器加载，不进产品包）
import {
  Color, DataTexture, LinearFilter, Mesh, MeshBasicNodeMaterial, PlaneGeometry, RepeatWrapping, SphereGeometry, SRGBColorSpace, Vector3,
} from 'three/webgpu';
import { setupPart } from '../assets/CharacterLoader';
import type { MatKind } from '../assets/classifier';
import type { Engine } from '../engine/Engine';
import type { SourceMaps } from '../tsl/materials/characterMaterial';
import { LAYER } from '../tsl/pipeline/AnimePipeline';
import { U } from '../tsl/uniforms';

export { DataUtils } from 'three/webgpu';

type Ball = Omit<Partial<SourceMaps>, 'color'> & { kind: MatKind; color: string; plane?: boolean; glass?: boolean; size?: number };
type Lab = { draw(debug?: number, alt?: number, look?: { x: number; y: number; fov: number }): Promise<void>; read(rt: string, i?: number): Promise<Float32Array>; set(b: Ball[]): Mesh[] };
const W = 768, H = 256;

export const color = (hex: string) => new Color(hex);
export const linear = (r: number, g: number, b: number) => new Color(r, g, b);

let current: Mesh[] = [];
/** 沿 x 等距摆一排半径 0.2 的球（或圆板），替换上一排 */
export function placeBalls(engine: Engine, balls: Ball[]): Mesh[] {
  for (const m of current) m.removeFromParent();
  current = balls.map(({ kind, color: hex, plane, glass, size = 0.4, ...src }, i) => {
    const geo = plane ? new PlaneGeometry(size, size) : new SphereGeometry(0.2, 96, 64);
    const m = new Mesh(geo, undefined);
    m.position.set((i - (balls.length - 1) / 2) * 0.62, 1, 0);
    setupPart(m, { name: `lab${i}`, color: new Color(hex), ...src }, kind, engine.shared);
    m.userData.radius = plane ? size / 2 : 0.2;
    engine.scene.add(m);
    return m;
  });
  engine.syncRefraction();
  return current;
}

const tex = (n: number, px: (x: number, y: number) => number[]) => {
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.set([...px(x, y).map((v) => Math.round(v * 255)), 255], (y * n + x) * 4);
  const t = new DataTexture(d, n, n);
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.needsUpdate = true;
  return t;
};
export const solidTexture = (v: number) => tex(4, () => [v, v, v]);
/** 粗糙皮革般的凹凸 */
export const bumpNormal = () => {
  const t = tex(64, (x, y) => {
    const a = Math.sin((x / 64) * Math.PI * 8) * 0.5, b = Math.sin((y / 64) * Math.PI * 8) * 0.5, l = Math.hypot(a, b, 1);
    return [a / l, b / l, 1 / l].map((v) => v * 0.5 + 0.5);
  });
  t.repeat.set(4, 2);
  return t;
};

/** 只进 ShadowMap、相机看不见的大挡板，完全挡住主光 */
export function occluder(engine: Engine): Mesh {
  const m = new Mesh(new PlaneGeometry(4, 4), new MeshBasicNodeMaterial({ side: 2 }));
  m.position.copy(U.keyDirWorld.value).multiplyScalar(1.2).add(new Vector3(0, 1, 0));
  m.lookAt(0, 1, 0);
  m.castShadow = true;
  m.layers.set(LAYER.SHADOW);
  engine.scene.add(m);
  return m;
}

/** 背景墙：纯色，或 x=0 处左黑右白的分界 */
export function backWall(engine: Engine, solid: boolean) {
  engine.scene.getObjectByName('lab-wall')?.removeFromParent();
  const t = tex(2, (x) => (solid || x ? [0.75, 0.75, 0.75] : [0.02, 0.02, 0.02]));
  t.minFilter = t.magFilter = 1003 as any; // Nearest：分界是硬边
  t.colorSpace = SRGBColorSpace;
  const m = new Mesh(new PlaneGeometry(6, 3), new MeshBasicNodeMaterial({ map: t }));
  m.position.set(0, 1, -0.5);
  m.name = 'lab-wall';
  engine.scene.add(m);
}

/** 中间一行的亮度，取分界线（50% 处）亚像素位置与 10%~90% 宽度 */
function edge(px: Float32Array) {
  const y = H / 2, v = (x: number) => px[(y * W + x) * 4], at = (t: number, a: number, b: number) => {
    for (let x = a; x < b; x++) if (v(x) < t && v(x + 1) >= t) return x + (t - v(x)) / (v(x + 1) - v(x)) + 0.5;
    return NaN;
  };
  return { v, at };
}

/** 45° 斜置平板（在自身法线方向厚 thickness）把分界线推移了多少像素；want 由 Snell 定律解析算出 */
export async function refractionShift(engine: Engine, L: Lab, ball: Ball) {
  const [m] = L.set([{ ...ball, size: 1.2 }]);
  m.rotation.y = Math.PI / 4;
  await L.draw();
  const { v, at } = edge(await L.read('transparent')), lo = v(W / 2 - 60), hi = v(W / 2 + 60);
  const got = at((lo + hi) / 2, W / 2 - 60, W / 2 + 60) - W / 2;
  const { ior = 1.5, thickness = 0 } = ball.physical as any;
  // 视线 v=(0,0,-1)，板法线 n=(s,0,s)：切向分量除以 ior，法向补足单位长
  const s = Math.SQRT1_2, rx = 0.5 / ior - s * Math.sqrt(1 - 0.5 / ior ** 2), rz = -0.5 / ior - s * Math.sqrt(1 - 0.5 / ior ** 2);
  // 像素 p 采样 p + 出射点位移，所以分界线出现在位移的反方向
  const focal = H / 2 / Math.tan((engine.camera.fov * Math.PI) / 360);
  return { ior, got, want: (-rx * thickness * focal) / (6 - rz * thickness) };
}

export async function edgeWidth(_e: Engine, L: Lab, ball: Ball): Promise<number> {
  L.set([{ ...ball, size: 1.2 }]);
  await L.draw();
  const { v, at } = edge(await L.read('transparent')), a = W / 2 - 95, b = W / 2 + 95, lo = v(a), hi = v(b);
  return at(lo + (hi - lo) * 0.9, a, b) - at(lo + (hi - lo) * 0.1, a, b);
}

/**
 * NormalTangentMirrorTest：每行第一格是真实半球几何，后面三格是贴了法线图的平面，UV 分别为正常 / V 镜像 / U 镜像。
 * 每格单独居中渲染（视角完全相同），法线缓冲逐像素与同行的几何格比较。格子由顶点连通块求出，不写死坐标。
 */
export async function mirrorTestError(L: Lab, mesh: Mesh) {
  const pos = mesh.geometry.getAttribute('position'), idx = mesh.geometry.getIndex()!;
  const parent = Int32Array.from({ length: pos.count }, (_, i) => i);
  const find = (a: number) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  const weld = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const k = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((x) => x.toFixed(3)).join();
    const o = weld.get(k);
    if (o === undefined) weld.set(k, i); else parent[find(i)] = find(o);
  }
  for (let i = 0; i < idx.count; i += 3) for (let k = 1; k < 3; k++) parent[find(idx.getX(i + k))] = find(idx.getX(i));
  const boxes = new Map<number, { lo: Vector3; hi: Vector3; n: number }>(), v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const r = find(i), b = boxes.get(r) ?? { lo: new Vector3(1e9, 1e9, 1e9), hi: new Vector3(-1e9, -1e9, -1e9), n: 0 };
    v.fromBufferAttribute(pos, i); b.lo.min(v); b.hi.max(v); b.n++;
    boxes.set(r, b);
  }
  const cells = [...boxes.values()].map((b) => ({ n: b.n, w: b.hi.x - b.lo.x, h: b.hi.y - b.lo.y, c: b.lo.clone().add(b.hi).multiplyScalar(0.5) }))
    .filter((b) => Math.abs(b.w - b.h) < 0.01 && b.w > 0.25);
  const normals = async (c: Vector3) => {
    const p = c.clone().applyMatrix4(mesh.matrixWorld);
    await L.draw(0, 0, { x: p.x, y: p.y, fov: 2 });
    return L.read('opaque', 1);
  };
  const out = ['法线图', 'V 镜像', 'U 镜像'].map((name) => ({ name, all: [] as number[] }));
  for (const g of cells.filter((c) => c.n > 100)) { // 几何格顶点多
    const row = cells.filter((c) => c.n < 100 && Math.abs(c.c.y - g.c.y) < 0.05 && c.c.x > g.c.x && c.c.x < g.c.x + 1.1).sort((a, b) => a.c.x - b.c.x);
    if (row.length !== 3) throw new Error(`格子识别失败：${row.length}`);
    const ref = await normals(g.c);
    for (const [k, cell] of row.entries()) {
      const px = await normals(cell.c);
      const R = H * 0.29; // 半球半径约占格子的 1/3，不取到相邻格
      for (let i = 0; i < px.length; i += 4) {
        if (Math.hypot(((i / 4) % W) - W / 2, Math.floor(i / 4 / W) - H / 2) > R) continue;
        const a = [0, 1, 2].map((c) => ref[i + c] * 2 - 1), b = [0, 1, 2].map((c) => px[i + c] * 2 - 1);
        const la = Math.hypot(...a), lb = Math.hypot(...b);
        if (la < 0.8 || lb < 0.8 || a[2] > 0.97 || a[2] < 0.35) continue; // 只看半球上明显倾斜的部分
        out[k].all.push((Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / la / lb)) * 180) / Math.PI);
      }
    }
  }
  return out.map(({ name, all }) => { all.sort((a, b) => a - b); return { name, n: all.length, median: all[all.length >> 1] ?? NaN, p95: all[Math.floor(all.length * 0.95)] ?? NaN }; });
}
