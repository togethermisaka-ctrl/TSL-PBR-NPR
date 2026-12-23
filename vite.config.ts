import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // three-vrm 与 three/addons 内部都写 `from 'three'`。统一指到 WebGPU 入口，
    // 否则会打进两份 three，instanceof 与节点注册表会分裂。
    alias: [{ find: /^three$/, replacement: 'three/webgpu' }],
  },
  build: { target: 'esnext', chunkSizeWarningLimit: 2500 },
  // esbuild 预构建默认 target 不含 top-level await
  optimizeDeps: { esbuildOptions: { target: 'esnext' } },
  test: { include: ['tests/unit/**/*.test.ts'] },
});
