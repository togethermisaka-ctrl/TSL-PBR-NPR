import { Color, Matrix4, Vector2, Vector3 } from 'three/webgpu';
import { uniform } from './compat';

/** 全角色共享、每帧由 Engine 写入的 uniform。 */
export const U = {
  // 主光与环境
  keyDirWorld: uniform(new Vector3(0, 0, 1)), // 指向光源
  keyDirView: uniform(new Vector3(0, 0, 1)),
  keyColor: uniform(new Color(1, 1, 1)), // 颜色 × 强度 / π
  envIrradiance: uniform(new Color(0.3, 0.3, 0.3)), // 环境球面平均辐照度 × 强度
  // 头部空间
  worldToHead: uniform(new Matrix4()),
  headForward: uniform(new Vector3(0, 0, 1)),
  headRight: uniform(new Vector3(1, 0, 0)),
  headUp: uniform(new Vector3(0, 1, 0)),
  headCenter: uniform(new Vector3()),
  headRadii: uniform(new Vector3(0.08, 0.1, 0.08)),
  viewHead: uniform(new Vector3(0, 0, 1)), // 头→相机方向，头部空间
  // 去透视
  anchorViewZ: uniform(2),
  perspRemoval: uniform(0.35),
  footY: uniform(new Vector2(0.05, 0.45)),
  // 屏幕。near/far 必须显式传：后处理里的 cameraNear 等节点指向全屏四边形的相机，不是场景相机
  near: uniform(0.1),
  far: uniform(60),
  pxScale: uniform(1), // 以 1080p 高为基准的像素缩放
  // 阴影 / 皮肤
  celMid: uniform(0.0),
  selfShadow: uniform(0.85),
  indirectMin: uniform(new Color(0.15, 0.15, 0.18)),
  sceneLight: uniform(1), // 0..1，场景里有没有光；黑场景里暗部补光必须归零
  giEqualization: uniform(0.9),
  faceContrast: uniform(1),
  faceClamp: uniform(0.9),
  bangsOffset: uniform(0.012),
  bangsStrength: uniform(1),
  seeThrough: uniform(0.6),
  // 头发
  ringLift: uniform(0.65),
  hairSpec: uniform(0.55),
  // 眼
  irisDepth: uniform(0.05),
  irisCaustic: uniform(0.6),
  // 描边 / 边缘光
  outlineLight: uniform(new Color(1, 1, 1)),
  outlinePx: uniform(1.6),
  outlineMin: uniform(2), // 没有多重采样时，窄于约 2 px 的斜线会断成虚线
  outlineZ: uniform(0.001),
  rimPx: uniform(2.2),
  rimStrength: uniform(0.55),
  // 诊断
  debugMode: uniform(0, 'int'),
  debugAlt: uniform(0, 'int'),
  splitX: uniform(1),
  gray: uniform(0),
};

export const DEBUG_VIEWS = [
  '00 Final', '01 Albedo', '02 View Normal', '03 Smooth Outline Normal', '04 ORM', '05 Face SDF',
  '06 Hair Depth', '07 Depth Rim Mask', '08 Emissive / Bloom Source', '09 Direct Diffuse | Specular(alt)',
  '10 Luminance Heatmap', '11 Material ID', '12 NaN / Inf',
] as const;
