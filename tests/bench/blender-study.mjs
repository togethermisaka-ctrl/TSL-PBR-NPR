// Static, posed surface only. No VRM assumptions or fallback materials.
import { BufferAttribute, BufferGeometry, Matrix4, OrthographicCamera, Vector3 } from 'three/webgpu';

export function cameraFor(view) {
  const half = view.scale / 2;
  const camera = new OrthographicCamera(-half, half, half, -half, 0.1, 100);
  // JSON stores Blender matrix_world as rows. Both cameras look along local -Z.
  const world = new Matrix4().makeRotationX(-Math.PI / 2)
    .multiply(new Matrix4().set(...view.camera.flat()));
  world.decompose(camera.position, camera.quaternion, camera.scale);
  camera.updateMatrixWorld(true);
  return camera;
}

export function surfaceGeometry(part, buffer) {
  const geometry = new BufferGeometry();
  let offset = 0;
  for (const [name, size] of part.attributes) {
    const data = new Float32Array(buffer, offset, size * part.count);
    geometry.setAttribute(name, new BufferAttribute(data, size));
    offset += data.byteLength;
  }
  if (offset !== buffer.byteLength || !geometry.getAttribute('uv') || part.count % 3) {
    throw new Error('Bad surface buffer ' + part.file);
  }
  return geometry;
}

export async function loadStudy(base) {
  async function get(file) {
    const response = await fetch(new URL(file, base));
    if (!response.ok) throw new Error('Study asset missing ' + file);
    return response;
  }
  const manifest = await (await get('manifest.json')).json();
  const parts = await Promise.all(manifest.parts.map(async part => ({
    ...part, geometry: surfaceGeometry(part, await (await get(part.file)).arrayBuffer()),
  })));
  return { manifest, parts };
}

/**
 * 描边外扩方向：同一网格内按位置焊接（0.01 mm），顶角加权平均面法线，w = 顶点色 A 的平均值。
 * 对应 Outlines 几何节点的 Merge by Distance + Normal × 顶点色 A。写入 vec4 属性 outlineDir。
 */
export function outlineDirections(parts) {
  for (const mesh of new Set(parts.map(p => p.mesh))) {
    const own = parts.filter(p => p.mesh === mesh), ids = new Map(), acc = [];
    const keys = own.map(({ geometry }) => {
      const p = geometry.getAttribute('position'), c = geometry.getAttribute('color');
      return Array.from({ length: p.count }, (_, i) => {
        const k = [p.getX(i), p.getY(i), p.getZ(i)].map(x => Math.round(x * 1e5)).join();
        if (!ids.has(k)) { ids.set(k, acc.length); acc.push([0, 0, 0, 0, 0]); }
        const a = acc[ids.get(k)];
        a[3] += c.getW(i); a[4]++;
        return ids.get(k);
      });
    });
    const v = [0, 1, 2].map(() => new Vector3()), e = new Vector3(), f = new Vector3(), n = new Vector3();
    own.forEach(({ geometry }, g) => {
      const p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i += 3) {
        v.forEach((x, k) => x.fromBufferAttribute(p, i + k));
        n.crossVectors(e.subVectors(v[1], v[0]), f.subVectors(v[2], v[0]));
        if (n.lengthSq() < 1e-24) continue;
        n.normalize();
        for (let k = 0; k < 3; k++) {
          const w = e.subVectors(v[(k + 1) % 3], v[k]).angleTo(f.subVectors(v[(k + 2) % 3], v[k]));
          const a = acc[keys[g][i + k]];
          a[0] += n.x * w; a[1] += n.y * w; a[2] += n.z * w;
        }
      }
    });
    own.forEach(({ geometry }, g) => {
      const out = new Float32Array(keys[g].length * 4);
      keys[g].forEach((id, i) => {
        const [x, y, z, w, c] = acc[id], l = Math.hypot(x, y, z) || 1;
        out.set([x / l, y / l, z / l, w / c], i * 4);
      });
      geometry.setAttribute('outlineDir', new BufferAttribute(out, 4));
    });
  }
}
