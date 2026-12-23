# PREFLIGHT.md — WebGPU + Three.js TSL 次世代二游 PBR-NPR：Agent-Ready 开工总装与排雷规格书

> **文档定位**：本规格书专为 **Agent 驱动的并发工程实现** 设计（**零人类日历排期**）。它补齐了 [README.md](./README.md)（架构与纯数学原语）和 [VERIFICATION.md](./VERIFICATION.md)（验收门禁）之后，**真正敲下第一行代码前必须锁死的全部工程契约、致命暗坑、资产规范、透明/MRT 防崩策略与动态生命力耦合规则**。

---

## 一、依赖版本锁死与 2026 实测致命排雷（Wave 0 必读）

### 1.1 精确锁死版本组合（禁止 `three` 使用 `^`）

| 包名 | 推荐工程锁死版本 | 实测避坑原因（2026.12 核验） |
| :--- | :--- | :--- |
| `three` | **含 VRM 锁死 `0.186.0`**<br>纯 Three 可用 `0.187.0` | **致命坑**：`@types/three` 最新为 `0.187.0`；`@pixiv/three-vrm` 在 `r187` 存在已知破坏性变更（Issue #1889：`transformedNormalView` 导出变动导致 `MToonNodeMaterial` 报错）。**含 VRM 必须精确锁死 `0.186.0`！** |
| `@types/three` | **严格与 `three` 同版本号** (`0.186.0`) | Three.js minor 即大版本（rNNN），类型包必须 1:1 对齐。 |
| `@pixiv/three-vrm` | `^3.6.0` | 提供 WebGPU `MToonNodeMaterial`（`'@pixiv/three-vrm/nodes'`）与 `VRMSpringBoneManager`。 |
| `@webgpu/types` | `^0.1.74` | 提供 `GPUDevice` / `GPUAdapter` 全局类型。 |
| `camera-controls` | `^2.9.0` | 替代原生 `OrbitControls`，原生支持 `fitToBox`、平滑飞镜阻尼与拖拽中断。 |
| `tweakpane` / `stats-gl` | `^4.0.5` / `^4.2.3` | 实时调参面板 + WebGPU `trackTimestamp` GPU 耗时 HUD。 |
| `vite` / `vitest` / `@playwright/test` | `^6.2.0` / `^3.1.0` / `^1.51.0` | 工程构建、数学单测与自动化视觉回归。 |

### 1.2 8 条不可违背的 TSL / WebGPU 工程铁律

1. **严禁混用导入入口**：全项目统一从 `'three/webgpu'` 导入核心类，**严禁同时出现 `from 'three'` 和 `from 'three/webgpu'`**，否则 Vite 会打入两份 Three.js 实例导致 `instanceof` 失败与 ShaderNode 注册表分裂。
2. **TSL 易变符号隔离层**：建立 `src/tsl/compat.ts`，统一二次导出 `RenderPipeline`（r183+ 已取代 `PostProcessing`）、`pass`、`mrt`、`bloom`、`fxaa`、`perspectiveDepthToViewZ`、`PhysicalLightingModel` 等，业务代码禁止散落引用 `three/addons/tsl/...` 私有路径。
3. **`KTX2Loader` 初始化顺序**：将 `node_modules/three/examples/jsm/libs/basis/` 下的 `basis_transcoder.js/.wasm` 拷贝至 `public/libs/basis/`；**必须在 `await renderer.init()` 完成之后**才调用 `ktx2Loader.detectSupport(renderer)`。
4. **`bloom()` 签名陷阱**：`bloom(inputNode, strength?, radius?, threshold?)`（来自 `'three/addons/tsl/display/BloomNode.js'`）是**位置参数，不是 options 对象**！
5. **自定义顶点属性不自动蒙皮**：`attribute('_SMOOTH_NORMAL', 'vec3')` **不会被 `NodeMaterial` 自动应用 Skinning 或 MorphTarget**！平滑法线必须存在 **Tangent Space**，在 `positionNode` 中用已经过蒙皮与 Morph 变换的 `normalLocal / tangentLocal / bitangentLocal` 构建 TBN 还原，且基于 `positionLocal` 外扩（严禁再调 `skinning()` 防双倍蒙皮）。
6. **iOS Safari 纹理格式红线**：iOS Safari 极易缺失 `float32-filterable`；**后处理与 MRT 统一优先使用 `THREE.HalfFloatType` (`rgba16float`)**，Normal 编码为 `RGBA8Unorm`（`directionToColor`），严禁裸用不可混合的 `RGBA32Float`。
7. **WGSL 16 字节对齐**：`vec3f` 占 12 字节但对齐 16 字节。凡手填 `Float32Array` 传给 UBO / `storage()` 的向量，**一律用 `vec4` / `Vector4`**。
8. **`vite.config.ts` & `tsconfig.json`**：必须设 `build.target: 'esnext'`（保留 Top-Level Await）与 `moduleResolution: "bundler"`（解析 `three/webgpu` 与 `three/tsl` exports）。

