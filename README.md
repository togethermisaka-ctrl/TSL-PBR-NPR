# WebGPU + Three.js TSL 原生实现次世代二游 PBR-NPR 渲染管线：全网 Deep Research 收敛圣经
!!!最高纲领：TSL-PBR-NPR 的目标是建立具有统一物理基础、统一材质语义、统一美术语言和跨角色泛化能力的 Three.js TSL 实时角色渲染内核。所有商业游戏模型与社区 Shader 均为研究样本。任何进入核心的算法都必须证明其独立性、可解释性、跨角色适用性和视觉一致性。禁止以单个角色的局部画质提升换取整体架构与通用性的退化。
> 📑 **四部曲文档导航**：
> - **架构与原语圣经**：`README.md`（当前文档 — 开源借鉴矩阵、PBR-NPR 边界、7 大 NPR + 4 大 PBR/深水原语、15 项防炸参数）
> - **Agent 开工总装与排雷规格**：[PREFLIGHT.md](./PREFLIGHT.md)（2026 锁死依赖与 TSL 排雷、零日历排期的 Wave 0–4 DAG、资产/平滑法线/KTX2+Meshopt、5-Pass 透明与 MRT 防崩、内存治理与 Worker 化）
> - **验收与验证圣经**：[VERIFICATION.md](./VERIFICATION.md)（Tier-1/Tier-2 `[GPU-WIP]` 双层门禁、8 项试金石测试、PBR-01~08 + 白炉测试、12 项 Debug View、Playwright + NVIDIA FLIP 视觉回归与 M0→M5 门禁）
> - **上下界夹逼基准**：[BENCHMARK.md](./BENCHMARK.md)（下界 `three-vrm` MToon 3.7.0 同机位同灯光实测对照与上界评估方法）
> - **Colab GPU CLI 基准手册**：[COLAB_BENCHMARK.md](./COLAB_BENCHMARK.md)（官方 `google-colab-cli` 一键在远端 T4/L4/A100 跑 Tier-2 GPU 门禁 + Blender 上界）
> - **实测基准与深度审计报告**：[官方二游 Blender 完整工程总库](./docs/OFFICIAL_ANIME_BLENDER_CATALOG.md) · [终末地/原神/鸣潮上界视觉基准](./docs/UPPER_BOUND_ANIME_BENCHMARK.md) · [Colab Tesla T4 真硬件 WebGPU 报告](./docs/COLAB_T4_HARDWARE_BENCHMARK.md) · [核心着色器审计](./docs/AUDIT_CODEX.md) · [视觉 QA 深度审计](./docs/AUDIT_VISUAL_QA_CODEX.md)

---

## 🎯 视觉上界警醒对比：Blender 社区二游上界 vs 当前 TSL-PBR-NPR 实机

> [!WARNING]
> **铁律（已写入 `CLAUDE.md` 与 `BENCHMARK.md`）**：**下界（MToon）不再作为优化目标**，仅保留为 CI 防倒退底线。本项目 100% 的视觉 QA 与迭代精力只对标**上界——Blender 社区次世代二游 PBR-NPR 渲染与商业二游实机画质**。以下对比图常驻首页，**时刻警醒当前渲染与行业天花板的真实差距**。

### 1. 同模型硬碰硬上界对比状态（独立视觉 QA 监工严格拦截中）

> [!CAUTION]
> **独立视觉 QA 监工裁决（全部自查驳回，宁缺毋滥）**：
> - **❌ 明日方舟：终末地 · 陈千语 (`Chen.blend`) — 监工驳回（待 Goo Engine 4.2+ 原生重渲）**：经独立监工检查，模型与 53/54 打包贴图确为 100% 官方原版，但该工程面向 **Goo Engine 4.2+**，在本地 vanilla Blender 5.3.1 中打开存在 **37 个 `NodeUndefined`**（`Shader Info` / `Screenspace Info` 在 10/23 个活跃材质中静默失效），导致面部阴影与 Depth Rim 丢失。**已撤销“已通过视觉 QA”认证**，待在 Colab 部署 **Goo Engine 4.2+** 且断言 `NodeUndefined == 0` 后重新出图对照官方图验收。
> - **❌ 原神 · 芙宁娜 & 鸣潮 · 守岸人 — 监工驳回（待 Blender 4.2.3 LTS 原生着色器重渲）**：本地 Blender 5.3 套用通用 `LSCherry` 存在灰脸/塑料反光，已撤下；待在 Colab **Blender 4.2.3 LTS** 跑通各自原生专用着色器（`HoYoverse - Genshin Impact v3.4.blend` / `JONN_WW_SHADER_1.4.blend`）并对照官方图验收通过后再挂入首页。
> - **✅ 已通过清理审计**：Google Drive `tsl-benchmark/assets/models/` 中的 2 个二创缝合怪已彻底删除，现存 100% 官方原版资产与 8 套社区着色器清单见 [**docs/OFFICIAL_ANIME_BLENDER_CATALOG.md**](./docs/OFFICIAL_ANIME_BLENDER_CATALOG.md)。

### 2. 社区二游着色器上界（EEVEE / Cycles ToonRay）vs 当前 TSL-PBR-NPR Golden

