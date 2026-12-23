import {
  BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, MeshBasicNodeMaterial, Object3D, Quaternion, SkinnedMesh, Vector3, type Material, type Texture, type WebGPURenderer,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MToonMaterialLoaderPlugin, VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { MToonNodeMaterial } from '@pixiv/three-vrm/nodes';
import { CharacterMaterial, HairDepthMaterial, PHYSICAL_KEYS, type MaterialOptions, type SharedTextures, type SourceMaps } from '../tsl/materials/characterMaterial';
import { OutlineMaterial } from '../tsl/materials/outlineMaterial';
import { LAYER } from '../tsl/pipeline/AnimePipeline';
import { SMOOTH_NORMAL, SURFACES, type MatKind } from '../tsl/semantics';
import { classify } from './classifier';
import { solveHeadBasis, type HeadFrame } from './headAxis';
import { bindKey, groupBy, mergeable, mergeSkinned } from './mergeParts';
import { createOutlineGeometry } from './smoothNormal';
import { medianAlbedo } from './textureReader';

/**
 * 单个角色的装配数据，由应用层传入。只允许声明「这块网格是什么材质」和「脸部阴影图在哪」，
 * 不允许带着色参数：画面差异只能来自模型本身，不能来自给某个角色开的特例。
 */
export interface CharacterProfile {
  /** 命名不规范的模型：网格路径正则 → 材质语义 */
  kinds?: [RegExp, MatKind][];
  /** 手绘 Face SDF；缺省用程序化阈值场 */
  faceSdf?: string;
}
/** 键为 VRM meta 里的模型名 */
export type CharacterProfiles = Record<string, CharacterProfile>;

export interface CharacterPart { mesh: Mesh; outline?: Mesh; kind: MatKind }
export interface Character { vrm: VRM; root: Object3D; parts: CharacterPart[]; head: HeadFrame; profile: CharacterProfile }

let ktx2: KTX2Loader | undefined;

export async function loadCharacter(url: string, shared: SharedTextures, renderer: WebGPURenderer, profiles: CharacterProfiles = {}): Promise<Character> {
  // detectSupport 必须在 renderer.init() 之后
  ktx2 ??= new KTX2Loader().setTranscoderPath('/libs/basis/').detectSupport(renderer as any);
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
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

  const profile = profiles[(vrm.meta as any).name ?? (vrm.meta as any).title] ?? {};
  const meshes: Mesh[] = [];
  vrm.scene.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });

  const found = meshes.map((mesh) => {
    // MToon 自带描边会把材质变成数组；我们有自己的描边
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (Array.isArray(mesh.material)) mesh.geometry.clearGroups();
    const maps = extractMaps(src);
    const path = `${mesh.parent?.name}/${mesh.name}/${src.name.replace(/ \(Instance\)$/, '')}`;
    const kind = profile.kinds?.find(([re]) => re.test(path))?.[1] ?? classify({
      material: src.name, mesh: `${mesh.parent?.name} ${mesh.name}`,
      headWeight: headWeight(mesh, headBones), morphCount: mesh.geometry.morphAttributes.position?.length ?? 0,
      metalness: maps.metalness ?? 0, transparent: !!maps.transparent,
    });
    return { mesh, maps, kind };
  });

  // 图集材质（脖子、手和衣服画在同一张贴图上）：以脸的实际肤色为参考做逐像素判定
  const face = found.filter((f) => SURFACES[f.kind].shade === 'faceSdf' && f.maps.map && f.mesh.geometry.getAttribute('uv'))
    .sort((a, b) => b.mesh.geometry.getAttribute('position').count - a.mesh.geometry.getAttribute('position').count)[0];
  const atlasUsers = found.filter((f) => SURFACES[f.kind].mayContainSkin && face && f.maps.map?.source === face.maps.map!.source);
  const skinReference = atlasUsers.length ? await medianAlbedo(renderer, face.maps.map!, face.mesh.geometry) : undefined;

  const parts = found.map(({ mesh, maps, kind }) =>
    setupPart(mesh, maps, kind, shared, atlasUsers.some((a) => a.mesh === mesh) ? skinReference : undefined));
  mergeDraws(parts, found.map((f) => f.maps));
  return { vrm, root: vrm.scene, parts, head: calibrateHead(vrm, headBone, parts), profile };
}