---

## 二、Agent 并发执行拓扑（DAG & Waves，零日历排期）

将整个工程拆分为 **5 个严格按依赖推进的 Wave**，同一 Wave 内的所有模块可交由多个 Agent **完全并行实现**，每个 Wave 结束即跑对应的自动化单测与验收门禁：

```mermaid
flowchart TD
    W0["Wave 0: 工程地基与契约<br/>锁版配置 + compat.ts + Engine + 资产拉取脚本"]
    
    W1A["Wave 1A: 资产管线<br/>smoothNormal + 角色自动分类器 + Head轴校准 + KTX2/Meshopt"]
    W1B["Wave 1B: 光照底座<br/>StylizedPhysicalLightingModel + 2D Ramp + 暗部保底"]
    W1C["Wave 1C: 通用工具节点<br/>gtTonemap + 椭球法线回退 + 数学单测(Vitest)"]

    W2A["Wave 2A: 头部 NPR 套件<br/>双通道 FaceSDF + 双层 Kajiya-Kay + 眼球视差焦散"]
    W2B["Wave 2B: 透明与 MRT 防崩<br/>黑丝不透明TSL + 睫毛fwidth + 发梢Prepass + 薄纱双Pass"]
    W2C["Wave 2C: 描边与深度原语<br/>TBN平滑法线描边 + NiloZOffset + HairDepth + DepthRim"]

    W3A["Wave 3A: 5-Pass RenderPipeline<br/>HairDepth → Opaque MRT → ScreenSpace → Transparent → Bloom/GT"]
    W3B["Wave 3B: 动态生命力与镜头<br/>Clip-Space去透视 + 单骨架SpringBone + 眨眼/呼吸/LookAt"]

    W4["Wave 4: 标定场、诊断与 CI 闭环<br/>LookDev场 + 12 DebugView + Tweakpane + WebGL2降级 + Playwright/FLIP"]

    W0 --> W1A & W1B & W1C
    W1A & W1B & W1C --> W2A & W2B & W2C
    W2A & W2B & W2C --> W3A & W3B
    W3A & W3B --> W4
```

