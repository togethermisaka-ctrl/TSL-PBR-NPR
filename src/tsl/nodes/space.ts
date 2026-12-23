import {
  cameraProjectionMatrix, cameraViewMatrix, max, mix, modelViewMatrix, modelWorldMatrix, positionLocal,
  positionWorld, smoothstep, texture, vec4, perspectiveDepthToViewZ, type N,
} from '../compat';
import { U } from '../uniforms';

export const toView = (dirWorld: N): N => cameraViewMatrix.mul(vec4(dirWorld, 0)).xyz;

/** 片元在头部椭球归一化空间的位置：脸表面约为 |q|=1，+z 朝前。 */
export const headQ = (): N => U.worldToHead.mul(vec4(positionWorld, 1)).xyz.sub(U.headCenter).div(U.headRadii);

/** 深度贴图 → 正的线性视距（米）。唯一允许的深度还原路径。 */
export const linearDepth = (depthTex: any, uv: N): N =>
  perspectiveDepthToViewZ(texture(depthTex, uv).x, U.near, U.far).negate();

/**
 * 去透视裁剪坐标：只缩放 clip.xy，z/w 不动，所以深度测试与深度还原都不受影响。
 * 主材质、描边、Hair Depth、眼部叠加必须全部走这里，否则会错位。
 */
export function characterClipPos(): N {
  const clip = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal, 1))).toVar();
  const y = modelWorldMatrix.mul(vec4(positionLocal, 1)).y;
  const foot = smoothstep(U.footY.x, U.footY.y, y);
  const s = mix(1, clip.w.div(max(U.anchorViewZ, 0.1)), U.perspRemoval.mul(foot));
  return vec4(clip.xy.mul(s), clip.zw);
}
