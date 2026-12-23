# VERIFICATION.md — WebGPU + Three.js TSL 次世代二游 PBR-NPR 验收与验证圣经

> **核心验收哲学**：在静态固定机位、单张白棚光下“看起来像二次元”，是最廉价的视觉幻觉。只有经受住 **动态极端光照、360° 转光、极端推拉距离、白衣强光爆光、Khronos 物理 PBR 标尺、跨硬件性能压测与 WebGL2 强制降级** 全部考验，并满足 **可编程像素/数学断言 + 自动化感知视觉回归**，才算真正实现了工业级 **TSL-PBR-NPR**。

> [!IMPORTANT]
> **双层执行门禁架构（适配 Claude Code Web 无 GPU 云端 + Colab GPU 硬件验收）**：
> * **Tier 1 — 云端无 GPU 必过门禁（`pnpm verify:cpu`，秒级跑通、不卡死）**：TypeScript 类型检查、`gltf-transform validate` + PBR 通道/色彩空间审计、Vitest 全部纯数学/法线/色彩单测、以及低分辨率 SwiftShader 冒烟测试（验 WGSL/TSL 零编译错、零 `uncapturederror`、非全黑/非 NaN）。
> * **Tier 2 — 硬件 GPU / Colab 验收门禁（下文标注 `[GPU-WIP / Colab Gate]`，`pnpm verify:gpu`）**：吃 GPU 的满分辨率 300 帧 `timestamp-query` 性能预算、全量 5×4 TOD 轨迹 NVIDIA FLIP 视觉回归、白炉测试与 Specular AA 8 帧微移方差压测、4 人同屏显存压测与真机 60fps 验收。云端无 GPU 开发期允许标记为 WIP，接入 Colab GPU（T4/L4）或真机后一键收割。

```mermaid
flowchart LR
    A["1. LookDev 标定场<br/>色卡/球组/5套TOD/4条轨迹"] --> B["2. 8项真假试金石<br/>LT-01 ~ LT-08"]
    B --> C["3. 12项 Debug View<br/>MRT A/B分屏 10秒定位"]
    C --> D["4. 自动化视觉回归<br/>Playwright + NVIDIA FLIP<br/>+ 4大像素/数学硬断言"]
    D --> E["5. 性能与跨平台压测<br/>Timestamp Query / RenderDoc<br/>+ WebGL2 Fallback"]
    E --> F["6. M0→M5 门禁放行<br/>PR 一票否决清单"]
```

---

## 一、8 项“真假 PBR-NPR”试金石测试（Litmus Tests）

> **执行铁律**：任何重大 Shader 改动或里程碑合入前必须跑完以下 8 项测试。**命中任意 Fail 红线直接打回，不允许以“这个角度玩家看不到”为由豁免。**