### 工程目录总装图
```text
tsl-pbr-npr/
├── package.json / tsconfig.json / vite.config.ts / playwright.config.ts
├── public/
│   ├── libs/basis/                        # basis_transcoder.js & .wasm
│   └── assets/                            # scripts/fetch-assets.mjs 拉取，.gitignore 忽略大文件
├── scripts/
│   ├── fetch-assets.mjs                   # 拉取 Seed-san VRM、Khronos ShaderBall、Poly Haven 5套 HDRI
│   ├── gen-fallback-sdf.mjs               # 程序化生成通用无损 Face SDF
│   └── compress-assets.mjs                # gltf-transform + toktx (UASTC + Meshopt, 保留 _SMOOTH_NORMAL)
├── src/
│   ├── engine/                            # Engine.ts (WebGPU/WebGL2), CameraRig.ts (camera-controls), PerfMonitor.ts
│   ├── assets/                            # AssetLoader.ts, smoothNormal.ts, CharacterClassifier.ts, HeadAxisCalibrator.ts
│   ├── presentation/                      # PerspectiveRemoval.ts, SpringBoneSync.ts, BlinkAndBreath.ts, LookAtController.ts
│   ├── tsl/
│   │   ├── compat.ts                      # 【隔离层】所有易变 Three.js TSL API 统一出口
│   │   ├── lighting/                      # StylizedPhysicalLightingModel.ts
│   │   ├── nodes/                         # toonRamp, faceSdf, sphericalFaceFallback, hairKajiyaKay, eyeParallax,
│   │   │                                  # stockingSheen, ssBangsShadow, ssDepthRim, outline, gtTonemap, debugView
│   │   ├── materials/                     # 5类通用工厂 + CutoutOutlineMaterial + VeilDualPassMaterial
│   │   └── pipeline/                      # RenderPipeline.ts (5-Pass Opaque/Transparent 物理分离)
│   ├── lookdev/                           # CalibrationRig.ts (色卡/灰铬球/5联球), LightingPresets.ts (TOD-01~05)
│   └── ui/                                # LookDevPanel.ts (Tweakpane + Preset JSON + 12 DebugView 路由)
└── tests/
    ├── unit/                              # smoothNormal, faceSdf, gtTonemap(单调+OKLCH), depthLinearize
    └── visual/                            # Playwright + NVIDIA FLIP (覆盖 LT-01 ~ LT-08 + WebGL2 Fallback)
```

---

## 三、资产预处理与通用角色映射规范（拒绝硬编码）

### 3.1 平滑法线（`_SMOOTH_NORMAL`）双轨管线与 3 大兜底
* **双轨策略**：可控资产用 Blender Python 离线烘焙到切线空间自定义属性 `_SMOOTH_NORMAL`（glTF 2.0 规范要求自定义属性必须 `_` 开头）；外部野生 `.glb/.vrm` 加载时检测缺失则自动运行 `computeSmoothNormals()` 补齐。
* **三大边界兜底**：
  1. **硬边/UV 拆点**：空间哈希 `round(pos / 1e-5)` 焊点 + **三角形内角加权（Angle-Weighted）**累加面法线；
  2. **双面薄片法线抵消归零**：采用**法线半球聚类**（仅累加 `dot(n_i, n_ref) > -0.17` 的法线）；若累加模长 `< 1e-4` 则回退原始 `normal` 并衰减描边权重；
  3. **镜像 UV 切线翻转**：Blender 强制 `export_tangents=True`（MikkTSpace），烘焙与 TSL 解码严格统一 `B = cross(N, T) * tangent.w`。

### 3.2 三层通用角色解析架构 + `HeadBone` 轴向自动校准
* **三层优先级**：`character.manifest.json`（显式覆写） → VRM Humanoid 元数据 → **多特征打分分类器**（骨骼权重 + 眨眼/口型 MorphTarget + 中英日命名正则 + 材质透明/金属度特征，自动区分 `Face / Eye / Eyelash / Bangs / Hair / Skin / Cloth / Metal`）。
* **`head` 骨骼三轴自动校准（解决 VRM 0.x `-Z` vs VRM 1.0 `+Z` vs MMD 乱轴）**：
  加载期 Rest-Pose 执行一次：由左右眼/肩骨反推 `rightWorld`，由 `head - neck` 反推 `upWorld`，叉乘得 `forwardWorld` 后与 `Face` 网格平均世界法线点积校验（`< 0` 则同时翻转 `forward` 与 `right`），经 Gram-Schmidt 正交化后乘逆头部矩阵固化为局部常量。每帧仅用 `headBone.getWorldQuaternion()` 旋转即得 100% 精确的 `uHeadForward / uHeadRight / uHeadUp`。

