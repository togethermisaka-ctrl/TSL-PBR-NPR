import { BufferAttribute, BufferGeometry, Skeleton, SkinnedMesh, type Bone, type Material, type Matrix4 } from 'three/webgpu';

const PER_VERTEX = ['position', 'normal', 'uv', 'skinWeight'];

/** 能否合批：蒙皮、无 morph、无 UV2 之外的特殊需求。morph 网格保留单独绘制。 */
export const mergeable = (m: SkinnedMesh) =>
  m.isSkinnedMesh === true && !Object.keys(m.geometry.morphAttributes).length && !!m.geometry.getIndex()
  && PER_VERTEX.every((n) => m.geometry.getAttribute(n)) && !!m.geometry.getAttribute('skinIndex');

/** bindMatrix 不同的网格不能共用一个 SkinnedMesh */
export const bindKey = (m: SkinnedMesh) => m.bindMatrix.elements.map((x) => x.toFixed(6)).join();

/**
 * 把多个蒙皮网格合成一个 DrawCall。VRM 常按部件各带一份 skin，
 * 这里按（骨骼, 逆绑定矩阵）去重出并集骨架并改写 skinIndex，蒙皮结果与逐件绘制相同。
 * 只拷贝索引实际用到的顶点（多个 primitive 共用整块顶点缓冲时不会成倍放大）。
 */
export function mergeSkinned(sources: SkinnedMesh[], material: Material, extra: [string, number][] = []): SkinnedMesh {
  const bones: Bone[] = [], inverses: Matrix4[] = [], slot = new Map<string, number>();
  const boneOf = (s: Skeleton, i: number) => {
    const key = `${s.bones[i].uuid}|${s.boneInverses[i].elements.map((x) => x.toFixed(6)).join()}`;
    let k = slot.get(key);
    if (k === undefined) { slot.set(key, (k = bones.length)); bones.push(s.bones[i]); inverses.push(s.boneInverses[i].clone()); }
    return k;
  };
  const layout: [string, number][] = [['position', 3], ['normal', 3], ['uv', 2], ['skinWeight', 4], ...extra];
  const data = layout.map(() => [] as number[]), skin: number[] = [], index: number[] = [];
  let next = 0;
  for (const m of sources) {
    const g = m.geometry, idx = g.getIndex()!, remap = new Map<number, number>();
    for (let i = 0; i < idx.count; i++) {
      const v = idx.getX(i);
      let o = remap.get(v);
      if (o === undefined) {
        remap.set(v, (o = next++));
        layout.forEach(([name, size], a) => { const at = g.getAttribute(name); for (let c = 0; c < size; c++) data[a].push(at.getComponent(v, c)); });
        const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
        for (let c = 0; c < 4; c++) skin.push(sw.getComponent(v, c) > 0 ? boneOf(m.skeleton, si.getComponent(v, c)) : 0);
      }
      index.push(o);
    }
  }
  const geo = new BufferGeometry();
  layout.forEach(([name, size], a) => geo.setAttribute(name, new BufferAttribute(new Float32Array(data[a]), size)));
  geo.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(skin), 4));
  geo.setIndex(new BufferAttribute(next > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1));
  const out = new SkinnedMesh(geo, material);
  out.bindMode = sources[0].bindMode;
  out.bind(new Skeleton(bones, inverses), sources[0].bindMatrix);
  out.frustumCulled = false;
  return out;
}

export function groupBy<T>(items: T[], key: (t: T) => string): T[][] {
  const m = new Map<string, T[]>();
  for (const t of items) { const k = key(t); m.has(k) ? m.get(k)!.push(t) : m.set(k, [t]); }
  return [...m.values()];
}
