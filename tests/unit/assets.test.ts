import { BoxGeometry, BufferAttribute, BufferGeometry, DataUtils, SphereGeometry, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { classify } from '../../src/assets/classifier';
import { normalizeEnvironment } from '../../src/assets/environment';
import { bakeFaceSdf, faceThreshold, importFaceSdf, MAX_SLOPE } from '../../src/assets/faceSdf';
import { solveHeadBasis } from '../../src/assets/headAxis';
import { computeSmoothNormals } from '../../src/assets/smoothNormal';
import { writeIrisAttribute } from '../../src/assets/CharacterLoader';

function check(geo: BufferGeometry) {
  const r = computeSmoothNormals(geo), nor = geo.getAttribute('normal'), pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const s = new Vector3().fromArray(r.object, i * 3), n = new Vector3().fromBufferAttribute(nor, i).normalize();
    expect(Math.abs(s.length() - 1)).toBeLessThan(1e-3);
    expect(s.dot(n)).toBeGreaterThan(-0.2);
    // 按 TSL 端同一公式解码
    const t = new Vector3().fromArray(r.tangent, i * 4), b = n.clone().cross(t).multiplyScalar(r.tangent[i * 4 + 3]);
    const [x, y, z] = r.tangentSpace.subarray(i * 4, i * 4 + 3);
    const d = t.multiplyScalar(x).addScaledVector(b, y).addScaledVector(n, z);
    expect(d.distanceTo(s)).toBeLessThan(1e-4);
  }
  return r;
}

describe('平滑法线', () => {
  it('立方体硬边：角点收敛到对角线', () => {
    const geo = new BoxGeometry(1, 1, 1), r = check(geo), pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const diag = new Vector3().fromBufferAttribute(pos, i).normalize();
      expect(new Vector3().fromArray(r.object, i * 3).distanceTo(diag)).toBeLessThan(1e-4);
    }
  });
  it('球体（含极点退化三角形）', () => { check(new SphereGeometry(1, 16, 12)); });
  it('双面薄片不归零', () => {
    const geo = new BufferGeometry();
    const q = [0, 0, 0, 1, 0, 0, 0, 1, 0];
    geo.setAttribute('position', new BufferAttribute(new Float32Array([...q, ...q]), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1]), 3));
    geo.setIndex([0, 1, 2, 3, 5, 4]);
    const r = check(geo);
    expect(r.object[2]).toBeCloseTo(1);
    expect(r.object[11]).toBeCloseTo(-1);
  });
});

describe('Face SDF 阈值场', () => {
  const lit = (theta: number, back: boolean) => {
    let n = 0;
    for (let y = -0.9; y <= 0.9; y += 0.1) for (let x = -0.9; x <= 0.9; x += 0.1) if (faceThreshold(x, y, back) > theta) n++;
    return n / 361;
  };
  it('正面全亮、背面全暗、受光面积随角度单调下降', () => {
    expect(lit(0, false)).toBe(1);
    expect(lit(1, true)).toBe(0);
    for (let t = 0; t < 1; t += 0.05) expect(lit(t + 0.05, t >= 0.5)).toBeLessThanOrEqual(lit(t, t >= 0.5));
  });
  it('90° 时近光侧亮、远光侧暗', () => {
    expect(faceThreshold(0.6, 0, false)).toBeGreaterThan(0.5);
    expect(faceThreshold(-0.7, 0.3, false)).toBeLessThan(0.5);
  });
});

describe('头部轴向', () => {
  it.each([[1, 1], [-1, 1], [1, -1], [-1, -1]])('侧轴符号 %i / 脸朝向 %i 都得到右手系且朝向脸', (s, f) => {
    const b = solveHeadBasis(new Vector3(s, 0.02, 0), new Vector3(0, 1, 0), new Vector3(0.1, 0, f));
    expect(b.forward.z * f).toBeGreaterThan(0.99);
    expect(b.right.clone().cross(b.up).dot(b.forward)).toBeCloseTo(1, 5);
  });
});

describe('分类器', () => {
  const base = { mesh: '', headWeight: 0, morphCount: 0, metalness: 0, transparent: false };
  it.each([
    ['N00_Face_00_SKIN', { headWeight: 1, morphCount: 57 }, 'face'], ['Body_00_SKIN', {}, 'skin'], ['EyeIris_00_EYE', {}, 'iris'],
    ['EyeHighlight_00_EYE', {}, 'eyeHighlight'], ['EyeWhite_00_EYE', {}, 'sclera'], ['x_eye_white', {}, 'sclera'], ['FaceEyeline_00_FACE', {}, 'brow'], ['HairBack_00_HAIR', {}, 'hair'],
    ['Tops_01_CLOTH', {}, 'cloth'], ['wear_metal', {}, 'metal'], ['arm_plastic', {}, 'patent'],
    ['body_bake', { headWeight: 0.95, morphCount: 43 }, 'face'], ['unknown', {}, 'cloth'],
  ] as const)('%s → %s', (material, o, kind) => expect(classify({ ...base, ...o, material })).toBe(kind));
});

it('环境归一：均匀环境的平均亮度落在目标值', () => {
  const src = new Float32Array(8 * 4 * 4).fill(3);
  const { average } = normalizeEnvironment(src, 8, 4);
  expect(average.r).toBeCloseTo(0.28, 5);
});

