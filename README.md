# TSL-PBR-NPR
!!!最高纲领：TSL-PBR-NPR 的目标是建立具有统一物理基础、统一材质语义、统一美术语言和跨角色泛化能力的 Three.js TSL 实时角色渲染内核。所有商业游戏模型与社区 Shader 均为研究样本。任何进入核心的算法都必须证明其独立性、可解释性、跨角色适用性和视觉一致性。禁止以单个角色的局部画质提升换取整体架构与通用性的退化。

基于 three.js 0.186（WebGPU + TSL）的实时角色渲染内核：一套材质语义、一套美术参数、一份着色器代码，服务来源不同的角色。

| 四个统一 | 在这个仓库里是什么 | 改哪里 |
| :-- | :-- | :-- |
| 统一物理基础 | three 的物理光照模型（GGX、清漆、绒面、各向异性、透射、IBL）为底，风格化只改漫反射的方向响应；没有光必须是黑的，多出来的能量有声明、有上限 | `src/tsl/lighting` |
| 统一材质语义 | 14 种材质的编号、物理默认值、风格响应、绘制方式写在一张表里；着色器不判断材质名 | `src/tsl/semantics.ts` |
| 统一美术语言 | 色阶、墨色、绒光、皮肤暖边等颜色与手感集中一处；按材质家族定义，不按角色定义 | `src/tsl/style.ts` |
| 跨角色泛化 | 加载器自动识别材质、头部朝向、虹膜；同一组参数在三个来源不同的角色上逐条验证 | `src/assets`、`tests/gpu/cross.mjs` |

## 文档

| 想做什么 | 看哪里 |
| :-- | :-- |
| 往核心加算法，或查某条算法的依据与证据 | [docs/CORE_ADMISSION.md](docs/CORE_ADMISSION.md) |
| 改代码之前了解约束与已知的坑 | [PREFLIGHT.md](PREFLIGHT.md) |
| 跑测试、看门槛 | [VERIFICATION.md](VERIFICATION.md) |
| 用商业角色或社区 Shader 做研究 | [BENCHMARK.md](BENCHMARK.md)、[样本目录](docs/OFFICIAL_ANIME_BLENDER_CATALOG.md)、[流萤研究](docs/BLENDER_STUDY.md)、[早期对照的教训](docs/UPPER_BOUND_ANIME_BENCHMARK.md) |
| 在 Colab 真硬件上跑 | [COLAB_BENCHMARK.md](COLAB_BENCHMARK.md)、[T4 实测](docs/COLAB_T4_HARDWARE_BENCHMARK.md) |
| 审计意见处理到哪了 | [着色器审计](docs/AUDIT_CODEX.md)、[测试体系审计](docs/AUDIT_VISUAL_QA_CODEX.md) |
| AI 生成贴图的实测 | [tests/nano](tests/nano/README.md) |
| 用 Agent 协作 | [CLAUDE.md](CLAUDE.md) |

## 快速开始

```bash
npm install
npm run assets     # 下载测试角色与 HDRI 到 public/assets（约 60 MB，不入库）
npm run dev        # 打开终端里显示的地址
npm test           # 单测与纲领静态检查
npm run test:gpu   # WebGPU 渲染 + HDR 读回门禁（需要 playwright；可加套件名只跑一部分）
npm run test:visual  # FLIP 视觉回归（先 pip install -r tests/visual/requirements.txt）
npm run compress     # KTX2 + Meshopt，输出 public/assets/compressed，不动原文件
node scripts/export-face-template.mjs pixiv-sample 2048   # 导出脸部绘制模板（面板里也有按钮）
```

URL 参数：`?mode=lookdev`（标定场）、`?model=seed-san`、`?preset=noon|classic|rim|back|neon`、`?forceWebGL=1`、`?sdf=/xx.png`（换脸部阴影图）、`?sdf=none`（强制程序化）、`?mode=pbr&asset=ClearCoatTest`（Khronos 材质校准资产，文件名见 `public/assets/pbr`）。

**手绘脸部阴影图**：导出模板后在正投影脸上画灰度图，值 = 该点刚变暗时主光偏离正面的角度（白 = 180°，也可选 90° 制），按光从**图像左侧**来画，另一侧自动镜像。面板“脸部阴影 SDF”可直接导入预览，支持反相和左右翻转。

## 结构

```text
src/
  tsl/            核心，只依赖 three
    semantics.ts    材质语义表
    style.ts        美术参数
    uniforms.ts     运行时参数
    compat.ts       three TSL 接口的唯一出口
    lighting/       风格化物理光照模型
    nodes/          色阶、脸部阴影、发丝高光、刘海投影、虹膜、边缘光、色调映射、坐标
    materials/      角色材质、描边材质
    pipeline/       多 Pass 管线、性能计量
  assets/         加载与识别：材质归类、头部轴、虹膜、平滑法线、合批
  engine/ lookdev/ presentation/ ui/   运行、标定、动态、调参
  characters.ts   测试角色登记（唯一出现角色名的地方）
tests/
  unit/           单测；charter.test.ts 检查纲领能静态判定的部分
  gpu/            渲染门禁；cross.mjs 是跨角色准入
  visual/         FLIP 基线
  bench/          研究：MToon 对照、流萤样本（hsr/）
```

渲染顺序：前发深度 → 眉眼 → 不透明（颜色、法线、自发光与材质编号）→ 折射用背景（有透射材质才跑）→ 半透明 → 边缘光、Bloom、色调映射、FXAA。

## 状态