| Blender 社区二游上界（EEVEE Make Toon） | Blender 社区二游上界（Cycles `ToonRay`） |
| :---: | :---: |
| <img src="https://github.com/user-attachments/assets/0659c2c5-5386-4261-8fd1-c6073cd49e81" width="420" alt="Blender Community Anime Shader Upper Bound - EEVEE Make Toon" /> | <img src="https://github.com/user-attachments/assets/8ce7b53a-3f9c-4d67-b0f8-ce71850fd0e5" width="420" alt="Blender Community Anime Shader Upper Bound - Cycles ToonRay" /> |
| *Blender 社区参考上界（来源：[lvoxx/LSCherry](https://github.com/lvoxx/LSCherry) GPL-3.0）：干净锐利的轮廓线、无锯齿柔和面部光影、自然发丝天使环与眼部通透度* | *Blender Cycles 物理光追上界（来源：[lvoxx/LSCherry](https://github.com/lvoxx/LSCherry) GPL-3.0）：物理级材质反射与二游柔和漫反射的无缝融合* |

| 当前 TSL-PBR-NPR — 正斜光 (`lt02-az45`) | 当前 TSL-PBR-NPR — 正侧光 (`lt02-az90`) | 当前 TSL-PBR-NPR — 近景特写 (`lt03-near`) | 当前 TSL-PBR-NPR — 霓虹夜景 (`lt01-neon`) |
| :---: | :---: | :---: | :---: |
| <img src="./tests/visual/golden/lt02-az45.png" width="210" alt="TSL-PBR-NPR lt02-az45" /> | <img src="./tests/visual/golden/lt02-az90.png" width="210" alt="TSL-PBR-NPR lt02-az90" /> | <img src="./tests/visual/golden/lt03-near.png" width="210" alt="TSL-PBR-NPR lt03-near" /> | <img src="./tests/visual/golden/lt01-neon.png" width="210" alt="TSL-PBR-NPR lt01-neon" /> |
| *轮廓线虚线蚁咬、发丝天使环锯齿块状* | *`az=90°` 面部正中出现硬垂直劈裂线* | *眼白发粉脏污、透视眉左右不对称、轮廓断线* | *缺少干净 Depth Rim，夜景霓虹辉光不足* |

### 3. 物理 PBR 上界对照：Colab T4 Blender Cycles OptiX vs 当前 TSL-PBR-NPR

| Blender 4.2.3 LTS Cycles OptiX 实跑上界（Colab T4） | 当前 TSL-PBR-NPR 实机 PBR 标定场（存在破损项） |
| :---: | :---: |
| <img src="./docs/images/blender_upper_bound_t4.png" width="460" alt="Blender 4.2.3 Cycles OptiX Upper Bound on Colab T4" /><br><sub>*注：Row 1 (`pbr_ref`) 为 Cycles OptiX 物理 PBR 基准（ΔE 8.94–11.69，0% 过曝）；Row 2–3 (`wuwa_gw`/`genshin_v34`) 为无角色贴图的着色器球模板冒烟测试，仅用于节点管线连通性验证。*</sub> | <img src="./tests/visual/golden/lookdev.png" width="210" alt="TSL-PBR-NPR lookdev" /> <img src="./tests/visual/golden/pbr04.png" width="210" alt="TSL-PBR-NPR pbr04" /><br><img src="./tests/visual/golden/pbr07.png" width="210" alt="TSL-PBR-NPR pbr07" /> <img src="./tests/visual/golden/pbr05.png" width="210" alt="TSL-PBR-NPR pbr05" /><br><sub>*`lookdev` 金属下半球死黑、`pbr04` 第3列斑马条纹撕裂、`pbr07` 蓝球 90° 象限撕裂、`pbr05` 绒面发黑斑驳*</sub> |

### 4. 当前 Top 5 视觉差距红榜（以视觉 QA 8.5 分为及格线，当前综合 3.5/10）

1. **轮廓线“虚线蚁咬”与 Depth Rim 缺失（2.5/10）**：即便在纯灰模 `lt05-gray.png` 中发丝与轮廓仍大面积出现虚线断层（描边外扩/深度偏移缺陷），且 `lt01-neon`/`lt07-back` 缺乏干净的二游屏幕空间边缘光。
2. **面部 `az=90°` 中线硬劈裂与眼部脏污（3.5/10）**：正侧光时 Face SDF/法线镜像翻转不连续导致脸上出现刀切般垂直分界线；近景眼白泛粉、透视刘海与眉毛表现不稳。
3. **PBR 材质破损与金属下半球死黑（3.5/10）**：`pbr04` 清漆局部斑马撕裂、`pbr07` 透射蓝球 90° 象限撕裂、`pbr05` 绒面黑斑；`pbr01/02/06` 金属球下半球缺乏环境反射（对照 Blender Cycles OptiX Row 1）。
4. **眼部材质自动分类漏检 & 发丝块状锯齿（3.5/10）**：`lt08-debug11.png` 实测 `iris(4)`、`eyeHighlight(6)`、`brow(7)` 均为 `0 px`（全并入 `eye(5)`），导致眼球视差焦散与眼部高光 Selective Bloom 实际上处于空转状态；发丝天使环呈块状锯齿。
5. **能量守恒与后处理失衡（3.5/10）**：`StylizedPhysicalLightingModel` 覆盖 `directDiffuse` 时丢弃原生 Fresnel/Sheen 能量补偿，Bloom 把白色 UI 标签吹爆却未点亮霓虹高光。详细代码级根因与修复清单见 [docs/AUDIT_CODEX.md](./docs/AUDIT_CODEX.md) 与 [docs/AUDIT_VISUAL_QA_CODEX.md](./docs/AUDIT_VISUAL_QA_CODEX.md)。

---

## 快速开始与实现状态

```bash
npm install
npm run assets     # 下载测试角色与 HDRI 到 public/assets（约 60 MB，不入库）
npm run dev        # 打开终端里显示的地址
npm test           # 数学与资产单测
npm run test:gpu   # 真实 WebGPU 渲染 + HDR 读回门禁（需要 playwright；可加套件名只跑一部分）
npm run test:visual  # NVIDIA FLIP 视觉回归（先 pip install -r tests/visual/requirements.txt）
npm run compress     # KTX2 + Meshopt，输出 public/assets/compressed，不动原文件
node scripts/export-face-template.mjs pixiv-sample 2048   # 导出脸部绘制模板（面板里也有按钮）
```

URL 参数：`?mode=lookdev`（标定场）、`?model=seed-san`、`?preset=noon|classic|rim|back|neon`、`?forceWebGL=1`、`?sdf=/xx.png`（换脸部阴影图）、`?sdf=none`（强制程序化）、`?mode=pbr&asset=ClearCoatTest`（Khronos 材质校准资产，文件名见 `public/assets/pbr`）。

**手绘 Face SDF**：导出模板后在正投影脸上画灰度图，值 = 该点刚变暗时主光偏离正面的角度（白 = 180°，也可选 90° 制），按光从**图像左侧**来画，另一侧自动镜像。面板“脸部阴影 SDF”可直接导入预览，支持反相和左右翻转。

**更新 FLIP 基线**：`npm run test:visual -- --update`，逐张看过再提交。同环境门槛 Mean ≤ 0.015、P95 ≤ 0.05、Max ≤ 0.25；换硬件或驱动用 `--cross`。

| 模块 | 状态 |
| :--- | :--- |
| 工程地基、`compat.ts` 隔离层、多 Pass 物理分离管线、WebGL2 降级 | ✅ |
| Stylized PBR（GGX / Sheen / Clearcoat / 暗部保底 / GI 均一化） | ✅ |
| Face SDF、Kajiya-Kay、刘海投影、透视刘海、眼球视差焦散、描边、Depth Rim、GT Tonemap、Selective Bloom | ✅ |
| 角色自动分类、头部轴校准、平滑法线、去透视、眨眼 / 呼吸 / 视线 / SpringBone | ✅ |
| 5 套 TOD、标定场、12 项 Debug View、调参面板 | ✅ |
| 2D Ramp LUT、发梢双 Pass、薄纱双 Pass、角色自阴影 | ✅ |
| 手绘 Face SDF 导入 / 模板导出（pixiv 示例与 Seed-san 自带一张，其余角色用程序化阈值场） | ✅ |
| KTX2 / Meshopt 压缩：几何与 VRM 数据无损，角色贴图显存 -75% | ✅ 仅脚本，默认仍加载原模型 |
| 性能面板：按 Pass 的 GPU 耗时、DrawCall、三角形、贴图显存 | ✅ |
| PBR 底座 PBR-01~08：能量守恒、镜像法线、AO、清漆、绒面、各向异性、透射、投影耦合（`npm run test:gpu -- pbr`） | ✅ |
| DrawCall ≤ 60 / 角色（含阴影与后处理） | ✅ 51 / 52 / 56 |
| NVIDIA FLIP 基线（27 视图，LT-01~08、PBR 资产 + WebGL2）、GitHub Actions | ✅ |
| 上下界基准：下界仅留作 CI 底线；上界（Blender Cycles OptiX + 社区二游渲染对比）已挂入首页并建档至 [BENCHMARK.md](./BENCHMARK.md) | ✅ 上界对照已就位，持续逼近 |
| 真机帧率与 GPU 预算（VERIFICATION 5.2） | ✅ Colab Tesla T4 真硬件 WebGPU 实测：1080p 单角色 **89–106 GPU FPS**（9.4–11.2ms，`post` 占 ~46%），10/10 GPU 套件 PASS，26/27 `--cross` FLIP PASS |
| AI 贴图（nano banana 3）| 实测结论见 [tests/nano](./tests/nano/README.md)；发梢、睫毛、蕾丝测试件与两张 SDF 已接入 |

**实现与下文蓝图不同的地方**（蓝图照抄会出错，以代码为准）：

1. 4.3 的漫反射缺 `1/π`，且用了 `diffuseColor`；应为 `lightColor/π × diffuseContribution`，否则过曝约 3 倍、金属多出漫反射。
2. 后处理里不能用 `cameraNear / cameraFar / cameraViewMatrix`：它们指向全屏四边形的相机，Depth Rim 会静默失效。
3. 原语 6 的 `M_light` 在正背光时恒为 0，需按背光程度放宽。
4. 原语 7 逐通道 GT 在 E=4 时色相最多偏 39°，达不到 VERIFICATION 4.3 的 12° 门禁；改为 90% 保色相缩放 + 10% 逐通道。
5. 野生模型没有发丝切线，天使环改用头部球面法线推导切线。
6. VRM 常按部件各带一份 skin，直接画会超 DrawCall 预算；投影体与同贴图描边按并集骨架合批（`mergeParts.ts`），画面不变。
7. 漆皮的清漆层靠抬高 F0（0.04→0.12）变亮，不能直接乘增益：掠射处反射会超过入射光。
8. 透射不能用 three 自带的背景抓取：半透明 Pass 的目标里没有不透明物体。改由管线生成带 mip 的背景快照，场景里没有透射材质时不渲染。玻璃看不到另一块玻璃（只采样不透明画面）。

测试角色：VRM1_Constraint_Twist_Sample © 2022 pixiv Inc.；Seed-san © VirtualCast, Inc.。HDRI：Poly Haven（CC0）。材质校准资产：Khronos glTF Sample Assets（CC-BY 4.0 / CC0，DragonAttenuation 为 Stanford Graphics Library 条款）。其中 `tests/visual/golden` 截图用到 MetalRoughSpheres（© 2017）、NormalTangentMirrorTest（© 2018）、ClearCoatTest（© 2020），作者 Ed Mackey / Analytical Graphics, Inc.，CC-BY 4.0；CompareSheen、AnisotropyStrengthTest、TransmissionTest 为 CC0（Khronos 与 glTF 标志是 Khronos Group 的商标，不在许可内）。

---

> **适用版本与目标**：基于 **Three.js r175–r183+**（`three/webgpu` + `three/tsl` + `RenderPipeline`），面向对标《鸣潮》《明日方舟：终末地》《崩坏：星穹铁道》《绝区零》视觉标准的 Web 端次世代二游角色渲染。
>
> **核心结论先行**：
> 1. **路线选择**：不要照搬 VRChat 生态的 Uber-Shader（`lilToon` / `Poiyomi`），也不要在 Web 端硬啃纯手绘重人工的传统赛璐璐；**“头部强 NPR（防崩坏 + 立绘颜值）+ 服饰/身体 Stylized PBR（材质贵气感 + 环境融合）”** 是 WebGPU + Three.js TSL 综合画质、开发成本与资产工业化的绝对最优解。
> 2. **工程起点**：**底座 70% 白嫖 Three.js TSL 官方**（`MeshPhysicalNodeMaterial` / `PhysicalLightingModel` + `pass()` / `mrt()` + `bloom()`），**灵魂 30% 用纯 TSL `Fn()` 原生重写业界 7 大最刁纯数学原语**（总计不到 400 行核心节点代码），参数与配色直接抄 4 个成熟开源标杆的实测黄金默认值。

---

## 一、全网开源宝库“借鉴矩阵”：能借鉴什么？重心在哪？扔掉什么？

目前（2026）WebGPU + TSL 生态尚未出现一个“开箱即用的二游级 PBR-NPR 完整开源库”。正确的做法是**精准拆解全网 12 大标杆项目，只取其最强模块，彻底扔掉历史包袱**：

| 标杆项目 / 仓库 | 生态 / 后端 | 借鉴重心（1句话定位） | ✅ 精准借鉴 / 直接抄什么 | ❌ 必须扔掉的包袱与坑 |
| :--- | :--- | :--- | :--- | :--- |
| **[pixiv/three-vrm](https://github.com/pixiv/three-vrm)**<br>(`MToonNodeMaterial`) | Three.js r174+<br>**WebGPU / TSL** | **TSL 节点架构与 WebGPU 蒙皮/描边范本** | 1. `MToonLightingModel` 继承 `LightingModel` 的职责分离写法；<br>2. 在 `setupPosition()` 消费变形后 `positionLocal` 做描边（天然兼容 Skinning + MorphTarget）；<br>3. **`giEqualizationFactor`（GI 均一化因子）** 防止 IBL 把脸照脏。 | 天花板偏低（无 Face SDF、无 Depth Rim、无 Kajiya-Kay、无 PBR-NPR 混合），不要照搬其 MToon 1.0 全部光照公式。 |
| **[ColinLeung-NiloCat/UnityURPToonLitShaderExample](https://github.com/ColinLeung-NiloCat/UnityURPToonLitShaderExample)**<br>（及商业版 NiloToonURP） | Unity URP | **工业级防炸默认值与视空间描边数学** | 1. 极简二段光照 `smoothstep(mid±soft)`；<br>2. `_IndirectLightMinColor` 暗部防死黑保底；<br>3. `NiloOutlineUtil.hlsl`（FOV/距离非线性描边等宽）与 `NiloZOffset.hlsl`（投影深度防穿模）；<br>4. 商业版思路：逐角色去透视畸变（Perspective Removal）。 | URP `CBUFFER` 与宏样板；开源示例版省略了 SDF/发丝高光/Depth Rim，不可直接当最终画质。 |
| **[stalomeow/StarRailNPRShader](https://github.com/stalomeow/StarRailNPRShader)**<br>（及 [UnityGenshinToonShader](https://github.com/kaze-mio/UnityGenshinToonShader)） | Unity URP | **米家系二游灵魂参数与冷暖 Ramp 配色** | 1. 冷暖双 Ramp 阴影配色逻辑；<br>2. 双通道 Face SDF 与头部朝向注入思路；<br>3. 角色专属 Bloom Clamp（防糊脸）与 Depth Rim 默认阈值区间。 | **强绑定米家解包私有贴图（ILM / 8行 Ramp Atlas）**，无百人美术团队手绘 LightMap 强抄必炸；SRP 复杂 Multi-Pass 在 Web 端带宽吃紧。 |
| **[ZaneAtega/Three-js-Anime-Shader](https://github.com/ZaneAtega/Three-js-Anime-Shader)** | Three.js r152<br>WebGL GLSL | **Three.js 坐标系下已验证的 6 个 NPR 纯数学原语与精调数值** | 1. 双通道 360° Face SDF 公式与 `0.88~1.12` 过渡区间；<br>2. GT Tonemapping 黄金参数；<br>3. 视空间 XY 描边 + Color Burn 着色；<br>4. 眼球 3 行视差、透视刘海俯仰角权重、多时段调色板。 | `ApplyMats.js` 角色硬编码特调；鸣潮私有通道（法线 B/A 藏金属度、HN/HM/HR 三段头发）；老式 Blinn-Phong + MatCap；WebGL 手动切材质多 Pass；**FBX 厘米单位魔数（需改米制）**。 |
| **[lilxyzw/lilToon](https://github.com/lilxyzw/lilToon)**<br>（及 [@mochiya/three-liltoon](https://github.com/mochiya-labs/three-liltoon)） | Unity / Three.js WebGL2 | **无 Ramp 贴图时的双阶日系阴影参数** | 1st/2nd Shadow 软硬边默认比（`0.1` vs `0.3`）；主光方向限制（防顶光恐怖阴影）；仅当你必须直接加载海量 Booth/VRM 现成贴图资产时作为兼容参考。 | VRChat 巨型 Uber-Shader 宏地狱（AudioLink/Fur/Gem 等）；为不可控暗房地图塞入的大量强行提亮兜底逻辑（破坏 PBR 环境融合）。 |
| **[poiyomi/PoiyomiToonShader](https://github.com/poiyomi/PoiyomiToonShader)** | Unity VRChat | **纯数学多层阶梯阴影思路** | Multilayer Math（无贴图多层阴影步进）与 Depth Rim 阈值参考。 | 欧美油腻审美、ThryEditor 锁材质架构，**全面排除，不要碰**。 |
| **[Unity-Technologies/com.unity.toonshader](https://github.com/Unity-Technologies/com.unity.toonshader)** (UTS2/3) | Unity | 经典三色块概念参考 | Base/1st/2nd Shade 三层色块分离直观数学。 | 时代严重滞后、默认 `Feather=0.0001` 满屏锯齿、无现代二游核心原语。 |
| **[JasonMa0012/MooaToon](https://github.com/JasonMa0012/MooaToon)** | Unreal Engine 5 | **写实 PBR 引擎融合 NPR 的天花板思路** | 球面法线修脸、现代 PBR 光照与 Kajiya-Kay 融合、支持动态抗锯齿的描边思路。 | 深度魔改 UE5/Lumen 源码，只学数学与 LookDev 理念。 |
| **[AmyangXYZ/reze-engine](https://github.com/AmyangXYZ/reze-engine)**<br>与 **[noname0310/babylon-mmd](https://github.com/noname0310/babylon-mmd)** | 原生 WGSL / Babylon WebGPU | **纯 WebGPU (WGSL) 二次元管线实战参考** | WebGPU 下的 HDR Bloom、WGSL 描边与节点编译管线设计。 | 绑定独立引擎或 Babylon/PMX 生态，仅作 WebGPU 底层对照。 |
| **[Three.js 官方 WebGPU Examples](https://github.com/mrdoob/three.js/tree/master/examples)** & **[Maxime Heckel TSL Field Guide](https://blog.maximeheckel.com/posts/field-guide-to-tsl-and-webgpu/)** | Three.js WebGPU / TSL | **最新 TSL API 权威字典** | `webgpu_lights_custom`、`webgpu_postprocessing_bloom_selective`、`webgpu_postprocessing_sobel`、TSL 节点思维与后处理顺序。 | 均为单点 Demo，需自行组装成角色管线。 |
| **[HoyoToon-Blender](https://github.com/Hoyotoon/HoyoToon-Blender)** / **[Blender-StellarToon](https://github.com/festivities/Blender-StellarToon)** | Blender | **可视化节点教科书** | 想直观理解某个 ColorBurn / 发丝 / 皮肤血色带怎么混合，看节点图比读千行 HLSL 快十倍。 | 依赖 Goo Engine 魔改节点，不可直接导出 Web。 |

---

## 二、次世代二游 PBR-NPR 架构哲学与技术边界

### 2.1 六大头部二游演进脉络：为什么全面转向 PBR-NPR？

| 代表作品 | 引擎与管线 | PBR / NPR 比例 | 招牌特征 |
| :--- | :--- | :---: | :--- |
| **《原神》** (2020) | Unity Forward 魔改 | 15% PBR / 85% NPR | ILM + 10行冷暖 2D Ramp + 经典面部 SDF + MatCap 金属，多端合批极省。 |
| **《崩坏：星穹铁道》** (2023) | Unity 深度定制 | 30% PBR / 70% NPR | 高精度面部微表情 + 升级 360° Face SDF + 独立 `StockingMap` 透肉丝袜 + 双层发丝高光。 |
| **《绝区零》** (2024) | Unity 魔改（PC 引入光追/GI） | 35% PBR / 65% NPR | 潮酷高对比硬阴影 + 清晰漆皮/皮革粗糙度 + 物理光追街区反射融合。 |
| **《鸣潮》** (2024) | UE4.26 Deferred 魔改 | **55% PBR / 45% NPR** | 移动端也上 Deferred 撑 GTAO/SSR；高精细 ARM + Normal + IDMap；TOD 动态拟合角色亮度。 |
| **《明日方舟：终末地》** (2025-2026) | Unity 底层重构 | **70% PBR / 30% NPR** | 极致工业机能材质（皮衣/钢丝绒/黑丝/湿身粗糙度变化）+ Kajiya-Kay 发丝 + 泊松 PCF Ramp 阴影。 |
| **《异环》** (2025-2026) | UE5 (Lumen + Nanite) | **65% PBR / 35% NPR** | 写实都市霓虹多光源底座 + 角色 PBR-NPR 融合，彻底消除“抠图贴纸感”。 |

### 2.2 核心技术边界：如何避免“二次元手办插头感”？

> [!IMPORTANT]
> 次世代二游 **不是**“头纯 NPR、身子纯写实 PBR”的粗暴切割！如果身体直接套写实 PBR，暗部会发黑发灰，与干净的赛璐璐脸在脖子处瞬间穿帮。

真正的边界是 **“头部强 NPR + 身体/服饰 Stylized PBR（漫反射 NPR 化，高光/反射 PBR 化）”**：
1. **Diffuse（漫反射）全员 NPR 化**：利用 `Half-Lambert` + **Ramp LUT / Smoothstep** 压缩暗部对比度，向暗部注入冷紫/暖红等高饱和色相偏移，并加入 **Terminator 明暗交界线 SSS 血色带**。
2. **Specular & IBL（高光与环境反射）按材质 PBR 分流**：
   - **金属 / 硬表面 / 皮革**：保留 Three.js 原生 **GGX** 微表面 BRDF 与 PMREM 环境反射，可选对 `D_GGX` 施加轻微 `smoothstep` 锐化，兼具 3A 质感与二次元利落笔触；
   - **丝袜 / 丝绒 / 针织**：采用 **Charlie Sheen**（SIGGRAPH 2017，Three.js `MeshPhysicalNodeMaterial` 原生支持 `sheen`）+ `pow(1 - NdotV, p)` 透肉度渐变，零双层半透明开销实现顶级黑丝/白丝；
   - **漆皮 / 宝石 / 雨天湿身**：叠加原生 **Clearcoat** 清漆层；
   - **IBL 压制与均一化**：皮肤与哑光布料强压 Specular IBL（`0.05 ~ 0.15`），Diffuse IBL 施加 `giEqualizationFactor ≈ 0.85 ~ 0.95` 拉平方向性，融入环境色温绝不脏脸。
3. **颈部与裸露皮肤无缝衔接（根治插头感）**：
   - **法线对齐**：在 Blender 中将头部底环与颈部顶环顶点法线强制统一；
   - **色阶同源**：身体裸露皮肤与脸部**必须采样同一行 Skin Ramp**，共享相同的 SSS 血色带与低 Specular/IBL 权重。

---

## 三、WebGPU + Three.js TSL 整体渲染管线与资产规范

### 3.1 全链路渲染管线架构图

```mermaid
flowchart LR
    A["标准 glTF 2.0 (.glb) + KTX2<br/>BaseColor / Normal / ORM(A=NPR Mask)"] --> B["Pre-Pass: Hair-Only Depth<br/>(独立 Layer, colorWrite=false)"]
    B --> C["Main Forward + MRT Pass<br/>pass(scene, camera).setMRT(...)"]
    
    subgraph Materials["5类角色专用 TSL 材质"]
        M1["1. Anime_Face<br/>双通道 SDF + 刘海深度阴影"]
        M2["2. Anime_Skin<br/>同源 Skin Ramp + 低 IBL"]
        M3["3. Anime_Hair<br/>双层 Kajiya-Kay + 透视刘海"]
        M4["4. Anime_Eye<br/>切线视差 + 月牙焦散"]
        M5["5. Stylized_PBR_Cloth<br/>StylizedPhysicalLightingModel<br/>GGX + Sheen + Clearcoat"]
        M6["Outline Pass<br/>平滑法线 + 视空间 XY + ColorBurn"]
    end

    C --> Materials
    Materials --> D["MRT Outputs:<br/>output / normalView / depth / emissive"]
    D --> E["Screen-Space Depth Rim<br/>线性深度差 × 光向遮罩"]
    D --> F["Selective Bloom<br/>仅采 emissive 通道 (绝对不糊脸)"]
    E --> G["Additive Merge"]
    F --> G
    G --> H["GT Tonemapping (Uchimura)<br/>或 AgX Punchy"]
    H --> I["renderOutput() + SMAA / FXAA<br/>(规避 MSAA 深度采样冲突)"]
```

### 3.2 推荐的 Web PBR-NPR 贴图通道规范（100% 兼容 Blender / SP → glTF 2.0）

Web 端受限于首屏带宽（建议单角色总资产 `2MB ~ 6MB`，使用 **KTX2 + Basis Universal** 运行时转码 BC7/ASTC）与纹理槽位，**主材质严格控制在 3 张贴图 + 全局极小共享 LUT**：

1. **`BaseColor` (`sRGB`, 1024~2048)**：`RGB` 为去死黑阴影的干净固有色；`A` 用于 AlphaTest / 透肉度。
2. **`Normal` (`Linear`, 1024~2048)**：服饰/金属/皮革保留 SP 烘焙微表面法线；脸部**不挂高频法线**（靠平滑法线 + SDF）。
3. **`ORM` (`Linear`, 1024, 复用 glTF 标准四通道)**：
   - `R` = **AO**（结构闭塞 + NPR 常暗权重）
   - `G` = **Roughness**（驱动 GGX / Sheen / Clearcoat）
   - `B` = **Metallic**（金属度）
   - `A` = **NPR Material ID / Mask**（零额外显存！例如 `0.0`=布料、`0.33`=皮肤/SSS、`0.66`=丝袜/Sheen、`1.0`=漆皮/Clearcoat；或做 Rim/Emissive 遮罩）。
4. **全局共享轻量辅助图（总计 `< 100 KB`）**：
   - **2D Ramp LUT**（`256×8` 无压缩 RGBA8，关闭 Mipmap，`ClampToEdge`）：每行对应一种材质的阴影梯度与交界线 SSS 血色带。
   - **双通道 Face SDF**（`512×512`，Linear `NoColorSpace`，无损 PNG / BC5，严禁 sRGB 与 JPEG/BC1 有损压缩）。
   - **通用发丝 Shift 噪声图**（`256×256` 灰度图，驱动双层 Kajiya-Kay）。

---

## 四、Three.js r175–r183+ TSL 底层核心实现蓝图

### 4.1 关键 API 与高频工程避坑（必读）

> [!WARNING]
> **Three.js r175–r183+ 四大实战避坑**：
> 1. **`PostProcessing` → `RenderPipeline`**：Three.js **r183+** 已将 `PostProcessing` 正式更名为 `THREE.RenderPipeline`（旧名保留兼容但标记 deprecated）。
> 2. **MSAA 与 Depth Texture 冲突**：WebGPU 硬件 MSAA 下深度缓冲不可线性 Resolve，且回退 WebGL2 时 `PassNode` 与 MSAA+Depth 存在硬限制。**重度依赖 Depth Rim / Sobel 的二次元管线，建议关闭主 Pass 硬件 MSAA，在末端使用 `renderOutput()` + `fxaa()` / `smaa()`**。
> 3. **ToneMapping 与 sRGB 顺序**：`RenderPipeline` 默认在最末端自动做 ToneMapping + sRGB。若要挂载自定义 **GT Tonemapping** 或在末端跑 `fxaa()`，**必须设置 `renderPipeline.outputColorTransform = false`**，在 GT Tonemap 之后再手动调 `renderOutput()`（或编码 sRGB）再喂给 `fxaa()`。
> 4. **Outline 必须基于变形后坐标**：参照 `MToonNodeMaterial`，描边外扩写在 `setupPosition(builder)` 中消费 **`positionLocal` / `normalLocal`**（而非 `positionGeometry`），才能无缝兼容 `SkinnedMesh` 与表情 `MorphTarget`。

### 4.2 推荐工程目录结构

```text
src/tsl-npr/
├── lighting/
│   └── StylizedPhysicalLightingModel.js   # 继承 PhysicalLightingModel（核心底座）
├── nodes/                                 # 7大纯数学 TSL Fn() 原语（零角色耦合）
│   ├── toonRamp.js                        # 2D Ramp LUT + Terminator SSS 血色带
│   ├── faceSdf.js                         # 双通道 360° Face SDF + fwidth 抗锯齿
│   ├── hairKajiyaKay.js                   # 双层 Kajiya-Kay + 视角俯仰流向补偿
│   ├── eyeParallax.js                     # 房水折射切线视差 + 反光向月牙焦散
│   ├── ssBangsShadow.js                   # 独立 Hair Depth 屏幕空间刘海投影
│   ├── ssDepthRim.js                      # 屏幕空间深度边缘光（米制单位）
│   ├── outline.js                         # 视空间 XY 归一化外扩 + NiloZOffset + ColorBurn/HSV
│   └── gtTonemap.js                       # Hajime Uchimura GT Tonemapping
├── materials/                             # 面向标准 glTF 的 5 类通用材质工厂
│   ├── createStylizedPBRMaterial.js       # 服饰/金属/丝袜/漆皮
│   ├── createAnimeFaceMaterial.js         # 脸部（SDF + 刘海阴影）
│   ├── createAnimeSkinMaterial.js         # 身体裸露皮肤（与脸同源 Ramp）
│   ├── createAnimeHairMaterial.js         # 头发（Ramp + 双层 Kajiya-Kay + 透视刘海）
│   └── createAnimeEyeMaterial.js          # 眼球（视差 + 焦散 + 独立高光）
└── pipeline/
    └── createAnimeRenderPipeline.js       # Hair Depth PrePass + MRT + DepthRim + SelectiveBloom + GT
```

### 4.3 核心底座 TSL 代码蓝图：`StylizedPhysicalLightingModel`

```js
import * as THREE from 'three/webgpu';
import {
  PhysicalLightingModel,
  normalView,
  diffuseColor,
  uniform,
  float,
  vec3,
  smoothstep,
  mix,
  max,
  abs,
  clamp,
  texture,
  vec2,
} from 'three/tsl';

export class StylizedPhysicalLightingModel extends PhysicalLightingModel {
  constructor(options = {}) {
    super(
      options.clearcoat ?? false,
      options.sheen ?? false,
      options.iridescence ?? false,
      options.anisotropy ?? false,
      options.transmission ?? false,
      options.dispersion ?? false
    );
    this.rampMap = options.rampMap ?? null;
    this.rampRowV = options.rampRowV ?? uniform(0.5);
    this.celMidPoint = options.celMidPoint ?? uniform(0.0);
    this.celSoftness = options.celSoftness ?? uniform(0.05);
    this.shadowTint = options.shadowTint ?? uniform(new THREE.Color('#9aa4c8'));
    this.indirectMin = options.indirectMin ?? uniform(new THREE.Color(0.15, 0.15, 0.18));
    this.giEqualization = options.giEqualization ?? uniform(0.9);
    // Terminator SSS 血色带参数
    this.sssColor = options.sssColor ?? uniform(new THREE.Color('#e87860'));
    this.sssWidth = options.sssWidth ?? uniform(0.08);
    this.sssStrength = options.sssStrength ?? uniform(0.35);
  }

  direct({ lightDirection, lightColor, reflectedLight }, builder) {
    // 1. 先让父类计算标准 PBR（我们保留它的 directSpecular：GGX/Sheen/Clearcoat）
    const prevDiffuse = reflectedLight.directDiffuse.toVar();
    super.direct({ lightDirection, lightColor, reflectedLight }, builder);

    // 2. 撤销物理 Lambert directDiffuse，替换为 NPR 漫反射（Ramp 或 Smoothstep）
    const dotNL = normalView.dot(lightDirection);
    const halfLambert = dotNL.mul(0.5).add(0.5);

    let diffuseTerm;
    if (this.rampMap) {
      diffuseTerm = texture(this.rampMap, vec2(clamp(halfLambert, 0.01, 0.99), this.rampRowV)).rgb;
    } else {
      const litFactor = smoothstep(
        this.celMidPoint.sub(this.celSoftness),
        this.celMidPoint.add(this.celSoftness),
        dotNL
      );
      diffuseTerm = mix(this.shadowTint, vec3(1.0), litFactor);
    }

    // 3. 明暗交界线 Terminator SSS 血色带
    const sssBand = clamp(
      float(1.0).sub(abs(dotNL.sub(this.celMidPoint)).div(max(this.sssWidth, 0.001))),
      0.0,
      1.0
    );
    const styledDiffuse = mix(diffuseTerm, diffuseTerm.mul(this.sssColor), sssBand.mul(this.sssStrength));

    // 覆写 directDiffuse，保留 super.direct() 算出的物理 directSpecular！
    reflectedLight.directDiffuse.assign(
      prevDiffuse.add(diffuseColor.rgb.mul(lightColor).mul(styledDiffuse))
    );
  }

  indirect(builder) {
    super.indirect(builder); // 内部自动调用 ambientOcclusion(builder)
    const { reflectedLight } = builder.context;
    // 4. 暗部防死黑保底（NiloToon 铁律）
    reflectedLight.indirectDiffuse.assign(
      max(reflectedLight.indirectDiffuse, diffuseColor.rgb.mul(this.indirectMin))
    );
  }
}
```

### 4.4 WebGPU + TSL `RenderPipeline`（MRT Selective Bloom + GT Tonemap + FXAA）

```js
import * as THREE from 'three/webgpu';
import { pass, mrt, output, emissive, normalView, renderOutput } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { gtTonemapNode } from '../nodes/gtTonemap.js';
import { ssDepthRimNode } from '../nodes/ssDepthRim.js';

export function createAnimeRenderPipeline(renderer, scene, camera) {
  const renderPipeline = new THREE.RenderPipeline(renderer); // r183+; r170-r182 用 PostProcessing
  renderPipeline.outputColorTransform = false; // 接管末端色彩变换，保证 GT Tonemap → sRGB → FXAA 顺序正确

  const scenePass = pass(scene, camera);
  scenePass.setMRT(mrt({
    output: output,
    normal: normalView,
    emissive: emissive, // 脸部与白衣强制 emissive=0，仅眼高光/金属超额高光/特效写入
  }));

  const sceneColor   = scenePass.getTextureNode('output');
  const sceneNormal  = scenePass.getTextureNode('normal');
  const sceneEmissive = scenePass.getTextureNode('emissive');
  const viewZNode    = scenePass.getViewZNode();

  // 1. 屏幕空间深度边缘光（基于线性深度与视空间法线）
  const rimContribution = ssDepthRimNode({ sceneNormal, viewZNode /*, lightDir, params... */ });

  // 2. Selective Bloom（仅对 emissive 通道泛光，物理层面 100% 不糊脸）
  const bloomPass = bloom(sceneEmissive, 0.38, 0.4, 0.1);

  // 3. 合成 HDR → GT Tonemapping → Linear-to-sRGB → FXAA
  const hdrCombined = sceneColor.add(rimContribution).add(bloomPass);
  const tonemapped  = gtTonemapNode(hdrCombined);
  const displayLDR  = renderOutput(tonemapped);

  renderPipeline.outputNode = fxaa(displayLDR);
  return renderPipeline;
}
```

---

## 五、7 大工业级“最刁纯数学原语”公式全解

### 原语 1：双通道 360° Face SDF（彻底消灭侧逆光跳变与脏脸）

* **权威出处**：米哈游（Unite 2018 / GDC 2021）与《崩铁》《鸣潮》标配方案。
* **核心公式**：
  每帧从头部骨骼世界矩阵提取单位正交基 $\mathbf{F}$（前）、$\mathbf{R}$（右）、$\mathbf{U}$（上），将主光 $\mathbf{L}$ 投影到头部水平面并用 $\arccos$ 线性化角度：
  $$\mathbf{L}_h = \text{normalize}\big(\mathbf{L} - (\mathbf{L}\cdot\mathbf{U})\mathbf{U}\big), \qquad t = \frac{\arccos(\text{clamp}(\mathbf{F}\cdot\mathbf{L}_h, -1, 1))}{\pi} \in [0, 1]$$
  双通道采样（$R$ 管前光 $0^\circ\sim 90^\circ$，$G/A$ 管侧背光 $90^\circ\sim 180^\circ$），并在中轴线 $R_{\text{dot}} = \mathbf{R}\cdot\mathbf{L}_h$ 过零点做平滑跨零混合消灭翻转闪烁：
  $$w_{\text{back}} = \text{smoothstep}(0.45, 0.55, t), \qquad s_L = \text{mix}(\text{SDF}(u,v).r, \text{SDF}(u,v).g, w_{\text{back}})$$
  $$s_R = \text{mix}(\text{SDF}(1-u,v).r, \text{SDF}(1-u,v).g, w_{\text{back}}), \qquad s_{\text{final}} = \text{mix}(s_L, s_R, \text{smoothstep}(-\delta, \delta, R_{\text{dot}}))$$
  配合导数抗锯齿（防鼻梁细影狗牙）与耳朵遮罩（耳朵退回传递法线 Lambert）：
  $$w_{\text{aa}} = \max(w_{\text{base}}, 0.75 \cdot \text{fwidth}(s_{\text{final}})), \qquad \text{FaceLit} = \text{smoothstep}(t_{\text{adj}} - w_{\text{aa}}, t_{\text{adj}} + w_{\text{aa}}, s_{\text{final}})$$
* **避坑要点**：SDF 贴图**严禁 sRGB**（必须 `NoColorSpace`）、**严禁有损压缩**（用无损 PNG 或 BC5）；生成工具推荐 Blender 插件 `Quick SDF Paint` 或脚本 `sdf_shadow_threshold_map`。

---

### 原语 2：双层 Kajiya-Kay 头发天使环 + 视角俯仰流向补偿

* **权威出处**：Kajiya & Kay (SIGGRAPH 1989) + Thorsten Scheuermann (ATI, GDC 2004)。
* **核心公式**：
  引入视角俯仰补偿 $p = \mathbf{V}\cdot\mathbf{U}_{\text{head}}$ 防止俯视头顶死白；切线 $\mathbf{T}$ 沿发根→发梢偏移并叠加噪声：
  $$\Delta_{\text{pitch}} = \text{clamp}(p, -0.7, 0.7)\cdot k_{\text{pitch}}, \qquad A_{\text{top}} = 1 - \text{smoothstep}(0.65, 0.95, p)$$
  $$\mathbf{T}_i = \text{normalize}\Big(\mathbf{T} + \mathbf{N}\cdot\big(s_i + c_i(\text{ShiftTex}.r - 0.5)k_{\text{shift}} + \Delta_{\text{pitch}}\big)\Big)$$
  半视角锁定 $\mathbf{H}' = \text{normalize}(\text{mix}(\mathbf{L}, \mathbf{V}, \alpha_{\text{lock}}) + \mathbf{V})$ 保证任意光照角度天使环不消失：
  $$\text{StrandSpec}(\mathbf{T}', \mathbf{H}', e) = \left(\sqrt{\max(0, 1 - (\mathbf{T}'\cdot\mathbf{H}')^2)}\right)^e$$
  Primary（锐利白亮 `e1=96, s1=-0.08`）+ Secondary（宽幅发色散射 `e2=28, s2=+0.20`），再过一次 `smoothstep` 卡通硬边化，可选叠 Marschner TT 逆光透射项 $\text{pow}(\text{saturate}(-\mathbf{L}\cdot\mathbf{V}), 4)\cdot\text{Albedo}$。

---

### 原语 3：独立 Hair Depth 刘海投影 + 透视刘海（眉眼穿透）

* **刘海投影（WebGPU TSL 最干净架构）**：
  将刘海置于独立 Layer，Pre-Pass 仅写 `DepthTexture`（`colorWrite: false`）。在脸部片元按主光视空间方向偏移 `screenUV` 并做**上下界双门控深度比对**（下界防粉刺，上界防后脑勺误投影）：
  $$\Delta \mathbf{uv} = \text{OffsetWorld}\cdot\frac{P_{11}}{Z_{\text{view}}}\cdot\begin{pmatrix} \mathbf{L}_{\text{view}}.x / \text{aspect} \\ \mathbf{L}_{\text{view}}.y \end{pmatrix}, \qquad \Delta Z = Z_{\text{view}} - Z_{\text{hair}}(\mathbf{uv} + \Delta\mathbf{uv})$$
  $$\text{HairShadow} = 1 - \text{smoothstep}(b_{\min}, b_{\min}+w_z, \Delta Z)\cdot\big(1 - \text{smoothstep}(b_{\max}-w_z, b_{\max}, \Delta Z)\big)$$
  $$\text{CombinedFaceLit} = \min(\text{FaceSDFLit}, \text{HairShadow}) \quad \text{(绝不直接乘法叠黑！)}$$
* **透视刘海（See-Through Bangs）**：
  将眉眼单独渲染至 `EyeOverlay` RT（或用 Stencil），在刘海片元按视角俯仰权重与 HET 遮罩混合：
  $$w_{\text{angle}} = \text{smoothstep}(0.25, 0.65, \mathbf{V}\cdot\mathbf{F})\cdot\big(1 - \text{smoothstep}(0.60, 0.85, |\mathbf{V}\cdot\mathbf{U}|)\big)$$
  $$\alpha_{\text{seeThrough}} = \alpha_{\text{base}}\cdot M_{\text{HET}}\cdot w_{\text{angle}}$$

---

### 原语 4：眼球房水折射视差 + 反光向月牙焦散

* **核心公式**：
  房水折射率 $\text{IOR} = 1.336$（$\eta \approx 0.7485$），将折射视线转入切线空间（$\mathbf{B} = (\mathbf{N}\times\mathbf{T})\cdot\text{tangent.w}$ 兼容左右眼镜像 UV）：
  $$\mathbf{V}_t = \text{TBN}^T \cdot \big(-\text{refract}(-\mathbf{V}, \mathbf{N}, \eta)\big), \qquad h(r) = \text{saturate}(1 - r^2)\cdot\text{step}(r, 1.0)$$
  $$\mathbf{uv}_{\text{iris}} = \mathbf{uv} - \frac{\mathbf{V}_t.xy}{\max(\mathbf{V}_t.z, 0.30)}\cdot h(r)\cdot s_{\text{depth}} \quad (s_{\text{depth}} \approx 0.05)$$
  **反光向月牙焦散**（光线从上方射入聚焦于下半月虹膜）：
  $$\text{Caustic} = \text{pow}\Big(\text{saturate}\big(-\text{normalize}(\mathbf{uv}_{\text{iris}}-\mathbf{c})\cdot\text{normalize}(\mathbf{L}_t.xy+\epsilon)\big),\ 2.5\Big)\cdot M_{\text{ring}}$$
  **关键细节**：角膜星光高光（Catchlight）严禁使用偏移后的 $\mathbf{uv}_{\text{iris}}$，必须画在未偏移外表面营造玻璃悬浮感；眼球**绝不接收 Face SDF 阴影**，仅保留柔和上眼睑 AO。

---

### 原语 5：平滑法线 + 视空间 XY 归一化描边 + NiloZOffset + Color Burn

* **权威出处**：Arc System Works (GDC 2015) + NiloCat (`NiloOutlineUtil.hlsl` / `NiloZOffset.hlsl`)。
* **四大核心步骤**：
  1. **角度加权平滑法线（防硬边裂开）**：按空间哈希焊点，以三角形顶角 $\theta$ 为权重累加面法线并存入独立 `BufferAttribute('aSmoothNormal', 3)`（在 TSL 中走同一套蒙皮矩阵）或转入切线空间八面体编码。
  2. **视空间 XY 外扩 + 非线性等宽 Clamp**：
     $$\hat{\mathbf{n}}_{xy} = \text{normalize}(\mathbf{n}_{vs}.xy + \epsilon), \qquad f_{\text{dist}}(d) = \text{clamp}(d^{0.5}, 0.35, 3.5)$$
     结合垂直 $\text{FOV}_{\text{deg}} = 2\arctan(1/P_{11})\cdot\frac{180}{\pi}$ 补偿，拉远不糊黑团、贴脸不爆粗。
  3. **NiloZOffset 投影深度覆写（防鼻梁/手指黑斑穿插）**：
     保持 `clipPos.xy` 和 `clipPos.w` 不变，仅推远 `clipPos.z`：
     $$z'_{vs} = -clipPos.w - \Delta z, \qquad clipPos.z_{\text{new}} = (z'_{vs} P_{22} + P_{23})\cdot\frac{clipPos.w}{-z'_{vs}}$$
  4. **Color Burn / HSV 提纯压暗（告别死黑脏边）**：
     $$\mathbf{C}_{\text{burn}} = \text{saturate}\left(1 - \frac{1 - \mathbf{C}_{\text{base}}}{\max(\mathbf{C}_{\text{base}}, \epsilon)}\right)$$
     或转 HSV 提饱和（$k_S \in [1.15, 1.35]$）+ 压明度（$k_V \in [0.22, 0.38]$，皮肤放宽至 `0.45`）。

---

### 原语 6：Screen-Space Depth Rim（淘汰传统菲涅尔）

* **为什么淘汰 `1 - NdotV`**：传统菲涅尔依赖曲面曲率，在脸颊/胸口大片发白油腻，在平直飘带/衣领失效。
* **核心公式**：
  $$\Delta \mathbf{uv} = \text{normalize}(\mathbf{n}_{vs}.xy + \epsilon)\cdot\frac{W_{\text{rim}}}{\text{Resolution}_{xy}}\cdot\text{clamp}\left(\frac{2.5}{Z_{\text{eye}}}, 0.4, 1.6\right)^{0.5}$$
  $$M_{\text{depth}} = \text{smoothstep}(T_{\text{low}}, T_{\text{high}}, Z_{\text{eye}}(\mathbf{uv}+\Delta\mathbf{uv}) - Z_{\text{eye}}(\mathbf{uv}))$$
  $$M_{\text{light}} = \text{smoothstep}(-0.1, 0.35, \mathbf{N}_{ws}\cdot\mathbf{L}_{ws}), \qquad \mathbf{C}_{\text{rim}} = M_{\text{depth}}\cdot M_{\text{light}}\cdot M_{\text{mat}}\cdot\mathbf{C}_{\text{light}}\cdot I_{\text{rim}}$$
* **WebGPU 避坑**：注意 WebGPU 纹理原点在左上角，确认 `screenUV` 的 Y 轴方向避免“头顶没光下巴闪”；优先使用低频/平滑法线计算偏移防断裂；可做 2-Tap 软化消锯齿。

---

### 原语 7：GT Tonemapping（Uchimura）+ MRT Selective Bloom

* **权威出处**：Hajime Uchimura (Polyphony Digital, CEDEC 2017)。
* **为什么不用 ACES**：ACES Filmic 会把高饱和**蓝发偏成紫/品红、红/橙色偏黄、白皙肤色压灰发闷**。二次元首选 **GT Tonemapping**（原画色板 1:1 还原）或 **AgX Punchy**（强霓虹光效零色偏白芯）。
* **GT Tonemapping 完整解析公式**：
  $$l_0 = \frac{(P-m)l}{a},\quad S_0 = m+l_0,\quad S_1 = m+a l_0,\quad C_2 = \frac{aP}{P-S_1},\quad C_P = -\frac{C_2}{P}$$
  $$w_0 = 1 - \text{smoothstep}(0, m, x),\quad w_2 = \text{step}(S_0, x),\quad w_1 = 1 - w_0 - w_2$$
  $$f_{\text{GT}}(x) = \left[m\left(\frac{x}{m}\right)^c + b\right]w_0 + \big[m + a(x-m)\big]w_1 + \big[P - (P-S_1)e^{C_P(x-S_0)}\big]w_2$$
* **Selective Bloom 绝对不糊脸铁律**：
  1. 通过 WebGPU **MRT `emissive` 独立通道**隔离 Bloom 源，脸部皮肤与白衣强制写 `0`；
  2. 脸部输出加 **Luminance Clamp**（$Y_{\max} \in [0.88, 0.96]$，保色相不变仅压亮度上限）；
  3. 严格执行管线顺序：`Linear HDR Lighting` → `Face Clamp` → `MRT Selective Bloom` → `GT / AgX Tonemap` → `sRGB` → `FXAA/SMAA`。

---

## 五（续）、PBR 微表面底座与 4 大隐藏深水模块（全量补完）

### 模块 A：Multi-Scattering GGX + Specular AA + 5 大高阶 glTF PBR 扩展

1. **Multi-Scattering GGX 能量补偿（Fdez-Agüera 2019）**：
   * Three.js r186 `PhysicalLightingModel` 内部通过 Split-Sum 拟合 `DFGApprox` 自动计算多重散射补偿 $F_{ms}E_{ms}$，保证高粗糙度金属不发黑发脏。
   * **覆写铁律**：继承 `PhysicalLightingModel` 时必须向 `super(...)` 透传全部 8 个布尔开关（`clearcoat, sheen, iridescence, anisotropy, transmission, dispersion, retroreflection, diffuseRoughness`），严禁跳过 `super.start()` / `super.finish()`；覆写 `direct()` 仅改 `directDiffuse`，**绝不把 NPR Ramp 乘到 `directSpecular` 或破坏 `indirectSpecular` 多重散射**。
2. **100% 能量守恒的 Dual-Lobe Stylized GGX（金属/漆皮二次元高光核）**：
   $$D_{\text{stylized}}(\alpha) = (1 - w)\cdot D_{\text{GGX}}(\alpha) + w\cdot D_{\text{GGX}}(\alpha\cdot\gamma), \quad w \in [0.15, 0.30],\ \gamma \in [0.35, 0.55]$$
   两个子波瓣各自归一化，凸组合天然 100% 能量守恒，同时永远只调制 $D$，不改 $F_{\text{Schlick}}$ 与 $V_{\text{Smith}}$。
3. **Geometric Specular AA（Kaplanyan & Hill 2016，根治远景金属扣/拉链闪烁）**：
   Three.js 内置 `getGeometryRoughness` 仅看几何法线，看不到 Normal Map 高频细节。必须在 $\alpha^2$ 域对法线贴图扰动后的 `normalWorld` 求屏幕导数方差（**WGSL 铁律：`dFdx/dFdy` 必须在一致性控制流中调用，严禁放进像素条件分支**）：
   $$\sigma^2 = \sigma_s\big(\|\partial_x \mathbf{N}_w\|^2 + \|\partial_y \mathbf{N}_w\|^2\big), \quad r_{\text{aa}} = \big(\text{saturate}(r^4 + \min(2\sigma^2, \tau))\big)^{1/4}$$
   黄金参数：$\sigma_s \in [0.15, 0.25]$，$\tau \in [0.18, 0.25]$。
4. **5 大高阶 glTF 2.0 PBR 扩展与 r186 TSL 节点**：
   * **Clearcoat**（漆皮/陶瓷）：`clearcoatNode` / `clearcoatRoughnessNode` / `clearcoatNormalNode`（必须 View Space，经 `normalMap()` 转换）。
   * **Charlie Sheen**（丝绒/黑丝）：`D_Charlie` + `V_Neubelt`（`sheenNode` / `sheenRoughnessNode`，黑丝推荐 `0.35~0.55`）。
   * **Anisotropy**（拉丝金属/缎面）：`anisotropyNode`（网格必须含 MikkTSpace `TANGENT`）。
   * **Iridescence**（珠光丝绸/镭射机能服/蝴蝶翅膀）：`iridescenceNode` / `iridescenceThicknessNode`（**避坑：厚度单位是纳米 `nm`（150~750），绝不是 `0~1`！**）。
   * **Transmission + Volume Attenuation**（宝石/水晶）：Beer-Lambert 指数吸收 $\mathbf{T}(d)=\mathbf{C}_{\text{atten}}^{d/d_{\text{atten}}}$（`thickness > 0` 才生效，且仅限小面积核心宝石，严禁用于大面积纱裙）。

### 模块 B：EV 归一化物理光照 + Frostbite Specular Occlusion + PBR 防炸红线

1. **WebGPU FP16 防溢出标尺**：真实 `100,000 lux` 太阳光在 WebGPU `rgba16float`（上限 `65504`）下会溢出 `Inf/NaN`。采用 **EV 归一化物理标尺**：主光 `DirectionalLight` `2.5~3.5`（默认 $\pi \approx 3.14$），全局 `scene.environmentIntensity = 0.45~0.75`，主辅光比 **`4:1 ~ 8:1`**，`toneMappingExposure = 1.0`。
2. **Frostbite Specular Occlusion（Lagarde & de Rousiers 2014，消灭衣领/腋下暗角环境光漏光）**：
   $$\text{SO}(N\cdot V, \text{AO}, r) = \text{saturate}\!\left(\max(N\cdot V + \text{AO}, 10^{-4})^{\exp_2(-16r - 1)} - 1 + \text{AO}\right)$$
   在自定义 `LightingModel.indirect()` 中乘入 `reflectedLight.indirectSpecular`（金属/漆皮强度 `1.0`，皮肤 `0.5~0.8`）。
3. **PBR 材质硬红线**：
   * **合法 Albedo**：绝缘体 Linear `0.04 ~ 0.85`（sRGB `50~238`，禁纯黑 `0`/纯白 `1`）；金属 $F_0$ Linear `0.50 ~ 0.98`（sRGB `180~252`）；
   * **Metalness 二值化**：严格 `0.0` 或 `1.0`，严禁大面积 `0.2~0.8` 脏灰半金属；
   * **Roughness 硬下限**：FP32 `>= 0.045`，**移动端 / FP16 WebGPU `>= 0.089`**（防 $r^4$ 下溢归零出火点）；
   * **`envMapIntensity` 分层压制**：皮肤 `0.05~0.15`、哑光布料 `0.15~0.30`、头发 `0.20~0.35`、皮革/丝绸 `0.35~0.55`、漆皮 `0.65~0.90`、金属 `0.80~1.20`。

### 模块 C：角色阴影与接触阴影全解（消灭痤疮、狗牙、双重叠黑与脚底悬浮）

1. **Hybrid Shadow Pipeline**：环境用 `CSMShadowNode`；主角配独立 **Per-Character `DirectionalLight`**（固定半径包围球 $R \approx 1.3\text{m}$ + 2048² = **`1.17 mm/texel`**），每帧在光源视图空间做 **Texel Snapping**（`Math.floor(posLS / texelSize) * texelSize`）彻底消灭走动/转身阴影游泳。
2. **二次元锐化软阴影**：挂载自定义 `light.shadow.filterNode`（8-Tap Vogel Disk + IGN 旋转 + `smoothstep(0.25, 0.75)` 收紧半影）；推荐 `bias = -0.0001`、`normalBias = 0.006~0.010`；薄片裙摆/发片 `shadowSide = FrontSide`。
3. **脸部零痤疮与阴影染色（根绝死黑与双重叠黑）**：
   * 脸部材质 `faceMaterial.receivedShadowNode = Fn(() => float(1.0))` 屏蔽常规自阴影（仅接收 Hair Depth 刘海投影）；
   * 身体材质在 `receivedShadowNode` 中捕获 `shadow` 进局部变量 `capturedShadow` 并返回 `float(1.0)` 阻止引擎将 `lightColor` 乘黑，再在 `StylizedPhysicalLightingModel.direct()` 中用 **`atten = min(geomLight, capturedShadow)`** 合流后一次性查 Ramp（同时将 `capturedShadow` 乘到 `directSpecular` 确保阴影区直接光高光归零）。
4. **脚底胶囊接触阴影**：每帧传左右脚跟/鞋尖世界坐标进 `footContactShadowNode`（2D 胶囊距离 + 离地高度衰减 $1/(1+5h)$），零额外 Pass 彻底消灭高跟鞋悬浮感（Peter-Panning）。

### 模块 D：舞台融合、动态天气（雨天湿身）与通用二游演出

1. **TSL 实时镜面舞台与雨后水洼**：原生 `reflector({ resolutionScale: 0.5, bounces: false, generateMipmaps: true, depth: true })` + 单 Pass `hashBlur` + 世界空间 FBM 水洼掩码 + 涟漪 UV 扰动 + 舞台径向渐隐。
2. **带角色保护的高度雾**：沿视线解析积分指数高度雾，通过 Per-Material `material.fogNode` 为角色施加雾浓度上限（身体上限 `0.35`，**脸部/眼睛上限 `0.18`**），远景绝不变成灰鬼。
3. **单参数 `uWetness (0..1)` 雨天湿身联动（对标《终末地》/《鸣潮》）**：多孔压暗 + 饱和度补偿 + 压缩粗糙度 + Clearcoat 水膜抬升 + **流动雨滴/顶面涟漪法线仅写入 `clearcoatNormalNode`**（绝不破坏底层 NPR 明暗交界线！脸部 `porosity <= 0.08`）。
4. **角色专属布光与 8-ALU 地面 Bounce Light**：`material.lightsNode = lights([charKey, charFill, charRim])` 隔离环境灯；6~8 ALU 解析计算朝下法线包裹 + 离地双层指数衰减，将霓虹/草地/雪地反光自然托上小腿与下巴。
5. **4 大通用演出原语与高质量导出**：
   * **受击闪白 & 霸体菲涅尔**、**3D 噪声边缘发光溶解**（直写 MRT `emissive`）、**双层视差星空 + FlowMap 披风**（`TBNViewMatrix.transpose()`，FlowMap 必须 `NoColorSpace`）、**独立 `CharacterClock`**（驱动动画/SpringBone/TSL `uCharTime` 实现同步顿帧 Hitstop 与刀光拖尾）；
   * **防头发漏焦景深**：TSL `dof(sceneColor, guardedViewZ, ...)` 引入眉心焦点 $\pm 0.35\text{m}$ 零模糊死区保护整颗头，边缘色差中心 32% 半径权重严格为 `0` 护脸；
   * **无黑边 4K 透明立绘 PNG & 60fps MP4**：透明导出采用 Straight-Alpha 反预乘 + 辉光等效 Alpha 重建消灭黑边；Turntable 视频用固定步长 + WebCodecs `VideoEncoder` + `mediabunny`（强制 `frame.close()` + 物理预热 30~60 步）。

---

## 六、无资深美术团队专用：15 项“防炸黄金参数速查表”与调优铁律

### 6.1 15 项核心参数安全默认区间

| # | 模块 | 参数 | 黄金安全区间 | 推荐起始值 | 调炸红线 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | 阴影边界 | `CelMidPoint` (`NoL` 空间) | `-0.10 ~ +0.15` | `0.0`（脸 `+0.08`） | `< -0.4` 过曝平扁；`> +0.3` 发黑显老 |
| 2 | 阴影软硬 | `CelSoftness` / `Feather` | `0.03 ~ 0.08` | `0.04`（脸 `0.07`） | `< 0.01` 无 TAA 满屏狗牙；`> 0.25` 塑料感 |
| 3 | 暗部保底 | `IndirectMinColor` (Linear) | `(0.12,0.12,0.14)` ~ `(0.22,0.22,0.25)` | `(0.15, 0.15, 0.18)` | `0.0` 背光面死黑脏污；`> 0.4` 丧失体积感 |
| 4 | 环境均一 | `giEqualizationFactor` | `0.85 ~ 0.95` | `0.90` | `< 0.5` IBL 在脸上投出阴阳脸/黑眼圈 |
| 5 | 暗部偏色 | `ShadowTint` | 皮肤暖粉 `#E8B4A8`；布料冷紫 `#9AA4C8` | 按材质区分 | 严禁用纯灰 `(0.5,0.5,0.5)` 乘 Albedo（必脏） |
| 6 | 面部 SDF | `faceSmoothness` / 中轴 $\delta$ | `0.015 ~ 0.04` / `0.04 ~ 0.08` | `0.025` / `0.05` | 严禁 sRGB 采样（0.5 被压弯到 0.218） |
| 7 | 刘海投影 | `OffsetWorld` / `[biasMin, biasMax]` | `0.008~0.018 m` / `[0.008, 0.18 m]` | `0.012 m` / `[0.008, 0.18]` | 无 `biasMax` 上界会导致后脑勺投影到脸颊 |
| 8 | 头发高光 | Kajiya-Kay `Shift (s1, s2)` / `Exp` | `(-0.08, +0.20)` / `(96, 28)` | `s1=-0.08, s2=0.20` | 全 0 像安全帽；`Exp > 256` 像油腻钢丝球 |
| 9 | 眼球视差 | `depthScale` / `causticPower` | `0.03 ~ 0.08` / `2.0 ~ 4.0` | `0.05` / `2.5` | `+deltaUV` 会变成外凸玻璃球（必须是减号） |
| 10 | Depth Rim | 偏移宽度 $W_{\text{rim}}$ / 深度阈值 | `1.5 ~ 3.5 px` / `[0.06, 0.25 m]` | `2.2 px` / `[0.08, 0.20]` | 阈值 `< 0.02` 褶皱乱闪白线；`> 6 px` 廉价白框 |
| 11 | Depth Rim | 强度 $I_{\text{rim}}$ | `0.35 ~ 0.85` | `0.55` | 必须乘受光向遮罩，避免暗面乱亮 |
| 12 | 描边几何 | 屏幕基准宽 / 距离幂次 $\gamma$ | `1.2 ~ 2.2 px` / `0.45 ~ 0.65` | `1.6 px` / `0.50` | 脸部权重需乘 `0.25~0.4`；无平滑法线必裂边 |
| 13 | 描边防穿 | View-Space `ZOffset` | 通用 `0.0005~0.002 m`；五官 `0.008 m` | `0.001 m` | `0.0` 鼻梁/手指黑斑穿模；`> 0.02` 描边消失 |
| 14 | 描边染色 | HSV `(kS, kV)` / ColorBurn 混合 | `kS: 1.15~1.35`, `kV: 0.22~0.38` | `kS=1.22, kV=0.30` | 纯黑 `(0,0,0)` 极廉价；皮肤描边必须深棕红 |
| 15 | 色彩后处理 | GT `(P,a,m,l,c,b)` / Bloom | `c: 1.15~1.25, l: 0.45~0.5` / `Str: 0.25~0.45` | `(1,1,0.22,0.45,1.2,0)` | 慎用 ACES；脸部未做 MRT 隔离/Clamp 必糊脸 |

### 6.2 8 步铁律调优顺序（绝不返工）

1. **定色板与 Tonemap**：确认 `SRGBColorSpace`，上 **GT Tonemap**，先看 Unlit 纯贴图是否忠实还原原画。
2. **锁环境保底与主光**：设 `giEqualization = 0.9`、`IndirectMin = (0.15,0.15,0.18)`，固定仰角 `30°`、侧偏 `35°` 主平行光（禁用正顶光）。
3. **调漫反射与暗部偏色**：调 `MidPoint / Softness` + 皮肤/布料 Ramp 偏色 + 交界线 SSS 血色带（此步决定 80% 观感）。
4. **验证服饰 Stylized PBR**：挂上标准 `ORM` + `Normal` + 柔焦 HDRI，调金属 GGX 锐化、丝袜 Sheen 与漆皮 Clearcoat。
5. **攻坚头部（脸+眼+发）**：接入双通道 Face SDF、双层 Kajiya-Kay、眼球视差焦散，单独调好脖子到脸的无缝衔接。
6. **加刘海投影与眉眼透视**：接入 Hair-Only Depth PrePass，用 `min()` 融合脸影。
7. **加 Depth Rim 与平滑法线描边**：拉近拉远测试镜头，确认不裂边、不穿模、剪影高光刀锋利落。
8. **最后开克制的 MRT Selective Bloom**：仅让眼眸、金属超额高光、宝石/特效微微溢出光晕。

---

## 七、权威技术文献与演讲索引

1. **Junya C. Motomura (Arc System Works)**, *"Guilty Gear Xrd's Art Style: The X Factor Between 2D and 3D"*, **GDC 2015** — 现代 3D 赛璐璐平滑法线与反向外扩描边圣经。
2. **Jason Mitchell et al. (Valve)**, *"Illustrative Rendering in Team Fortress 2"*, **SIGGRAPH 2007** — Warped Diffuse / Ramp LUT 风格化漫反射鼻祖。
3. **贺甲 (米哈游)**, *《崩坏3》移动端次世代卡通渲染技术分享*, **Unite Tokyo / Beijing 2018** & **蔡浩宇 / 弋振中 (米哈游)**, *"Genshin Impact: Crafting an Anime Style Open World"*, **GDC 2021** — 2D Ramp、Face SDF、Screen-Space Depth Rim 工业化奠基。
4. **James Kajiya & Timothy Kay**, *"Rendering Fur with Three Dimensional Textures"*, **SIGGRAPH 1989** & **Thorsten Scheuermann (ATI)**, *"Hair Rendering and Shading"*, **GDC 2004** — 双层偏移 Kajiya-Kay 头发高光标准公式。
5. **Brent Burley (Disney)**, *"Physically-Based Shading at Disney"*, **SIGGRAPH 2012** & **Estevez & Kulla (Sony)**, *"Production Friendly Microfacet Sheen BRDF"*, **SIGGRAPH 2017** — 次世代服饰 GGX、Clearcoat 与 Charlie Sheen 丝袜/织物理论基石。
6. **Hajime Uchimura (Polyphony Digital)**, *"HDR Theory and Practice"*, **CEDEC 2017** — GT Tonemapping 解析曲线原出处。
7. **Khronos Group**, *glTF 2.0 Specification (`KHR_materials_sheen`, `KHR_materials_clearcoat`, `KHR_texture_basisu`)* & **Three.js Official WebGPU / TSL Docs (r175–r183+)**。