/**
 * 降低 DrawCall：阴影只需要几何，不透明部件合成一个投影体；描边按“同贴图同参数”合批。
 * 主材质不合并（每件的贴图与 PBR 参数不同）。
 */
function mergeDraws(parts: CharacterPart[], maps: SourceMaps[]) {
  const skinned = (p: CharacterPart) => p.mesh as SkinnedMesh, mat = (p: CharacterPart) => p.mesh.material as Material;

  const casters = parts.filter((p) => p.mesh.castShadow && mergeable(skinned(p)) && !mat(p).alphaTest);
  for (const g of groupBy(casters, (p) => `${bindKey(skinned(p))}|${mat(p).side}`)) {
    if (g.length < 2) continue;
    const m = new MeshBasicNodeMaterial();
    m.side = mat(g[0]).side;
    const proxy = mergeSkinned(g.map(skinned), m);
    proxy.name = 'shadow-proxy';
    proxy.castShadow = true;
    proxy.layers.set(LAYER.SHADOW);
    for (const p of g) p.mesh.castShadow = false;
    g[0].mesh.add(proxy);
  }

  const ids = new Map<unknown, number>();
  const id = (o: unknown) => { if (!ids.has(o)) ids.set(o, ids.size); return ids.get(o); };
  const lined = parts.map((p, i) => ({ p, m: maps[i] })).filter(({ p }) => p.outline && mergeable(p.outline as SkinnedMesh));
  const key = ({ p, m }: (typeof lined)[number]) => {
    const t = m.map, o = p.outline!.material as OutlineMaterial;
    return [bindKey(p.outline as SkinnedMesh), o.batchKey, id(t?.source), t?.colorSpace, t?.channel, t?.wrapS, t?.wrapT, t?.flipY,
      t?.matrixAutoUpdate && [...t.offset, ...t.repeat, t.rotation], m.color.toArray(), m.alphaTest ?? 0].join('|');
  };
  for (const g of groupBy(lined, key)) {
    if (g.length < 2) continue;
    const first = g[0].p.outline!;
    const merged = mergeSkinned(g.map(({ p }) => p.outline as SkinnedMesh), first.material as Material, [['tangent', 4], [SMOOTH_NORMAL, 4]]);
    merged.name = first.name;
    merged.layers.mask = first.layers.mask;
    g[0].p.mesh.add(merged);
    for (const { p } of g) {
      p.outline!.removeFromParent();
      p.outline!.geometry.dispose();
      if (p.outline !== first) (p.outline!.material as Material).dispose();
      p.outline = merged;
    }
  }
}

