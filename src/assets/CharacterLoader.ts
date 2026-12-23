import {
  BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Object3D, Quaternion, SkinnedMesh, Vector3, type Material, type Texture,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MToonMaterialLoaderPlugin, VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { MToonNodeMaterial } from '@pixiv/three-vrm/nodes';
import { CharacterMaterial, type SharedTextures, type SourceMaps } from '../tsl/materials/characterMaterial';
import { OutlineMaterial, wantsOutline } from '../tsl/materials/outlineMaterial';
import { LAYER } from '../tsl/pipeline/AnimePipeline';
import { classify, type MatKind } from './classifier';
import { solveHeadBasis, type HeadFrame } from './headAxis';
import { createOutlineGeometry } from './smoothNormal';

/** 自动分类不可靠的模型在这里显式覆写：mesh 名/材质名 正则 → kind */
const MANIFEST: Record<string, [RegExp, MatKind][]> = {
  'Seed-san': [[/\/hair$/, 'hair'], [/head.*\/body_bake$/, 'face'], [/\/body_nm$/, 'skin'], [/\/arm_mat$/, 'metal']],
};

export interface CharacterPart { mesh: Mesh; outline?: Mesh; kind: MatKind }
export interface Character { vrm: VRM; root: Object3D; parts: CharacterPart[]; head: HeadFrame }

export async function loadCharacter(url: string, shared: SharedTextures): Promise<Character> {
  const loader = new GLTFLoader();
  loader.register((parser: any) => new VRMLoaderPlugin(parser, {
    mtoonMaterialPlugin: new MToonMaterialLoaderPlugin(parser, { materialType: MToonNodeMaterial as any }),
  }));
  const gltf = await loader.loadAsync(url);
  const vrm = gltf.userData.vrm as VRM;
  if (!vrm) throw new Error(`${url} 不是 VRM 模型`);
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.updateMatrixWorld(true);

  const headBone = vrm.humanoid.getRawBoneNode('head');
  if (!headBone) throw new Error('缺少 head 骨骼');
  const headBones = new Set<Object3D>();
  headBone.traverse((o) => { headBones.add(o); });

  const manifest = MANIFEST[(vrm.meta as any).name ?? (vrm.meta as any).title] ?? [];
  const meshes: Mesh[] = [];
  vrm.scene.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });

  const parts: CharacterPart[] = [];
  for (const mesh of meshes) {
    // MToon 自带描边会把材质变成数组；我们有自己的描边
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (Array.isArray(mesh.material)) mesh.geometry.clearGroups();
    const maps = extractMaps(src);
    const path = `${mesh.parent?.name}/${mesh.name}/${src.name.replace(/ \(Instance\)$/, '')}`;
    const kind = manifest.find(([re]) => re.test(path))?.[1] ?? classify({
      material: src.name, mesh: `${mesh.parent?.name} ${mesh.name}`,
      headWeight: headWeight(mesh, headBones), morphCount: mesh.geometry.morphAttributes.position?.length ?? 0,
      metalness: maps.metalness ?? 0, transparent: !!maps.transparent,
    });
    const hasIris = kind === 'iris' && writeIrisAttribute(mesh.geometry);
    mesh.material = new CharacterMaterial(kind, maps, shared, { hasIris });
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    const part: CharacterPart = { mesh, kind };

    if (maps.transparent) mesh.layers.set(LAYER.TRANSPARENT);
    else {
      if (kind === 'hair') mesh.layers.enable(LAYER.HAIR);
      if (['iris', 'eye', 'eyeHighlight', 'brow'].includes(kind)) mesh.layers.enable(LAYER.EYE);
      if (wantsOutline(kind)) part.outline = addOutline(mesh, new OutlineMaterial(kind, maps, shared));
    }
    parts.push(part);
  }
  return { vrm, root: vrm.scene, parts, head: calibrateHead(vrm, headBone, parts) };
}

/** 描边与主网格共享同一 skeleton 实例与 morph 权重数组，不会滞后一帧 */
function addOutline(mesh: Mesh, material: Material): Mesh {
  const geo = createOutlineGeometry(mesh.geometry);
  const skinned = mesh as SkinnedMesh;
  let out: Mesh;
  if (skinned.isSkinnedMesh) {
    const s = new SkinnedMesh(geo, material);
    s.bindMode = skinned.bindMode;
    s.bind(skinned.skeleton, skinned.bindMatrix);
    out = s;
  } else out = new Mesh(geo, material);
  out.morphTargetInfluences = mesh.morphTargetInfluences;
  out.morphTargetDictionary = mesh.morphTargetDictionary;
  out.name = `${mesh.name}:outline`;
  out.frustumCulled = false;
  mesh.add(out); // 单位变换挂在主网格下
  return out;
}

function extractMaps(m: any): SourceMaps {
  const e: Color | undefined = m.emissive?.clone().multiplyScalar(m.emissiveIntensity ?? 1);
  const pbr = m.isMeshStandardMaterial === true;
  const tex = (t: Texture | null | undefined) => t ?? null;
  return {
    name: m.name || 'unnamed', color: (m.color as Color)?.clone() ?? new Color(1, 1, 1),
    map: tex(m.map), normalMap: tex(m.normalMap), emissiveMap: tex(m.emissiveMap), emissive: e,
    roughnessMap: pbr ? tex(m.roughnessMap) : null, metalnessMap: pbr ? tex(m.metalnessMap) : null,
    roughness: pbr ? m.roughness : undefined, metalness: pbr ? m.metalness : undefined,
    alphaTest: m.alphaTest, transparent: m.transparent, opacity: m.opacity, side: m.side,
  };
}

