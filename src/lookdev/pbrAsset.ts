import { Box3, Group, Mesh, Vector3, type BufferGeometry, type Material } from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { extractMaps, setupPart } from '../assets/CharacterLoader';
import type { MatKind } from '../assets/classifier';
import type { SharedTextures } from '../tsl/materials/characterMaterial';

/** 校准资产按声明的 PBR 参数归类，不看材质名 */
export function pbrKind(m: any): MatKind {
  if (m.transmission > 0 || m.transparent) return 'glass';
  if (m.sheen > 0) return 'cloth';
  return 'metal'; // 通用硬表面：高光与 IBL 不做风格化压制，金属度由贴图决定
}

/** 载入 Khronos 资产并换成我们的材质，缩放到约 1.6 m 居中，便于共用机位 */
export async function loadPbrAsset(url: string, shared: SharedTextures): Promise<Group> {
  const { scene } = await new GLTFLoader().loadAsync(url);
  const meshes: Mesh[] = [];
  scene.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
  for (const m of meshes) {
    const src = m.material as Material;
    setupPart(m as Mesh<BufferGeometry>, extractMaps(src), pbrKind(src), shared);
  }
  const box = new Box3().setFromObject(scene), size = box.getSize(new Vector3()), g = new Group();
  scene.position.sub(box.getCenter(new Vector3()));
  g.add(scene);
  g.scale.setScalar(1.6 / Math.max(size.x, size.y));
  g.position.y = 1;
  g.name = 'pbr-asset';
  return g;
}
