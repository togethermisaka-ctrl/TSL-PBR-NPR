# 视觉 QA 自动化体系只读审计报告

**审计版本**：`9daec1f`  
**审计范围**：`tests/visual/`、`tests/gpu/`、`.github/workflows/ci.yml`，以及与断言直接相关的渲染管线、测试夹具、资产脚本和 `VERIFICATION.md`。

**只读确认**：未修改任何文件，未重新生成 Golden，未运行会写入输出目录的测试。审计前后 `git status --short` 均为空。以下结论来自源码静态审计、现有 Golden 图片检查和验收规范交叉核对，未将推演出的绕过方式冒充实际运行结果。

---

# 一、审计结论

## 综合评级：D+，暂不具备工业级视觉验收资格

| 维度 | 评分 | 结论 |
|---|---:|---|
| 测试基础设施 | 7/10 | 有真实渲染、HDR 读回、自动截图和 CI 分片 |
| Golden 视觉覆盖 | 4/10 | 27 张低分辨率图片，缺少完整场景矩阵 |
| PBR 物理断言 | 6/10 | 有相当不错的解析测试，但存在大量必要条件冒充充分条件 |
| NPR 视觉断言 | 3/10 | 全局统计量居多，缺乏空间语义与动态响应检测 |
| FLIP 可信度 | 4/10 | 有基本比较能力，缺环境强校验、局部质量门禁和基线治理 |
| WebGL2 降级验收 | 2/10 | 只证明少量场景可以运行 |
| 跨硬件验证 | 0/10 | 当前测试入口锁死软件渲染 |
| Corner Cases | 2/10 | 覆盖少量物理极值，缺系统性边界测试 |
| CI 防假绿能力 | 3/10 | 存在跳过执行、空测试通过、基线自我批准等风险 |

评分为本次审计的工程判断，并非实测通过率。

**最严重的问题是当前测试体系无法可靠地区分“正确的渲染器”和“在少数场景下输出相似统计量的退化渲染器”。**

以下故障都存在绕过部分现有门禁的可能：

- Face SDF 完全停止响应转光。
- 直接光金属高光退化为恒定值。
- Bloom 被彻底关闭。
- 玻璃材质出现局部透明孔洞。
- 各向异性旋转方向反了。
- 脸颈接缝明显断裂，但两种材质整体亮度中位数相近。
- WebGL2 局部黑屏、偏色、法线翻转，但材质平均亮度相近。
- 画面在真实 GPU 上损坏，SwiftShader 上仍然正常。
- PBR 专项实际执行零项，测试进程仍返回成功。

其中部分故障可能被现有 Golden 或其他交叉测试捕获，但对应的专项断言本身没有证明能力。

---

# 二、当前真实覆盖率

## 2.1 Golden Snapshot 实际清点

仓库共有 **27 张 Golden PNG**。

| 分类 | 数量 | 实际内容 |
|---|---:|---|
| LT-01 | 2 | noon、neon |
| LT-02 | 4 | 45°、90°、225°、330° |
| LT-03 | 2 | 0.5m、12m |
| LT-04 | 1 | 白衣强光 |
| LT-05 | 1 | 灰模 |
| LT-06 | 2 | 左右眼部特写 |
| LT-07 | 1 | 逆光 |
| LT-08 | 6 | 5 个 Debug View、1 个 WebGL2 常规画面 |
| LookDev | 1 | 标定场 |
| PBR WebGPU | 6 | 01、02、04、05、06、07 |
| PBR WebGL2 | 1 | 07 |
| **合计** | **27** | |

分辨率实查结果：

- **25 张为 384×384**
- **2 张为 640×384**
- 全部为 8-bit RGB PNG
- 1080p Golden：**0**
- HDR Golden：**0**
- DPR 2 Golden：**0**
- 动态序列 Golden：**0**

### PBR 覆盖矩阵

| 专项 | GPU 数值断言 | WebGPU FLIP | WebGL2 FLIP | 核心缺口 |
|---|:---:|:---:|:---:|---|
| PBR-01 金属粗糙度 | ✅ | ✅ | ❌ | 白炉覆盖与高光物理下限不足 |
| PBR-02 镜像法线 | ✅ | ✅ | ❌ | 接缝尾部误差未门禁 |
| PBR-03 AO | ✅ | ❌ | ❌ | 缺真实 ORM 资产与 AO 极值视觉验证 |
| PBR-04 清漆 | ✅ | ✅ | ❌ | 缺 CompareClearcoat 标准对照 |
| PBR-05 Sheen | ✅ | ✅ | ❌ | 缺独立 Sheen 能量与角度曲线 |
| PBR-06 各向异性 | ✅ | ✅ | ❌ | 缺旋转贴图和方向正确性 |
| PBR-07 透射 | ✅ | ✅ | ✅ | 透明孔洞、边界、深度污染 |
| PBR-08 阴影耦合 | ✅ | ❌ | ❌ | 缺完整成图、部分遮挡与真实角色 |
| **覆盖率** | **8/8** | **6/8** | **1/8** | 数量覆盖不等于物理验收完成 |

需要纠正一个容易误判的地方：**PBR-03 和 PBR-08 并未从 GPU 数值测试中消失，缺失的是视觉回归和完整验收条件。**

### Debug View 覆盖

`tests/visual/run.mjs:37-38`：

```js
[1, 2, 5, 7, 11]
```

| Debug View | WebGPU Golden | WebGL2 Golden |
|---|:---:|:---:|
| 01 Albedo | ✅ | ❌ |
| 02 Normal | ✅ | ❌ |
| 03 Smooth Normal | ❌ | ❌ |
| 04 ORM | ❌ | ❌ |
| 05 Face SDF | ✅ | ❌ |
| 06 Hair Depth | ❌ | ❌ |
| 07 Depth Rim | ✅ | ❌ |
| 08 Emissive | ❌ | ❌ |
| 09 Diffuse / Specular | ❌ | ❌ |
| 10 Luminance | ❌ | ❌ |
| 11 Material ID | ✅ | ❌ |
| 12 NaN / Inf | ❌ | ❌ |
| **合计** | **5/12** | **0/12** |

部分 Debug View 在 PBR 数值测试中被调用，但这些调用没有验证最终调试画面的完整性。

尤其令人担忧的是，`VERIFICATION.md:241` 将 Debug #12 出现一个异常像素列为合并红线，当前 CI 却没有运行对应的完整视觉门禁。

---

# 三、P0 级假绿灯漏洞

## P0-01：SwiftShader 被硬编码，真实 GPU 验收入口实际上不存在

**位置**：`tests/gpu/harness.mjs:14-17`

```js
'--enable-unsafe-webgpu',
'--enable-features=Vulkan',
'--use-vulkan=swiftshader',
`--use-angle=${process.env.CHROMIUM_ANGLE ?? 'vulkan'}`,
'--use-webgpu-adapter=swiftshader',
'--disable-vulkan-surface',
```

CI 进一步指定：

```yaml
CHROMIUM_ANGLE: swiftshader
```

即使将当前测试搬到具备独立 GPU 的机器或 Colab，启动参数仍然强制请求 SwiftShader。

单独修改 `CHROMIUM_ANGLE` 也无法解除 WebGPU adapter 的强制指定。

这使得以下风险完全没有受到当前 CI 的控制：

- NVIDIA、AMD、Intel 驱动差异。
- Apple Metal 后端。
- 移动端 Tile-Based GPU。
- FP16 精度、导数、纹理采样差异。
- 真机 Shader 编译行为。
- 真实 GPU 性能和带宽预算。

另一个问题更直接。

`tests/visual/run.mjs:65`：

```js
JSON.stringify({
  chromium: h.browser.version(),
  adapter: 'swiftshader'
})
```

**adapter 信息是写死的，没有读取实际设备。**

即使未来解除强制软件渲染，这份环境报告仍会错误地记录为 SwiftShader。

### 必须修复

建立明确的运行模式：

```text
GPU_MODE=software
GPU_MODE=hardware
GPU_MODE=webgl2
```

硬件门禁必须读取实际 adapter 信息，检测到软件回退、设备身份无法验证或预期后端不匹配时直接失败。

---

## P0-02：同仓库 PR 可以跳过整条测试依赖链

**位置**：`.github/workflows/ci.yml:21-35`

```yaml
unit:
  if: github.event_name != 'pull_request' ||
      github.event.pull_request.head.repo.full_name != github.repository

gpu:
  needs: unit
```

同仓库 PR 事件下：

```text
unit → skipped
gpu  → skipped
FLIP → skipped
```

作者显然希望通过 push 事件消除重复运行，但 push 检查的提交与 PR 合并结果可能不同。

目标分支更新后，潜在的集成回归未必得到重新验证。

是否能直接绕过 GitHub 分支保护，还取决于仓库外部的 required checks 配置，本次只读审计未验证该配置。

### 必须修复

- 对 PR 实际合并结果运行必要门禁。
- 增加统一的 `visual-qa-gate` 汇总任务。
- 使用 `if: always()` 检查上游任务结果。
- 对必要任务的 `skipped`、`cancelled`、`failure` 一律拒绝放行。
- 将汇总任务设为受保护分支必需检查。

