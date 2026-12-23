# CLAUDE.md

## 最高纲领

> TSL-PBR-NPR 的目标是建立具有统一物理基础、统一材质语义、统一美术语言和跨角色泛化能力的 Three.js TSL 实时角色渲染内核。所有商业游戏模型与社区 Shader 均为研究样本。任何进入核心的算法都必须证明其独立性、可解释性、跨角色适用性和视觉一致性。禁止以单个角色的局部画质提升换取整体架构与通用性的退化。

本文其余内容和其他文档与它冲突时，以它为准。执行办法见 [docs/CORE_ADMISSION.md](docs/CORE_ADMISSION.md)。

## 改代码之前

1. **先判断是普遍问题还是单个角色的问题。** 普遍问题改核心；单个角色的问题用角色数据解决（`src/characters.ts` 或贴图）。不为某个角色改 `semantics.ts`、`style.ts` 的值，除非三个测试角色都成立。
2. **守住分层。** `src/tsl` 只依赖 three 与自身。着色器不判断材质名，只读 `SURFACES` 的字段；颜色只写在 `style.ts`；角色名、游戏名不进 `src/tsl`、`src/assets`、`src/engine`、`src/lookdev`、`src/ui`；研究代码留在 `tests/bench`。`npm test` 会检查。
3. **新算法先过准入。** 四条标准缺一条就不进核心。
4. **不破坏物理基础。** 没有光必须是黑的；不输出负值；风格化多出来的能量要写明并有上限（PBR-09）。
5. **不放宽门槛凑通过。** 确实要改门槛，先写明依据。不跳过、不删除测试来变绿。

## 看图

- 每次改着色器或管线，亲自审阅输出截图，包括相关的 Debug View（共 12 项），不能只看门禁绿灯。
- 肉眼可见的破绽（描边断线、脸中线硬缝、材质破面、眼部漏判、Bloom 糊白）按 P0 处理。
- 看图时三个测试角色都要看。只在一个角色上变好、另外两个变差，算退步。
- 更新 FLIP 基线前逐张看过，提交说明里写清楚变了什么。

## 研究样本

商业游戏模型、社区 Shader、Blender 成片都是研究样本：用来发现普遍问题、检验假设，不是要逼近的目标，也不是画质达标的标准。同样，MToon 对照只用来防倒退，“赢过 MToon”不是达标理由。

使用时守住这些规则：

- **不公开**：角色模型、贴图、实机截图和用它们渲染的图片，一律不提交到本仓库，不进 CI，不公开部署。可以入库的是脚本、参数、分数和文字结论。
- **来源可查**：记录来源、固定版本、哈希和许可。没有证据，不写“官方原版已认证”。二创缝合、改模不作为样本。
- **参考图要干净**：用社区工程的原生节点和它支持的 Blender 版本渲染，渲染前断言 `NodeUndefined` 为 0。不用默认 Principled BSDF 充数，不手写临时节点树，不删除未定义节点凑零。灰脸、塑料反光、黑剪影这类失真的图直接作废。旧的 21 张成片已全部作废。
- **自动检查最多返回 `REVIEW_REQUIRED`**，通过与否由人看图决定。
- **不混淆结论**：没有对齐主光、环境、色调映射和姿势，不发布胜率、FLIP 或“达到百分之几”。某个角色的阈值与例外，不套用到其他角色。
- 只渲染来源明确的 `.blend`，不渲染任意未知工程。不把凭据写进仓库、Notebook 或模型包。

不做重前端的工具产品，不做公开的在线对比网页。

## 在本环境运行 WebGPU / TSL

容器没有 GPU，WebGPU 只能通过 SwiftShader 软件渲染。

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

5. 渲染很慢。测试时用固定步长推进模拟，不要依赖实时帧率；每约 10 步以及截图前，执行 `await renderer.backend.device.queue.onSubmittedWorkDone()`。先用小分辨率调通，再加大。
6. 完成的标准：`isWebGPUBackend === true`、控制台没有报错、计算结果读回后没有 NaN，并且亲自看过截图。只看到画面不算通过，因为 WebGL2 回退时画面也正常。
7. 不要用这里的帧率评价真实性能。以上参数只用于本容器的测试，不要写进产品代码或让用户加到自己的浏览器。
8. 如果这组参数失效，先用 `browser.version()` 查看 Chromium 版本（已验证的是 159），再调整参数并重新验证，不要改用 WebGL2 充数。

`tests/gpu/harness.mjs` 已经封装了以上全部，新测试直接用它。