| 编号 | 测试名称 | 操作动作（Action） | ✅ 真·TSL-PBR-NPR 表现（Pass） | ❌ 假货 / 翻车典型表现（Fail） |
| :-: | :--- | :--- | :--- | :--- |
| **LT-01** | **极端 HDRI 一键切换** | 正面 3/4 视角（`2.2m`），**零参数修改**一键从晴空日光 HDRI 切到赛博霓虹夜景 HDRI。 | 服饰金属/漆皮**实时反射青紫霓虹高光与环境色带**；脸部皮肤受控微偏冷但五官干净通透，**不发灰、不死黑**。 | 金属/漆皮反射毫无变化（贴图画死/纯 MatCap 假 PBR）；或脸部直接变泥巴色/死黑。 |
| **LT-02** | **360° 环绕转光 + 俯仰扫描** | 主光水平 360° 匀速旋转，俯仰依次设 `-15° / +25° / +65°`，锁定头颈特写（`1.0m`）。 | 双通道 Face SDF 在 `0°/±90°/180°` 跨象限**零跳变、零闪烁、无鼻梁烂影**；下颌到锁骨明暗色温连续（**零手办插头感**）。 | 过中轴瞬间整张脸阴影“啪”地翻转；顶光/底光炸出三角黑斑；头白亮而脖子死黑像乐高插头。 |
| **LT-03** | **极端推拉距离测试** | 相机从 `0.5m` 贴脸特写匀速拉远至 `12~15m` 远景，侧逆光位激发 Depth Rim。 | `0.5m` 描边精致（`1~2px`）无裂边无穿模；`12m` 平滑衰减不糊成“黑炭团”；Depth Rim 全距离宽度可控不闪烁。 | 贴脸描边炸粗框或硬边三角形裂口；远景整个人糊成黑影；Depth Rim 贴脸爆大片白边或远景变火柴人。 |
| **LT-04** | **白衣 + 强主光极限爆光** | 角色穿纯白服饰（Albedo `0.85~0.92`）+ 自发光饰品（`3.0`），主光强度推至 `3.5`，开 Bloom。 | `MRT: Emissive` 中**仅自发光饰品非零**，白衣与脸严格为 `0`；最终画面绝不糊脸、不爆白衣；GT Tonemap 保留褶皱与通透肤色。 | 主光一拉高，白衣和额头泛起“圣光糊脸”（全屏阈值 Bloom 伪装）；高饱和红/肤色发黄偏色（误用未调 ACES）。 |
| **LT-05** | **灰模多材质分层盲测** | 切至 `Lighting Only`（Albedo 统一置 `0.5` 中灰），同框观察金属、漆皮、丝袜/布料、皮肤、头发。 | **纯灰模下肉眼即可一眼分清 5 类材质**：金属锐利 GGX+IBL、漆皮双层 Clearcoat、布料/黑丝 Sheen 绒光、头发双层 Kajiya-Kay 天使环、皮肤柔和无油光。 | 切灰模后全身高光形状雷同，全员像同一种半哑光 PVC 塑料手办；头发是圆点油光而非发丝带。 |
| **LT-06** | **头部多 Pass 协同特写** | `0.6m` 眼部特写，左右 `±45°` 转镜头 + 主光俯仰 `0°→+50°`。 | 刘海在额头投射随光移动且**不与 Face SDF 叠加重黑**的深度阴影；眉眼受控半透且**不被刘海描边割裂**；虹膜具真实内凹视差与反光向月牙焦散。 | 额头阴影死不动或满屏条纹痤疮；暗面+刘海阴影叠成脏黑斑；眉毛实心贴在头发外或眼球像贴纸。 |
| **LT-07** | **纯正逆光暗部保底** | 主光移至正后方 `180°`，IBL 压低至 `0.15` 模拟暗角夜战。 | 角色正面保留清晰五官与干净冷/暖阴影色倾向（不死黑）；外缘由 Depth Rim 勾勒锐利剪影与深色背景分离。 | 正面大面积 RGB 跌破 `(15,15,15)` 成黑炭；或暴力拉高 AmbientLight 导致画面发灰发平。 |
| **LT-08** | **WebGL2 降级与零作弊审计** | 对比默认 WebGPU 与 `?forceWebGL=1`，依次切遍全部 12 项 Debug View。 | WebGL2 正常出图，0 Fatal Error，核心风格一致；`Albedo` 视图证明无手绘写死阴影，所有通道数据真实独立。 | 切 WebGL2 黑屏/报错材质/FBO Incomplete；切 `Albedo` 发现光影全画死在 BaseColor 里。 |

---

## 二、标准 LookDev 标定场景（Calibration Rig）与免费测试资产

### 2.1 标定场布局（`?mode=lookdev`，严禁开启 Auto-Exposure）

锁定 `outputColorSpace = SRGBColorSpace`、`toneMappingExposure = 1.0`。以角色中心 `(0, 0, 0)`（身高 `1.65~1.75m`，面向 `+Z`）为基准：
* **左侧标定架（`x = -1.2m`）**：
  * **Macbeth ColorChecker 24 色卡**（Lit 受光 vs Unlit 参考双卡对照）→ 校验 GT Tonemap 无色偏、肤色不发灰；
  * **18% 漫反射灰球**（`Albedo=0.18, Rough=1.0`）→ 校验 Key-to-Fill 能量比与暗部保底；
  * **100% 镜面铬球**（`Albedo=1.0, Rough=0.0, Metal=1.0`）→ 校验 PMREM IBL 方向对齐与高光动态范围。
* **右侧 5 联材质校准球组（`x = +1.0 ~ +2.2m`，使用 USD ShaderBall）**：
  1. **动漫皮肤球**（Skin Ramp + Terminator SSS）
  2. **风格化金属球**（`Metal=1.0, Rough=0.22` + IBL）
  3. **黑丝球**（`Fresnel` 透肉 + Charlie Sheen）
  4. **漆皮球**（`Rough=0.45 + Clearcoat=1.0, ClearcoatRough=0.08`）
  5. **哑光布料球**（`Rough=0.90` + Sheen，压测纯白不溢光）

### 2.2 5 套标准 TOD 光照预设 + 4 条自动化压力轨迹