---

## P0-03：PBR 零项执行仍然可以全部通过

**位置**：`tests/gpu/pbr.mjs:57-70`

```js
const only = process.env.PBR;

const jobs = Object.entries(cases)
  .filter(([k]) => !only || k.includes(only));
```

没有任何断言保证 `jobs.length > 0`。

逻辑上，指定不存在的筛选条件，例如 `PBR=99`，会得到：

```text
jobs = []
所有 worker 正常结束
failed = 0
全部通过
exit(0)
```

当前 CI 默认没有设置这个过滤变量，因此不能断言 CI 正在空跑，但测试框架确实允许空跑成功。

同类问题还包括：

- `MODEL` 可以悄悄缩小压缩、性能和转光覆盖。
- CI 手工列举 suite，新加入的 suite 不会自动进入矩阵。
- 缺少预期断言数量。
- 缺少每个 Case 的执行清单。
- 缺少机器可验证的覆盖报告。

### 必须修复

实行严格清单校验：

```text
expectedCases === executedCases
expectedAssertions === executedAssertions
skippedRequiredCases === 0
emptySuites === 0
```

CI 禁止隐式局部筛选。

---

## P0-04：转光断言允许完全静止的脸通过

**位置**：`tests/gpu/run.mjs:63-76`

现有断言包括：

```js
d1 < 0.04
d2 < 0.025
abs(loop - y[0]) < 1e-3
```

假设 Face SDF 退化，脸部亮度始终为：

\[
Y(\phi)=0.35
\]

则：

\[
\Delta Y=0,\qquad \Delta^2Y=0,\qquad Y(360)-Y(0)=0
\]

**全部通过。**

现有测试只证明曲线不跳变，无法证明曲线具备正确的光照响应。

更隐蔽的退化是左右脸阴影发生错误交换，但平均值不变。

此外：

- 仅测试 `el=25°`。
- 仅测试一个角色的两种 SDF 模式。
- 每 5° 采样一次。
- 未加密 88°～92°、178°～182° 等敏感区间。
- 未检查局部阴影面积。
- 未检查阴影边界位置。
- `stats().bad` 未被消费。
- 未检查该 suite 的控制台错误。

### 必须修复

同时验证：

1. 连续性。
2. 最小响应幅度。
3. 正背光差异。
4. 左右脸方向性。
5. SDF 边界空间移动。
6. 相对于可信参考轨迹的偏差。
7. 每帧异常像素计数。

---

## P0-05：Bloom 完全关闭仍可能通过泄漏测试

**位置**：`tests/gpu/run.mjs:102-108`

```js
const leak = [FACE, SKIN, CLOTH]
  .reduce((s, id) => s + (w.ids[id]?.emissive ?? 0), 0);

check(..., leak === 0 && w.ids[CLOTH].n > 500);
```

如果渲染器发生以下退化：

```text
所有 Emissive 输出清零
Bloom pass 永远不贡献颜色
```

当前泄漏断言可以完美通过。

测试缺少正对照。

而且当前 `stats()` 读取的是 `opaque` MRT，调用的是 `renderScene()`，没有验证最终 Bloom 合成。

`src/tsl/pipeline/AnimePipeline.ts:94-105` 中真正的 Bloom 和最终合成发生在后处理阶段。

### 额外问题

- 没有强制构造自发光强度为 3.0 的饰品。
- 没有验证饰品确实可见。
- 没有验证白衣 Albedo 是否满足指定范围。
- 没有检测最终画面的过曝面积。
- 没有测量服装褶皱对比度。
- 采用有符号总和，理论上允许正负错误互相抵消。
- 缺失材质通过 `?? 0` 被部分掩盖。

### 必须修复

同时设置：

```text
非发光区域 max(abs(emissive)) = 0
已知发光区域存在足量有效像素
发光区域 HDR 能量达到预期
Bloom ON 与 OFF 存在预期空间差异
脸部和白衣的非预期增亮受限
```

---

## P0-06：FLIP 环境不一致只警告，不阻断

**位置**：`tests/visual/flip.py:24-26`

```python
if env[0] != env[1]:
    print(f"注意：渲染环境与基线不同 ...")
```

环境不同仍继续比较，并可能返回成功。

当前 `env.json` 只包含：

```json
{
  "chromium": "159.0.8154.112",
  "adapter": "swiftshader"
}
```

缺少：

- 实际 WebGPU adapter。
- WebGL renderer。
- OS 与架构。
- GPU 驱动。
- Chromium 启动参数。
- Three.js 版本。
- Playwright 版本。
- HDRI、模型、SDF 文件摘要。
- 实际绘制尺寸和 DPR。
- 色彩空间。
- RT 格式。
- FLIP 版本及比较参数。

结果是无法可靠区分渲染代码回归、资产变化、环境变化和浏览器变化。

---

## P0-07：Golden 可以和测试一起消失

**位置**：`tests/visual/flip.py:21-33`

```python
names = sorted({
    p.stem
    for d in (golden, out)
    for p in d.glob("*.png")
    if not p.stem.startswith("diff-")
})
```

这里使用并集是正确的，能够发现单方面缺图。

但如果某个视图同时从以下两处删除：

```text
tests/visual/run.mjs 的 views
tests/visual/golden/ 对应 PNG
```

比较器就完全不知道该测试曾经存在。

没有独立的强制覆盖清单。

此外，`tests/visual/run.mjs:45-68` 的更新流程会先删除整个 Golden 目录，再重新生成图片。

风险包括：

- 更新途中失败导致部分基线丢失。
- 旧基线与新基线没有强制差异报告。
- 测试和 Golden 可以在同一次改动中共同降级。
- `--update` 不需要机器可验证的审批记录。
- 更新基线可以直接将当前错误画面固化为正确答案。

**视觉回归体系最危险的行为，就是允许待验证的实现自行定义正确答案。**

---

## P0-08：GPU 异常处理并未做到全局强制

**位置**：`tests/gpu/harness.mjs:19-30`

当前监听：

```js
page.on('console', ...)
page.on('pageerror', ...)
```

但许多 suite 根本没有检查返回的 `errors`。

| Suite | 控制台错误门禁 |
|---|:---:|
| presets | ✅ 有过滤 |
| extremes | ❌ |
| turntable | ❌ |
| chart | ✅ |
| seam | ❌ |
| gray | ❌ |
| compressed | ✅ 有过滤 |
| perf | ✅ 有过滤 |
| webgl2 | ⚠️ 仅检查 WebGL2 页面 |
| PBR | ⚠️ 主页面检查，额外开启的页面不完整 |

另有：

```js
errors.filter((e) => !e.includes('robo_face'))
```

这种子串级过滤过于宽泛，真实错误只要包含该关键词也可能被忽略。

虽然 `src/main.ts:20-22` 已监听 `device.lost`，但测试夹具仍缺少统一的 GPU 生命周期错误收集和结束检查。

建议强制覆盖：

- `uncapturederror`
- `device.lost`
- WebGL context lost
- WebGL `getError()`
- FBO completeness
- Shader compilation diagnostics
- 资产请求失败
- 页面异常
- 测试期间异步错误

---

## P0-09：多个读回函数错误解码 Half Float

**位置**：

- `tests/gpu/run.mjs:38`
- `tests/gpu/run.mjs:124`
- `tests/gpu/run.mjs:178`

```js
const from = (h) => {
  const e = (h >> 10) & 31;
  const f = h & 1023;
  return e
    ? 2 ** (e - 15) * (1 + f / 1024)
    : 2 ** -14 * (f / 1024);
};
```

这个实现：

- 忽略符号位。
- 未识别 Infinity。
- 未识别 NaN。

典型结果：

| FP16 原值 | 当前错误解码 |
|---|---:|
| `-0.5` | `+0.5` |
| `-1.0` | `+1.0` |
| `+Infinity` | `65536` |
| `NaN` | 巨大的有限正数 |

更糟的是，灰球与压缩对比进一步执行了：

```js
Math.min(1.5, from(...))
```

或：

```js
Math.min(1, ...)
```

因此部分 NaN / Inf 可以被转换为正常的饱和值。

`stats()` 的解码实现相对正确，`pbr.mjs` 也将特殊值转换为 NaN，但整个仓库的 GPU 读回逻辑缺乏统一实现。

**这属于测试代码本身的正确性 Bug，必须最优先处理。**

---

# 四、逐项审计 `tests/gpu/pbr.mjs`

## PBR-01：金属粗糙度与白炉测试

**位置**：`pbr.mjs:74-115`

### 已有价值

- 合成金属球。
- 均匀环境归一化。
- 11 档粗糙度扫描。
- 金属漫反射隔离。
- 官方资产像素读回。
- IBL 模糊度变化趋势。

这是当前体系中较有价值的测试之一。

### 漏洞 A：恒定高光可以通过单调性检查

```js
const mono = (a, eps) =>
  a.every((x, i) => !i || x <= a[i - 1] * (1 + eps));
```

以下直接光峰值序列都满足条件：