/** 给一个网格装配材质、描边、Hair Depth 与半透明双 Pass。标定场的测试件也走这里。 */
export function setupPart(mesh: Mesh, maps: SourceMaps, kind: MatKind, shared: SharedTextures, skinReference?: Color): CharacterPart {
  const part: CharacterPart = { mesh, kind }, k = SURFACES[kind];
  if ((maps.physical?.anisotropy ?? 0) > 0) ensureTangents(mesh);
  const make = (o: MaterialOptions = {}) => new CharacterMaterial(kind, maps, shared, { skinReference, ...o });
  const glass = (maps.physical?.transmission ?? 0) > 0; // 透射：颜色里已含背景，走半透明 Pass 但照常写深度
  mesh.castShadow = !glass && (!maps.transparent || k.blend === 'tips');
  mesh.receiveShadow = !!k.shadowMap;
  mesh.frustumCulled = false;

  if (k.blend === 'tips' && maps.transparent) {
    // 发梢：实心部分写深度进 Opaque，柔边在 Transparent 里混合
    mesh.material = make({ pass: 'prepass' });
    sibling(mesh, mesh.geometry, make({ pass: 'blend' }), 'blend', LAYER.TRANSPARENT);
  } else if (k.blend === 'sheet' && maps.transparent) {
    // 薄纱：背面先、正面后；单 Pass DoubleSide 的混合顺序取决于三角形顺序
    mesh.material = make({ pass: 'back' });
    mesh.layers.set(LAYER.TRANSPARENT);
    mesh.renderOrder = 100;
    sibling(mesh, mesh.geometry, make({ pass: 'front' }), 'front', LAYER.TRANSPARENT).renderOrder = 101;
  } else {
    mesh.material = make({ hasIris: !!k.parallax && writeIrisAttribute(mesh.geometry) });
    if (maps.transparent || glass) mesh.layers.set(LAYER.TRANSPARENT);
  }

  if (k.veilsFace) sibling(mesh, mesh.geometry, new HairDepthMaterial(maps), 'depth', LAYER.HAIR);
  if (!maps.transparent && !glass) {
    if (k.overlay) mesh.layers.enable(LAYER.EYE);
    if (k.outline)
      part.outline = sibling(mesh, createOutlineGeometry(mesh.geometry), new OutlineMaterial(kind, maps, shared, skinReference), 'outline', LAYER.OPAQUE);
  }
  // 半透明的眉睫不写深度，进不了眼部缓冲；补一份镂空的，否则换个角色就透不出刘海
  if (maps.transparent && k.overlay && !glass) sibling(mesh, mesh.geometry, make({ pass: 'overlay' }), 'overlay', LAYER.EYE);
  return part;
}

/**
 * 各向异性需要正交归一的切线。屏幕导数推出的 T/B 长度随 UV 拉伸变化，旋转后长轴角度会偏。
 * B 的方向与屏幕导数一致（沿 +v），所以 GLTFLoader 已翻转的 normalScale.y 不用改。
 */
function ensureTangents(mesh: Mesh) {
  const g = mesh.geometry;
  if (g.getAttribute('tangent') || !g.getAttribute('uv') || !g.getAttribute('normal') || !g.getIndex()) return;
  const out = new BufferGeometry(); // 其他材质可能共用原几何，不就地修改
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a as BufferAttribute);
  out.setIndex(g.getIndex());
  Object.assign(out, { morphAttributes: g.morphAttributes, morphTargetsRelative: g.morphTargetsRelative, boundingBox: g.boundingBox, boundingSphere: g.boundingSphere });
  out.computeTangents();
  mesh.geometry = out;
}

/** 同位网格：共享同一 skeleton 实例与 morph 权重数组，所有 Pass 不会互相滞后一帧 */
function sibling(mesh: Mesh, geo: BufferGeometry, material: Material, tag: string, layer: number): Mesh {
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
  out.name = `${mesh.name}:${tag}`;
  out.frustumCulled = false;
  out.layers.set(layer);
  mesh.add(out); // 单位变换挂在主网格下
  return out;
}