| 预设 | 主光 `(方位角, 俯仰角)` | 色温 / 强度 | IBL 强度 | 核心压测目标 |
| :--- | :--- | :--- | :---: | :--- |
| **TOD-01 正午强光** | `(15°, +72°)` | `5800K / 3.2` | `1.0` | 头顶天使环不死白、白衣不爆曝光、刘海投影不成黑面具 |
| **TOD-02 35° 经典主光** | `(+35°, +30°)` | `5200K / 2.2` | `0.85` | 立绘黄金基准：Face SDF 鼻梁三角影、颈部无缝过渡 |
| **TOD-03 侧逆光** | `(+140°, +22°)` | `3600K / 2.8` | `0.75` | Depth Rim 衔接、发丝/黑丝透光、SDF 侧逆光过渡 |
| **TOD-04 正背光** | `(180°, +15°)` | `4200K / 3.0` | `0.65` | 全脸暗部通透度（不死黑）、剪影包边均匀性 |
| **TOD-05 赛博霓虹暗光** | `(-45°, +25°)` + 洋红/青蓝双补光 | `7500K / 0.8` + 补光 `2.5` | `0.55` | 高饱和双色光下 GT Tonemap 抗偏色、Selective Bloom 零糊脸、漆皮霓虹反射 |

* **4 条必测确定性轨迹**：
  1. **360° 水平转光**（`Elevation=+25°`，每 `5°` 采样，重点加密 `±88°~92°` 与 `178°~182°`）；
  2. **-60° ~ +80° 俯仰转光**（验证底光防恐怖影、顶光防发旋死白）；
  3. **0.5m → 15m 相机拉推**（停驻 `0.5m / 1.8m / 5.0m / 15.0m` 验描边与 Depth Rim）；
  4. **大 FOV（65°）屏幕边缘离轴测试**（角色置于 `NDC.x = ±0.55`，验 View-Space 偏移不畸变）。

### 2.3 零成本公开免费标准测试资产清单（100% 合规权威源）

* **官方标准 VRM 角色**：
  * Seed-san (VRM 1.0, **CC0**，公开仓库默认主力): `https://github.com/vrm-c/vrm-specification/blob/master/samples/Seed-san/vrm/Seed-san.vrm`
  * Alicia Solid (VRM 0.x, niconico 免费测试许可，仅作本地 `-Z` 轴向兼容测试): `https://github.com/vrm-c/UniVRM/blob/master/Tests/Models/Alicia_vrm-0.51/AliciaSolid_vrm-0.51.vrm`
* **Face SDF 贴图与烘焙工具（零版权风险）**：
  * 开源 SDF 序列帧烘焙器（基于 CC0 角色如 Seed-san 自烘焙）：`https://github.com/akasaki1211/sdf_shadow_threshold_map`、`https://github.com/yeczrtu/QuickSDFBlender`
  * *(严禁直接分发任何商业游戏解包 SDF 或角色模型进公开仓库)*
* **Khronos 官方 glTF 2.0 PBR 材质校准资产** (`https://github.com/KhronosGroup/glTF-Sample-Assets`, CC0 / CC-BY 4.0):
  * `Models/USDShaderBallForGltf/`（5 联材质校准球几何体）
  * `Models/MetalRoughSpheres/`（Metallic-Roughness 能量守恒与梯度验收）
  * `Models/NormalTangentMirrorTest/`（Normal Map 切线空间 + 镜像 UV 手性 `tangent.w` 验收）
  * `Models/CompareClearcoat/`（漆皮/双层清漆能量衰减验收）
  * `Models/CompareSheen/`（丝绒/织物/黑丝 Charlie Sheen 验收）
  * `Models/AnisotropyStrengthTest/`（拉丝金属/缎面丝绸各向异性验收）
  * `Models/TransmissionTest/` & `Models/DragonAttenuation/`（透明宝石/水晶 IOR 与厚度吸收验收）
* **Poly Haven CC0 多时段 HDRI（精准对应 5 套 TOD）**：
  * TOD-01: `https://polyhaven.com/a/sunflowers_puresky`
  * TOD-02: `https://polyhaven.com/a/studio_small_09`
  * TOD-03: `https://polyhaven.com/a/kiara_1_dawn`
  * TOD-04: `https://polyhaven.com/a/kloppenheim_06_puresky`
  * TOD-05: `https://polyhaven.com/a/neon_photostudio` / `https://polyhaven.com/a/shanghai_bund`

### 2.4 PBR 底座专项验收矩阵（PBR-01 ~ PBR-08，对标 Khronos glTF 2.0 标尺）

> **核心原则**：PBR-NPR 的高级感有一半来自 PBR 底座的物理严谨性。若底座能量不守恒、金属漏漫反射、镜像法线反转或清漆叠加过曝，套再好的 NPR Ramp 也会显得像“廉价塑料”。以下 8 项 PBR 专项验收与 NPR 验收同等权重：

