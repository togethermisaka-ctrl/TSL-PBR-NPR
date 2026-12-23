// 最高纲领的静态门禁：能靠读源码判定的部分在这里，需要渲染的部分在 tests/gpu/cross.mjs。
import { describe, expect, it } from 'vitest';
import { OUTLINE_ID, SURFACES } from '../../src/tsl/semantics';
import { RAMP_ROWS } from '../../src/tsl/style';
import { rampColor } from '../../src/tsl/nodes/toonRamp';

const TEXT = import.meta.glob(['/src/**/*.ts', '/docs/CORE_ADMISSION.md', '/tests/gpu/cross.mjs'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const read = (dirs: string[]) => Object.entries(TEXT).filter(([f]) => dirs.some((d) => f.startsWith(`/${d}/`)));
/** 逐行找出违反规则的位置，报错时直接看到文件与行号 */
const hits = (src: (readonly [string, string])[], re: RegExp) =>
  src.flatMap(([f, s]) => s.split('\n').flatMap((l, i) => (re.test(l) ? [`${f}:${i + 1} ${l.trim()}`] : [])));

const CORE = read(['src/tsl']);
const LIB = read(['src/tsl', 'src/assets', 'src/engine', 'src/lookdev', 'src/presentation', 'src/ui']);

describe('独立性', () => {
  it('src 不引用测试与研究代码', () => expect(hits(read(['src']), /from '[^']*(tests|bench|study|hsr)/)).toEqual([]));
  it('src/tsl 只依赖 three 与自身', () => {
    const out = CORE.flatMap(([f, s]) => [...s.matchAll(/(?:from|import\()\s*'([^']+)'/g)]
      .filter(([, m]) => !/^three($|\/)/.test(m) && !(m.startsWith('.') && new URL(m, `http://x${f}`).pathname.startsWith('/src/tsl/'))).map(([, m]) => `${f} → ${m}`));
    expect(out).toEqual([]);
  });
});

describe('跨角色', () => {
  it('库代码不出现角色名或游戏名（角色数据只在 src/characters.ts）', () => {
    const names = /alicia|seed-?san|pixiv-sample|Constraint_Twist|firefly|流萤|genshin|原神|starrail|hsr|铁道|崩铁|鸣潮|wuwa|绝区零|zzz|终末地|endfield/i;
    expect(hits(LIB, names)).toEqual([]);
  });
});

describe('统一材质语义', () => {
  it('着色器不判断材质名，只读语义表字段', () => {
    const kinds = Object.keys(SURFACES).join('|');
    const src = [...CORE.filter(([f]) => !f.endsWith('semantics.ts')), ...LIB.filter(([f]) => f.endsWith('CharacterLoader.ts'))];
    expect(hits(src, new RegExp(`(===|!==) '(${kinds})'|case '(${kinds})'`))).toEqual([]);
  });
  it('材质编号唯一，且不占用描边编号', () => {
    const ids = Object.values(SURFACES).map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.min(...ids)).toBeGreaterThan(0);
    expect(Math.max(...ids)).toBeLessThan(OUTLINE_ID);
  });
  it('脸与身体皮肤的材质响应完全相同', () => {
    for (const key of ['roughness', 'metalness', 'specular', 'ibl', 'ramp', 'clamp', 'skin', 'diffuse', 'sheen'] as const)
      expect(SURFACES.face[key], key).toEqual(SURFACES.skin[key]);
  });
});

describe('统一美术语言', () => {
  it('src/tsl 里的风格颜色只写在 style.ts', () =>
    expect(hits(CORE.filter(([f]) => !f.endsWith('style.ts')), /'#(?!ffffff|000000)[0-9a-f]{6}'/i)).toEqual([]));
  it('每个色阶行都有材质在用，spare 除外', () => {
    const used = new Set<string>(Object.values(SURFACES).map((s) => s.ramp));
    expect(RAMP_ROWS.filter((r) => r !== 'spare' && !used.has(r))).toEqual([]);
  });
});

describe('统一物理基础', () => {
  // 面板允许的全部范围，含端点
  const grid = [0, 0.5, 1, 1.6, 3].flatMap((shadowDepth) => [0, 0.35, 1].flatMap((sssStrength) => [0.2, 1, 3].map((softness) => ({ shadowDepth, sssStrength, softness }))));
  it('色阶在全部面板参数下有限、非负、不超过 1（任何方向都不比正对光的 Lambert 更亮）', () => {
    for (const p of grid) for (const row of RAMP_ROWS) for (let i = 0; i <= 64; i++)
      for (const c of rampColor(row, i / 64, p)) {
        expect(Number.isFinite(c)).toBe(true);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1 + 1e-9);
      }
  });
});

describe('准入记录', () => {
  const doc = TEXT['/docs/CORE_ADMISSION.md'], gate = TEXT['/tests/gpu/cross.mjs'];
  /** 基础设施：坐标、覆盖率、显示变换，不产生风格，单测或其他门禁覆盖 */
  const INFRA = ['space', 'gtTonemap', 'skinMask'];
  const algos = read(['src/tsl/nodes', 'src/tsl/lighting']).map(([f]) => f.split('/').pop()!.replace('.ts', ''));
  it.each(algos)('%s 有准入记录', (name) => expect(doc).toContain(`\`${name}\``));
  it.each(algos.filter((a) => !INFRA.includes(a)))('%s 有跨角色门禁', (name) =>
    expect(gate).toMatch(new RegExp(`^  ${name === 'StylizedPhysicalLightingModel' ? 'lighting' : name}: \\{`, 'm')));
});