| 模块 | 状态 |
| :-- | :-- |
| 物理材质 PBR-01～09 | 通过，见 [VERIFICATION](VERIFICATION.md) |
| 风格化算法跨角色准入（9 条） | 通过，见 [CORE_ADMISSION](docs/CORE_ADMISSION.md) |
| 自动归类、头部轴、虹膜识别、平滑法线、去透视、眨眼 / 呼吸 / 视线 / 弹簧骨 | 可用 |
| 5 套光照预设、标定场、12 项 Debug View、调参面板 | 可用 |
| WebGL2 降级 | 可用，仅验证了亮度一致与透射，未覆盖全部功能 |
| KTX2 / Meshopt 压缩 | 仅脚本，默认仍加载原模型；贴图显存 -75% |
| DrawCall ≤ 60 / 角色（含阴影与后处理） | 通过 |
| 真硬件 | 早期版本在 Tesla T4 上测过（1080p 单角色 9.4～11.2 ms），本次重构后**没有重测** |
| 移动端、多角色同屏、换角色内存泄漏 | **没有验证** |

## 已知问题

这些都是普遍问题，要在核心里解决，不能靠给某个角色调参数绕过去：

1. **描边仍有零星断口。** 外轮廓断线已修复（见易错点 10）；发根等内部线在深度几乎重合处仍会断一小段。Alicia 全身视图的外轮廓仍有 11% 露边，主要在头发，原因没有查明。
2. **正侧光时脸部分界是一条竖线。** 左右对称的脸在 90° 侧光下本来就如此；手绘图的硬边已放缓，但还没有更有设计感的形状。
3. **叠加项没有统一能量预算。** 绒光、发丝高光叠加在物理项之上，目前只限制了总量，没有从漫反射里扣除。
4. **测试角色材质单薄。** 三个角色都没有金属度/粗糙度贴图，物理材质部分主要靠合成球和 Khronos 资产验证，缺少真实角色上的证据。
5. **后处理偏重。** T4 上 1080p 时后处理占整帧约 46%。

## 易错点

照抄网上常见写法会出错的地方，以代码为准：

1. 漫反射必须用 `lightColor/π × diffuseContribution`。漏掉 `1/π` 会过曝约 3 倍，用 `diffuseColor` 会让金属多出漫反射。
2. 后处理里不能用 `cameraNear / cameraFar / cameraViewMatrix`：它们指向全屏四边形的相机，边缘光会静默失效。
3. 边缘光的光向遮罩在正背光时恒为 0，要按背光程度放宽。
4. 逐通道的 GT 色调映射在 4 倍曝光时色相最多偏 39°；这里用 90% 保色相缩放 + 10% 逐通道。
5. 野生模型没有发丝切线，天使环改用头部球面法线推导切线。
6. VRM 常按部件各带一份 skin，直接画会超 DrawCall 预算；投影体与同贴图描边按并集骨架合批（`mergeParts.ts`），画面不变。
7. 漆皮靠抬高清漆层 F0 变亮，不能直接乘增益：掠射处反射会超过入射光。
8. 透射不能用 three 自带的背景抓取：半透明 Pass 的目标里没有不透明物体。改由管线生成带 mip 的背景快照。玻璃看不到另一块玻璃。
9. 判断虹膜是不是圆的，要在三维空间里看。UV 里的长宽比会被非正方形贴图拉变形。
10. 没有多重采样时，窄于 2 px 的描边会断成虚线。做法是几何保持 2 px，用墨色变淡表示更细；补宽不超过角色身上的 16 mm，否则远景里线会盖掉本体。深度后推也不能大：前发推 4 mm 时，贴近额头的线会被吃掉；推得太少又会露出内部碎线，现在取 2 mm。

## 理论来源

- 平滑法线与反向外扩描边：Junya C. Motomura（Arc System Works），GDC 2015
- 色阶漫反射：Jason Mitchell 等（Valve），*Illustrative Rendering in Team Fortress 2*，2007
- 发丝高光：Kajiya & Kay，SIGGRAPH 1989；Thorsten Scheuermann，GDC 2004
- 绒面：Estevez & Kulla，*Production Friendly Microfacet Sheen BRDF*，SIGGRAPH 2017
- 环境光多次散射：Fdez-Agüera，JCGT 2019（three 内置实现）
- 环境光高光遮蔽：Lagarde & de Rousiers，2014（three 内置实现）
- GT 色调映射：Hajime Uchimura，CEDEC 2017

参考过思路与参数量级的开源项目：[three-vrm](https://github.com/pixiv/three-vrm)、[UnityURPToonLitShaderExample](https://github.com/ColinLeung-NiloCat/UnityURPToonLitShaderExample)、[StarRailNPRShader](https://github.com/stalomeow/StarRailNPRShader)、[Three-js-Anime-Shader](https://github.com/ZaneAtega/Three-js-Anime-Shader)、[lilToon](https://github.com/lilxyzw/lilToon)、[MooaToon](https://github.com/JasonMa0012/MooaToon)。

## 资产署名

测试角色：VRM1_Constraint_Twist_Sample © 2022 pixiv Inc.；Seed-san © VirtualCast, Inc.。HDRI：Poly Haven（CC0）。材质校准资产：Khronos glTF Sample Assets（CC-BY 4.0 / CC0，DragonAttenuation 为 Stanford Graphics Library 条款）。其中 `tests/visual/golden` 截图用到 MetalRoughSpheres（© 2017）、NormalTangentMirrorTest（© 2018）、ClearCoatTest（© 2020），作者 Ed Mackey / Analytical Graphics, Inc.，CC-BY 4.0；CompareSheen、AnisotropyStrengthTest、TransmissionTest 为 CC0（Khronos 与 glTF 标志是 Khronos Group 的商标，不在许可内）。
