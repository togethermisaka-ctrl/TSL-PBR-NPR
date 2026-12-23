/** 研究分支专用的 TSL 出口。这些节点核心用不到，不往 src/tsl/compat.ts 里加 */
import * as TSL from 'three/tsl';
import type { N } from '../../../src/tsl/compat';

export const { uniformArray, textureLevel, frontFacing, faceDirection } = TSL as unknown as Record<string, N>;