```text
[0, 0, 0, 0, 0, ...]
[1, 1, 1, 1, 1, ...]
```

IBL 的总变化检查能够拒绝完全恒定的 IBL 序列，但直接光峰值没有类似的动态范围要求。

### 漏洞 B：白炉只看平均值

```js
Math.abs(x - 1) < 0.03
```

即使出现：

```text
一部分像素反射率为 0.5
另一部分像素反射率为 1.5
```

平均值也可以等于 1。

无法保证：

- 局部能量守恒。
- 边缘不发黑。
- 高光没有爆点。
- RGB 通道无偏色。

而 `VERIFICATION.md:163-165` 明确要求 mean、max、min 和通道色偏。

### 漏洞 C：金属度掩码存在自证问题

官方资产使用渲染器自身生成的 ORM Debug 输出识别金属区域。

如果金属度解析和着色分支同时出错，二者可能保持错误的一致性。

进一步检查发现：

`src/tsl/materials/characterMaterial.ts:218`

```ts
c.rgb.assign(vec3(1, roughness, metalness));
```

**Debug #04 的 AO 红通道当前直接写死为 1。**

这意味着现有的 ORM Debug View 无法真实显示 AO 数据。即使后续只增加一张 Golden，也可能将错误的调试输出永久固化。

### 漏洞 D：粗糙度和球位置同时变化

不同粗糙度球位于不同横向位置，且 11 档扫描拆成两批。

这会混入：

- 视角差异。
- HDRI 采样方向差异。
- 高光中心偏移。
- 两批测量之间的空间差异。

### 推荐升级

- 每档粗糙度独立居中绘制。
- 统一几何、视角和光源方向。
- 检查峰值、半高宽 FWHM、积分能量、颜色、径向曲线。
- 增加金属度 `0 / 0.25 / 0.5 / 0.75 / 1` 扫描。
- 使用独立生成的参考遮罩。
- 分别测 DirectDiffuse 和 IndirectDiffuse。
- 执行完整白炉四类硬断言。

---

## PBR-02：镜像 UV 与切线手性

**位置**：`pbr.mjs:117-135`、`src/lookdev/pbrLab.ts:116-158`

### 已有价值

真实修改内存中的 GLB，删除 `TANGENT` 后验证导数路径，同时使用几何半球作为法线参考。

这个设计值得保留。

### 漏洞

核心门禁：

```js
x.n > 5000 && x.median < 3
```

P95 虽然计算并打印，却不参与通过判定。

理论上，接近一半的有效样本发生严重偏差，中位数仍可通过。

此外：

```ts
if (la < 0.8 || lb < 0.8 || ...) continue;
```

错误的测试法线可能通过长度过滤直接被排除。

这形成了典型的幸存者偏差。

其他缺口：

- 未验证每个独立格子的覆盖率。
- 未检查 UV 接缝窄带。
- 未验证错误法线对最终高光与 Ramp 的影响。
- 同一渲染器产生参考和测试法线，存在共同错误相互抵消的可能。

### 推荐升级

```text
每格独立统计
有效样本覆盖率 ≥ 98%
Median 角误差 < 3°
P95 角误差 < 8°
P99 角误差 < 15°
异常法线像素 = 0
```

其中新增的百分位阈值应通过标准资产实测标定。

---

## PBR-03：AO 作用域

**位置**：`pbr.mjs:137-152`

### 当前真正验证的内容

- AO 为 0.2 时直接高光变化较小。
- AO 为 0.2 时直接漫反射变化较小。
- 关闭间接光保底后，间接漫反射比例约为 0.2。
- 间接高光有所衰减。

### 漏洞 A：AO 通道选错也可以通过

`solidTexture(0.2)` 创建的是：

```text
RGB = (0.2, 0.2, 0.2)
```

即使 Shader 错误读取 G 或 B 通道，结果仍然一样。

### 漏洞 B：间接高光完全消失也可能通过

```js
r.sp < 0.6
```

如果 AO 作用后间接高光直接变成零：

```text
0 < 0.6
```

仍符合这个条件。

### 漏洞 C：暗部保底只打印，不检查

```js
r.kept
```

被记录在日志里，却不参与通过判定。

### 漏洞 D：与验收规范脱节

缺少：

- AO = 0。
- AO = 1。
- 高光恢复对照。
- P95 和最大漏光。
- 真实金属凹槽。
- 独立 ORM 通道。
- 真实 `CompareAmbientOcclusion`。
- USDShaderBall。
- AO 视觉 Golden。

而这些资产已列入 `scripts/fetch-assets.mjs:19-23`，没有被充分利用。

### 推荐升级

增加独立编码测试纹理：

```text
R = AO 梯度
G = 固定粗糙度
B = 固定金属度
```

随后轮换每个通道，并测试 AO：

```text
0 / 0.1 / 0.2 / 0.5 / 0.8 / 1
```

同时验证直接光不变、间接漫反射比例、间接高光物理响应，以及 AO 恢复能力。

---

## PBR-04：清漆双层能量

**位置**：`pbr.mjs:154-173`

### 已有价值

- 清漆独立法线。
- Fresnel 衰减解析公式。
- 有无底层法线的对照实验。
- 白炉局部最大值检查。

### 漏洞

1. 白炉只设置上界，缺少合理能量下界。
2. Fresnel 误差只计算绿色通道。
3. 主要验证无底层高光的白漫反射。
4. 没有系统验证底层 GGX 衰减。
5. 没有扫描 Clearcoat 强度。
6. 没有扫描 Clearcoat Roughness。
7. 缺少掠射角专项。
8. Golden 使用 `ClearCoatTest`，未覆盖规范中的 `CompareClearcoat`。

一个能量过度衰减的特定材质分支，可以满足现有白炉上界检查。

---

## PBR-05：Charlie Sheen

**位置**：`pbr.mjs:175-201`

### 漏洞 A：比例正确不代表存在足够的绒光

```js
edge / middle > 1.5
```

以下数据可以通过：

```text
edge   = 0.00002
middle = 0.00001
ratio  = 2
```

真实视觉效果可能近乎不可见。

### 漏洞 B：光照线性不证明高光正确

```js
RMS(2 × one, two) / max(two)
```

如果某个测试分支没有任何有效输出，线性误差仍可能为零。

### 漏洞 C：未隔离 Sheen

Debug #09 的高光可能包含基础镜面反射等贡献。

只要其他高光分量形成类似边缘响应，Charlie Sheen 本身出现错误也有机会通过。

### 漏洞 D：暗场均值掩盖局部白点

```js
ringMean < 0.18
```

无法阻止少数边缘像素过曝。

建议增加：

- Sheen ON/OFF 差分。
- Sheen 强度响应下限。
- 掠射角 BRDF 曲线。
- P95、P99、Max。
- 深色服装真实角色 ROI。
- 物理参考积分能量。

---

## PBR-06：各向异性

**位置**：`pbr.mjs:203-220`

现有二阶矩分析思路合理，但存在明显方向漏洞。

```js
Math.abs(Math.abs(d.deg) - 45) < 8
```

这会同时接受：

```text
+45°
-45°
```

所以旋转方向反转仍可能通过。

另外：

- 0.4 和 0.8 强度只要求拉伸增大。
- 对 `log(xy)` 取绝对值，忽略主轴应当朝向何处。
- 已计算 `ratio`，却没有完整使用。
- 只使用绿色通道计算二阶矩。
- 没有检查高光总能量和质心漂移。
- 缺少切线旋转贴图。
- 缺少镜像 UV。
- 缺少动态转镜头。
- 缺少各向异性极值。

各向异性椭圆的方向具有 180° 周期，正确做法是比较有方向的轴角误差：

\[
\Delta\theta=
\frac12\left|\operatorname{atan2}
(\sin(2\delta),\cos(2\delta))\right|
\]

其中 \(\delta=\theta_{\text{measured}}-\theta_{\text{expected}}\)。

---

## PBR-07：透射、IOR 与厚度吸收

**位置**：`pbr.mjs:223-251`

这是目前解析物理断言最扎实的一项，已经使用 Beer 定律和 Snell 定律。

但存在一个非常明确的假绿漏洞。

### 漏洞 A：完全透明孔洞不会被计入

```js
if (alpha[i] > 0) {
  inside++;
  if (alpha[i] < 0.999) hole++;
}
```

假设玻璃内部出现：

```text
alpha = 0
```

该像素直接被跳过，既不会计入覆盖，也不会计入孔洞。

只要剩余有效像素超过 1000，孔洞计数仍然可能为零。

**这条断言无法证明“无孔洞”。**

### 漏洞 B：平均颜色一致无法证明无黑边

主要颜色测量使用 `k=0.6` 的内部圆盘，避开了最容易出现问题的外缘。

```js
r.base.every((x) => Math.abs(x - 1) < 0.01)
```

即使内部平均颜色正确，也无法证明边界没有：

- 黑边。
- 白边。
- 采样越界。
- 断裂。
- Alpha 预乘错误。

### 漏洞 C：折射和模糊仅检测中心单行

`src/lookdev/pbrLab.ts:81-110` 只读取中间一行的红色通道，定位亮度边界。

