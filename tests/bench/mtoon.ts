// 下界参照：pixiv three-vrm 自带的 MToon（含描边），与我们同一模型、姿势、机位、灯光。
// matchShadows：接收投影的网格与我们一致（我们的脸走 SDF、头发自投影太碎，都不接收）；否则全部接收。
// 输出按 three-vrm 官方示例：不做色调映射，没有后处理。
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MToonMaterialLoaderPlugin, VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { MToonNodeMaterial } from '@pixiv/three-vrm/nodes';
import type { Engine } from '../../src/engine/Engine';

export async function mountMToon(engine: Engine, url: string, matchShadows = false) {
  const loader = new GLTFLoader();
  loader.register((p: any) => new VRMLoaderPlugin(p, { mtoonMaterialPlugin: new MToonMaterialLoaderPlugin(p, { materialType: MToonNodeMaterial as any }) }));
  const vrm = (await loader.loadAsync(url)).userData.vrm as VRM;
  VRMUtils.rotateVRM0(vrm);
  const scene = new THREE.Scene(), key = new THREE.DirectionalLight();
  scene.background = new THREE.Color('#8f93a6');
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 4;
  Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 12 });
  // MToon 不读 scene.environment：把 HDRI 的平均辐射度换成等效环境光，补光也一并给它，否则对照不公平
  const ambient = new THREE.AmbientLight(), fills = [new THREE.DirectionalLight(), new THREE.DirectionalLight()];
  scene.add(vrm.scene, key, key.target, ambient, ...fills);
  const types = new Set<string>();
  vrm.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = m.receiveShadow = true;
    if (matchShadows) {
      const part = engine.character!.parts.find((p) => p.mesh.name === m.name && p.mesh.parent?.name === m.parent?.name);
      if (!part) throw new Error(`找不到对应网格：${m.name}`);
      m.receiveShadow = part.mesh.receiveShadow;
    }
    m.frustumCulled = false;
    for (const x of [m.material].flat()) types.add(x.type + ((x as any).isMToonNodeMaterial ? ':MToon' : ''));
  });
  return {
    types: [...types],
    render() {
      vrm.humanoid.setNormalizedPose(engine.character!.vrm.humanoid.getNormalizedPose());
      vrm.update(0);
      const e = engine as any;
      key.position.copy(e.key.position); key.target.position.copy(e.key.target.position);
      key.color.copy(e.key.color); key.intensity = e.key.intensity;
      ambient.color.copy(e.envAverage); ambient.intensity = Math.PI * engine.scene.environmentIntensity;
      fills.forEach((f, i) => { f.position.copy(e.fills[i].position); f.color.copy(e.fills[i].color); f.intensity = e.fills[i].intensity; });
      const r = engine.renderer, tm = r.toneMapping;
      r.toneMapping = THREE.NoToneMapping;
      r.setRenderTarget(null);
      const mask = engine.camera.layers.mask;
      engine.camera.layers.set(0);
      r.render(scene, engine.camera);
      engine.camera.layers.mask = mask;
      r.toneMapping = tm;
    },
  };
}