| 编号 | PBR 验收维度 | 标准测试资产 | ✅ PASS 物理与视觉标准 | ❌ FAIL 典型翻车 |
| :-: | :--- | :--- | :--- | :--- |
| **PBR-01** | **Metallic-Roughness 能量守恒与 IBL 梯度** | `MetalRoughSpheres` | `Metalness=1.0` 纯金属**严禁残留任何 NPR Diffuse**（`diffuse *= 1 - metalness`）；`Roughness 0→1` 时 GGX 直接光与 PMREM IBL 模糊度平滑连续，无低粗糙度过曝炸点。 | 纯金属暗部发灰（漏漫反射）；IBL 模糊度呈阶梯断层（Mipmap 采样错）；粗糙度 `0.0` 出现 NaN/白点。 |
| **PBR-02** | **Normal Map 切线空间与镜像 UV 手性** | `NormalTangentMirrorTest` | 法线绿通道（OpenGL `+Y`）无翻转；左右对称镜像 UV（`tangent.w = -1`）接缝处高光与 Stylized Ramp 阴影方向完全一致，无明暗反转黑线。 | 镜像一侧凹凸完全相反（漏乘 `tangent.w`）；UV 接缝处出现明显黑线或高光断层。 |
| **PBR-03** | **AO（Ambient Occlusion）作用域隔离** | `USDShaderBall` + ORM 贴图 | `ORM.R`（AO）严格作用于**间接光（IBL Diffuse/Specular）**及可控 NPR 常暗；**严禁粗暴直乘直接光 Specular**，强光直射金属凹槽时仍保留锐利高光。 | AO 直接乘在最终像素上，导致强光下金属铆钉/衣褶直接光高光全灭，发脏发死。 |
| **PBR-04** | **Clearcoat 双层能量衰减与独立法线** | `CompareClearcoat` | 漆皮/陶瓷清漆层（`clearcoat=1, rough=0.08`）呈现独立锐利反射，底层漫反射/GGX 按菲涅尔正确衰减不超能；支持底层皮革纹与表层光滑漆面双法线分离。 | 清漆高光与底层高光简单相加导致过曝死白；表层漆面错误继承底层粗糙皮革法线。 |
| **PBR-05** | **Charlie Sheen 微绒与暗部防灰** | `CompareSheen` + 黑丝球 | 掠射角（`N·V→0`）呈现细腻丝绒/尼龙泛光且能量守恒；在 TOD-04/05 暗光下 Sheen 受主光与 IBL 调制，**绝不在黑暗处自发光发灰**。 | 暗光/逆光下布料与黑丝边缘泛出诡异死白塑料雾（Sheen 未乘光照衰减）。 |
| **PBR-06** | **Anisotropy 拉丝金属与缎面高光** | `AnisotropyStrengthTest` | 金属扣/刀剑/丝绸高光沿切线与旋转贴图方向平滑拉伸，旋转视角时高光形态符合物理各向异性分布，与头发 Kajiya-Kay 形成清晰质感区隔。 | 各向异性旋转贴图失效或方向错乱，高光退化为普通各向同性圆斑。 |
| **PBR-07** | **Transmission / IOR 透明宝石与水晶** | `TransmissionTest` / `DragonAttenuation` | 宝石/水晶折射率（IOR）、粗糙模糊透射与厚度吸收色（Attenuation）正确；与 Opaque MRT 管线共存时无黑边、不污染法线缓冲。 | 宝石发黑/全白死透，或写入 MRT 导致背后角色 Depth Rim 穿帮。 |
| **PBR-08** | **Stylized GGX 与阴影耦合守恒** | 5 联球 + 角色金属件 | `directDiffuse`（NPR Ramp）与 `directSpecular`（Stylized GGX）加和能量受控；进入 ShadowMap 阴影区时**直接光高光正确衰减归零**，仅保留柔和 IBL 环境反射。 | 角色处于阴影中时衣服金属仍闪耀刺眼直接光高光（漏乘 `shadowAttenuation`）。 |

---

## 三、12 项必配 Debug View 诊断视图体系（10 秒定位 Bug）

在 `RenderPipeline` 末端通过 `uniform('int', 'uDebugMode')` 路由 + `uSplitX` 竖向 A/B 分屏实现零重编译秒切（**注意：数据类视图必须绕过 Tonemapping**）：