无法充分检测：

- 垂直方向错误。
- 局部折射异常。
- 色偏。
- 非中心区域采样问题。
- 多层透明物体。
- 离屏折射。
- 深度边缘。

### 漏洞 D：法线一致不代表全部 MRT 正确

```js
r.normalDiff === 0
```

仅证明该法线附件在对照情况下没有变化。

仍缺少：

- Opaque Depth。
- Emissive MRT。
- Material ID。
- Depth Rim。
- 多透明层排序。
- 最终预乘合成。

### 推荐升级

由独立几何生成期望覆盖掩码，在内部和边界分别断言：

```text
expectedMask - actualMask = 0
unexpectedMask = 0
interiorAlphaError ≤ ε
edgeBlackPixelCount = 0
```

增加 `DragonAttenuation`、厚度贴图、倾斜玻璃、双色棋盘背景、屏幕边缘和多层遮挡测试。

---

## PBR-08：阴影耦合与能量守恒

**位置**：`pbr.mjs:253-269`

### 当前优点

```js
r.lit.every((x) => x > 0.01)
r.dark.every((x) => x < 1e-4)
```

具有受光正对照和遮挡负对照，可以防止所有直接高光恒为零的简单退化。

### 漏洞

- 使用完全遮挡所有球的大平板。
- 未验证部分遮挡。
- 未验证阴影边界。
- 未验证 PCF 过渡。
- 未验证真实角色自身投影。
- 未比较完整渲染与 IBL-only 基准。
- 只对金属、漆皮检查残余反射。
- 未验证阴影内外 IBL 能量是否一致。
- `over` 只检查漫反射上界。
- 没有验证最终漫反射与高光组合后的能量。
- 缺少视觉 Golden。

一个把整个物体的直接光统一关闭的错误实现，在大挡板场景下可能表现正确，但在角色真实半遮挡时完全失败。

---

# 五、逐项审计 `tests/gpu/run.mjs`

| 测试 | 当前断言 | 主要绕过方式 | 风险 |
|---|---|---|---|
| `stats` | HDR、Emissive RGB 有限 | Material ID、Alpha、其他附件未完整检查 | P0 |
| `presets` | 脸部亮度上限、累计像素数 | 脸部过暗、部分预设脸部极小、局部失真 | P0 |
| `turntable` | 一阶、二阶、闭环 | 静止脸、左右阴影交换 | P0 |
| `extremes` | Emissive 总和、亮度均值、描边占比 | Bloom 关闭、局部死黑、描边错位 | P0 |
| `chart` | 24 色中心单像素 | 错误的源色与输出共同变化 | P1 |
| `seam` | 脸部和皮肤全局中位数 | 真实接缝断裂 | P0 |
| `gray` | 五球两两 RMS | 随意染色、位置差异、错误高光 | P1 |
| `compressed` | 几何、元数据计数、平均像素误差 | 局部损坏、透明丢失、压缩误差被截断 | P1 |
| `perf` | DrawCall 和计时存在 | 实际性能极慢仍可通过 | P1 |
| `webgl2` | 四类材质平均亮度 | 偏色、空间结构错误、局部黑屏 | P0 |

## 5.1 `stats()` 的异常检测范围不足

`run.mjs:11-32` 只检查：

```text
Opaque RGB
Emissive RGB
```

缺少：

- Opaque Alpha。
- Emissive Alpha 中的 Material ID。
- Normal。
- Depth。
- Hair Depth。
- Eye Overlay。
- Transparent。
- Backdrop。
- Bloom。
- 最终合成结果。

还存在：

```js
if (!p.every(Number.isFinite)) {
  bad++;
  continue;
}
```

异常像素会被排除在后续统计之外。如果调用者不检查 `bad`，错误区域就从统计样本里消失了。

`extremes`、`seam`、`turntable`、`webgl2` 都存在这一问题。

---

## 5.2 脸颈接缝测试实际上没有测接缝

`run.mjs:135-145`

```js
const a = s.ids[FACE];
const b = s.ids[SKIN];

const jump = Math.abs(a.median / b.median - 1);
```

它比较的是：

```text
整张脸的亮度中位数
全部皮肤的亮度中位数
```

但 `SKIN` 可能包含手臂、肩膀和其他裸露皮肤。

假设：

```text
全脸中位数 = 0.30
全身皮肤中位数 = 0.30

下巴实际亮度 = 0.50
脖子实际亮度 = 0.15
```

现有测试仍然得到：

```text
jump = 0%
PASS
```

而 `VERIFICATION.md:223` 明确要求接缝上下 4px。

**该测试名称与实际测量对象不一致。**

正确方案应使用 Material ID 邻接关系、头部解剖 ROI 和深度连续性定位真实脸颈交界线，再沿法向采样两侧像素。

---

## 5.3 描边占比无法证明描边质量

`run.mjs:109-114`

```js
r > 0.005 && r < 0.5
```

允许描边面积占主体的 0.5%～50%。

这个区间过于宽泛。

不能检测：

- 局部 10px 粗黑线。
- 脸部被描边穿过。
- 描边裂缝。
- 轮廓位置偏移。
- 描边不连续。
- 轮廓吞没五官。
- Depth Rim 消失。

而且测试手工设置：

```js
u: { pxScale: 1 }
```

实际管线在 `AnimePipeline.ts:133` 中采用：

```ts
Math.max(0.7, h / 1080)
```

256px 测试画面被人为设置成了不同于正常运行时的描边缩放状态。

---

## 5.4 色卡测试没有覆盖最终色彩管理

`run.mjs:116-134`

当前路径：

```text
读取材质自身的 color
读取 Opaque HDR 中心一个像素
两边都执行 sRGB 转换
比较误差
```

缺失：

- 独立权威色卡参考值。
- 色块内部统计。
- 色卡边缘污染。
- Lit / Unlit 双卡。
- 最终 GT Tonemap。
- 最终输出颜色空间。
- 浏览器实际截图。
- ΔE2000。
- 彩色光照下的色偏。

如果错误发生在材质源色和输出共同依赖的环节，该测试可能照样通过。

---

## 5.5 灰模鉴别可以被无关差异欺骗

`run.mjs:146-158`

当前采用：

```js
RMS > 0.08
```

只要五种材质在采样结果上足够不同就通过。

但差异可以来自：

- 不同位置。
- 不同背景反射。
- 随意染色。
- 错误法线。
- 随机噪声。
- 不同曝光倍率。

甚至一个退化渲染器为每种材质输出不同的恒定亮度，也可能满足两两距离要求。

此外：

- 仅 `15×15` 网格内的圆盘采样。
- 没有验证相同材质的稳定性。
- 没有验证材质语义。
- 没有头发双层 Kajiya-Kay 专项。
- 没有验证灰模状态下所有 Albedo 是否真正统一。

建议引入：

```text
同材质跨位置差异 < 异材质差异
```

再配合高光宽度、边缘响应、各向异性方向和独立分量检查。

---

## 5.6 压缩测试存在多个假绿方向

`run.mjs:159-197`

### 问题一：比较仅使用原始画面的 Alpha 掩码

```js
if (a.px[i + 3] > 0)
```

压缩后新增的错误像素未被比较。

### 问题二：HDR 亮度被截断

```js
Math.min(1, value)
```

例如 HDR 高光从 2.0 变为 20.0，两者都会被截断到 1.0。

### 问题三：平均差掩盖局部损坏

假设仅 0.3% 的参与比较通道发生满幅错误：

\[
MAE=0.003 < 1/255
\]

测试仍可通过。

眼睛、眉毛、睫毛、首饰等区域尤其危险。

### 问题四：所谓逐字节一致并非真正逐字节

几何比较采用数值转换和字符串序列化，不能完整证明：

- 原始数据类型。
- 原始二进制。
- Normalized 属性。
- Buffer 布局。
- 所有派生属性。

其中 `aIris` 被明确排除。

### 问题五：VRM 数据只比较部分结构

SpringBone、Expression、Constraint 主要比较数量，没有完整验证绑定关系、参数和运行时行为。

### 问题六：压缩资产可能过期

仅判断压缩文件是否存在，没有将其与源资产和压缩脚本版本强绑定。

---

## 5.7 性能测试只能证明计量系统有输出

`run.mjs:199-211`

当前只进行少量帧渲染，并检查：

- DrawCall 数量。
- 各 Pass GPU 计时是否为正。
- 是否存在未归类时间。

这符合软件渲染环境下的冒烟测试定位，但无法作为性能验收。

缺失：

- 预热。
- 300 帧统计。
- P50 / P95 / P99。
- 真机帧预算。
- GPU 显存。
- 多角色。
- 运行时 Shader 重编译。
- 资源泄漏。
- 切换角色和场景的峰值帧时间。

不能将该 suite 通过表述为性能达标。

---

# 六、FLIP 视觉比较体系专项审计

## 6.1 当前阈值存在局部盲区

`tests/visual/flip.py:14`

| 模式 | Mean | P95 | P99 | Max |
|---|---:|---:|---:|---:|
| 同环境 | 0.015 | 0.05 | — | 0.25 |
| 跨硬件 | 0.035 | — | 0.15 | — |

