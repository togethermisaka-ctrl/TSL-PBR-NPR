import { Color, CylinderGeometry, DataTexture, DoubleSide, Group, LinearFilter, Mesh, MeshBasicNodeMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace } from 'three/webgpu';
import { setupPart } from '../assets/CharacterLoader';
import type { MatKind } from '../assets/classifier';
import { CharacterMaterial, type SharedTextures } from '../tsl/materials/characterMaterial';

/** X-Rite ColorChecker Classic，sRGB (D65) */
export const MACBETH = [
  '#735244', '#c29682', '#627a9d', '#576c43', '#8580b1', '#67bdaa', '#d67e2c', '#505ba6', '#c15a63', '#5e3c6c', '#9dbc40', '#e0a32e',
  '#383d96', '#469449', '#af363c', '#e7c71f', '#bb5695', '#0885a1', '#f3f3f2', '#c8c8c8', '#a0a0a0', '#7a7a79', '#555555', '#343434',
];

/** 标定架：左侧色卡 + 灰球 + 铬球，右侧五联材质球 */
export function createCalibrationRig(shared: SharedTextures): Group {
  const g = new Group();
  g.name = 'calibration';
  const chart = new Group();
  MACBETH.forEach((hex, i) => {
    const m = new Mesh(new PlaneGeometry(0.1, 0.1), new MeshBasicNodeMaterial({ color: new Color(hex) }));
    m.position.set((i % 6) * 0.11 - 0.275, 0.165 - Math.floor(i / 6) * 0.11, 0);
    m.name = `macbeth${i}`;
    chart.add(m);
  });
  chart.position.set(-1.15, 1.45, 0);
  g.add(chart);

  const ball = (x: number, y: number, r: number, kind: MatKind, color: string, over: { roughness?: number; metalness?: number } = {}) => {
    const m = new Mesh(new SphereGeometry(r, 48, 32), new CharacterMaterial(kind, { name: `ball-${kind}`, color: new Color(color), ...over }, shared));
    m.position.set(x, y, 0);
    m.castShadow = true;
    m.name = `ball-${kind}`;
    g.add(m);
  };
  ball(-1.35, 0.95, 0.16, 'cloth', '#767676', { roughness: 1 }); // 18% 灰
  ball(-0.95, 0.95, 0.16, 'metal', '#ffffff', { roughness: 0, metalness: 1 }); // 铬球
  ball(0.95, 1.5, 0.17, 'skin', '#f6d3c2');
  ball(1.35, 1.5, 0.17, 'metal', '#d8c08a', { roughness: 0.22 });
  ball(0.95, 1.08, 0.17, 'stocking', '#1c1a20');
  ball(1.35, 1.08, 0.17, 'patent', '#7a1f2c');
  ball(1.15, 0.66, 0.17, 'cloth', '#f0f0f0');

  // 半透明双 Pass 测试件：薄纱圆筒（前后壁必须都看得见）与渐隐发片
  const veil = new Mesh(new CylinderGeometry(0.16, 0.24, 0.5, 48, 8, true), undefined);
  veil.position.set(1.9, 1.1, 0);
  setupPart(veil, { name: 'veil', color: new Color('#e6ecff'), transparent: true, opacity: 0.35, side: DoubleSide }, 'veil', shared);
  g.add(veil);
  const strand = new Mesh(new PlaneGeometry(0.4, 0.5, 1, 1), undefined);
  strand.position.set(-1.9, 1.1, 0);
  setupPart(strand, { name: 'strand', color: new Color('#5a86c8'), map: strandTexture(), transparent: true, side: DoubleSide }, 'hair', shared);
  g.add(strand);
  return g;
}

/** 发片贴图：根部不透明、梢部按发束渐隐 */
function strandTexture(): DataTexture {
  const n = 128, d = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const v = j / (n - 1), lock = Math.abs(((i / n) * 6) % 1 - 0.5) * 2; // v=1 为根部
    const a = Math.min(1, Math.max(0, (v - 0.55 * lock) * 3));
    d.set([255, 255, 255, a * 255], (j * n + i) * 4);
  }
  const t = new DataTexture(d, n, n);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}