function headWeight(mesh: Mesh, headBones: Set<Object3D>): number {
  const s = mesh as SkinnedMesh;
  if (!s.isSkinnedMesh) return 0;
  const { skinIndex, skinWeight } = s.geometry.attributes, idx = s.geometry.getIndex();
  const total = idx ? idx.count : skinIndex.count, stride = Math.max(1, Math.floor(total / 600));
  let sum = 0, n = 0;
  for (let i = 0; i < total; i += stride, n++) {
    const v = idx ? idx.getX(i) : i;
    for (let k = 0; k < 4; k++) if (headBones.has(s.skeleton.bones[skinIndex.getComponent(v, k)])) sum += skinWeight.getComponent(v, k);
  }
  return n ? sum / n : 0;
}

/** 按 UV+索引连通块求每只虹膜的 UV 中心与半径。形状不像圆盘的块标记为无效（不做视差）。 */
export function writeIrisAttribute(geo: BufferGeometry): boolean {
  const uv = geo.getAttribute('uv'), idx = geo.getIndex();
  if (!uv || !idx) return false;
  const parent = Int32Array.from({ length: uv.count }, (_, i) => i);
  const find = (a: number) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  const weld = new Map<string, number>();
  const pos = geo.getAttribute('position');
  for (let i = 0; i < idx.count; i++) {
    const v = idx.getX(i);
    const key = [pos.getX(v), pos.getY(v), pos.getZ(v), uv.getX(v), uv.getY(v)].map((x) => x.toFixed(5)).join();
    const o = weld.get(key);
    if (o === undefined) weld.set(key, v); else parent[find(v)] = find(o);
    if (i % 3) parent[find(v)] = find(idx.getX(i - (i % 3)));
  }
  const boxes = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < idx.count; i++) {
    const v = idx.getX(i), r = find(v), b = boxes.get(r) ?? [9, 9, -9, -9];
    b[0] = Math.min(b[0], uv.getX(v)); b[1] = Math.min(b[1], uv.getY(v));
    b[2] = Math.max(b[2], uv.getX(v)); b[3] = Math.max(b[3], uv.getY(v));
    boxes.set(r, b);
  }
  const out = new Float32Array(uv.count * 4);
  let any = false;
  for (let v = 0; v < uv.count; v++) {
    const b = boxes.get(find(v));
    if (!b) continue;
    const w = b[2] - b[0], h = b[3] - b[1], ok = w > 0.01 && h > 0.01 && Math.max(w, h) / Math.min(w, h) < 2;
    any ||= ok;
    out.set([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.max(w, h) / 2, ok ? 1 : 0], v * 4);
  }
  geo.setAttribute('aIris', new BufferAttribute(out, 4));
  return any;
}

/** rest pose 下执行一次：骨骼给出上/侧轴，脸部平均法线消除前后歧义，脸部顶点拟合椭球。 */
function calibrateHead(vrm: VRM, bone: Object3D, parts: CharacterPart[]): HeadFrame {
  const wp = (n: string) => vrm.humanoid.getRawBoneNode(n as any)?.getWorldPosition(new Vector3());
  const side = (wp('leftEye') && wp('rightEye') ? wp('leftEye')!.sub(wp('rightEye')!) : wp('leftUpperArm')!.sub(wp('rightUpperArm')!));
  const faces = parts.filter((p) => p.kind === 'face');
  const headPos = bone.getWorldPosition(new Vector3());

  const v = new Vector3(), n = new Vector3(), avgN = new Vector3();
  const each = (cb: (v: Vector3) => void, normals = false) => {
    for (const { mesh } of faces) {
      const s = mesh as SkinnedMesh, idx = s.geometry.getIndex()!, nor = s.geometry.getAttribute('normal');
      for (let i = 0; i < idx.count; i++) {
        const k = idx.getX(i);
        s.getVertexPosition(k, v).applyMatrix4(s.matrixWorld);
        if (v.y < headPos.y - 0.03) continue; // 排除脖子
        if (normals) avgN.add(n.fromBufferAttribute(nor, k).transformDirection(s.matrixWorld));
        cb(v);
      }
    }
  };
  each(() => {}, true);
  // rest pose 直立，用世界 y 作上轴；骨骼 neck→head 常带前倾
  const { right, up, forward } = solveHeadBasis(side, new Vector3(0, 1, 0), avgN);
  const basis = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, forward));
  const restBasis = bone.getWorldQuaternion(new Quaternion()).invert().multiply(basis);

  const lo = new Vector3(1e9, 1e9, 1e9), hi = lo.clone().negate(), inv = basis.clone().invert();
  each((p) => { const h = p.clone().sub(headPos).applyQuaternion(inv); lo.min(h); hi.max(h); });
  if (lo.x > hi.x) { lo.set(-0.08, -0.02, -0.08); hi.set(0.08, 0.2, 0.1); }
  const center = lo.clone().add(hi).multiplyScalar(0.5);
  center.x = 0;
  return { bone, restBasis, center, radii: hi.clone().sub(lo).multiplyScalar(0.5) };
}