以 384×384 为例：

```text
总像素数 = 147456
1%       ≈ 1475 像素
5%       ≈ 7373 像素
```

假设 FLIP 误差图中有一个 20×20 的局部区域，误差均为 0.20，其余区域为零。

\[
Mean = \frac{400\times0.20}{147456}
\approx0.000543
\]

那么：

```text
Mean = 0.000543  PASS
P95  = 0         PASS
Max  = 0.20      PASS
```

这意味着一块具有明显局部误差的区域可以通过现有同环境门禁。

跨硬件模式更加宽松。由于没有 Max 约束，理论上少于约 1% 的极端错误 FLIP 像素也可能通过。

这里分析的是假设的 FLIP 误差分布，实际图像变化经过 FLIP 空间滤波后的影响范围需要实测。

### 另一方面，Max 也可能带来误报

同环境单个像素大于 0.25 就失败，对高光边缘和光栅化微小偏差可能过于敏感。

正确方案是同时引入：

- 全局感知误差。
- 局部感知误差。
- 关键区域误差。
- 连通错误面积。
- 物理像素硬断言。
- 跨重复运行噪声标定。

---

## 6.2 现有 Golden 有明显构图和有效像素问题

本次直接查看了仓库中的多张 Golden。

| Golden | 实际观察 | 测试风险 |
|---|---|---|
| `lt03-far.png` | 角色高度约百像素，背景占绝大多数 | 五官、细描边和 Rim 极易被全图统计稀释 |
| `pbr01.png` | 大量小球共享 384px 画幅 | 低粗糙度高光有效采样不足 |
| `pbr02.png` | 左右边缘测试格被裁切 | 镜像 UV 的部分参考格未被完整覆盖 |
| `pbr04.png` | 清漆测试板顶部与底部存在裁切 | 部分测试行没有完整进入画面 |
| `pbr05.png` | 两侧球体被画面边缘裁切 | 掠射角正是 Sheen 的重要验证区域 |
| `pbr06.png` | 多行球阵被裁切 | 各向异性强度矩阵不完整 |
| `lt08-debug07.png` | 大面积纯黑，仅有少量轮廓线 | 全图平均 FLIP 对细线退化缺乏灵敏度 |

这些都是当前已提交基线本身存在的问题。

提高分辨率时还必须重新设计机位和有效区域，单纯把 384 放大到 1080 并不能修复构图裁切。

---

## 6.3 FLIP 只比较 LDR 成图

`flip.py:17-18,39`

```python
Image.open(p).convert("RGB")
flip.evaluate(ref, test, "LDR", applyMagma=False)
```

因此无法直接验证：

- HDR 峰值。
- Tonemap 之前的颜色。
- 被曝光压缩掩盖的能量异常。
- Alpha。
- 深度。
- 原始法线。
- Material ID。
- 超过显示范围的通道错误。

现有 PNG 本身就是 RGB，因而没有可供比较的 Alpha 数据。

建议保留 LDR-FLIP，同时增加线性 HDR 和各类数据附件的独立比较。

---

## 6.4 比较器本身缺少自检

目前没有看到以下比较器测试：

- 相同图片误差必须为零。
- 单像素故障。
- 小面积黑块。
- 整体偏色。
- 一像素边缘位移。
- Gamma 错误。
- NaN / Inf 误差图。
- 错误尺寸。
- 缺失 Golden。
- 缺失实际输出。
- 缺失环境元数据。
- 全空测试集。
- 关键 ROI 消失。
- 跨硬件阈值是否实际生效。

此外：

- `flip-evaluator` 固定版本，但 NumPy、Pillow 没有锁定。
- 未显式记录 FLIP 观察条件 PPD。
- `--cross` 没有进入 CI 矩阵。
- 缺图和尺寸失败不会完整写入 `report.json` 的视图行。
- 无强制 ROI 数量与覆盖率。
- 没有阈值校准依据和历史趋势。

---

# 七、WebGL2 降级验收严重不足

**位置**：`tests/gpu/run.mjs:213-221`

```js
const diffs = [FACE, SKIN, 3, CLOTH].map(
  (id) => Math.abs(
    (s[0].ids[id]?.mean ?? 9) -
    (s[1].ids[id]?.mean ?? 0)
  )
);
```

实际上只比较四类材质的平均亮度。

假设 WebGPU 输出正常角色，WebGL2 输出相同材质区域内的亮度空间反转：

```text
WebGPU 左脸亮、右脸暗
WebGL2 左脸暗、右脸亮
```

平均值可能完全一致。

同样，严重色偏也可能保持相近的线性亮度。

虽然生成了：

```text
cmp_webgpu.png
cmp_webgl2.png
```

但这两张图没有在该 suite 内进行像素或 FLIP 比较。

此外，`tests/visual/run.mjs` 的 WebGL2 页面依赖 `forceWebGL=1`，公共 `open()` 只检查未指定 WebGL 时是否意外回退，却没有反向强制确认每个 WebGL 请求实际使用了 WebGL2。独立的 `webgl2` suite 确实做了一次后端断言，但不能替代每个场景的验证。

## 7.1 WebGL2 缺失矩阵

| 验收项 | 当前情况 |
|---|---|
| 全部 12 Debug View | ❌ |
| PBR-01～06、08 | ❌ |
| 五套 TOD 完整覆盖 | ❌ |
| 多角色降级 | ❌ |
| 灰模鉴别 | ❌ |
| Face SDF 转光 | ❌ |
| Hair Depth | ❌ |
| Eye Overlay | ❌ |
| Depth Rim 空间一致性 | ❌ |
| 屏幕 Y 轴方向 | ❌ |
| NDC 深度重建 | ❌ |
| MRT 附件预算 | ❌ |
| MSAA 禁用断言 | ❌ |
| Float RT 不可用降级 | ❌ |
| RGBA8 降级 | ❌ |
| FBO 完整性 | ❌ |
| WebGL Context Lost | ❌ |
| 压缩纹理降级 | ❌ |

## 7.2 已发现规范与实现的直接冲突

`VERIFICATION.md:203` 要求：

```text
WebGL2 业务 MRT ≤ 2
```

但 `src/tsl/pipeline/AnimePipeline.ts:33`：

```ts
readonly opaque = new RenderTarget(1, 1, {
  count: 3,
  type: HalfFloatType,
  depthTexture: depthTex()
});
```

当前 Opaque MRT 使用三个附件：

```text
output
normal
emissive
```

测试也依赖第三个附件读取 Emissive 和 Material ID。

这意味着当前测试体系已经默认接受了与文档不一致的附件设计。

另外，`stats()` 强制要求：

```js
c instanceof Uint16Array
```

如果未来真正实现 RGBA8 降级，现有测试读回逻辑反而不支持该路径。

---

# 八、缺失的 Corner Cases

建议新增独立的 `corner` suite，避免把所有边界条件分散在普通截图中。

| 编号 | 场景 | 必须检测的故障 | 优先级 |
|---|---|---|---|
| CC-01 | Roughness = 0 / 0.001 / 1 | NaN、极亮点、GGX 奇异值 | P0 |
| CC-02 | Metalness = 0 / 0.5 / 1 | 漫反射泄漏、混合断层 | P0 |
| CC-03 | AO = 0 / 1，ORM 独立通道 | 通道选错、直接高光污染 | P0 |
| CC-04 | 零主光、零 IBL | 自发光泄漏、黑场非有限值 | P0 |
| CC-05 | 极高 HDR 光强 | FP16 溢出、Tonemap 崩溃 | P0 |
| CC-06 | N·V 接近 0 | Fresnel 爆炸、边缘黑线 | P0 |
| CC-07 | 镜像 UV、缺切线、退化 UV | TBN 错误、导数异常 | P0 |
| CC-08 | 0° / ±90° / 180° 附近转光 | SDF 突跳、阴影翻转 | P0 |
| CC-09 | ±90° 极端顶光与底光 | 鼻梁黑斑、发顶过曝 | P1 |
| CC-10 | 0.35m～15m 连续推拉 | 描边炸裂、Rim 消失 | P0 |
| CC-11 | FOV 65°、NDC.x ±0.55 | 离轴变形、屏幕空间偏移 | P1 |
| CC-12 | 角色部分出屏 | 深度采样越界、边缘黑线 | P1 |
| CC-13 | DPR 1 / 1.5 / 2 | 描边、FXAA、Bloom 尺度异常 | P1 |
| CC-14 | 奇数分辨率 513×769 | RT 对齐、读回步长、UV 错位 | P1 |
| CC-15 | 连续 resize | 首帧穿透、旧 RT 残留 | P0 |
| CC-16 | Alpha = 0 / 0.5 / 1 | 透明孔洞、预乘错误 | P0 |
| CC-17 | IOR = 1 / 1.33 / 1.5 / 2 | 折射方向、极值不稳定 | P0 |
| CC-18 | 多层玻璃、离屏折射 | 排序错误、黑边、深度污染 | P1 |
| CC-19 | Clearcoat 独立法线极值 | 双层能量错误 | P1 |
| CC-20 | Anisotropy ±45° / 90° | 方向错误、镜像错误 | P1 |
| CC-21 | 高频法线远景 8 帧微移 | Specular Aliasing | P0 |
| CC-22 | HDRI 高频切换 A→B→A | 缓存污染、状态残留 | P0 |
| CC-23 | Debug 03→正常→09→正常 | 材质状态未恢复 | P0 |
| CC-24 | 模型快速切换与销毁 | 旧模型残留、资源泄漏 | P1 |
| CC-25 | WebGL2 缺浮点附件 | 黑屏、FBO 错误 | P0 |
| CC-26 | 设备或 Context 丢失 | 静默失败、错误恢复 | P1 |
| CC-27 | KTX2 不同转码格式 | 通道损坏、Alpha 丢失 | P1 |
| CC-28 | 头发透明与眉眼重叠 | 深度穿透、眉毛割裂 | P1 |
| CC-29 | 缺贴图、缺 SDF、资产加载失败 | 静默降级成错误画面 | P0 |
| CC-30 | 四角色同屏与重叠遮挡 | 串影、共享状态污染、显存 | P2 |

