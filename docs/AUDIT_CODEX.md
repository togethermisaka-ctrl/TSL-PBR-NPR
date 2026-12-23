# TSL-PBR-NPR 只读技术审计

**审计版本：** `9daec1f`  
**审计范围：** `src/tsl/` 全部 15 个文件、`tests/bench/` 全部 3 个文件，共 1,221 行。额外交叉核对了本地 three.js r186、three-vrm 3.7.0 的实现，以及资产加载、引擎、GPU 测试与基准文档。

**审计方式：** 静态源码审计、依赖实现核对、数学反例验证。未修改任何文件，未运行会生成截图或缓存的测试。审计前后 Git 工作区均干净。

---

## 一、执行摘要

这个仓库的工程完成度明显高于普通的 Three.js NPR Demo，但其物理正确性、性能控制和基准可信度还没有达到 README 所宣称的水平。

最严重的问题有三个：

1. **PBR 能量守恒在自定义直接光路径中已经被破坏。** three.js 原生 BRDF 的 Fresnel 和 Sheen 能量补偿被覆盖，额外高光又以加法注入。现有白炉测试无法证明这条路径守恒。
2. **部分合法 UI 参数就能产生负辐射度。** 无需恶意资产、异常输入或浮点溢出。
3. **下界基准存在结构性刷分空间。** 压暗、压平、改变材质 ID 遮罩、扩大环境色偏，都可能改善一个或多个指标，同时让实际画质变差。

| 审计维度 | 判断 |
|---|---|
| PBR 直接光能量守恒 | 🔴 不成立 |
| 间接光能量守恒 | 🔴 被人为下限破坏 |
| FP16 / NaN 防御 | 🟠 局部防护，缺少端到端保证 |
| 纹理采样效率 | 🟠 存在明确的可消除工作 |
| 多 Pass 带宽控制 | 🟠 缺乏功能关闭后的裁剪 |
| MToon 对照公平性 | 🟠 有合理控制变量，但仍有重大混杂因素 |
| 评分指标抗刷分能力 | 🔴 较弱 |
| 统计泛化能力 | 🔴 样本严重不足 |

下文使用三个证据等级：

- **确定**：源码或数学推导可以直接证明。
- **条件风险**：在特定资产、参数、几何或视角下触发。
- **待实测**：TSL 图存在潜在浪费，需要生成 WGSL 或 GPU profiler 确认最终成本。

---

# 二、P0 — 正确性与基准可信度

## P0-01　直接光覆盖了原生 Fresnel 和 Sheen 能量补偿

**位置**

- `src/tsl/lighting/StylizedPhysicalLightingModel.ts:60–72, 78–92`
- `node_modules/three/src/nodes/functions/PhysicalLightingModel.js:624–675`

**证据等级：确定**

当前实现先调用：

```ts
super.direct(data, builder);
```

随后使用自己的公式覆盖直接漫反射：

```ts
reflectedLight.directDiffuse.assign(
  diffuse0.add(diffuseContribution.mul(irradiance).mul(term).mul(mod))
);
```

three.js r186 原生实现明确包含：

```ts
irradiance
  .mul(BRDF_Lambert({ diffuseColor: diffuseContribution }))
  .mul(F.oneMinus())
```

对于 Sheen，原生实现还提前执行：

```ts
irradiance.mulAssign(sheenEnergyComp);
```

当前覆盖操作丢掉了两者。

结果：

- 主光漫反射没有为 Fresnel 反射预留能量。
- 补光同样没有预留。
- Sheen 的直接光补偿只残留在部分原生计算路径中。
- GGX、Clearcoat、Sheen 仍然存在。
- NPR 额外高光继续累加。

以白色非金属、正入射、`F0 = 0.04` 为例，原生漫反射的界面透过权重约为 `0.96`，当前 Ramp 亮部可以直接达到 `1.0`，镜面反射另算。

遗漏的能量在掠射条件下可能更大。

**修复建议**

重构直接光分配，显式区分：

```text
入射能量
  ├── Clearcoat
  ├── Sheen
  ├── 基础镜面反射
  └── 剩余漫反射预算 → NPR Ramp
```

Ramp 改变漫反射的方向分布时，应同时进行归一化或预算约束。

仅补回 `(1-F)` 仍不足以保证整个 NPR 模型守恒，因为 Ramp 本身也改变了余弦分布。

---

## P0-02　Ramp 并非守恒 BRDF，甚至允许负辐射度

**位置**

- `src/tsl/nodes/toonRamp.ts:11–19, 29–39, 42–48`
- `src/tsl/lighting/StylizedPhysicalLightingModel.ts:78–91`
- `src/ui/panel.ts:32–33`

**证据等级：确定**

### 问题 A：背光面仍持续获得直接光

当前直接漫反射近似为：

\[
L_d=\frac{\rho}{\pi}L_iR(N\cdot L)
\]

其中 `R` 是手绘 Ramp。

`R` 在 `N·L < 0` 时依旧大于零，并且受光区域的大部分位置可以直接达到 1。

尤其是：

```ts
neutral: { shadow: '#ffffff', deep: '#ffffff', soft: 0.1 }
```

该行整个 Ramp 恒为白色。

于是使用 neutral 行的非金属漫反射，对光源方向基本没有 Lambert 余弦衰减。

理论上，对恒定入射辐射度，即便只积分上半球：

\[
\frac{1}{\pi}\int_{\Omega^+}1\,d\omega=2
\]

这已经是标准 Lambert 响应的两倍。

实际项目中的 `glass`、`eyeHighlight` 还有各自的混合与材质条件，因此不能据此断言最终画面必然亮两倍，但这个方向响应本身不具备守恒保证。

### 问题 B：合法参数产生负值

第 36 行：

```ts
const shade = 1 - (1 - (...)) * p.shadowDepth;
```

UI 允许：

```ts
shadowDepth ∈ [0, 1.6]
```

取布料深色 `#5f689a`，转换到线性空间，在深阴影下设置 `shadowDepth=1.6`，可得：

| 通道 | Ramp 结果 |
|---|---:|
| R | -0.4169 |
| G | -0.3785 |
| B | -0.0830 |

这是直接由现有公式计算出的反例。