| # | Debug View 名称 | 健康基准（长什么样才算对） | 10 秒定位什么 Bug |
| :-: | :--- | :--- | :--- |
| **01** | **Pure Albedo (Unlit)** | 扁平均匀，无写死阴影，无非法 `<0.04` 或 `>0.9` 反射率 | sRGB/Linear 双重 Gamma、违规在贴图画死光影 |
| **02** | **World / View Normal** | 蓝紫/粉绿柔和连续，接缝无硬断裂 | 法线绿通道 Y 轴翻转、切线手性错、蒙皮未转法线 |
| **03** | **Smooth Outline Normal** | 硬边/衣领/发尖完全连续，叠加长度检测无红点 | 描边硬边裂口、焊点容差错导致零向量 |
| **04** | **ORM 通道分离 (R/G/B)** | AO 仅缝隙暗；Roughness 皮肤亮/金属暗；Metalness 非黑即白 | 通道接反、Metalness 被误做 sRGB、Roughness=0 噪点 |
| **05** | **Face SDF 场与阈值等值线** | 鼻梁向两侧平滑等高线，转光时荧光绿边界丝滑推移 | SDF U 轴翻转写反、头骨 Forward/Right 轴向错、压缩锯齿 |
| **06** | **Hair Depth Buffer** | 仅头发清晰灰度层次，背景与身体纯白 `1.0` | 刘海投影错位、投影矩阵未同步、深度精度丢失 |
| **07** | **Screen-Space Depth Rim Mask** | 仅受光侧轮廓呈均匀细白边，内部五官全黑 | 偏移未做距离缩放糊脸、WebGPU Y 轴反向、MSAA 边缘毛刺 |
| **08** | **MRT Emissive / Bloom Source** | 95%+ 纯黑；**脸部与白衣严格全黑**；仅眼高光/特效亮 | 脸部/白衣误触发 Bloom 糊脸 |
| **09** | **Direct Diffuse / Specular 分离** | Diffuse 色阶干净；Specular 天使环连贯、皮肤无油斑 | 能量不守恒过曝、头发切线方向反、暗部漏高光 |
| **10** | **Luminance 热力图 / 过曝告警** | 主体落于 `0.18~0.75` 绿黄区，无大面积洋红（`>1.0`）告警 | HDR 曝光失控、IBL+主光叠乘过曝 |
| **11** | **Material ID / Shading Mask** | 部位边界严格贴合 Mesh 分组，无杂点串色 | 皮肤误走金属分支、KTX2 压缩串扰 Mask |
| **12** | **NaN / Inf / 非归一化探测器** | 全图安静暗灰，**零品红/荧光黄噪点**（1px 即 P0 Bug） | `pow(negative, x)` NaN 经 Bloom 炸成全屏黑块 |

---

## 四、自动化视觉回归（CI/CD）与 4 大像素/数学硬断言

### 4.1 Playwright + WebGPU (Dawn / SwiftShader) CI 配置要点
* **Linux 无 GPU Runner 防黑屏铁律**：使用 `xvfb-run` 提供虚拟帧缓冲 + `headless: false`（或 `--headless=new`）+ SwiftShader Vulkan 参数：
  ```ts
  args: [
    '--no-sandbox', '--enable-unsafe-webgpu',
    '--use-angle=vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader',
    '--enable-features=Vulkan,WebGPU', '--disable-vulkan-fallback-to-gl-for-testing', '--ignore-gpu-blocklist'
  ]
  ```
  *(macOS Runner 走原生 Apple Metal，仅需 `--enable-unsafe-webgpu`，严禁加 Linux Vulkan 参数。)*
* **确定性控制**：CI 模式（`?ci=1`）锁定 `deviceScaleFactor: 1`、固定 `uTime = 0`、关闭 TAA 抖动与相机阻尼，截图前必须等待 `await device.queue.onSubmittedWorkDone()`。

### 4.2 图像对比算法：主推 NVIDIA FLIP（`flip-evaluator`）
* **为什么不用纯 Pixelmatch / SSIM**：Pixelmatch 对跨驱动 1px 光栅化抖动极度敏感易误报；SSIM 对纯色相偏移（Hue Shift）迟钝。**NVIDIA FLIP**（HPG 2020）模拟人眼快速交替对比，支持 **HDR-FLIP**（OpenEXR），能精准捕获色偏、高光爆点与锯齿并输出 Magma 误差热力图。
* **CI 分级容差门禁**：
  * **同环境锁镜像（主门禁）**：`Mean FLIP <= 0.015`，`P95 FLIP <= 0.05`，`Max FLIP <= 0.25`；
  * **跨硬件/驱动升级**：`Mean FLIP <= 0.035`，`P99 FLIP <= 0.15`。

### 4.3 4 大可编程像素与数学级硬断言（`readRenderTargetPixelsAsync` + `vitest`）