---

# 九、CI 和确定性治理缺口

## 9.1 固定两帧不代表已经稳定

`tests/visual/run.mjs:54-57`

```js
await frame(page, cfg);
await frame(page);
await page.screenshot(...);
```

这只能证明提交了两帧。

没有证明：

- PMREM 已稳定。
- 阴影贴图已稳定。
- 异步资源已全部就绪。
- 首帧 Shader 编译完成。
- 后处理历史缓冲稳定。
- WebGL2 已实际完成绘制。
- 页面截图对应预期画布帧。

建议使用稳定性检测，连续两到三帧满足预设误差后再采集，并设置最大等待帧数。对于动态轨迹，必须使用固定时间步单独验证，避免等待稳定掩盖首帧故障。

## 9.2 测试依赖执行顺序

例如：

```js
'lt02-az45': {
  preset: 'classic',
  view: ['face', 0],
  light: { az: 45, el: 25 }
},
'lt02-az90': {
  light: { az: 90, el: 25 }
}
```

后一个视图继承前一个视图的预设和机位。

同样的问题存在于 `lt05-gray` 等视图。

这违反了文件中的注释：

```js
每个视图写全自己依赖的状态
```

调整截图顺序、单独运行某个场景或插入新的视图，都可能改变后续输出。

必须增加独立场景初始化以及 A→B→A 状态恢复测试。

## 9.3 资产来源无法保证完全可重现

`scripts/fetch-assets.mjs` 使用多个：

```text
main
master
dev
```

浮动分支资源，并且已存在文件直接跳过。

CI 缓存键只绑定下载脚本的 hash。

缺少内容校验和版本锁定，可能产生：

- 同一次代码提交使用不同模型。
- 不同 CI runner 使用不同 HDRI。
- 缓存命中与未命中产生视觉差异。
- 源资产变化被误认为渲染器回归。

## 9.4 CI 未执行完整规范

`VERIFICATION.md` 声明了 Tier 1 / Tier 2 门禁，但当前 `package.json` 没有提供其中描述的：

```text
verify:cpu
verify:gpu
```

当前 workflow 也没有完整执行：

- glTF 官方校验。
- PBR 扩展和色彩空间专项审计。
- 全量 5 TOD × 4 轨迹。
- Specular AA 8 帧。
- 20 次角色销毁泄漏。
- 真机 300 帧。
- 四角色压力测试。
- 移动端验证。

这些项目在文档中部分已标记为硬件 WIP，应继续明确显示为未验收。

---

# 十、可直接写入 `VERIFICATION.md` 的终极视觉 QA 门禁升级方案

以下章节可作为现有文档的新增第七章。新增阈值属于推荐的初始验收值，需要通过受信任的健康渲染器、重复运行噪声和故障注入进行校准后冻结。

---

## 七、终极视觉 QA 自动化门禁规范

### 7.1 门禁总原则

所有视觉质量验收必须同时满足以下五项独立证据：

1. **运行正确性**：指定渲染后端实际生效，无 Shader 编译错误、设备丢失、非法 GPU 操作及异常像素。
2. **数值正确性**：线性 HDR、材质分量、深度和法线满足物理与数学约束。
3. **空间正确性**：高光、阴影、描边、眼睛、透明边界出现在正确位置。
4. **感知正确性**：最终输出通过全图与关键 ROI 的 FLIP 视觉回归。
5. **动态正确性**：转光、推拉、微移、切换和资源重载过程中不存在异常跳变、闪烁与状态污染。

任何必需测试未执行、缺失样本、错误后端、空测试集合或报告不完整，均视为失败。

SwiftShader 负责确定性软件渲染验收。真实 GPU 负责驱动兼容、硬件精度和性能验收。两者分别出具报告。

---

### 7.2 P0 / P1 / P2 门禁分层

| 等级 | 执行时机 | 放行条件 |
|---|---|---|
| **P0** | 每个 PR、主分支提交 | 全部通过，任意失败阻断合并 |
| **P1** | 每夜、重大 Shader 改动、里程碑 | 必须完成并通过对应专项，失败阻断里程碑 |
| **P2** | Release Candidate、平台发布前 | 真机矩阵和性能预算全部通过，失败阻断发布 |

硬件资源不可用时，状态明确标记为 `NOT_RUN` 或 `BLOCKED`。不得以软件测试成功代替硬件验收成功。

---

### 7.3 P0 运行环境真实性门禁

- [ ] 支持显式选择 Software WebGPU、Hardware WebGPU、WebGL2。
- [ ] Software 模式验证实际使用受信任的软件 adapter。
- [ ] Hardware 模式禁止 SwiftShader、软件 rasterizer 和非预期 fallback。
- [ ] 每个 WebGL2 Case 验证实际创建 WebGL2 上下文。
- [ ] 记录浏览器、操作系统、架构、实际 adapter、驱动可用信息、Three.js、Playwright、FLIP 版本和启动参数。
- [ ] 记录模型、HDRI、SDF、参考贴图的 SHA-256。
- [ ] 固定 viewport、drawingBufferSize、DPR、曝光、色彩空间和随机种子。
- [ ] 实际运行环境与同环境 Golden 不一致时立即失败。
- [ ] 跨硬件比较必须显式启用，并应用独立审批过的阈值。

---

### 7.4 P0 测试完整性与防假绿门禁

建立独立的强制测试清单，至少包含：

```text
Case ID
Suite
Asset
Backend
Resolution
Camera
Lighting
Debug View
Expected ROI
Expected Assertions
Golden ID
Threshold Profile
Required Tier
```

运行结束强制验证：

```text
expectedCases == executedCases
missingCases == 0
duplicateCases == 0
unexpectedCases == 0
emptySuites == 0
skippedRequiredCases == 0
invalidROI == 0
missingGolden == 0
missingActual == 0
```

CI 全量模式禁止未经声明的 `PBR`、`MODEL`、`SDF` 局部筛选。

每个测试用例必须输出至少一条有效业务断言。

所有失败、跳过和初始化错误均写入结构化报告。

---

### 7.5 分辨率与采样矩阵

| 用途 | 实际渲染分辨率 | DPR | 优先级 |
|---|---|---:|---|
| 快速编译冒烟 | 256×256 | 1 | P0 |
| 标准材质 Golden | 768×768 | 1 | P0 |
| 角色半身 Golden | 768×1024 | 1 | P0 |
| 眼部、发丝、描边特写 | 1024×1024 | 1 | P0 |
| LookDev 标定场 | 1280×720 | 1 | P0 |
| 全身远景与生产效果 | 1920×1080 | 1 | P1 |
| 奇数尺寸与读回对齐 | 513×769 | 1 | P1 |
| 移动端竖屏 | 780×1688 | 2 | P1 |
| 高分辨率桌面 | 2560×1440 | 1 | P2 |

所有分辨率按实际 drawing buffer 校验。

每个参考资产必须完整入镜。允许有意裁切的特写，但必须在场景清单中声明裁切区域和目标 ROI。

低分辨率冒烟不得替代细线、虹膜、高光、透明边界和远景抗闪烁验收。

---

### 7.6 P0 GPU 数据完整性门禁

对所有相关 RenderTarget 进行类型感知读回：

- Opaque Color。
- Opaque Normal。
- Material ID。
- Emissive。
- Hair Depth。
- Eye Overlay。
- Transparent。
- Backdrop。
- 最终 HDR 合成。
- 最终 LDR 输出。

统一 FP16、Float32、UNorm8 解码器，并通过标准特殊值单元测试。

| 断言 | 门槛 |
|---|---|
| NaN 像素 | `0` |
| Infinity 像素 | `0` |
| 非法 Material ID | `0` |
| 非法 Alpha | `0` |
| 非法深度 | `0` |
| Debug #12 异常像素 | `0` |
| 必需 ROI 空样本 | `0` |
| GPU uncaptured error | `0` |
| WebGL Error | `0` |
| FBO Incomplete | `0` |
| Device Lost | `0` |