`HalfFloatType` 能存储负数，后续不会自动恢复物理意义。最终即使被 `max(0)` 截断，也已经可能抵消其他合法光照贡献。

**修复建议**

- 烘焙阶段强制验证每个 texel 有限且非负。
- 深度参数使用保持非负的指数或乘法映射。
- 对每个 Ramp 行计算方向积分并记录增益。
- 分离物理漫反射与艺术暗部填色。
- 添加覆盖 UI 全参数范围的 CPU 属性测试。

---

## P0-03　间接光保底使无光场景依然发亮，并绕过部分 AO

**位置**

- `src/tsl/lighting/StylizedPhysicalLightingModel.ts:95–102`
- `src/tsl/uniforms.ts:30–31`
- `node_modules/three/src/nodes/functions/PhysicalLightingModel.js:842–890`

**证据等级：确定**

```ts
max(
  reflectedLight.indirectDiffuse,
  diffuseContribution.mul(U.indirectMin)
)
```

默认值：

```ts
indirectMin = (0.15, 0.15, 0.18)
```

考虑：

```text
主光 = 0
补光 = 0
IBL = 0
自发光 = 0
白色非金属
```

在漫反射调制为 1 时，仍会获得至少：

```text
(0.15, 0.15, 0.18)
```

这相当于一个隐藏的环境光源。

更严重的是，该下限位于 `super.indirect()` 之后。原生 AO、间接散射补偿已经完成，随后又被 `max()` 抬高。

当遮蔽足够强时，AO 效果会被直接吞掉。

**修复建议**

- 将保底光定义为可追踪的艺术补光。
- 让其依赖环境实际能量，环境为零时也归零。
- 在 AO 之前进行艺术填充，或者显式乘入 AO。
- 添加零光源、黑环境、AO 全黑测试。

---

## P0-04　现有白炉测试无法证明完整 PBR-NPR 守恒

**位置**

- `src/tsl/lighting/StylizedPhysicalLightingModel.ts:57–130`
- `src/tsl/materials/characterMaterial.ts:182–193`
- `tests/gpu/pbr.mjs:74–95, 170, 197`

**证据等级：确定**

PBR-01 的白炉核心条件是：

```js
await L.env('uniform:0.5', 0, 1);
```

主光强度为零。

这意味着白炉测量没有激活前述错误最严重的直接光路径。

同时：

- 纯金属的 `diffuseContribution` 为零，天然无法暴露 Ramp 漫反射超能。
- 均匀环境 `0.5` 通常高于 `indirectMin`，难以触发错误保底。
- `faceClamp` 可以压低部分最终输出。
- 调试通道与最终分层光照不完全等价。
- 部分测试使用圆盘平均值，小范围尖峰可能被平均掉。

因此，README 中有关能量守恒的表述应当收窄到实际验证范围。

**必须新增的门禁**

| 测试 | 应验证的性质 |
|---|---|
| 黑炉 | 无入射光、无自发光时输出接近零 |
| 多方向直接光积分 | 对白色电介质进行半球积分 |
| 掠射扫描 | 覆盖高 Fresnel、低粗糙度、Clearcoat |
| 多灯线性测试 | 排除额外分量的重复计入 |
| AO 黑白扫描 | 遮蔽不能被隐藏下限无条件覆盖 |
| 分层能量测试 | 基底、Sheen、Clearcoat、定制高光分别计量 |
| 原始 HDR 测试 | 在亮度压制、Tonemap、FXAA 前检查 |

注意，不能简单规定直接光下所有 HDR 像素都必须小于 1。尖锐镜面反射的辐射度峰值可以很高，能量守恒需要检查积分。

---

## P0-05　评分遮罩由参赛者自己提供

**位置**

- `tests/bench/run.mjs:30–37, 39–46`
- `tests/bench/score.py:23–32`
- `src/tsl/materials/characterMaterial.ts:132, 178–182, 224`
- `src/tsl/materials/outlineMaterial.ts:75`

**证据等级：确定**

当前逻辑：

```js
if (who !== 'ours') return;
```

只有我方渲染器导出材质 ID，再将该遮罩用于：

- MToon
- MToon-matched
- ours

而 ID 又取决于我方：

- 材质分类。
- 皮肤检测算法。
- Alpha Test。
- 不透明 Pass 覆盖。
- 描边几何。
- MRT 输出。

这让被测系统直接决定评估样本。

### 可以怎样刷分

例如，布料上最容易过曝的区域恰好被皮肤检测归入 ID 2：

```ts
mix(float(k.id), float(KINDS.skin.id), step(0.5, skin))
```

这些像素会退出 `ids == 8` 的过曝统计。

即便最终看到的画面完全没有改善，布料过曝率也可能下降。

另一个漏洞：

```py
if (ids == i).sum() > 150
```

只要某种材质覆盖面积降到 150 个像素以下，其环境响应指标就会消失。

目前没有缺失惩罚、覆盖率报告或固定分母。

此外，透明通道只有单色附件，基准读取 Opaque MRT 的 ID，半透明覆盖无法得到等价的部位标注。

**修复建议**

1. 使用独立于双方材质实现的几何 ID Pass。
2. 固定资产级语义标注和网格映射。
3. 同时报告参考覆盖、双方覆盖、交集和差集。
4. 对轮廓边缘进行适当腐蚀，另列轮廓质量指标。
5. 缺失材质必须显式标为 `NA` 并报告原因。
6. 冻结基准遮罩及哈希，禁止被测实现随意改变统计总体。

这是整个下界基准最需要优先修复的问题。

---

## P0-06　“强光不过曝”指标可以通过纯压暗轻松获胜

**位置**

- `tests/bench/score.py:11–12, 31–34`
- `tests/bench/mtoon.ts:48–55`
- `src/tsl/pipeline/AnimePipeline.ts:41–44, 97–105, 124`
- `src/tsl/nodes/gtTonemap.ts:31–45`

**证据等级：确定**

当前判定：

```py
cloth = load(...)[ids == 8] >= .996
```

对于 8-bit PNG，这实际统计的是：

```text
254 或 255
```

而基准文档写的是达到满值。

| 输出值 | 实际判定 |
|---|---|
| 253 | 通过 |
| 254 | 过曝 |
| 255 | 过曝 |

