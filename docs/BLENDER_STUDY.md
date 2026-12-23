# 流萤研究

流萤是**研究样本**，不是画质目标，也不是核心的调参依据。这份文档记录怎么复现参考图、怎么在 TSL 里拆解它、学到了什么，以及哪些结论能带回核心。研究规则见 [BENCHMARK](../BENCHMARK.md)。

## 结论

- 参考图可以从零复现，也可以在 TSL 里逐项解释：脸、头发、身体、描边的平均色差最终降到 0.13～1.29。
- 色差下降几乎全部来自接入这个游戏的私有贴图通道和它的节点公式。**这些代码留在 `tests/bench/hsr`，没有进入核心**，因为只有单角色证据。
- 能带回核心的是方法和一个候选想法，见文末。
- 没有做的：与官方立绘、实机画面逐项对照。所以它只是“社区工程的忠实复现”，不能当作官方效果。

## 复现参考图

使用 Blender 5.3.1 原版 EEVEE 与 google-colab-cli 0.8.1，需要 T4 配额。先按 [COLAB_BENCHMARK](../COLAB_BENCHMARK.md) 授权，在项目根目录执行：

```bash
npm ci
bash scripts/blender/colab.sh tests/bench/out/firefly-001   # 每次用新的输出目录
node tests/bench/check-study.mjs tests/bench/out/firefly-001/surface tests/bench/out/firefly-001
```

不传工程时，远端按固定提交重建。已有工程时，把 `Firefly-study.blend` 作为第二个参数可以跳过重建。脚本只接受这个工程系列，不要用它渲染任意未知的 `.blend`。脚本会停止自己的会话；被强制中断时用 `colab sessions` 检查，只停止该次输出里的会话。

检查 `qa.json` 里的 `device`：CUDA 可用不代表 EEVEE 用了 GPU。`REVIEW_REQUIRED` 只说明自动检查完成。十张图要逐张打开看：眼神、鼻影、脸中线、头发、透明边缘、鞋与头顶裁切。

本地重建与故障注入：

```bash
bash scripts/blender/rebuild.sh tests/bench/out/build-001
export QA_BLEND="$PWD/tests/bench/out/build-001/Firefly-study.blend"
export QA_OUT="$PWD/tests/bench/out/local-001"
blender -b --factory-startup -Y --python-exit-code 1 -P scripts/blender/negative.py
blender -b --factory-startup -Y --python-exit-code 1 -P scripts/blender/render.py
cp "$QA_BLEND" "$QA_OUT/"
QA_DIR="$QA_OUT" blender -b --factory-startup -Y --python-exit-code 1 -P scripts/blender/export.py
node tests/bench/check-study.mjs "$QA_OUT/surface" "$QA_OUT"
```

四个故障注入分别覆盖：Ramp 接错、FaceMap 色彩空间错误、头部尺度错误、LightMap 断开。

**2026-12-23 复现结果**：Tesla T4，未定义节点 0，自动检查 `REVIEW_REQUIRED`，两颊明暗响应差 0.0135，十张图与之前一次运行逐像素相同；十个视图的几何轮廓重合度 0.891～0.966。

## 在 TSL 里对照

```bash
PYTHON=<python> node tests/bench/study-run.mjs <surface 目录> <Blender 图目录> <新输出目录> [轮次] [视图]
```

相机、姿势、背景、显示变换和主光方向先对齐，再一次只改一个模块。平均 ΔE76，十个视图：

| 轮次 | 改动 | 脸 | 头发 | 身体 | 描边 | 全部 |
| :-- | :-- | --: | --: | --: | --: | --: |
| r0 | 内核原样 | 8.39 | 5.45 | 8.81 | 18.78 | 6.01 |
| r1 | 接入游戏 FaceMap | 7.47 | 5.45 | 8.81 | 18.78 | 6.01 |
| r2 | 头发换成游戏的分区色阶 | 7.53 | 5.16 | 8.81 | 18.78 | 5.78 |
| r3 | 身体换成游戏的分区色阶 | 7.53 | 5.17 | 5.04 | 19.66 | 5.31 |
| r4 | 描边改用游戏的宽度与取色 | 6.30 | 5.12 | 4.68 | 13.34 | 5.15 |
| r5 | 换成参考的自发光公式、贴图滤波与胶片滤波 | 0.43 | 0.13 | 0.39 | 1.29 | 0.18 |

读这张表时注意：

- r3 让描边略微变差（18.78 → 19.66），r2 让脸略微变差。如实保留。
- r4 到 r5 的大幅下降，来自把整个光照模型换成参考的写法。参考是**纯自发光**的解析着色，不受环境光和灯光强度影响，与“统一物理基础”相悖，所以不采用。
- r0 与参考的差异主要是素材和风格差异，不能解读成“画质差了多少”。