所有统计计算前必须完成数据有效性检查。禁止先 clamp、过滤异常样本，再统计通过率。

---

### 7.7 P0 / P1 FLIP 双层视觉门禁

#### 同环境基线

| 指标 | 初始阈值 |
|---|---:|
| 全图 Mean FLIP | ≤ 0.015 |
| 全图 P95 | ≤ 0.05 |
| 全图 P99 | ≤ 0.10 |
| 全图 Max | ≤ 0.25 |
| 关键 ROI Mean | ≤ 0.010 |
| 关键 ROI P95 | ≤ 0.035 |
| 关键 ROI P99 | ≤ 0.08 |
| 局部 32×32 Tile Mean | ≤ 0.04 |
| FLIP > 0.10 的像素比例 | ≤ 0.2% |

#### 跨硬件基线

| 指标 | 初始阈值 |
|---|---:|
| 全图 Mean FLIP | ≤ 0.035 |
| 全图 P99 | ≤ 0.15 |
| 关键 ROI Mean | ≤ 0.025 |
| 关键 ROI P99 | ≤ 0.12 |
| 局部错误连通区域 | 按场景标定 |
| 非有限值、缺失几何、语义错误 | 零容忍 |

#### 强制 ROI

- 左眼、右眼、虹膜。
- 鼻梁与 Face SDF。
- 脸颈交界。
- 刘海边缘。
- 头发高光。
- 白衣与饰品。
- 金属高光。
- 漆皮双层高光。
- 丝袜和布料掠射区域。
- 外轮廓与 Depth Rim。
- 玻璃内部及透明边缘。
- 阴影内部及过渡边界。

ROI 优先使用独立参考掩码或已验证的几何投影。

必须检测 ROI 本身的覆盖变化，禁止通过目标区域消失规避比较。

LDR-FLIP 用于最终显示质量，HDR 数据采用线性数值比较和适用的 HDR-FLIP。Material ID、法线和深度使用各自的语义误差，不直接套用普通颜色阈值。

---

### 7.8 P0 PBR 底座专项门禁

| 编号 | 必须新增的硬断言 |
|---|---|
| PBR-01 | 白炉均值、最大值、最小值、通道色差，直接与间接漫反射分别归零，GGX 峰值、FWHM、积分能量及有效动态范围 |
| PBR-02 | 有/无切线双路径，独立格子覆盖率、P95/P99 法线角误差、镜像 UV 接缝和最终高光连续性 |
| PBR-03 | AO 0～1 梯度、独立 ORM 编码、直接光不变、间接光物理响应、暗部保底和真实资产 FLIP |
| PBR-04 | Clearcoat 0～1 强度、独立法线、粗糙度扫描、底层 Diffuse/GGX 衰减、RGB Fresnel、白炉上下界 |
| PBR-05 | Sheen ON/OFF 差分、有效能量下限、角度响应、暗场 P95/Max、高光线性和无光归零 |
| PBR-06 | 主轴有向角误差、各向异性比率、不同旋转贴图、镜像切线、能量与质心稳定性 |
| PBR-07 | Snell、Beer、独立几何覆盖掩码、透明孔洞、边界黑线、粗糙透射、深度/MRT 不污染及最终合成 |
| PBR-08 | 完全遮挡、部分遮挡、PCF 边界、IBL-only 对照、真实角色金属件、组合能量及真实成图 FLIP |

#### 白炉强制标准

使用统一白色环境、关闭直接光与后处理，在已知输入的线性空间测量。

```text
Roughness = 0.05 / 0.2 / 0.4 / 0.6 / 0.8 / 1.0

abs(mean(L) - 1.0) < 0.05
max(RGB) ≤ 1.05
min(L) ≥ 0.90
channelDeviation < 0.01
nonFiniteCount = 0
```

对于部分吸收、取色或分层材质，使用对应材料的物理参考范围，不套用纯白金属的能量下限。

#### AO Specular Occlusion

对已知高反射率参考材质和明确的测试 ROI：

```text
AO = 0
IndirectSpecular P95 < 0.05
IndirectSpecular Max < 0.08

AO = 1
恢复至预期参考响应
```

#### 阴影一致性

```text
完全遮挡 ROI 内缩 ≥ 4px

DirectSpecular Max < 1e-4
abs(Shadowed - IBLOnly) < 0.005
```

所有零输出断言必须具有对应的非零正对照。

---

### 7.9 P0 NPR 专项门禁

| 编号 | 必须验证的行为 |
|---|---|
| LT-01 | 固定 2.2m 机位切换 HDRI，金属和漆皮反射发生正确响应，脸部不过暗，A→B→A 可恢复 |
| LT-02 | 三档俯仰转光、阴影移动方向、最低响应幅度、连续性与闭环 |
| LT-03 | 连续 0.5m～15m 推拉，描边局部宽度、连续性、裂缝、Depth Rim 尺度 |
| LT-04 | 已知白衣和强度 3.0 发光饰品，非发光泄漏为零，Bloom 正对照有效 |
| LT-05 | 灰模五材质语义响应、同材质跨位置一致性、头发高光形态 |
| LT-06 | 刘海投影移动、眉眼遮挡、眼球视差、焦散方向、无双重叠黑 |
| LT-07 | 逆光脸部平均亮度、暗像素比例、五官局部对比度、轮廓分离 |
| LT-08 | WebGPU 与 WebGL2 全部 12 个 Debug View、数据语义和返回正常模式后的恢复 |

#### 转光测试

```text
Elevation = -15° / +25° / +65°
Azimuth = 0°～360°
常规步长 = 5°
敏感区间步长 = 0.5°
```

敏感区间覆盖：

```text
-2°～2°
88°～92°
178°～182°
268°～272°
```

保留现有 5° 采样约束：

```text
最大一阶差分 < 0.04
最大二阶差分 < 0.025
首尾闭环误差 < 1e-3
```

新增：

```text
亮度动态范围 ≥ 经标定的响应下限
SDF 阴影面积变化 ≥ 经标定的响应下限
左右脸方向性与参考一致
所有帧有效 FACE ROI 存在
所有帧异常像素 = 0
```

加密采样区间按角度归一化评估变化率，不直接套用不同步长的原始差分阈值。

#### 脸颈接缝

在真实脸颈邻接边界两侧分别采样 4px，并排除衣领、头发和深度不连续区域。

```text
局部亮度相对跳变 < 8%
局部色调相对跳变 < 8%
有效接缝覆盖率达到参考要求
```

禁止以全脸和全身皮肤的平均值或中位数代替接缝采样。

---

### 7.10 P0 Debug View 真实性门禁

全部 12 个 Debug View 必须分别在 WebGPU 与 WebGL2 执行。

每个视图同时验证：

1. 正确路由到目标附件或计算分量。
2. 输出随指定输入变化。
3. 无关输入变化不会污染数据。
4. 数据类视图绕过 Tonemap。
5. 切回正常模式后画面恢复。
6. A/B Split 分屏边界正确。
7. 无残留渲染状态。

专项故障注入：

```text
Debug 01：改变主光，Albedo 应保持不变
Debug 02：改变法线贴图，法线输出应响应
Debug 04：独立改变 ORM.R/G/B
Debug 05：旋转主光，SDF 阈值边界应移动
Debug 06：隐藏头发，Hair Depth 应恢复背景
Debug 08：关闭发光材质，Emissive 应归零
Debug 09：关闭直接光，直接光分量应归零
Debug 11：替换材质分类，Material ID 应相应变化
Debug 12：注入受控异常值，探测器必须报警
```

调试视图自身必须通过真实性测试，禁止以固定色块或固定常数冒充实际附件。

---

### 7.11 P0 / P1 WebGL2 强制降级门禁

强制执行：

```text
WebGPU × LT-01～08
WebGL2 × LT-01～08

WebGPU × PBR-01～08
WebGL2 × PBR-01～08

WebGPU × Debug-01～12
WebGL2 × Debug-01～12
```

至少验证：

- 后端身份。
- 最终图像跨后端 FLIP。
- 材质覆盖掩码一致性。
- RGB 和亮度一致性。
- 深度及法线方向。
- 屏幕空间 Y 轴。
- NDC 深度转换。
- MRT 数量和格式。
- MSAA 降级。
- Float16 支持与 RGBA8 降级。
- HDR Bloom 功能降级。
- Context Lost。
- FBO 完整性。
- KTX2 转码与 Alpha。

对于产品明确允许的功能差异，建立独立的降级预期清单，禁止通过全局放宽容差隐藏功能缺失。

---

### 7.12 P1 动态轨迹与抗闪烁门禁

执行 5 套 TOD × 4 条标准轨迹：

| 轨迹 | 采样要求 |
|---|---|
| 水平转光 | 72 个常规采样点及敏感区间加密 |
| 俯仰扫描 | -60°～+80° |
| 连续推拉 | 0.5m～15m |
| 大 FOV 离轴 | FOV 65°，NDC.x ±0.55 |

所有轨迹采用固定模拟步长。

#### Specular AA

使用高频法线金属测试件，执行 8 帧相机微移，每帧 0.15°。

