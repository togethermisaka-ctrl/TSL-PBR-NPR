> **Blender 学习入口**　先读 [流萤复现与 TSL 对照](docs/BLENDER_STUDY.md)。从项目根目录执行 `bash scripts/blender/colab.sh tests/bench/out/firefly-001`，每次更换输出目录。旧 21 张成片全部撤出正式上界。自动检查最多返回 `REVIEW_REQUIRED`。学习样本与正式上界分开。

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

## 视觉 QA 与基准对标铁律（最高优先级）

1. **多看上界，少看下界**：下界（`three-vrm` MToon）已基本失去指导意义，仅保留作 CI 防倒退底线。**禁止以“赢过 MToon”作为画质达标理由，禁止继续围绕下界刷指标。**
2. **与 Blender 试比天高**：所有视觉 QA、材质精修与光照调优必须瞄准**上界**——以**同角色、同机位、同 FOV、同 HDRI、同光向**硬碰硬对标 **Blender 4.2+（Cycles OptiX 物理 PBR 参考 + 社区二游 PBR-NPR 节点树）** 及真实商业二游实机画质。
3. **范围聚焦硬核内核**：不做重前端 UI 工具产品（如在线 Web TA Studio），不做公开在线对比竞技场网页；100% 精力死磕 `@tsl-pbr-npr/core` 渲染内核、PBR-NPR 物理守恒、多光源融合、1% 胶片级微细节与 12 大 Corner Cases 暴力覆盖。
4. **亲自看图挑刺**：每次涉及着色器或管线改动，必须实际审阅输出截图（含 12 项 Debug View）而非只看 CI 绿灯；发现肉眼可见硬伤（描边蚂蚁咬边、脸中线硬缝、材质破面、眼部漏判、Bloom 糊白）一律按 P0 阻断处理。
5. **模型与上界图三门禁视觉 QA（严禁假上界、零缝合怪、零手写/默认着色器）**：
   - **角色身份核验**：所有用于基准测试或挂入文档的角色模型，**必须经视觉 QA 核对官方原版立绘/实机图**，确认体型、发型、服饰与官方 100% 一致；**严禁混入任何二创缝合怪、恶搞改模或魔改模型**。
   - **原生社区渲染管线硬约束（零默认、零手写糊弄、零 `NodeUndefined`）**：上界渲染**必须使用对应游戏公认的社区完整渲染管线 `.blend`**（如终末地 `Chen.blend` / `endfield_material_bridge`、原神 `Blender-miHoYo-Shaders` / `HoyoToon`、崩铁 `StellarToon`、鸣潮 `Gathering Wives` / `JONN_WW_SHADER_1.4.blend`、绝区零 `XIYAG_ZZZ_Shader.blend` / Crabnuts 完整 `.blend`），并在其**原生兼容引擎/版本（如 Goo Engine 4.2+ / Blender 4.2.3 LTS / Blender 5.3）中原片直出**。**渲染前必须执行脚本断言：所有活跃材质的 `NodeUndefined` 数量 === `0`（严禁把 Goo Engine 工程放进 vanilla Blender 静默丢节点渲染！），严禁使用默认 `Principled BSDF` 充数，严禁 Agent 自己手写临时节点树糊弄！**
   - **正常 NPR 准入门禁**：每一张作为“上界”的 Blender 渲染图都**必须通过视觉 QA 判断是否为正常的二游 NPR/PBR-NPR 画质**（通透肤色、正确冷暖阴影、无塑料油光/发灰死黑/贴图通道错位）；**判断不出来就立刻找官方立绘/实机图逐项对照**。任何因着色器不兼容导致的灰脸、塑料反光、黑剪影或白模渲染，**一律判 FAIL 禁止作为上界入库**，绝不拿差距十万八千里的假图凑数！