构造一个退化实现：

```text
所有布料像素最终限制到 253/255
```

即使整件衣服变成毫无细节的纯灰色：

- 三通道过曝率为 0%。
- 任一通道过曝率为 0%。

与此同时，双方显示链存在巨大差异。

| 环节 | MToon | 本项目 |
|---|---|---|
| HDR 曝光 | 原始输出 | 默认 ×0.9 |
| Tonemap | 无 | Uchimura GT |
| Bloom | 无 | 有 |
| FXAA | 无 | 有 |
| 背景 | 固定纯色 | 渐变与地面 |
| 局部亮度压制 | 未额外统一 | 部分材质存在 |

GT 的肩部压缩本来就会显著降低达到 254/255 的概率。现有指标可以描述最终显示端的高亮截断，但无法单独证明着色器拥有更好的高光细节。

**修复建议**

建立两条独立评估轨道：

- **原生呈现轨道**：保留双方完整输出链，比较用户最终看到的结果。
- **统一显示轨道**：双方先输出线性 HDR，再使用完全相同的曝光、Tonemap、背景和抗锯齿。

同时加入高亮区域的：

- 局部对比度。
- 梯度保留率。
- 亮度分位数。
- 暗部截断率。
- 曝光匹配后的材质纹理可辨识度。

`BENCHMARK.md` 已经承认 Tonemap 差异，这是合理的。但当前数据仍不足以支持“强光下保留层次明确更强”这一完整结论。

---

# 三、P1 — WGSL、采样、数值稳定性与分层光照

## 3.1 WGSL 性能和冗余纹理采样

以下次数为源码节点图中的逻辑采样次数。TSL、WGSL 编译器与 GPU 驱动可能执行公共子表达式消除和死代码消除，因此不能直接当成硬件指令统计。

| 编号 | 文件与行号 | 问题 | 建议 |
|---|---|---|---|
| W01 | `lighting/StylizedPhysicalLightingModel.ts:60–72,89–91` | 调用完整原生直接光，再覆盖漫反射 | 独立构造需要的 BRDF 分量，检查最终 WGSL 是否移除了无用 Lambert |
| W02 | `materials/characterMaterial.ts:75–78,172–176` | 眼睛、虹膜、眉毛的直接高光权重为零，仍进入 PhysicalLightingModel | 为静态零权重材质建立精简路径 |
| W03 | `nodes/toonRamp.ts:61–65` | 每次 Ramp 固定 two-tap，即使 `fwidth≈0`，两次 UV 完全相同 | 低梯度区域单采样，或使用预积分 Ramp |
| W04 | `lighting/StylizedPhysicalLightingModel.ts:89–90` | 图集皮肤混合同时采样两个 Ramp 行，共 4 次 | 共享导数与横坐标，评估通道打包 |
| W05 | `nodes/toonRamp.ts:18,61–65` | neutral 行恒白，仍生成 Ramp 采样 | 对该行直接返回 `vec3(1)` |
| W06 | `nodes/faceSdf.ts:13–24` | 每片元重复计算头部方位角、`acos`、水平归一化和左右系数 | 每帧 CPU 或共享 uniform 预计算 |
| W07 | `nodes/faceSdf.ts:22–24` | 两次镜像采样始终执行，绝大部分方位最终只使用其中一侧 | 将镜像数据预打包为 RGBA，或按统一方位条件选择 |
| W08 | `nodes/hairKajiyaKay.ts:32–47` | 多次归一化、两个 `sqrt → pow` 链 | 将 `sqrt(x)^96` 化为 `x^48`，第二项改为 `x^14` |
| W09 | `materials/characterMaterial.ts:255–260` | 每个头发片元读取眼色、眼深度、头发深度 | 根据有效开关、视角和眼部覆盖裁剪 |
| W10 | `materials/outlineMaterial.ts:65–75` | 头发描边再次调用完整 `seeThrough` | 评估独立合成或预生成眼部透视遮罩 |
| W11 | `materials/characterMaterial.ts:238–245` | Hair Depth 声称只写深度，实际没有关闭颜色写入 | 设置 `colorWrite=false`，进一步评估移除颜色附件 |
| W12 | `pipeline/AnimePipeline.ts:31–34,130,154–166` | Hair、Eye、Transparent 无条件全分辨率分配与执行 | 根据场景实际内容与功能开关跳过 |
| W13 | `pipeline/AnimePipeline.ts:79–85,100–105,160–163` | 开启折射时，不透明合成与 Depth Rim 被重复计算 | 复用 backdrop 合成结果 |
| W14 | `pipeline/AnimePipeline.ts:97–103` | Bloom 强度为零时仍保留完整 Bloom 节点 | 关闭时裁剪 Bloom 子图及相关渲染 |
| W15 | `nodes/depthRim.ts:7–17`、`pipeline/AnimePipeline.ts:81–84` | 全屏读取中心深度与两个偏移深度，最后才乘材质遮罩 | 对不参与 Rim 的区域提前退出或生成专用变体 |
| W16 | `lighting/StylizedPhysicalLightingModel.ts:139–145` | 每个折射片元计算模型缩放、两次投影和高成本双三次采样 | 预计算缩放，提供低质量三线性路径 |
| W17 | `nodes/gtTonemap.ts:31–45` | 对 RGB 和 `vec3(M)` 分别计算完整曲线，后者只取 `.x` | 使用标量曲线并检查编译器向量消除 |
| W18 | `materials/characterMaterial.ts:214–224`、`pipeline/AnimePipeline.ts:107–121` | 正式渲染图常驻大量 Debug 分支和数据 | 发布模式剥离诊断图 |
| W19 | `materials/characterMaterial.ts:232–234`、`materials/outlineMaterial.ts:78–80` | 强制把 UUID 纳入程序缓存键 | 改为稳定的着色器结构与特性键 |
| W20 | `nodes/skinMask.ts:6–12`、`materials/outlineMaterial.ts:53–62` | 主材质和描边分别执行色度、亮度、肤色判定 | 静态资产考虑烘焙肤色遮罩 |

### 最值得立即处理的三个性能热点

#### A. 折射一次调用隐藏了八次纹理采样

`StylizedPhysicalLightingModel.ts:145`