```text
mean(Δt) < 0.03
ratio(Δt > 0.25) < 0.5%
相对关闭 AA 的时间方差下降 ≥ 40%
```

同时验证：

```text
平均反射能量没有异常下降
高光空间细节没有被过度抹除
```

防止通过关闭或极度压暗高光获得虚假的低闪烁成绩。

---

### 7.13 P1 资源生命周期与状态污染

必须执行：

```text
加载角色
→ 渲染 5 帧
→ 卸载并释放
→ 重复 20 次
```

预热及允许的固定缓存建立完成后：

```text
Δgeometries = 0
Δtextures = 0
未释放 RenderTarget = 0
未释放测试资源 = 0
```

增加以下状态恢复测试：

```text
HDRI A → B → A
角色 A → B → A
Debug 03 → 09 → 00
WebGL2 resize → 原尺寸
透明材质 ON → OFF → ON
压缩资产 → 原始资产 → 压缩资产
```

恢复后的画面必须与初始参考状态一致。

---

### 7.14 P2 真实硬件验收

| 平台 | 必测后端 |
|---|---|
| NVIDIA 独显 | WebGPU、WebGL2 |
| AMD 独显 | WebGPU、WebGL2 |
| Intel 核显 | WebGPU、WebGL2 |
| Apple Silicon | Metal WebGPU、WebGL2 |
| Android Adreno | 可用的生产渲染后端 |
| Android Mali | 可用的生产渲染后端 |
| iOS / iPadOS | Safari 实际支持的生产后端 |

每个平台执行：

- 预热后采集至少 300 帧。
- 单角色与四角色。
- GPU 总时间及各 Pass 时间。
- CPU 帧时间。
- P50、P95、P99。
- DrawCall。
- 纹理和 RT 显存。
- Shader 编译峰值。
- 全量 LT / PBR 关键场景。
- 跨硬件 FLIP。
- 热稳定性及长期运行测试。

性能阈值遵循第五章硬件预算表。

---

### 7.15 P0 测试系统自身的故障注入验收

建立独立的 Mutation Test，主动构造退化输出，验证门禁确实能够报警。

| 故障编号 | 注入退化 | 必须失败的测试 |
|---|---|---|
| MUT-01 | Face SDF 恒定 | LT-02 响应幅度 |
| MUT-02 | 左右脸阴影交换 | LT-02 方向性 |
| MUT-03 | Bloom 永远关闭 | LT-04 正对照 |
| MUT-04 | 全部 Emissive 清零 | Emissive 正对照 |
| MUT-05 | 直接光高光恒为零 | PBR-01、PBR-08 |
| MUT-06 | 所有粗糙度输出相同 | PBR-01 动态范围 |
| MUT-07 | 金属残留漫反射 | PBR-01 |
| MUT-08 | 法线 Y 翻转 | PBR-02 |
| MUT-09 | AO 错读绿色通道 | PBR-03 |
| MUT-10 | AO 乘入直接光 | PBR-03 |
| MUT-11 | 清漆继承底层法线 | PBR-04 |
| MUT-12 | Sheen 关闭 | PBR-05 |
| MUT-13 | 各向异性旋转取反 | PBR-06 |
| MUT-14 | 玻璃内部 Alpha 清零 | PBR-07 |
| MUT-15 | 阴影区高光不衰减 | PBR-08 |
| MUT-16 | 脸颈接缝局部变暗 | M2 接缝 |
| MUT-17 | 单像素 NaN / Inf | 数据完整性 |
| MUT-18 | WebGL2 局部黑屏 | 跨后端 ROI |
| MUT-19 | 删除 Golden 与对应 Case | 覆盖清单 |
| MUT-20 | 选择不存在的 PBR Case | 空测试防护 |

**所有 P0 故障注入必须被预期门禁捕获，Mutation Kill Rate = 100%。**

不得仅通过无关异常或初始化崩溃判定故障注入成功。失败原因必须与目标断言匹配。

---

### 7.16 Golden 更新与审批制度

- [ ] Golden 更新使用独立临时目录。
- [ ] 全部必要 Case 生成完成后才允许替换。
- [ ] 更新前后强制生成逐图 FLIP 报告。
- [ ] 同时展示旧图、新图、差异热图和关键 ROI。
- [ ] 记录修改原因、预期变化和关联提交。
- [ ] 由 TA 或指定视觉负责人确认。
- [ ] Golden 删除必须同步提供覆盖变更说明。
- [ ] 禁止 PR 验证流程自动覆盖参考基线。
- [ ] 环境升级与渲染行为改动原则上分开审批。
- [ ] 对 Golden、阈值、覆盖清单和 CI 门禁设置独立代码审查保护。

新增或调整阈值前，必须提供重复运行噪声分布和故障注入灵敏度报告。

如果正常噪声与目标故障无法区分，应改进采样方案、ROI 或参考模型。

---

### 7.17 CI 标准任务矩阵

建议统一提供以下命令。当前仓库尚未实现这些新增入口。

```bash
npm run verify:cpu
npm run verify:gpu:software
npm run verify:visual
npm run verify:webgl2
npm run verify:corner
npm run verify:mutation
npm run verify:temporal
npm run verify:hardware
npm run verify:release
```

建议任务拓扑：

```text
PR
├── TypeScript / Vitest
├── glTF / 资产 / 色彩空间审计
├── 测试清单完整性
├── SwiftShader WebGPU
│   ├── PBR-01～08
│   ├── LT-01～08
│   ├── Debug-01～12
│   └── Corner Cases P0
├── WebGL2 强制降级
├── Golden + FLIP + ROI
├── Mutation Test P0
└── visual-qa-gate

Nightly
├── 全量 5 TOD × 4 轨迹
├── 高分辨率 Golden
├── Specular AA
├── 资源泄漏
├── 完整 Corner Cases
└── 真实 GPU 冒烟

Release
├── 真机平台矩阵
├── 300 帧性能预算
├── 四角色压力
├── 跨硬件 FLIP
└── 人工视觉签字
```

---

### 7.18 CI 证据与报告

每次测试必须生成：

```text
report.json
junit.xml
coverage.json
environment.json
asset-manifest.json
assertions.json
```

视觉异常时附加：

```text
golden.png
actual.png
diff-flip.png
diff-absolute.png
roi-overlay.png
material-id.png
normal.png
depth.png
emissive.png
console.log
gpu-errors.json
```

动态异常时附加：

```text
temporal-curve.json
worst-frame.png
previous-frame.png
next-frame.png
```

允许再分发的测试资产可以保存对应视觉证据。受限制资产按照其许可及项目规定处理，不上传未经授权的截图。

最终汇总报告必须明确区分：

```text
PASS
FAIL
BLOCKED
NOT_RUN
```

必要任务只有 `PASS` 可以放行。

---

# 十一、建议实际整改顺序

| 顺序 | 工作包 | 优先级 | 收益 |
|---:|---|---|---|
| 1 | 修复 FP16 解码，统一所有 RT 数据有效性检查 | P0 | 消除测试代码自身的错误 |
| 2 | 修复 CI 跳过、空 suite、缺失 Case 和静默异常 | P0 | 保证测试确实执行 |
| 3 | 将 SwiftShader 与 Hardware 启动模式分离 | P0 | 恢复真实硬件验收能力 |
| 4 | 增加 Bloom、转光、接缝、透明孔洞正反对照 | P0 | 封堵最明显退化绕过 |
| 5 | 补齐 PBR-03/08 Golden 和全部 Debug View | P0 | 完成最低覆盖矩阵 |
| 6 | FLIP 增加 ROI、Tile、环境检查与基线审批 | P0 | 提升视觉回归可信度 |
| 7 | 增加 Mutation Test | P0 | 验证测试本身的灵敏度 |
| 8 | 补齐 WebGL2 数据与功能降级矩阵 | P0/P1 | 验证实际兼容性 |
| 9 | 完成高分辨率、Corner Cases、动态轨迹 | P1 | 捕获静态低分辨率盲区 |
| 10 | 真实硬件矩阵、资源生命周期和性能预算 | P1/P2 | 完成发布级验收 |

---

# 最终判决

当前仓库已经具备相当不错的测试工程基础，尤其是 `pbr.mjs` 中的合成球实验、镜像法线几何参考、Beer 定律、Snell 定律、清漆 Fresnel 和各向异性二阶矩分析。这些值得保留并继续加强。

但当前的绿色 CI 最多可以证明：

> 在固定的软件渲染环境中，一组低分辨率场景能够成功运行，部分输出满足预设的数值范围，并且与已提交 Golden 的全局感知差异没有超过当前阈值。

它尚不能证明：

- 物理着色完整正确。
- NPR 材质具备正确的动态视觉响应。
- 所有关键局部细节未发生回归。
- WebGL2 降级符合产品规范。
- 真实硬件能够正确渲染。
- `VERIFICATION.md` 所列全部发布门禁已经达成。

**最值得优先投入的工作是故障注入。先证明测试能够杀死错误的渲染器，再扩大 Golden 数量和分辨率。否则增加一百张截图，也可能只是增加一百份未经独立验证的参考答案。**