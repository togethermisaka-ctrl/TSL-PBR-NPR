## 在本环境运行 WebGPU / TSL

容器没有 GPU，WebGPU 只能通过 SwiftShader 软件渲染。验证 WebGPU 或 three.js TSL 代码时遵守以下规则：

1. 使用预装的 Playwright 和 Chromium，不要重新安装，也不要运行 `playwright install`。
2. 启动参数必须完整使用这一组，不要删减：

```js
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: [
  '--enable-unsafe-webgpu',
  '--enable-features=Vulkan',
  '--use-vulkan=swiftshader',
  '--use-angle=vulkan',
  '--use-webgpu-adapter=swiftshader',
  '--disable-vulkan-surface',
]});
```

   缺少参数时，会静默回退到 WebGL2，或报 `A valid external Instance reference no longer exists`。

3. 页面通过 `http://localhost` 访问，不要用 `file://`。three.js 用 npm 安装，从本地加载，不依赖 CDN。
4. 页面里必须检查后端，禁止静默回退：

```js
await renderer.init();
if (!renderer.backend.isWebGPUBackend) throw new Error('回退到了 WebGL2');
renderer.backend.device.lost.then(i => console.error('设备丢失', i.reason, i.message));
```

5. 渲染很慢。测试时用固定步长推进模拟，不要依赖实时帧率；每约 10 步以及截图前，执行 `await renderer.backend.device.queue.onSubmittedWorkDone()`。先用小分辨率和少量粒子调通，再加大。
6. 完成的标准：`isWebGPUBackend === true`、控制台没有报错、计算结果读回后没有 NaN，并且亲自看过截图。只看到画面不算通过，因为 WebGL2 回退时画面也正常。
7. 不要用这里的帧率评价真实性能。以上参数只用于本容器的测试，不要写进产品代码或让用户加到自己的浏览器。
8. 如果这组参数失效，先用 `browser.version()` 查看 Chromium 版本（已验证的是 159），再调整参数并重新验证，不要改用 WebGL2 充数。
