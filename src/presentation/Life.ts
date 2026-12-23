import { Object3D, Vector3 } from 'three/webgpu';
import type { VRM } from '@pixiv/three-vrm';

const deg = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 站姿、呼吸、眨眼、视线。只写 normalized 骨骼，由 vrm.update 统一传播。 */
export class Life {
  private t = 0;
  private nextBlink = 2.4;
  private blinkT = -1;
  private sign = 1;
  private yaw = 0;
  private pitch = 0;
  private target = new Object3D();
  enabled = true;

  constructor(private vrm: VRM, private headForward: () => Vector3) {
    const b = (n: string) => vrm.humanoid.getNormalizedBoneNode(n as any);
    // T-pose → 自然下垂。VRM0 的 normalized 骨骼面朝 -Z，x/z 轴旋转方向相反
    const s = (this.sign = (vrm.meta as any).metaVersion === '0' ? -1 : 1);
    b('leftUpperArm')?.rotation.set(0, 0, -1.22 * s); b('rightUpperArm')?.rotation.set(0, 0, 1.22 * s);
    b('leftLowerArm')?.rotation.set(0, -0.18, 0); b('rightLowerArm')?.rotation.set(0, 0.18, 0);
    if (vrm.lookAt) vrm.lookAt.target = this.target;
  }

  update(dt: number, camera: Object3D, headPos: Vector3) {
    if (!this.enabled) dt = 0;
    this.t += dt;
    const b = (n: string) => this.vrm.humanoid.getNormalizedBoneNode(n as any);
    const breath = Math.sin(this.t * 1.7);
    b('chest')?.rotation.set(breath * 0.012 * this.sign, 0, 0);

    // 快闭 0.06s，慢睁 0.14s；笑眼时屏蔽，防睫毛穿模
    const em = this.vrm.expressionManager;
    if (this.enabled && this.blinkT < 0 && this.t > this.nextBlink) this.blinkT = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const w = this.blinkT < 0.06 ? this.blinkT / 0.06 : 1 - (this.blinkT - 0.06) / 0.14;
      em?.setValue('blink', (em.getValue('happy') ?? 0) > 0.3 ? 0 : clamp(w, 0, 1));
      if (w <= 0) { this.blinkT = -1; this.nextBlink = this.t + 2 + ((this.t * 7.13) % 1) * 3; }
    }

    // 头承接约 25%，眼睛承接剩余并限幅；相机到侧后方时平滑回正
    const to = camera.position.clone().sub(headPos).normalize();
    const facing = to.dot(this.headForward());
    const on = this.enabled && facing > 0.25 ? 1 : 0;
    const wantYaw = Math.atan2(to.x, to.z) * on, wantPitch = Math.asin(clamp(to.y, -1, 1)) * on;
    const k = 1 - Math.exp(-dt * 6);
    this.yaw += (wantYaw - this.yaw) * k;
    this.pitch += (wantPitch - this.pitch) * k;
    const hy = clamp(this.yaw * 0.25, -25 * deg, 25 * deg), hp = clamp(this.pitch * 0.25, -12 * deg, 15 * deg);
    const head = b('head');
    head?.rotation.set(-hp * this.sign, hy, 0);
    const ey = hy + clamp(this.yaw - hy, -18 * deg, 18 * deg), ep = hp + clamp(this.pitch - hp, -12 * deg, 9 * deg);
    this.target.position.set(Math.sin(ey) * Math.cos(ep), Math.sin(ep), Math.cos(ey) * Math.cos(ep)).multiplyScalar(5).add(headPos);
    this.target.updateMatrixWorld();
  }
}