```ts
textureBicubicLevel(texture(scene, at), lod)
```

本地依赖 `three/src/nodes/accessors/TextureBicubic.js:48–75` 显示：

- 每个 mip 上进行 4 次过滤采样。
- 分别计算 floor LOD 与 ceil LOD。
- 最后做插值。

即每个折射片元逻辑上需要 **8 次场景色采样**。

当 `ior=1` 或其他条件导致 `lod=0` 时，两个 mip 实际相同，存在明显的特化优化机会。

另外，`textureBicubicLevel` 会访问 `int(lod+1)` 对应的尺寸，应保证最后一级 mip 的边界处理有效。

#### B. 折射开启时重复全屏合成

`AnimePipeline.ts:68,79–85,100,160–163`

一次 `opaqueColor()` 至少包含：

```text
Opaque Color      ×1
Normal            ×1
中心深度           ×1
偏移深度           ×2
────────────────────
合计               ×5
```

开启折射后，backdrop 和最终合成分别调用一次。

在 1920×1080 下，第二次合成意味着每帧额外执行约 **1,037 万次逻辑纹理读取**。这不是等量的显存访问，硬件缓存会影响实际成本。

可以复用已生成的 backdrop 基础层，让正式合成只承担透明、Bloom、曝光和输出。

#### C. 多 Pass 渲染目标的固定占用偏高

`AnimePipeline.ts:31–37,57,130`

按源码格式估计，不计 Shadow、Bloom、FXAA、对齐和驱动额外分配：

| 附件 | 每像素字节 |
|---|---:|
| Hair RGBA8 + Depth32 | 8 |
| Eye RGBA16F + Depth32 | 12 |
| Opaque RGBA16F + RGBA8 + RGBA16F + Depth32 | 24 |
| Transparent RGBA16F，共享深度 | 8 |
| **合计** | **52** |

| 分辨率 | 基础附件理论容量 |
|---|---:|
| 1920×1080 | 102.8 MiB |
| 2560×1440 | 182.8 MiB |
| 3840×2160 | 411.3 MiB |

开启带 mip 的 HDR backdrop 后，1080p 还要增加约 21.1 MiB。

这是容量估算，不是实际 GPU 内存读数，也不包括每帧重复读写带来的带宽成本。

---

## 3.2 FP16、NaN 与退化输入

### 首先澄清一个关键区别

仓库大量使用 `HalfFloatType`，但没有显式将这些 TSL 数学表达式全部改成 WGSL `f16`。

因此：

- RenderTarget 和 Ramp 存储存在二进制半精度量化。
- 着色器中间计算不能一概当成 FP16。
- `1e-6` 在当前源码中出现，不代表它一定在 GPU 算术中被冲为零。
- 低粗糙度 GGX 的中间值与最终 HDR 附件溢出需要分别分析。

### 数值风险清单

| 编号 | 文件与行号 | 触发条件与后果 | 修复 |
|---|---|---|---|
| N01 | `nodes/space.ts:10` | `U.headRadii` 任一分量为零，头部空间除零 | 加载期校验并设置最小半径 |
| N02 | `nodes/hairKajiyaKay.ts:32–36` | 零头部方向、`q=0`、退化切线导致无效 normalize | 使用带回退方向的安全归一化 |
| N03 | `nodes/hairKajiyaKay.ts:37–38` | `atan(0,0)`、方位角分支接缝及导数突变 | 极点回退，连续方向参数化 |
| N04 | `nodes/eyeParallax.ts:22` | 当 `Lt.xy=(-0.001,-0.001)` 时，偏移后仍是零向量 | 根据长度平方选择回退方向 |
| N05 | `materials/outlineMaterial.ts:32–35` | 零切线、零法线或退化 TBN | 加载时验证 TBN，顶点阶段回退 |
| N06 | `materials/outlineMaterial.ts:49` | 顶点位于 `clip.w≈-zOff` 时分母接近零 | 安全分母和近裁面处理 |
| N07 | `materials/outlineMaterial.ts:70` | 插值平滑法线接近零 | Debug 同样采用安全归一化 |
| N08 | `lighting/StylizedPhysicalLightingModel.ts:139–142` | 相机与片元重合、异常 IOR、全反射零向量、投影 `w≈0` | 校验 IOR、折射向量长度和投影分母 |
| N09 | `lighting/StylizedPhysicalLightingModel.ts:144–147` | 极端厚度、衰减距离及 mip 边界 | 限制有效 LOD，使用稳定的光学厚度表达 |
| N10 | `nodes/skinMask.ts:8–12` | 参考肤色黑色时 `y0=0`，出现 `smoothstep(0,0,x)` | 为亮度边界设置最小间隔 |
| N11 | `nodes/toonRamp.ts:26,31,34,47` | 外部传入 `softness=0`、`sssWidth=0` 或 NaN | 烘焙入口校验全部参数及结果 |
| N12 | `nodes/space.ts:23` | 两个 `footY` 相等或反序 | 确保门限有效 |
| N13 | `pipeline/AnimePipeline.ts:31–37,102–105` | HDR 高光、叠加光源超过 FP16 最大有限值 65504 | 写入前设置异常检测与有限上限策略 |
| N14 | `pipeline/AnimePipeline.ts:116–119,175–178` | NaN 检查只覆盖三个纹理的 RGB，忽略 alpha、Eye、backdrop、最终 HDR | 扩展为逐 Pass 的有效性检查 |
| N15 | `nodes/gtTonemap.ts:32–45` | 非有限值参与乘法和混合，零权重不能保证消除 Inf/NaN | 在曲线入口独立检测非法 HDR |
| N16 | `nodes/faceSdf.ts:13–24` | 主光接近正顶时阈值稳定，但左右选择仍依赖归一化水平向量 | 同步衰减左右混合的方向性 |
| N17 | `materials/characterMaterial.ts:255–260` | 极小眼部 alpha 下进行反预乘，量化误差可能放大 | 检查真实预乘约定并设置可信覆盖阈值 |

### 特别危险的四处

#### ① `headQ()` 的分母来自模型几何

`src/assets/CharacterLoader.ts:278–283`：

```ts
radii: hi.clone().sub(lo).multiplyScalar(0.5)
```

这里处理了完全没有样本的情况，却没有处理某一轴厚度为零的情况。

