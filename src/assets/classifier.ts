export type MatKind =
  | 'face' | 'skin' | 'hair' | 'iris' | 'eye' | 'eyeHighlight' | 'brow'
  | 'cloth' | 'metal' | 'patent' | 'stocking' | 'glass' | 'veil';

export interface ClassifyInput {
  material: string;
  mesh: string;
  /** 顶点在头部骨骼子树上的平均权重 0..1 */
  headWeight: number;
  morphCount: number;
  metalness: number;
  transparent: boolean;
}

const RULES: [RegExp, MatKind][] = [
  [/high ?light|ハイライト|高光/i, 'eyeHighlight'],
  [/iris|pupil|瞳|虹膜/i, 'iris'],
  [/hair_wear/i, 'cloth'],
  [/veil|tulle|sheer|chiffon|薄纱|头纱/i, 'veil'],
  [/brow|lash|mastuge|matuge|eye_?line|まゆ|眉|睫/i, 'brow'],
  [/eye(?!wear)|目|眼/i, 'eye'],
  [/stocking|tights|丝袜|タイツ/i, 'stocking'],
  [/glass|lens/i, 'glass'],
  [/metal|steel|chrome|金属/i, 'metal'],
  [/plastic|patent|leather|enamel|漆皮|皮革/i, 'patent'],
  [/hair|髪|头发|bangs/i, 'hair'],
  [/mouth|teeth|tongue|口/i, 'face'],
  [/face|顔|脸/i, 'face'],
  [/skin|肌|皮肤/i, 'skin'],
  [/(^|_)body$/i, 'skin'],
  [/cloth|wear|tops|bottoms|shoes|dress|服|布/i, 'cloth'],
];

export function classify(i: ClassifyInput): MatKind {
  // 材质名里的 _SKIN/_CLOTH 等后缀最可靠；头部皮肤归 face 才能用 SDF
  for (const [re, kind] of RULES) {
    if (!re.test(i.material)) continue;
    return kind === 'skin' && i.headWeight > 0.6 ? 'face' : kind;
  }
  // 通用命名（body_bake 之类）：靠骨骼权重 + 表情变形判断
  if (i.headWeight > 0.6 && i.morphCount >= 8) return i.transparent ? 'eye' : 'face';
  for (const [re, kind] of RULES) if (re.test(i.mesh)) return kind;
  if (i.metalness > 0.6) return 'metal';
  return i.transparent ? 'veil' : 'cloth';
}
