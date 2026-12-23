import { Color, Group, Mesh, MeshBasicNodeMaterial, PlaneGeometry, SphereGeometry } from 'three/webgpu';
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
  return g;
}