## 参考是怎么算的

供以后研究同类样本时查阅。

- **光照**：与 World、Sun 无关，只读 `Main Light Direction` 控制器。绕世界 Z 轴 ±55° 对应左右扫光。
- **脸**：阈值取自头部前向与主光的夹角，带 0.95³ 次幂；场由 FaceMap 的 A 与 R 通道组合，另一侧翻转 U；结果作为色阶横坐标。
- **头发与身体**：明暗 = 半兰伯特 × LightMap.G × 顶点色 R，再缩放到 0.25～1.1；LightMap.A 分 8 个区域，每区一行色阶。
- **采样**：颜色图用三次 B 样条、不取 mip；色阶图用最近邻；背面使用第二套 UV。
- **高光**：半程向量没有归一化。
- **描边**：按 0.1 mm 焊接后的法线外扩 2 mm，乘顶点色 A；颜色按 LightMap.A 分区。
- **显示**：胶片滤波半径 1.5 px；背景线性 0.05088；Standard 视图变换。

参考自身的缺口，不能当依据：

- 装配插件没有把材质参数全部接上：各区高光色为黑，边缘光强度为 0。原始 JSON 里头发高光色是 (0.774, 0.712, 0.712)、强度 0.3。所以参考图里**没有随视角移动的头发高光**，看到的亮带画在贴图里。补上参数的受控实验中，两边增量相关系数 0.98。
- 描边颜色疑似错了一位：区域 0 是黑色。
- 脸部鼻线颜色与 JSON 不一致。

## 带回核心的东西

| 发现 | 去向 |
| :-- | :-- |
| 对齐、单变量、三联图的流程 | 写进 [BENCHMARK](../BENCHMARK.md)，用于所有样本 |
| 遮蔽处的明暗交界应当提前 | 候选，需要跨角色证据，见 [CORE_ADMISSION](CORE_ADMISSION.md) |
| 手绘脸部阴影图比程序化场更可控 | 核心已有通用入口，导入任意灰度阈值图 |
| 游戏通道编码、私有色阶、自发光着色 | 不采用 |

## 来源与限制

- [流萤资源](https://github.com/m4urlclo0/AnimeGame-Assets/tree/0215dcab38a9045bb5d4b3b9f5fc544de095ebf7/Assets/Characters/Firefly)：社区仓库，25 个文件逐一校验 SHA-256（`scripts/blender/firefly.sha256`）。只证明来源一致，不等于官方原版认证。已解压好时，用绝对路径环境变量 `FIREFLY_SOURCE` 传给 `rebuild.sh`。
- [Gacha Setup](https://github.com/PaoloESAN/gacha-setup/tree/f2efa801e6b83b1778e2d4e495264ae023e22d58)：提供导入器和 HSR 1.07 节点。重建时在单独目录执行固定提交的第三方插件，只改了资源选择器一处，没有手写替代着色器。不是原版 StellarToon，也不是游戏引擎直出。
- 静态默认姿态，隐藏了未挂接的武器与辅助面片；修正了 FBX 单位、描边宽度，以及身体与武器色阶互换的问题。不能用来验证武器、动画或全部服饰。
- 两个 `_Stockings` 贴图槽没有绑定，因为对应材质没有启用丝袜。这是本例的例外，不要套用到其他角色；阈值也一样。
- 对照角色表现时可以参考[官方角色演示](https://www.youtube.com/watch?v=1Jct7Gt_-MA)，尚未做逐项比对。
- 私有网盘里有 `STUDY_HSR_Firefly_NPR_1.07_Blender5.3.1.blend`（SHA-256 `b9a4bad443b8adb0ca14d960a6f932d745e5513894760aa549fb064ddb359315`）和 `STUDY_Firefly_10views_Metal_TSL_inputs.zip`，离线即可开始。重新保存工程会改变 `.blend` 的哈希，比较时看资源清单和渲染结果。

`surface/` 是静态网格、贴图与相机的导出，没有骨骼，不要交给 `CharacterLoader`，不要公开部署：

```js
import { loadStudy, cameraFor } from './tests/bench/blender-study.mjs';
const { manifest, parts } = await loadStudy(new URL('/private-study/surface/', location.origin));
const camera = cameraFor(manifest.views.left);
```

坐标已从 Blender 的 (x, y, z) 转成 (x, z, -y)；UV 保持 Blender 约定，加载贴图时保留 `flipY`；数据贴图用 `NoColorSpace`。轮廓重合度的 0.85 门槛只用来发现严重错位，不代表材质精度。
