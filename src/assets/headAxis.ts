import { Matrix4, Object3D, Quaternion, Vector3 } from 'three/webgpu';

export interface HeadFrame {
  bone: Object3D;
  /** 骨骼局部 → 校准头部空间（x 角色右手侧的反方向=画面右, y 上, z 前）的固定旋转 */
  restBasis: Quaternion;
  /** 椭球心与半轴，头部空间，米 */
  center: Vector3;
  radii: Vector3;
}

/**
 * 正交化头部基。sideHint 只需大致沿左右轴，正负号无所谓：
 * 前向用脸部平均法线消歧，最后重建成右手系（x = up × forward）。
 */
export function solveHeadBasis(sideHint: Vector3, upHint: Vector3, faceNormal: Vector3) {
  const up = upHint.clone().normalize();
  const forward = new Vector3().crossVectors(sideHint, up).normalize();
  if (forward.dot(faceNormal) < 0) forward.negate();
  const right = new Vector3().crossVectors(up, forward).normalize();
  // 脖子前倾会让 neck→head 偏离真正的上方向，但 rest pose 下脸的前向应水平
  return { right, up: new Vector3().crossVectors(forward, right).normalize(), forward };
}

const _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(1, 1, 1);

/** 头部空间 → 世界。bone 的缩放被丢弃，保证单位仍是米。 */
export function headToWorld(f: HeadFrame, out: Matrix4): Matrix4 {
  f.bone.getWorldQuaternion(_q).multiply(f.restBasis);
  f.bone.getWorldPosition(_p);
  return out.compose(_p, _q, _s);
}
