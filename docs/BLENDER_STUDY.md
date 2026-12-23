# Claude Code Web 的 Blender 学习入口

## 先拿流萤复现

当前只有流萤进入学习区。旧画廊的 21 张图全部撤出上界候选，原始资产保留。学习区允许拆解和做受控实验。正式上界仍需遵循 [BENCHMARK](../BENCHMARK.md) 和 [CLAUDE](../CLAUDE.md)，目前没有已签核的角色。

本例可以用 Blender 5.3.1 原版 EEVEE。进入项目根目录，先用 npm ci 安装 JS 依赖，再在已经授权的 Colab CLI 环境执行下列命令。首次验证使用 google-colab-cli 0.8.1。不要把凭据写入仓库、Notebook 或模型包。

```bash
colab sessions
colab usage
# 每次使用新的输出目录。需要 T4 配额，会消耗计算单元。
bash scripts/blender/colab.sh tests/bench/out/firefly-001
node tests/bench/check-study.mjs tests/bench/out/firefly-001/surface tests/bench/out/firefly-001
```

没有传入工程时，远端按固定提交重建，无需挂载 Drive。已有私有工程时可以把本地的 Firefly-study.blend 作为第二个参数，跳过源资产下载和插件装配。只接受这个流萤工程系列。不要用它渲染任意未知 .blend。CLI 的 OAuth 身份不会随 Git 仓库同步到 Web 沙箱。

脚本只在本次 T4 运行时里解包与驱动精确匹配的 NVIDIA 用户态图形库。使用 Python 3.13、bpy 5.3.1 和 EGL。没有匹配包或实际图形供应商不符即停止。检查 qa.json 的 device，CUDA 可用不能证明 EEVEE 使用了 GPU。OpenGL 是有效后端，无需为本例强开 Vulkan。冷启动有超时及一次受限重试。脚本用退出钩子停止自己的会话。若执行环境被强制终止，检查 colab sessions，仅停止该次输出里的会话。

## 私有学习包

在自己的 Drive 搜索 `STUDY_HSR_Firefly_NPR_1.07_Blender5.3.1.blend` 或 `STUDY_Firefly_10views_Metal_TSL_inputs.zip`。前者的 SHA-256 是 `b9a4bad443b8adb0ca14d960a6f932d745e5513894760aa549fb064ddb359315`。后者包含同一份工程、Metal 十视图、qa.json 和 surface/，离线就能开始。重新保存工程时 Blender 会写入新元数据，独立重建的 .blend 哈希可以不同。要比较同版本资源清单、渲染结果和实际接线。

## 看什么