1. **脸部亮度永不触发 Bloom**：读回 `FloatType` HDR 缓冲 + `MaterialID Mask`，计算所有脸部像素线性亮度 $Y = 0.2126R + 0.7152G + 0.0722B$，硬断言 **`max(Y_face) <= 0.98 < BLOOM_THRESHOLD`**，且 `sum(emissive_face) === 0`。
2. **平滑法线零 NaN / 零向量**：Vitest 遍历 `aSmoothNormal` 断言全部 `Number.isFinite`、模长 $|\|\mathbf{n}\|_2 - 1| < 10^{-3}$、且 $\mathbf{n}_{\text{smooth}}\cdot\mathbf{n}_{\text{orig}} > -0.2$；GPU 侧 Debug View #12 告警像素数 `=== 0`。
3. **GT Tonemap 严格单调 & OKLCH 色相偏移受控**：扫描 $x \in [0, 100]$ 断言 $f(x_{i+1}) \ge f(x_i) - 10^{-6}$ 且 $f(x) \le P$；在 36 色相高饱和色下用 **OKLCH** 度量：中低曝光区（$E \le 1.0$）色相偏移 **$|\Delta h^\circ| < 3.0^\circ$**，高光区（$1 < E \le 4$）**$|\Delta h^\circ| < 12.0^\circ$**。
4. **360° 转光脸部无 Pop 跳变检测**：步长 $5^\circ$ 采 72 帧脸部亮度均值 $\bar{Y}(\phi_k)$，硬断言：
   * 一阶差分（帧间突跳）：$\max |\bar{Y}(\phi_{k+1}) - \bar{Y}(\phi_k)| < 0.04$；
   * 二阶差分（SDF 翻转拐点尖刺）：$\max |\bar{Y}(\phi_{k+1}) - 2\bar{Y}(\phi_k) + \bar{Y}(\phi_{k-1})| < 0.025$；
   * 首尾闭环：$|\bar{Y}(360^\circ) - \bar{Y}(0^\circ)| < 10^{-3}$。

### 4.4 PBR 专项硬断言：白炉测试（White Furnace）+ 4 大 PBR 像素断言 + 零显存泄漏

1. **物理白炉测试（White Furnace Test）`[GPU-WIP / Colab Gate]`**：
   * 场景仅设纯白均匀 PMREM 环境（`RGB=(1,1,1)`，零直接光、关 Fog/PostProcessing，`NoToneMapping` + `LinearSRGBColorSpace`），渲染 `FloatType` RT 读回 `Metalness=1.0, Albedo=(1,1,1)` 球体（`Roughness ∈ [0.05, 0.2, 0.4, 0.6, 0.8, 1.0]`）；
   * 硬断言：全粗糙度区间 `|mean(L) - 1.0| < 0.05`（`< 5%` 能量守恒误差）、`max(RGB) <= 1.05`（严禁能量爆炸）、`min(L) >= 0.90`（严禁暗化黑边）、通道色偏 `< 0.01`。
2. **P1 金属度漫反射隔离断言**：`Metalness = 1.0` 球体在 `DirectDiffuse` & `IndirectDiffuse` Debug View 下，前景像素严格 **`max(RGB) === 0.0`**。
3. **P2 Specular Occlusion 暗角防漏光断言**：纯黑 `aoMap (R=0)` + 亮白 IBL（无直接光）下，`IndirectSpecular` 前景像素 **`P95 < 0.05`、`max < 0.08`**（对照组 `aoMap=1` 恢复 `> 0.95`）。
4. **P3 Specular AA 远景抗闪烁断言 `[GPU-WIP / Colab Gate]`**：高频法线贴图金属球远景渲染 8 帧（每帧相机微移 `0.15°`），断言帧间平均亮度差 `mean(Δt) < 0.03`、尖峰 `Δt > 0.25` 像素占比 `< 0.5%`，且相比关闭 Specular AA 时间方差下降 `>= 40%`。
5. **P4 阴影区直接光高光归零断言**：ShadowMap 完全遮挡 ROI（避开 PCF 边界内缩 ≥ 4px）内，`DirectSpecular` 严格 **`< 1e-4`**，完整渲染与“关直接光 IBL 基线”差值 `< 0.005`。
6. **glTF 2.0 PBR 扩展与色彩空间 CI 审计（Tier 1 CPU 必过）**：
   * 运行 `npx gltf-transform validate`（`numErrors === 0`）+ 自定义 `audit-pbr-gltf` 脚本：校验全标准仅 4 张贴图（`baseColor / emissive / sheenColor / specularColor`）为 sRGB、其余全部 Linear；拦截 JPEG 承载 `sheenRoughness / specular` Alpha 通道；拦截未配 `transmission` 的 `volume` 与缺 `TANGENT` 的 `anisotropy`。
7. **WebGPU 零显存泄漏断言（`assertZeroGpuLeak`）**：连续执行 20 次“加载角色 → 渲染 5 帧 → `disposeCharacterBundle` 销毁”循环后，硬断言 **`Δgeometries === 0` 且 `Δtextures === 0`**。

---