平面脸部、退化网格、异常模型标定都可能产生零半径。随后：

```ts
...div(U.headRadii)
```

会污染 Face SDF 和 Hair 的后续计算。

建议在资产标定入口完成有限性、正值和合理比例检查，避免每片元重复补救。

#### ② 加 epsilon 不等于安全归一化

```ts
normalize(Lt.xy.add(vec2(1e-3, 1e-3)))
```

输入恰好等于负 epsilon 时仍会失败，而且对所有其他方向都引入偏置。

合理形式应当类似：

```text
len² = dot(v,v)
safe = v / sqrt(max(len², ε²))
result = len² > ε² ? safe : fallback
```

回退方向还需要符合具体几何意义。

#### ③ 当前 NaN Debug 视图存在检测盲区

`AnimePipeline.ts:116–119,175–178`

现有位级指数判断思路值得保留，比简单的 `x != x` 更可靠。

但它忽略：

- `tr.a`，即使该值直接参与最终 HDR 混合。
- `col.a`。
- Eye HDR。
- 折射 backdrop。
- Bloom 结果。
- 最终合成 HDR。
- Tonemap 输出。
- 已经在较早阶段被裁剪或转换掉的异常。

建议增加独立的逐 Pass 诊断读回，并记录首个异常像素坐标和材质 ID。最终数据视图还应绕过 FXAA，避免异常标记被模糊。

#### ④ 不要全局启用 FP16 算术优化

本地 `three/src/nodes/functions/material/getRoughness.js:10–12` 将粗糙度下限设为 `0.0525`。

GGX 内部会出现：

\[
0.0525^4 \approx 7.60\times10^{-6}
\]

若直接将整条 GGX 路径降为 FP16，`1-a²` 一类计算在接近 1 时极易丢失微小差值，后续分母还要平方。

建议：

| 保持 FP32 | 可单独评估 FP16 |
|---|---|
| GGX 分母、Fresnel 补偿 | Ramp 颜色存储 |
| 投影、深度还原 | 常规色彩混合 |
| 头部空间归一化 | 非关键的风格权重 |
| 折射与光学厚度 | 部分后处理颜色 |
| HDR 累加与异常检测 | 经范围验证的中间结果 |

---

## 3.3 其他能量守恒和材质漏洞

### E01　Clearcoat F0 的事后比例修正缺乏物理等价性

**位置：** `StylizedPhysicalLightingModel.ts:110–120`

```ts
const k = F(0.12).div(F(0.04));
self.clearcoatSpecularDirect.mulAssign(k);
self.clearcoatSpecularIndirect.mulAssign(k);
```

使用 `N·V` 得到的系数统一缩放：

- 所有灯的 Clearcoat 直接光。
- 已经完成 BRDF 积分的间接光。

然而直接光 Fresnel 使用的角度与微表面半向量有关，间接光还依赖粗糙度和 DFG 积分。

因此：

\[
\frac{F_{0.12}(N\cdot V)}{F_{0.04}(N\cdot V)}
\]

通常不能同时代表这两种修正。

正视位置的倍率可达到 3，而掠射处趋向 1，最坏误差取决于光源方向和粗糙度。

**建议：** 在 BRDF 和环境积分入口传入正确 F0，并同步处理底层透过率。现有实现应明确标注为艺术近似。

---

### E02　绒光、皮肤透光、头发高光重复叠加

**位置**

- `characterMaterial.ts:153–154,186–193,206–207`
- `hairKajiyaKay.ts:46–53`
- `StylizedPhysicalLightingModel.ts:92`

布料默认：

```ts
sheen: 0.3
fuzz: 0.8
```

丝袜默认：

```ts
sheen: 0.2
fuzz: 0.9
```

同时存在：

- Physical Sheen。
- 自定义掠射 Fuzz。
- GGX。
- 漫反射。
- 后期 Depth Rim。

这些分量没有统一预算。

头发也存在：

```ts
primary * 0.55
secondary * 0.9
tt * 0.8
```

再乘可调的 `U.hairSpec`，其中 `tt` 甚至不受 `hairSpec` 控制。

因此，把天使环强度调到零也不会关闭全部头发额外高光。

**建议：** 对衣物和头发建立统一反射预算，至少明确区分物理散射与允许超能的美术补偿。

---

### E03　虹膜焦散直接放大固有色

**位置：** `characterMaterial.ts:126–129`、`uniforms.ts:41–42`

```ts
albedo = albedo.add(
  albedo.mul(caustic).mul(U.irisCaustic).mul(2)
);
```

默认最大理论放大倍数：

\[
1+2\times0.6=2.2
\]

UI 最大值 `1.5` 时：

\[
1+2\times1.5=4
\]

由于该结果直接进入固有色路径，原本小于 1 的反照率可以超过 1，继而影响直接光与环境响应。

焦散应作为针对特定入射光的重分配项，至少不要无条件放大整个反照率。

---

### E04　Debug Specular 不是可靠的镜面能量分解

**位置：** `StylizedPhysicalLightingModel.ts:105–129`

```ts
dbgSpecular.assign(
  outgoingLight
    .sub(reflectedLight.directDiffuse)
    .sub(reflectedLight.indirectDiffuse)
    .max(0)
);
```

在 Clearcoat、Sheen、透射和底层衰减存在时，最终输出减去未完全对应的漫反射分量，不能严格还原独立镜面贡献。

同时 `.max(0)` 会掩盖负残差。

`dbgDirectSpecular` 也没有完全复现最终分层后的基底权重。

**建议：** 在每个物理层完成分配时直接输出其真实贡献，并增加：

\[
\text{Residual}=L_{\text{out}}-\sum L_{\text{components}}
\]

将残差作为可自动验证的测试指标。

---

### E05　贴图与源材质参数没有完全保真

**位置**

- `characterMaterial.ts:127,168,178–180`
- `outlineMaterial.ts:53`
- `characterMaterial.ts:243–245`

具体问题：

1. 手动传入 UV 的贴图采样需要核对 glTF 纹理变换是否仍然生效。
2. 共享图集路径中的 `sheenNode` 直接使用材质类默认 `k.sheen`，可能覆盖源材质的 Sheen 强度及颜色贴图路径。
3. Hair Depth 只读取 `tex.a`，没有乘主材质使用的 `src.opacity`。
4. Outline 同样没有复用完整的主材质 Alpha 计算。