### 3.3 KTX2 + Meshopt 压缩流水线与“禁压黑名单”
* **贴图分级**：
  * 主角 BaseColor / Normal / ORM（打包通道）：**UASTC + Zstd**（Normal/ORM 必须 `Linear` 且**关闭高 RDO 防通道串色**）；
  * 次要道具 / 背景：**ETC1S**；
  * **🚫 绝对禁止有损压缩黑名单（必须外置无损 PNG/DataTexture，关闭 Mipmap）**：**2D Ramp LUT**、**Face SDF（Linear）**、**MaterialID Mask（`NearestFilter`）**。
* **网格压缩必须选 `Meshopt`，禁用 `Draco`**：`Draco` 极易丢弃 `_SMOOTH_NORMAL` 并破坏 MorphTarget；`Meshopt` 按 `bufferView` 无损压缩自定义属性与动画，解压仅 1–3ms。执行 `gltf-transform prune` 时**必须加 `--keep-attributes true`**，且 `quantize` 正则排除 `/^(?!_)(?!COLOR_0).+/`。

### 3.4 无 Face SDF 时的优雅降级：解析椭球法线
外部野生模型缺失 Face SDF 时，自动根据 `Face` 网格包围盒在 `Head` 局部空间拟合椭球心 $\mathbf{C}$ 与半轴 $(r_x, r_y, r_z)$，在 TSL 中实时求隐式椭球梯度 $\mathbf{N}_{\text{sphere}} = \text{normalize}((\mathbf{p}_{\text{head}} - \mathbf{C}) / \mathbf{r}^2)$，并与原几何法线按 `0.82` 混合，瞬间消灭眼窝/鼻翼碎阴影。

---

## 四、透明、半透明与 MRT 混合防崩全解（5-Pass 终极管线）

### 4.1 二游 6 类透明/半透明部位技术选型

| 部位 | 第一顺位技术方案 | 队列 / 深度写入 | 核心防崩要点 |
| :--- | :--- | :---: | :--- |
| **1. 睫毛 / 蕾丝 / 镂空** | **AlphaTest + `fwidth` 锐化**（MSAA 下可用 Alpha-to-Coverage） | Opaque / ✅ | 防止拉远 Mipmap 导致睫毛凭空消失；描边同步采样 Alpha 并 `Discard` |
| **2. 黑丝 / 白丝** | **纯不透明材质 + Fresnel 透肉 + Charlie Sheen** | Opaque / ✅ | **严禁做成半透明层叠网格**！单层不透明腿模零排序 Bug，完美吃 Depth Rim 与描边 |
| **3. 发梢半透明** | **Dual-Pass Depth Prepass + AlphaBlend** | Pass1 Opaque ✅<br>Pass2 Trans ❌ | 实心主体先写深度（`alphaTest: 0.72`），柔边发梢 `LessEqualDepth` 混合，绝不穿插 |
| **4. 透视刘海（眉眼穿透）** | **独立 Eye/Brow Overlay RT 合成**（或 `stencil: true`） | Opaque / ✅ | 独立 Layer 0.5x RT 合成最稳，彻底绕开 WebGPU `PassNode` Stencil 配置坑 |
| **5. 薄纱裙摆 / 披风** | **BackSide (`renderOrder:100`) → FrontSide (`renderOrder:101`) 双 Pass** | Transparent / ❌ | 禁用单 Pass `DoubleSide`；禁用 Inverted Hull，改用 **Dark Rim 掠射压边** 统一线稿感；极复杂多层花瓣/特效可选 `OITPassNode` (WBOIT) |
| **6. 透明宝石 / 特效** | 宝石：Opaque + 视差内折射；特效：`AdditiveBlending` | 宝石 ✅ / 特效 ❌ | 特效走 Additive 免排序且直接写入 Beauty + Emissive |

### 4.2 根治 MRT Validation Error 与深度失效：5-Pass 物理分离架构