describe('手绘 Face SDF 导入', () => {
  const paint = (n: number, f: (u: number, v: number) => number[]) => {
    const data = new Uint8ClampedArray(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const [r, g = r] = f((x + 0.5) / n, (y + 0.5) / n); data.set([r * 255, g * 255, g * 255, 255], (y * n + x) * 4); }
    return { width: n, height: n, data };
  };
  const get = (t: ReturnType<typeof bakeFaceSdf>, u: number, v: number, c = 0) => {
    const { data, width } = t.image as any; return DataUtils.fromHalfFloat(data[(Math.floor(v * width) * width + Math.floor(u * width)) * 4 + c]);
  };
  it('灰度图：左侧=光源侧、图像上方=头顶(v=1)，前后两通道相同', () => {
    const t = importFaceSdf(paint(64, (u, y) => [0.2 + 0.6 * (1 - u) * (1 - y)]), bakeFaceSdf());
    expect(get(t, 0.1, 0.9)).toBeCloseTo(0.2 + 0.6 * 0.9 * 0.9, 1);
    expect(get(t, 0.9, 0.1)).toBeCloseTo(0.2, 1);
    expect(get(t, 0.3, 0.5, 1)).toBe(get(t, 0.3, 0.5, 0));
  });
  it('mirror / invert / RG 双通道', () => {
    const t = importFaceSdf(paint(64, (u) => [u]), bakeFaceSdf(), { mirror: true });
    expect(get(t, 0.25, 0.5)).toBeCloseTo(0.75, 1);
    importFaceSdf(paint(64, (u) => [u]), t, { invert: true });
    expect(get(t, 0.25, 0.5)).toBeCloseTo(0.75, 1);
    importFaceSdf(paint(64, () => [0.3, 0.7]), t);
    expect(get(t, 0.5, 0.5, 0)).toBeCloseTo(0.3, 2);
    expect(get(t, 0.5, 0.5, 1)).toBeCloseTo(0.7, 2);
  });
  it('过陡的手绘边界会放缓，离开边界的值不变', () => {
    const t = importFaceSdf(paint(512, (u) => [u < 0.5 ? 0.58 : 0.47]), bakeFaceSdf()), row = Array.from({ length: 510 }, (_, i) => get(t, (i + 1.5) / 512, 0.5));
    const slope = Math.max(...row.slice(1).map((v, i) => Math.abs(v - row[i])));
    expect(slope).toBeLessThan(MAX_SLOPE * 1.25);
    expect(get(t, 0.35, 0.5)).toBeCloseTo(0.58, 2);
    expect(get(t, 0.65, 0.5)).toBeCloseTo(0.47, 2);
  });
  it('90° 半程图：前向按 0..90° 解释，背向沿用程序化场；0° 恒全亮', () => {
    const t = importFaceSdf(paint(64, () => [0.8]), bakeFaceSdf(), { range: 90 });
    expect(get(t, 0.5, 0.5, 0)).toBeCloseTo(0.4, 2);
    expect(get(t, 0.25, 0.5, 1)).toBeCloseTo(faceThreshold(0.5, 0, true), 1);
    importFaceSdf(paint(64, () => [0]), t);
    expect(get(t, 0.5, 0.5)).toBeGreaterThan(0.02);
  });
});

describe('虹膜识别', () => {
  /** 圆片：中心 c、半径 rx/ry，UV 中心 u、半径 ur/vr */
  const disc = (c: [number, number], r: [number, number], u: [number, number], ur: [number, number], n = 24) => {
    const pos = [...c, 0], uv = [...u], idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
      pos.push(c[0] + x * r[0], c[1] + y * r[1], 0); uv.push(u[0] + x * ur[0], u[1] + y * ur[1]);
      idx.push(0, i + 1, ((i + 1) % n) + 1);
    }
    return { pos, uv, idx };
  };
  const join = (...d: ReturnType<typeof disc>[]) => {
    const g = new BufferGeometry(), pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const s of d) { const o = pos.length / 3; pos.push(...s.pos); uv.push(...s.uv); idx.push(...s.idx.map((i) => i + o)); }
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); g.setIndex(idx);
    return g;
  };
  const eye = (x: number, u: number) => disc([x, 0], [0.015, 0.02], [u, 0.5], [0.1, 0.25]); // UV 长宽比 2.5，三维里近似圆
  const lash = (x: number, u: number) => disc([x, 0.03], [0.03, 0.006], [u, 0.05], [0.1, 0.03]);
  const spark = (x: number, u: number) => disc([x, 0.01], [0.004, 0.004], [u, 0.95], [0.02, 0.02]);
  it('同一材质里的睫毛与高光不算，只认左右成对的最大圆片', () => {
    const g = join(eye(-0.04, 0.2), eye(0.04, 0.8), lash(-0.04, 0.2), lash(0.04, 0.8), spark(-0.04, 0.4), spark(0.04, 0.6));
    expect(writeIrisAttribute(g)).toBe(true);
    const a = g.getAttribute('aIris'), at = (i: number) => [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)];
    at(0).forEach((v, k) => expect(v).toBeCloseTo([0.2, 0.5, 0.1, 0.25][k], 5));
    for (const i of [50, 75, 100, 125]) expect(at(i)).toEqual([0, 0, 0, 0]);
  });
  it('只有一片、或完全不是圆的，不做视差', () => {
    expect(writeIrisAttribute(join(eye(0.04, 0.8)))).toBe(false);
    expect(writeIrisAttribute(join(lash(-0.04, 0.2), lash(0.04, 0.8)))).toBe(false);
  });
});