第三项有明确反例：

```text
纹理 alpha = 1
源材质 opacity = 0.1
```

主材质表现为低透明度，但 Hair Depth 仍可能作为实心遮挡参与刘海投影。

建议封装共享的材质覆盖率表达式，使主 Pass、Depth 和需要匹配的辅助 Pass 使用一致的输入。

---

### E06　透明发梢可能重复着色

**位置**

- `characterMaterial.ts:116–121`
- `src/assets/CharacterLoader.ts:130–134`

实心预 Pass 使用 `alphaTest=0.72`，随后 Blend Pass 并没有明确排除已经通过预 Pass 的像素。

在深度比较允许相等时，同一批实心像素可能再参与一次完整透明着色与混合。

即使最终颜色恰好没有变化，昂贵的头发高光和透视采样也可能重复执行。

**建议：** 保证两条路径的覆盖范围互补，验证透明边界、深度相等、双面绘制与重叠发片下的结果。

---

# 四、下界基准专项审计

## 4.1 `score.py` 的指标科学性

需要先明确，目前 `score.py` 没有实现真正的综合评分、排名函数或自动通过门槛。它是一个描述性指标打印器与拼图生成器。

因此，下面的“刷分”指改善表面数字，并不意味着存在已经实施的作弊行为。

### 指标一：换环境 ΔE76

**位置：** `score.py:15–20,28–30`

优点：

- sRGB 在进入 Lab 前进行了线性化。
- 使用 D65 近似白点。
- 对三张 HDRI 的三个组合进行对称比较。
- 区分材质类别。

这些基础实现总体合理。

真正的问题在于指标解释。

\[
S=\frac{1}{3}\sum_{i<j}\operatorname{mean}_p
\|\operatorname{Lab}(I_i(p))-\operatorname{Lab}(I_j(p))\|_2
\]

该指标只测变化大小，没有测变化是否正确。

| 退化行为 | ΔE76 可能发生的变化 |
|---|---|
| 环境光错误放大两倍 | 增大 |
| 不同 HDRI 人为添加色偏 | 增大 |
| 反射方向完全错误 | 仍可能增大 |
| 整体曝光随环境漂移 | 增大 |
| 真实物理响应被压缩 | 减小 |

一个完全失去合理反射方向的材质，只要能随环境切换整体染色，也可能得到很大的 ΔE。

`BENCHMARK.md` 中“越大不等于越好看”的免责声明是正确的，但这也意味着它不能独立证明环境响应质量更高。

**建议增加**

- HDRI 旋转时高光方向的一致性。
- 固定平均辐射度、改变环境空间分布的实验。
- 区分亮度变化与色度变化。
- 在统一曝光下比较。
- 使用可靠参考渲染的响应误差。
- 分材质报告中位数、P95 和空间响应图。

可以采用 ΔE2000 辅助改善感知色差度量，但仅替换色差公式解决不了缺少正确性参考的问题。

---

### 指标二：强光过曝

**位置：** `score.py:31–34`

除 P0-06 中的压暗漏洞外，还有三个问题。

#### 只有一个光照强度

`run.mjs:42` 只使用 `3.5`。

两种方案的曝光响应曲线可能在该点交叉。单点排名无法代表动态范围。

#### 任一通道截断混淆色彩与曝光

高饱和红色服装的 R 通道达到上限，不一定代表明暗纹理丢失。

三通道全部截断和任一通道截断有不同意义，当前分别报告是好事，但仍需要纹理与亮度信息辅助解释。

#### 输出精度过低

```py
.mean():.0%
```

显示为 `0%` 的结果可能实际接近 `0.5%`。

在 256×256 的小遮罩里，少数重要高光区域可能直接被舍入隐藏。

**建议：** 输出分子、分母和至少两位小数，增加曝光扫描及局部梯度保留率。

---

### 指标三：转光脸部最大跳变

**位置：** `score.py:12,25,32–34`、`run.mjs:44–46`

当前指标：

\[
J=\max_\theta|\overline{Y}_{\theta+15^\circ}
-\overline{Y}_{\theta}|
\]

`np.roll()` 处理了 345° 到 0° 的闭环，这一点正确。

但有四个严重盲区。

#### A. 全脸均值可以完全抵消局部闪烁

构造两个等面积区域：

| 区域 | 当前帧 | 下一帧 |
|---|---:|---:|
| 左脸 | 0.2 | 0.8 |
| 右脸 | 0.8 | 0.2 |
| 平均 | 0.5 | 0.5 |

指标结果：

\[
J=0
\]

实际每个像素都发生了 0.6 的剧烈变化。

#### B. 纯色脸天然取得最优跳变值

```text
整张脸始终输出 0.5
```

结果：

```text
最大跳变 = 0
亮度范围 = 0.5–0.5
```

当前脚本虽打印动态范围，却没有将其作为约束。

#### C. 15° 采样存在角度混叠

小于 15° 的闪烁和连续变化都可能被漏掉。

极端情况下：

\[
f(\theta)=\sin(24\theta)
\]

每隔 15° 采样都落在零点，测得完全稳定。

#### D. 亮度定义不一致

`score.py:12` 在 sRGB 编码值上直接使用：

```py
[.2126, .7152, .0722]
```

得到的是显示编码空间的加权信号，不能作为线性物理亮度解释。

应明确标注当前空间，并根据目标同时报告线性 Y 或 Lab L*。

**修复建议**

至少同时报告：

\[
J_{95}=\max_\theta P_{95,p}
\left(|Y_{\theta+\delta}(p)-Y_\theta(p)|\right)
\]

\[
A=P_{95,\theta}(\overline Y)-P_{5,\theta}(\overline Y)
\]

以及二阶变化：

\[
K=\operatorname{mean}_{p,\theta}
|Y_{\theta+\delta}-2Y_\theta+Y_{\theta-\delta}|
\]

推荐步长 1°–3°，辅以随机起始角度、多俯仰角和局部阴影边界轨迹。

不应奖励完全失去明暗响应的平脸。

---

## 4.2 `mtoon.ts` 的公平性