1. 打开 Firefly-study.blend，按 F12。关闭自动执行脚本也可复渲。查看 Face、Hair、Body 的 Shader Editor。选中 Main Light Direction，绕世界 Z 轴旋转 ±55°，观察两颊阴影和发丝亮部是否移动。Sun 不是这套节点的主光控制器。
2. 先读 qa.json，再打开全部十张 PNG。full、front 是中性光全身和脸。left、right 是脸部扫光。body、profile、back 各有左右光两个视图。固定镜头检查眼神、鼻影、脸中线、头发、透明边缘、鞋与头顶裁切。角度是控制器旋转值，不可直接假定等于 TSL 灯光方位角。
3. 先比较头部坐标和 SDF，再比较 Ramp、材质和描边。原始双通道程序脸图在 src/assets/faceSdf.ts，当前采样在 src/tsl/nodes/faceSdf.ts。本例的游戏 FaceMap 有自己的模型 UV 和通道语义，不能直接顶替程序图。用独立分支对比，保留旧路径回归。
4. 打开 [官方角色演示](https://www.youtube.com/watch?v=1Jct7Gt_-MA) 并补齐同形态立绘和实机帧、来源、时间码及逐项差异。社区文件哈希只证明来源一致。没有证据时不要使用“发行方原版已认证”标签。

## 如何复用到 Three.js

surface/ 是独立研究输入。包含无倒壳的静态姿态、分材质三角形、角点法线、UV、原贴图与相机矩阵。无骨骼动画、无 Shader 烘焙，不具备 VRM 元数据。不要交给 CharacterLoader 的 VRM 分支。不要公开部署这些文件。

```js
import { loadStudy, cameraFor } from './tests/bench/blender-study.mjs';
const { manifest, parts } = await loadStudy(new URL('/private-study/surface/', location.origin));
const camera = cameraFor(manifest.views.left);
// parts[i].geometry 是 BufferGeometry。按 material 和 textures 显式绑定待测 TSL 材质。
```

示例 URL 需由本地私有开发服务映射。坐标已从 Blender 的 (x,y,z) 转为 (x,z,-y)。UV 仍是 Blender 约定，用 TextureLoader 加载 PNG 时保留 flipY。数据图用 NoColorSpace，颜色图以 manifest 标注为准。Three.js 检查会投影顶点。提供第二个参数时，还用 CPU 光栅化 384×384 轮廓，与纯色背景下的 Blender 前景求交并比。0.85 是本例用于发现严重错位的经验门槛，受倒壳、透明片和抗锯齿影响，不代表 TSL 材质精度。使用同正交相机、相同背景与色彩变换。未对齐主光、世界环境、色调映射和姿势前不得发布胜率、FLIP 或“达到上界百分比”。

## 来源与变动

- [流萤资源](https://github.com/m4urlclo0/AnimeGame-Assets/tree/0215dcab38a9045bb5d4b3b9f5fc544de095ebf7/Assets/Characters/Firefly) 来自社区，25 个文件逐一验 SHA-256。Drive 中的源压缩包也可解压，向 rebuild.sh 传入指向 Firefly 目录的绝对路径环境变量 FIREFLY_SOURCE。
- [Gacha Setup](https://github.com/PaoloESAN/gacha-setup/tree/f2efa801e6b83b1778e2d4e495264ae023e22d58) 提供导入器和节点。重建会在单独目录执行固定提交的第三方插件。仅修改其资源选择器一处，选择 shaders/hna/HSR_Shader_1.07.blend，走已有 HSR 兼容导入器。不是作者预装整包、原版 StellarToon 或游戏引擎直出。未手写替代 Shader。
- 场景使用静态默认姿态，隐藏未挂接的 Weapon 与辅助 Face_Mask。先校正 FBX 单位，再挂接头向驱动，按世界缩放校正倒壳宽度，深度偏移设为零。修正装配器把身体和武器 Warm Ramp 互换的问题。相机、灯光和取景由本项目设置。不能据此验证武器、动画或全部服饰参数。
- 两个 _Stockings 纹理槽未绑定。三个 Body 材质 JSON 中 _EnableStocking 均为 0，_StockRangeTex 的 m_PathID 均为 0。仅在本例记录这两个例外。插件对部分参数会沿用默认值，不能将其当作完整实机材质还原。
- qa.json 的 REVIEW_REQUIRED 只说明自动检查完成。检查包含头部方向与尺度、实际输出组、贴图接线与色彩空间、未定义节点、图像有效性和双颊响应。四个故障注入覆盖错 Ramp、错 FaceMap 色彩空间、头部尺度错误、断开 LightMap。不要给其他角色复用流萤的固定阈值或例外。
- 旧工程故障保留为回归案例。绝区零的髮+ 黑底叠层、LUT 直通和常量 N/M/A 不能通过。原神、鸣潮、旧 StellarToon 和 Chen 工程需找到能识别其扩展节点的构建。不要删除未定义节点凑零。归档只保留在私有位置。

## 本地重建与故障测试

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

本地渲染允许 Metal，Colab 下载校验要求 NVIDIA。不要把角色文件、贴图、截图或运行目录提交到公开 Git。新角色先找作者完成材质的工程，保留原图和版本。每个角色独立验收，不能用本例替其他人签核。