## 五、WebGPU 性能度量、硬件预算与 WebGL2 Fallback 验收

### 5.1 真实 Profiling 工具链（2025–2026）
* **Three.js 内置 GPU 计时**：开启 `new WebGPURenderer({ trackTimestamp: true })`（启动 Chrome 加 `--enable-webgpu-developer-features` 解除 100μs 安全量化），每帧 `await renderer.resolveTimestampsAsync(TimestampQuery.RENDER)`，配合 `stats-gl` 实时监控；用 `await renderer.debug.getShaderAsync(scene, camera, mesh)` 导出编译后的 WGSL。
* **抓帧与离线剖析**：
  * **`webgpu-inspector`**（Chrome 扩展，Spector.js 的 WebGPU 继任者）：查看实时 Buffer/Texture/BindGroup，自动注入 Pass Timestamp 并检视 MRT 像素。
  * **RenderDoc**（Windows D3D12/Vulkan 进程注入抓 Chrome GPU PID，加 `--enable-dawn-features=use_user_defined_labels_in_backend,emit_hlsl_debug_symbols`）。
  * **Xcode Metal GPU Frame Capture**（macOS / iOS Safari 26+ 检查 Tile Memory 溢出）。
  * **WGSL 静态指令剖析**：`naga` (WGSL → SPIR-V) → ARM **`malioc`** / AMD **`rga`** 检查寄存器溢出。

### 5.2 硬性性能预算表（Desktop vs Mobile）

| 验收维度 | Desktop 单角 / 4人多角<br>(1080p 核显 / 2K 3060) | Mobile 单角 / 4人多角<br>(DPR 2, iOS Safari 26+ / Android) |
| :--- | :---: | :---: |
| **目标帧率 / P99** | ≥ 60 FPS / P99 ≤ 18–20 ms | 单角 60 FPS / 多角 ≥ 30 FPS 稳态 |
| **GPU 总预算** | **≤ 8.0 / 12.0 ms** | **≤ 11.0 / 20.0 ms** |
| ├ Shadow + Hair Depth PrePass | 0.8 / 1.8 ms | 1.2 / 2.8 ms *(移动端 Hair Depth 降 1/2 分辨率)* |
| ├ Main Forward + MRT (≤2 附件) | 3.8 / 6.5 ms | 5.2 / 10.5 ms *(严禁 4+ MRT 爆 Tile Memory)* |
| ├ Screen-Space Depth Rim (1–2 Tap) | 0.6 / 0.8 ms | 1.0 / 1.4 ms |
| ├ Selective Bloom (HalfFloat) | 1.0 / 1.1 ms | 1.6 / 2.2 ms *(移动端 1/2 起降采样 ≤4 级)* |
| └ Tonemap + Grading + FXAA (单 Pass) | 0.8 / 0.8 ms | 1.2 / 1.5 ms |
| **总 DrawCalls 上限** | ≤ 60 / ≤ 180 | ≤ 45 / ≤ 120 |
| **总显存（KTX2 压缩后）** | ≤ 120 / ≤ 320 MB *(单角 ≤35 MB)* | ≤ 90 / ≤ 220 MB *(含 RT 总计 ≤300 MB)* |
| **主材质采样数 / px** | ≤ 8 次/px | ≤ 6 次/px |
| **运行期 WGSL 编译卡顿** | **≤ 30 ms** *(Loading 阶段用 `compileAsync` 预热)* | **≤ 50 ms** *(严禁运行期改动 TSL 节点拓扑)* |

### 5.3 WebGL2 Fallback 验收矩阵（强制 `?forceWebGL=1` 必测）
* **MRT 上限**：业务 MRT 封顶 **≤ 2 个**（`output` + 打包特征图），禁止在 WebGL2 路径对不同 MRT 配异构 BlendMode。
* **Depth + MSAA 冲突**：检测到 `!renderer.backend.isWebGPUBackend` 时，**强制关闭 ScenePass MSAA**（`samples = 0`），统一交由末端 FXAA；验证 NDC Z（WebGPU `[0,1]` vs WebGL2 `[-1,1]`）线性深度一致。
* **Float16 RenderTarget**：全程优先 `HalfFloatType`（RGBA16F），不支持浮点 RT 写入时自动降级 `UnsignedByteType` 并关闭 HDR Bloom，**0 FBO Incomplete、0 WebGL Error**。
* **Compute 守卫**：所有 GPU Compute 头发/布料物理必须包裹 `if (renderer.backend.isWebGPUBackend)`，WebGL2 降级为 CPU 轻量 SpringBone。

---

## 六、M0 → M5 分阶段里程碑门禁（Definition of Done）与一票否决清单

### 6.1 分阶段验收清单