### 做得合理的部分

以下控制变量确实有价值：

- `mtoon.ts:11–14` 使用真实 MToonNodeMaterial。
- `:17–21` 复制主要阴影参数。
- `:41–47` 同步标准化骨骼姿势、主光及补光。
- `:51–54` 复用相机。
- `run.mjs:14` 禁用我方去透视。
- `run.mjs:11` 同时运行默认与匹配投影版本。

特别是：

```ts
ambient.intensity = Math.PI * engine.scene.environmentIntensity;
```

核对本地 MToon 实现的 `indirectDiffuse()` 后，其使用 `irradiance * BRDF_Lambert`。这里的 π 补偿有明确依据，不宜误判为人为增强或削弱对照。

但平均环境光仍无法复现空间方向性的 IBL。

### 仍然存在的问题

| 优先级 | 文件与行号 | 问题 | 修复 |
|---|---|---|---|
| P0 | `mtoon.ts:48–55` | 双方显示链不同 | 增加统一输出链对照 |
| P1 | `mtoon.ts:16` | 背景纯色与我方渐变、地面不一致 | 统一背景，并单测背景敏感性 |
| P1 | `mtoon.ts:29–34` | `castShadow=true` 强制所有网格投影，匹配模式只同步接收 | 同步投影与接收集合 |
| P1 | `mtoon.ts:31` | 通过 mesh 名称与父名称 `.find()` 匹配，重名时可能误选 | 使用 glTF node/primitive 稳定标识，验证双射 |
| P1 | `mtoon.ts:36–39` | 收集材质类型但基准不验证 | 断言预期 MToon 网格数量和覆盖面积 |
| P1 | `mtoon.ts:41–42` | 只同步 normalized pose，没有验证最终变形网格完全对齐 | 输出顶点或骨骼变换误差、轮廓 IoU |
| P1 | `mtoon.ts:46` | 单一平均环境光无法表达 HDRI 方向分布 | 增加均匀环境与方向响应两组实验 |
| P1 | `run.mjs:39–46` | 固定视角、固定灯光路径 | 增加多视角和未公开留出场景 |
| P2 | `mtoon.ts:48–55` | 恢复渲染器状态没有 `try/finally` | 异常时保证状态恢复 |
| P2 | `run.mjs:47` | 按字符串过滤 `robo_face` 相关错误 | 使用精确的已知告警白名单 |
| P2 | `score.py:35–40` | 拼图只展示默认 MToon 和 ours，缺少 matched | 三组同时展示 |

### 所谓的 matched shadows 仍然不完全匹配

我方的实际投影条件：

`src/assets/CharacterLoader.ts:126`

```ts
mesh.castShadow = !glass && (!maps.transparent || kind === 'hair');
```

MToon：

```ts
m.castShadow = m.receiveShadow = true;
```

匹配模式只覆盖：

```ts
m.receiveShadow = part.mesh.receiveShadow;
```

所以它最多是 **matched receivers**，投影体集合依旧可能不同。

如果这个差异恰好影响脸部投影，那么当前试图隔离的变量仍未被完全控制。

---

## 4.3 统计盲区

**位置：** `score.py:8–10,23–40`、`run.mjs:7,11,39–46`

| 维度 | 当前 | 主要问题 |
|---|---:|---|
| 角色 | 2 | 无法覆盖资产分布 |
| 环境 | 3 | 两两比较结果具有相关性 |
| 分辨率 | 256² | 低估亚像素闪烁、发丝细节、描边锯齿 |
| 转光角度 | 24 | 15° 时间采样过稀 |
| 转光俯仰 | 1 | 缺少顶光、底光和极点方向 |
| 强光强度 | 1 | 无曝光响应曲线 |
| 图像聚合 | 均值为主 | 局部灾难被掩盖 |
| 材质统计 | 6 类 | 虹膜、薄纱、玻璃等没有独立评分 |
| 不确定性 | 无 | 无法判断跨角色稳定性 |
| 回归门禁 | 无 | 数字退化不会自动使评分失败 |

还存在两个容易被忽视的问题。

### 空遮罩可能输出 NaN 而不失败

```py
cloth.all(-1).mean()
```

若布料不存在，NumPy 可能得到 `NaN`，打印警告后继续。

脸部遮罩为空时也存在类似问题。

必须断言有效像素数量、有限结果、预期 ID 集合和覆盖率。

### 像素数量不等于样本数量

即使遮罩有十万个像素，也无法将两个角色变成十万个独立样本。

一个角色的相邻像素共享：

- 材质。
- 纹理。
- 光照。
- 姿势。
- 空间结构。

推荐以角色为主要统计单位，环境和视角作为分层条件。扩大角色样本后，再进行配对 bootstrap 和置信区间统计。

对于目前两个角色的结果，最好维持逐角色描述，不进行显著性或总体优越性推断。

---

# 五、P2 — 工程债与进一步优化

| 文件与行号 | 问题 | 建议 |
|---|---|---|
| `compat.ts:12–13,30–35` | 大面积 `any` 隐藏了签名与节点维度错误 | 为关键节点建立窄类型封装 |
| `lighting/StylizedPhysicalLightingModel.ts:50–58,95,105` | 深度依赖 three 内部 builder/context | 固定版本并提供升级兼容性测试 |
| `uniforms.ts:4–54` | 全局共享 U，多个角色或多个引擎可能互相覆盖 | 分离 frame、camera、character uniform |
| `nodes/toonRamp.ts:33,44–48` | 每个 texel 重复创建相同 `Color` 对象 | 按行预转换颜色，降低交互重烘成本 |
| `nodes/hairKajiyaKay.ts:8,16–20` | 两行存储完全相同的噪声 | 评估单行纹理 |
| `nodes/hairKajiyaKay.ts:37–38` | 方位角乘 1.5 导致首尾相差非整数周期 | 整数周期或连续球面噪声 |
| `nodes/gtTonemap.ts:12–17,39–45` | CPU 与 GPU 对零输入的幂函数下限不完全相同 | 统一 CPU/GPU 参考公式 |
| `materials/outlineMaterial.ts:35` | 直接用 modelViewMatrix 变换法线，非均匀缩放下不严格正确 | 使用匹配空间的法线矩阵 |
| `pipeline/AnimePipeline.ts:142–170` | 未完整保存并恢复 MRT、目标及 `autoClearDepth` 原状态 | 采用状态快照与 `try/finally` |
| `pipeline/AnimePipeline.ts:30–76` | 未见集中释放全部 RT 和后处理资源的接口 | 补充明确的资源生命周期 |
| `tests/bench/run.mjs:35–36` | FP16 ID 解码忽略符号与指数 31 特殊值 | 严格验证有限性、整数范围和量化误差 |
| `tests/bench/score.py:23–40` | 硬编码模型、尺寸、环境与输出格式 | 引入版本化 manifest 和机器可读结果 |

