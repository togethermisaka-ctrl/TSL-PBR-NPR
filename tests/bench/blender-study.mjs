// Static, posed surface only. No VRM assumptions or fallback materials.
import { BufferAttribute, BufferGeometry, Matrix4, OrthographicCamera } from 'three/webgpu';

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