> [!CAUTION]
> **WebGPU 致命冲突**：当 `scenePass.setMRT(mrt({ output, normal, emissive }))` 包含任何 `transparent: true` 材质时，极易触发 `Blending is enabled but color format is not blendable` 崩溃，或导致半透明把背景法线混成鬼影。

**工业级终极解法：Opaque MRT 与 Transparent Forward 物理分离**：
```text
[Pass 0] Hair Depth Pass (仅 LAYER_HAIR，半透明发梢强制 alphaTest=0.35 写深度 → hairDepthTex)
   ▼
[Pass 1] Opaque MRT Pass (LAYER_OPAQUE：身体/丝袜/宝石/睫毛AlphaTest/发梢Prepass/实体描边)
         ├─ MRT: output (RGBA16F) + normal (RGBA8Unorm via directionToColor) + emissive (RGBA16F) + depth
         └─ 零 transparent:true 材质，100% 兼容 WebGPU Compatibility Mode 与 Safari Metal
   ▼
[Pass 2] Screen-Space Post (基于 Pass 1 MRT)
         ├─ Screen-Space Depth Rim (作用于 Opaque)
         ├─ Screen-Space Normal/Depth Outline (专补零厚度 DoubleSide 薄片描边)
         └─ Eye/Brow Overlay RT 合成 (透视刘海)
   ▼
[Pass 3] Transparent Forward Pass (LAYER_TRANSPARENT，复用 Pass 1 只读 Depth，depthWrite: false)
         ├─ 发梢 Blend (LessEqualDepth) + 薄纱双 Pass (自带 Fresnel Rim 补齐边缘光 + Dark Rim 伪描边)
         └─ 特效 (Additive 写入 Beauty + Emissive)
   ▼
[Pass 4] Final PostProcessing (MRT Emissive Selective Bloom → GT Tonemap → renderOutput → FXAA/SMAA)
```

---

## 五、二游动态生命力与镜头语言耦合规范

### 5.1 逐角色去透视畸变（Clip-Space XY 独立缩放，零 Z-Fighting）
> **避坑**：严禁在 View Space 直接压扁 Z（会引发刘海/脸部严重 Z-Fighting 并摧毁 Depth Rim）。

在 `material.vertexNode` 中**仅缩放 `clipPos.xy`，保持 `clipPos.z` 与 `clipPos.w` 原封不动**，并乘脚部接地渐变掩码 `footMask`（脚底 `0`、膝盖以上 `1` 防踩地错位）：
$$s = \text{mix}\left(1.0,\ \frac{w_c}{\max(-O_{v.z}, 0.1)},\ \alpha \cdot m_{\text{foot}}\right), \qquad \mathbf{C}_{\text{final}} = (s\cdot x_c,\ s\cdot y_c,\ z_c,\ w_c)$$
* **硬性耦合约束**：
  1. **三 Pass 共享**：Main Pass、Outline Pass、Hair Depth PrePass **必须挂载同一个 `applyPerspectiveRemovalClipPos` TSL 函数**，否则描边与刘海阴影必双影错位；
  2. **不改 `shadowPositionNode`**：保持 ShadowMap 在真实世界空间投射；
  3. **关闭视锥剔除**：角色 `SkinnedMesh` 设 `frustumCulled = false`，防大广角近景靠近屏幕边缘时突然消失。