特别说明，`k.id/16` 在当前范围内属于可以精确表示的二进制分数。MRT 使用 FP16 保存这些 ID 本身没有明显精度问题，风险主要来自覆盖、错误解码和统计归属。

---

# 六、建议采用的新下界基准

## 6.1 保留三组被测对象，增加两种输出轨道

| 对照 | 原生呈现 | 统一 HDR / 显示链 |
|---|---|---|
| MToon-default | 保留 | 增加 |
| MToon-matched | 保留 | 增加 |
| TSL-PBR-NPR | 保留 | 增加 |

这样可以分别回答：

1. 用户默认看到的最终画面有哪些差异？
2. 排除后处理以后，材质和光照模型本身有哪些差异？

## 6.2 评分建议

| 测试项目 | 主指标 | 防刷分约束 |
|---|---|---|
| 环境响应 | 方向一致性、参考响应误差 | 曝光匹配、环境能量固定 |
| 强光层次 | 高亮梯度保留率 | 同时限制黑位截断与整体压暗 |
| 时间稳定性 | 像素级 P95/P99、二阶差分 | 最低有效明暗动态范围 |
| 脸部阴影 | 阴影边界运动连续性 | 阴影面积与对比度约束 |
| 发丝高光 | 高光位置、宽度、角度连续性 | 禁止通过消除高光取得稳定性 |
| 描边 | 宽度误差、断裂率、闪烁率 | 轮廓覆盖率约束 |
| 材质辨识 | 参考材质响应、粗糙度区分 | 固定几何与贴图输入 |
| 数值安全 | 非有限值数量、负辐射度 | 硬门禁，不能被其他分数抵消 |
| 性能 | 各 Pass GPU 时间和显存 | 真实硬件、多分辨率、固定画质 |

建议暂时不要设计单一综合总分。

在缺少大量人工偏好和可信参考画面的情况下，随意组合这些指标只会把人为权重包装成科学数字。

---

# 七、按优先级排序的最终整改清单

## 🔴 P0 — 优先于继续增加视觉特性

| 顺序 | 行动 | 验收条件 |
|---|---|---|
| 1 | 修复 Ramp 负值和参数边界 | UI 全范围烘焙结果有限且非负 |
| 2 | 恢复直接光 Fresnel、Sheen 能量预算 | 直接光半球积分测试通过 |
| 3 | 移除无条件 `indirectMin` 或改为显式艺术光源 | 黑炉及 AO 测试通过 |
| 4 | 重建分层能量诊断 | 各层贡献与最终输出残差可验证 |
| 5 | 增加直接光、掠射、黑炉与极端参数门禁 | 无法通过纯金属白炉掩盖漫反射问题 |
| 6 | 采用独立、冻结的基准语义遮罩 | 改变我方材质分类不会改变参考统计样本 |
| 7 | 增加统一曝光与 Tonemap 对照 | 可以独立量化后处理收益 |
| 8 | 加入压暗、纯色脸、局部闪烁等反例测试 | 退化实现无法获得更优综合判断 |

## 🟠 P1 — 性能与鲁棒性

| 顺序 | 行动 | 主要收益 |
|---|---|---|
| 1 | 完成逐 Pass 非有限值与 FP16 范围检测 | 防止隐藏污染 |
| 2 | 修复头部半径、退化 TBN、折射、零向量 | 异常资产稳定性 |
| 3 | 关闭无用 Hair Color 写入 | 减少带宽 |
| 4 | 实现 Eye、Hair、Bloom、Transparent 功能裁剪 | 减少整帧固定成本 |
| 5 | 复用 backdrop 的不透明合成 | 消除重复全屏计算 |
| 6 | 优化 Ramp、SDF、Hair、折射采样 | 降低片元成本 |
| 7 | 为静态无高光材质建立精简着色器 | 减少 BRDF 工作 |
| 8 | 重构 Clearcoat F0 与额外高光预算 | 改进分层正确性 |
| 9 | 补齐双方投影体、姿势、材质验证 | 提高对照公平性 |
| 10 | 增加多角度、多曝光、多资产和局部统计 | 提高泛化与抗刷分能力 |

## 🟡 P2 — 长期维护

- 将 UUID 缓存键改为可验证的结构化特性键。
- 发布模式剥离诊断节点。
- 完善 TSL 类型边界与 three.js 升级测试。
- 预计算每帧固定的头部光照参数。
- 拆分全局共享 uniform。
- 建立正式的渲染资源释放与状态恢复协议。
- 保存基准 JSON、配置哈希、资产哈希、渲染器版本和实际适配器信息。
- 建立生成 WGSL 的快照与采样数量回归检查。

---

## 八、最终判断

**当前最值得警惕的，是测试通过与实际物理正确性之间的落差。**

现有工程已经具备不错的视觉表达能力，也有比普通渲染 Demo 更完整的测试设施。但以下三项结论尚未被严谨证明：

- 完整 PBR-NPR 混合模型能量守恒。
- 同等显示条件下，高光层次优于 MToon。
- 更大的环境色差代表更正确、更高级的材质响应。

如果只能安排一轮整改，我建议优先做 **能量预算、独立遮罩、统一显示链、退化反例测试**。这四项将直接决定后续每一次画质优化是否值得相信。

性能方面，最先实测 **折射双三次采样、重复全屏合成、无条件辅助 Pass、完整 PhysicalLightingModel 的无效工作**。本次没有生成最终 WGSL 或执行硬件 profiling，因此这些性能项的具体毫秒收益仍需实测，不应虚报。

**本次审计全程只读，仓库文件零修改。**