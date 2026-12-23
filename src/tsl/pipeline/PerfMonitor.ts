import type { WebGPURenderer } from 'three/webgpu';

export const PASSES = ['hairDepth', 'eye', 'opaque', 'backdrop', 'transparent', 'post'] as const;
export type PassName = (typeof PASSES)[number];
export interface PerfSample {
  /** 毫秒；undefined = 浏览器或后端不提供时间戳 */
  gpu?: Partial<Record<PassName | 'shadow' | 'other', number>> & { total: number };
  draws: Record<PassName, number> & { total: number };
  triangles: number;
}

/**
 * 按 Pass 统计 GPU 耗时与 DrawCall。
 * three 只给每帧总耗时；时间戳 uid 里带着本帧第几次 render() 调用，记下各 Pass 的调用区间即可拆开。
 * Pass 内部嵌套触发的 render()（ShadowMap、首帧 PMREM）单列为 shadow，不混进主 Pass。
 */
export class PerfMonitor {
  private range = new Map<PassName, [number, number]>();
  private draws = {} as Record<PassName, number>;
  private start: [number, number] = [0, 0];
  private frame = 0;
  private busy = false;
  last?: PerfSample;

  constructor(private r: WebGPURenderer) {}

  get supported(): boolean { return (this.r.backend as any).trackTimestamp === true; }

  begin() {
    this.r.info.autoReset = false; // 一帧里有多次 render()，由这里统一清零
    this.r.info.reset();
    this.frame = this.r.info.frame; // 之后 rAF 会继续推进，读回时不能再取
  }
  mark<T>(name: PassName, fn: () => T): T {
    const i = this.r.info.render as any;
    this.start = [i.frameCalls, i.drawCalls];
    const out = fn();
    this.range.set(name, [this.start[0] + 1, i.frameCalls]);
    this.draws[name] = i.drawCalls - this.start[1];
    return out;
  }

  /** 读回最近一帧。GPU 时间异步返回，上一次没读完就跳过，不阻塞渲染 */
  async sample(): Promise<PerfSample | undefined> {
    if (this.busy) return this.last;
    this.busy = true;
    try {
      const total = PASSES.reduce((s, p) => s + (this.draws[p] ?? 0), 0);
      const out: PerfSample = { draws: { ...this.draws, total }, triangles: Math.round((this.r.info.render as any).triangles) };
      if (this.supported) {
        const range = new Map(this.range), frame = this.frame;
        await this.r.resolveTimestampsAsync('render' as any);
        const pool = (this.r.backend as any).timestampQueryPool?.render;
        const gpu: NonNullable<PerfSample['gpu']> = { total: 0 };
        for (const [uid, t] of (pool?.timestamps ?? new Map()) as Map<string, number>) {
          const m = uid.match(/^r:(\d+):.*:f(\d+)$/);
          if (!m || +m[2] !== frame) continue;
          let key: keyof typeof gpu = 'other';
          for (const [p, [a, b]] of range) if (+m[1] >= a && +m[1] <= b) key = +m[1] === a || p === 'post' ? p : 'shadow';
          gpu.total += t;
          gpu[key] = (gpu[key] ?? 0) + t;
        }
        out.gpu = gpu;
      }
      return (this.last = out);
    } finally { this.busy = false; }
  }
}