### 5.2 次级物理零滞后（消灭“描边/刘海阴影 1 帧脱壳”）
1. **单一真相骨骼（Single-Source-of-Truth Skeleton）**：描边网格与 Hair Depth PrePass 网格严禁 `skeleton.clone()`，必须 `mesh.bind(mainMesh.skeleton, mainMesh.bindMatrix)` 共享同一骨架实例。
2. **严格 6 步帧内执行顺序**：
   ```text
   0. dt = Math.min(rawDt, 1/30)             // 防切后台 Verlet 炸飞
   1. mixer.update(dt)                       // 基础骨骼动画
   2. breathing + lookAt + blink.update(dt)  // 程序化叠加（眨眼快闭 0.06s / 慢睁 0.14s；笑眼自动屏蔽防睫毛穿模）
   3. characterRoot.updateMatrixWorld(true)  // 刷新动画后父骨矩阵
   4. springBoneManager.update(dt)           // 头发/裙摆次级物理（严格在动画后、渲染前）
   5. syncHeadBasisAndAnchorsToUniforms()    // 提取最终帧 HeadBone 基向量 → Face SDF & 去透视锚点（0帧延迟！）
   6. cameraControls.update(dt) → renderPipeline.render()
   ```
3. **LookAt 防翻白眼限幅**：相机绕至侧后方（`dot(dirToCam, headForward) < 0.25`）时自动平滑回正；头部承接 `20~30%` 角度（`yaw ±25°, pitch -12°~+15°`），眼球承接剩余角度并严格限幅（`yaw ±18°, pitch -12°~+9°`）。

---

## 六、6 大高危风险预案与自动降级矩阵

| # | 高危风险 | 提前防御（架构内建） | 运行期自动 B 计划降级 |
| :-: | :--- | :--- | :--- |
| **R1** | **Three.js TSL API 变更** | 精确锁死 `three@0.186.0` + `src/tsl/compat.ts` 隔离层 | 升级或回退仅改 `compat.ts` 单文件，零业务入侵 |
| **R2** | **Safari/iOS OOM 或特性缺失** | 全程 `HalfFloatType` MRT、KTX2 压缩、移动端 `dpr<=1.5` 与 1/2 Hair Depth | 监听 `device.lost` 或特性缺失自动降级 `forceWebGL: true` |
| **R3** | **外部模型无 Face SDF / SmoothNormal** | 加载期自动 `computeSmoothNormals()`（含半球聚类防归零） | 缺失 SDF 贴图时自动切 `NPR_Face_SphericalProxy` 解析椭球法线 |
| **R4** | **透明物体与 MRT 混合冲突** | 5-Pass 架构将 Opaque MRT 与 Transparent Forward 物理分离 | 丝袜走不透明、薄纱走双 Pass + Fresnel Rim + Dark Rim |
| **R5** | **WebGL2 Fallback 深度 NDC 差异** | 深度还原统一走 `compat.ts` 内 `perspectiveDepthToViewZ`，禁止手写 `z*2-1` | WebGL2 自动关 ScenePass MSAA；若深度异常则 Depth Rim 降级为 Fresnel Rim |
| **R6** | **Linux CI / Claude Code Web 无 GPU 环境** | 验证拆分为 Tier 1（CPU/无 GPU 必过：`verify:cpu`）与 Tier 2（硬件 GPU / Colab 门禁 `[GPU-WIP]`：`verify:gpu`） | 云端无 GPU 自动跑 TS + glTF 审计 + Vitest 数学单测 + 低分 SwiftShader 编译冒烟；重型帧率/FLIP 压测留待 Colab GPU 一键收割 |

---

## 七、WebGPU 内存治理、全链路 Worker 化与极端性能压榨规范