* **M0 — 基础设施与色彩基线**
  - [ ] `WebGPURenderer` + `KTX2Loader`（sRGB/Linear 严格区分）+ **GT Tonemap** 跑通，0 Console Error。
  - [ ] Macbeth 24 色卡 Unlit 1:1 还原误差 `≤ ±1/255`（`ΔE2000 < 1.0`），KTX2 相比 PNG 显存降幅 `≥ 65%`。
  - [ ] `gltf-transform validate` + PBR 扩展与色彩空间审计 0 Error（仅 4 张贴图 sRGB，无 JPEG 丢 Alpha）。
* **M1 — Stylized PBR 身体服饰底座**
  - [ ] `StylizedPhysicalLightingModel` 实现 Multi-Scattering GGX + Dual-Lobe Stylized GGX + Specular AA + Frostbite Specular Occlusion + Sheen + Clearcoat + Stylized Ramp + 暗部保底（纯逆光最低亮度 `≥ 0.08`）。
  - [ ] 通过 **LT-01**（HDRI 切换）、**LT-05**（灰模 5 材质分辨）、**LT-07**（暗部保底）及 **PBR-01~PBR-08** 物理材质验收。
  - [ ] 通过 PBR 像素断言 **P1**（金属漫反射 `===0`）、**P2**（Specular Occlusion `P95<0.05`）、**P4**（阴影区 DirectSpecular `===0`）；**白炉测试**与 **P3 Specular AA** 标为 `[GPU-WIP / Colab Gate]`。
* **M2 — 头部强 NPR 闭环与无缝衔接**
  - [ ] 双通道 360° Face SDF + 颈部法线/Ramp 无缝衔接（接缝上下 4px 亮度跳变 `< 8%`）+ 双层 Kajiya-Kay + 眼球视差焦散（30° 偏转可见 `≥ 2px` 内凹位移）。
  - [ ] 通过 **LT-02**（360° 转光，一阶差分 `<0.04`、二阶差分 `<0.025`）。
* **M3 — 多 Pass 深度、轮廓、阴影与舞台协同**
  - [ ] Per-Character 紧贴阴影（Texel Snapping）+ Vogel Disk 滤波 + `receivedShadowNode` 旁路染色（零双重叠黑）+ 脚底胶囊接触阴影；Hair Depth 刘海投影 + 眉眼透视 + 平滑法线描边 + Depth Rim。
  - [ ] 通过 **LT-03**（极端推拉）、**LT-06**（头部多 Pass 协同）；多 Pass 单角 DrawCall 增量 `≤ +12`。
* **M4 — 色彩科学、MRT Selective Bloom、Debug 工具链与动态演出**
  - [ ] MRT Selective Bloom 实现白衣/脸部泄露率严格 **`0.00%`**；12 项 Debug View 秒切（`<50ms`）；Tweakpane 预设 JSON 导出重载零像素差。
  - [ ] 通过 **LT-04**（白衣极限爆光）、**LT-08**（Debug View 零作弊审计）；连续 20 次换角 **`assertZeroGpuLeak`（`Δgeo=0, Δtex=0`）** 通过。
* **M5 — 跨平台性能与自动化视觉回归 CI**
  - [ ] **Tier 1（云端无 GPU 必过）**：TS + glTF 审计 + Vitest 全绿 + 低分 SwiftShader 编译与非 NaN 冒烟全绿 + 强制 `?forceWebGL=1` 降级无报错。
  - [ ] **Tier 2 `[GPU-WIP / Colab Gate]`**：桌面/移动真机或 Colab GPU 跑通 300 帧 `timestamp-query` 预算（桌面 ≤8/12ms、移动 ≤11/20ms）、全量 NVIDIA FLIP（LT-01~08 + PBR-01~08）与白炉/Specular AA 压测全绿。

### 6.2 PR 合并一票否决清单（Merge Blockers）
任意 PR 命中以下 **6 条红线之一** 直接阻断合并：
1. **白衣/脸部 Bloom 泄露**：`MRT: Emissive` 非自发光区泄露率 `> 0%`；
2. **脸部转光跳变或脏影**：360° 转光出现肉眼跳变或二阶差分 `≥ 0.025`；
3. **远景黑炭 / 硬边裂口**：`12m` 描边糊死五官或硬边裂开；
4. **灰模塑料同质**：`Lighting Only` 下无法区分金属/漆皮/布料/头发/皮肤；
5. **降级黑屏或 NaN**：`forceWebGL: true` 黑屏报错，或 Debug View #12 检出 `≥ 1px` NaN/Inf；
6. **未签字的视觉回归漂移**：NVIDIA FLIP 超出阈值且无 TA 确认更新 Golden Snapshot。