export function extractMaps(m: any): SourceMaps {
  const e: Color | undefined = m.emissive?.clone().multiplyScalar(m.emissiveIntensity ?? 1);
  const pbr = m.isMeshStandardMaterial === true;
  const tex = (t: Texture | null | undefined) => t ?? null;
  return {
    name: m.name || 'unnamed', color: (m.color as Color)?.clone() ?? new Color(1, 1, 1),
    map: tex(m.map), normalMap: tex(m.normalMap), normalScale: m.normalScale?.clone(),
    aoMap: tex(m.aoMap), aoMapIntensity: m.aoMapIntensity, emissiveMap: tex(m.emissiveMap), emissive: e,
    roughnessMap: pbr ? tex(m.roughnessMap) : null, metalnessMap: pbr ? tex(m.metalnessMap) : null,
    roughness: pbr ? m.roughness : undefined, metalness: pbr ? m.metalness : undefined,
    alphaTest: m.alphaTest, transparent: m.transparent, opacity: m.opacity, side: m.side,
    physical: m.isMeshPhysicalMaterial === true
      ? Object.fromEntries(PHYSICAL_KEYS.map((k) => [k, m[k]?.isTexture ? m[k] : m[k]?.clone?.() ?? m[k]])) : undefined,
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

/**
 * 找出虹膜并写入 aIris（见 eyeParallax）。不靠材质名：眼部贴图常把虹膜、睫毛、高光画在一起。
 * 判据：一左一右两个大小相同、彼此分开、近似圆形的薄片；有多对时取最大的一对（小的是高光点）。
 * 圆不圆在三维空间里看——UV 里的长宽比会被非正方形贴图拉变形。
 */
export function writeIrisAttribute(geo: BufferGeometry): boolean {
  const uv = geo.getAttribute('uv'), pos = geo.getAttribute('position'), idx = geo.getIndex();
  if (!uv || !idx) return false;
  const parent = Int32Array.from({ length: uv.count }, (_, i) => i);
  const find = (a: number) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  const weld = new Map<string, number>(), read = (v: number) => [uv.getX(v), uv.getY(v), pos.getX(v), pos.getY(v), pos.getZ(v)];
  for (let i = 0; i < idx.count; i++) {
    const v = idx.getX(i), key = read(v).map((x) => x.toFixed(5)).join();
    const o = weld.get(key);
    if (o === undefined) weld.set(key, v); else parent[find(v)] = find(o);
    if (i % 3) parent[find(v)] = find(idx.getX(i - (i % 3)));
  }
  const boxes = new Map<number, { n: number; lo: number[]; hi: number[] }>();
  for (let i = 0; i < idx.count; i++) {
    const v = idx.getX(i), r = find(v), b = boxes.get(r) ?? { n: 0, lo: Array(5).fill(Infinity), hi: Array(5).fill(-Infinity) };
    b.n++;
    read(v).forEach((x, k) => { b.lo[k] = Math.min(b.lo[k], x); b.hi[k] = Math.max(b.hi[k], x); });
    boxes.set(r, b);
  }
  const discs = [...boxes].map(([root, { n, lo, hi }]) => {
    const size = hi.map((h, k) => h - lo[k]), mid = hi.map((h, k) => (h + lo[k]) / 2);
    const [thin, short, long] = size.slice(2).sort((a, b) => a - b);
    return { root, n, size, mid, long, ok: size[0] > 0.01 && size[1] > 0.01 && short > 0.6 * long && thin < 0.5 * long };
  }).filter((d) => d.ok).sort((a, b) => b.long - a.long);
  const twin = (a: (typeof discs)[number]) => discs.find((b) => b !== a && b.n === a.n && Math.abs(a.long - b.long) < 0.05 * a.long
    && Math.hypot(...[2, 3, 4].map((k) => a.mid[k] - b.mid[k])) > a.long);
  const left = discs.find(twin);
  if (!left) return false;
  const eyes = new Map([left, twin(left)!].map((d) => [d.root, [d.mid[0], d.mid[1], d.size[0] / 2, d.size[1] / 2]]));
  const out = new Float32Array(uv.count * 4);
  for (let v = 0; v < uv.count; v++) out.set(eyes.get(find(v)) ?? [0, 0, 0, 0], v * 4);
  geo.setAttribute('aIris', new BufferAttribute(out, 4));
  return true;
}

/** rest pose 下执行一次：骨骼给出上/侧轴，脸部平均法线消除前后歧义，脸部顶点拟合椭球。 */
function calibrateHead(vrm: VRM, bone: Object3D, parts: CharacterPart[]): HeadFrame {
  const wp = (n: string) => vrm.humanoid.getRawBoneNode(n as any)?.getWorldPosition(new Vector3());
  const side = (wp('leftEye') && wp('rightEye') ? wp('leftEye')!.sub(wp('rightEye')!) : wp('leftUpperArm')!.sub(wp('rightUpperArm')!));
  const faces = parts.filter((p) => SURFACES[p.kind].shade === 'faceSdf');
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
  return { bone, restBasis, center, radii: hi.clone().sub(lo).multiplyScalar(0.5).clampScalar(1e-3, 1) };
}