### 7.1 7 大 WebGPU GPU 资源泄漏黑洞强制清理协议（防 iOS Safari Jetsam OOM 闪退）
在 WebGPU 中 JS GC 仅回收壳对象，底层 `GPUBuffer` / `GPUTexture` / `ImageBitmap` 驻留原生内存。销毁角色（`disposeCharacterBundle`）必须按以下顺序闭环释放：
1. **先断链再销毁**：先执行 `root.parent?.remove(root)` 切断 `WebGPURenderer` 内部 `RenderObject` 强引用；
2. **`Skeleton` & `boneTexture`**：显式调用 `skeleton.boneTexture?.dispose()` 与 `skeleton.dispose()`；
3. **TSL `NodeMaterial` 隐藏纹理**：除遍历 `Object.keys(mat)` 外，必须递归扫描 `colorNode / normalNode / emissiveNode` 等 TSL Node 树收集 `node.value?.isTexture`（或创建即登记进 `AssetScope` 台账）；
4. **`ImageBitmap` 立即关闭**：对每个释放的纹理强检 `if (tex.image instanceof ImageBitmap) tex.image.close()`；
5. **描边克隆体去重**：用 `Set` 收集主网格与描边克隆体的 `geometry / material / texture`，跳过全局共享哑贴图/Ramp LUT；
6. **`PMREMGenerator` 及其 CubeUV RT**：依次 `pmremTarget.texture.dispose()` → `pmremTarget.dispose()` → `pmremGenerator.dispose()`；
7. **独立 MRT `RenderTarget` & `ComputeNode`**：遍历 `rt.textures?.forEach(t => t.dispose())`、`rt.depthTexture?.dispose()`、`rt.dispose()` 及 `computeNode.dispose()`。

### 7.2 零主线程冻结加载管线（全 Worker 化）
* **`KTX2Loader` 全局单例**：严禁每加载一次 `new KTX2Loader()`；桌面 `workerLimit <= 4`，**移动端强制 `<= 2`** 防 WASM 堆叠 OOM。
* **`MeshoptDecoder` 后台解压**：初始化时显式调用 `MeshoptDecoder.useWorkers(2)` 并 `await MeshoptDecoder.ready`。
* **`computeSmoothNormals()` Worker 化**：将空间哈希平滑法线计算移入独立 Web Worker，输出 `Float32Array` 通过 **Transferable 零拷贝**回传主线程；贴图异步上传 `await renderer.initTextureAsync(tex)` 按 **4ms 帧预算**切片让出主线程。

### 7.3 DrawCall 压榨、DRS 动态分辨率与 PSO 零卡顿预热
* **合批**：多材质角色按 `ORM.A` `MaterialID`（UV Padding ≥ 16px）或独立 `NearestFilter` ID 贴图合批；静态舞台物件入 `BatchedMesh` / `InstancedMesh`。
* **动态分辨率缩放（DRS）**：**严禁每帧调 `renderer.setSize()` 或 `setPixelRatio()`**！通过 `PassNode.setResolutionScale(scale)` 闭环控帧——连续 15 帧 GPU P95 > `13.5ms` 时按 `×0.85` 阶梯降档（最低 `0.5`），连续 60 帧 < `9.5ms` 时滞回升档，切换后冷却 90 帧防抖动。
* **PSO 零卡顿预热**：固定 TSL 拓扑（缺贴图绑全局 1×1 哑贴图，禁止运行期改节点图）；加载期调用 `await renderer.compileAsync(mesh, camera, mainScene)`（**必须传第 3 参数 `mainScene`**，否则切入主场景仍会二次重编！）。

---

## 八、glTF 2.0 + 8 大 PBR 扩展色彩空间与通道防丢铁律

> **一句话铁律**：全 glTF 2.0 Core + 8 大 PBR 扩展中，**仅有 4 张贴图是 sRGB**（`baseColorTexture`、`emissiveTexture`、`sheenColorTexture`、`specularColorTexture`）；**其余所有贴图全部严格 Linear（`THREE.NoColorSpace`）**。

* **高危静默丢通道拦截**：`sheenRoughnessTexture`（使用 **A 通道**）与 `specularTexture`（使用 **A 通道**）**严禁导出为 JPEG 或无 Alpha 的 RGB PNG**；`KHR_materials_volume` 必须与 `transmission > 0` 配套；禁止同一张贴图同时绑定 sRGB 与 Linear 槽位。
* **FP16 粗糙度硬红线**：所有 PBR 材质在着色器内硬钳制 `roughness >= 0.045`（**移动端 / FP16 WebGPU `>= 0.089`**），杜绝 GGX 分母 $r^4$ 下溢产生火点噪点。
