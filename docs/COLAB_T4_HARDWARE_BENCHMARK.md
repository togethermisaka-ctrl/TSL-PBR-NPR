# TSL-PBR-NPR 真机 Colab GPU（NVIDIA Tesla T4）全量验证与性能基准报告

> 测试环境：Google Colab Tesla T4（15360 MiB VRAM，Driver `580.82.07`，CUDA `13.0`，Ubuntu 24.04.5 LTS，Chromium `161.0.8219.4`）
> 验证结论：**真硬件 NVIDIA Vulkan/WebGPU 全链路跑通（非 SwiftShader 回退）**，`npm test` 28/28 PASS，`npm run test:gpu` 10/10 套件 PASS，`test:visual --cross` 26/27 PASS，1080p 单角色稳定 **89–106 GPU FPS**。

---

## 1. 真硬件 WebGPU 适配器核验

- `isWebGPU`: `true`
- `adapterInfo`: `vendor: "nvidia"`, `architecture: "turing"`, `isFallbackAdapter: false`
- WebGL2 对比后端：`ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA Tesla T4 (0x00001EB8)), NVIDIA)`
- 关键已启用 Features（16 项）：`timestamp-query`, `subgroups`, `dual-source-blending`, `float32-blendable`, `float32-filterable`, `texture-compression-bc`, `rg11b10ufloat-renderable`, `bgra8unorm-storage`, `depth32float-stencil8`
- `nvidia-smi` 实证：运行期间 Chromium GPU 进程直接占用 Tesla T4 **155 MiB** VRAM（P0 26–32W）。

### Colab 无头真硬件 Vulkan/WebGPU 踩坑与必配修复（4 项）

1. **写入 Vulkan ICD + GLVND EGL JSON**（Colab 默认缺失导致 `vulkaninfo` 报错 `Found no drivers!`）：
   - `/etc/vulkan/icd.d/nvidia_icd.json` → `library_path: "/usr/lib64-nvidia/libGLX_nvidia.so.0"`
   - `/usr/share/glvnd/egl_vendor.d/10_nvidia.json` → `library_path: "/usr/lib64-nvidia/libEGL_nvidia.so.0"`
2. **Chromium 启动参数必须带 `--disable-vulkan-surface`**（缺少该参数会导致 WebGPU 静默回退 SwiftShader）：
   ```js
   ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan',
    '--enable-gpu', '--ignore-gpu-blocklist', '--disable-vulkan-surface', '--no-sandbox']
   ```
3. **`tests/gpu/harness.mjs` 需支持 `HW_GPU=1` 开关**：默认硬编码 `--use-vulkan=swiftshader` / `--use-webgpu-adapter=swiftshader`，在真机 GPU 跑分时必须切换到上述硬件参数；`tests/visual/run.mjs` 的 `env.json` 也需记录真实适配器而非写死 `swiftshader`。
4. **`playwright` 依赖**：`npx playwright install` 不会写入 `node_modules`，需先 `npm install --no-save playwright`（或将其列入 `devDependencies`）。

---

## 2. 单测与 10/10 GPU 门禁实测结果

- **`npm test`**：28/28 PASS（4.26s）
- **`HW_GPU=1 npm run test:gpu`**：**10/10 套件全 PASS**（总用时 4m58s，零失败）

| 套件 | 结果 | 用时 | 关键量化数据 |
| :--- | :---: | ---: | :--- |
| `presets` | ✅ PASS | 67s | 3 模型 × 5 预设 0 NaN/Inf；脸部 HDR max 均 = `0.9000`（≤ 0.98） |
| `turntable` | ✅ PASS | 30s | 手绘 SDF d1=`0.0361`, d2=`0.0127`, loop=`0.0000`；程序化 d1=`0.0372`, loop=`0.0000` |
| `extremes` | ✅ PASS | 13s | LT-04 白衣自发光 `sum=0`；LT-07 逆光脸 mean=`0.4303`；LT-03 描边 0.5m=`0.0715`, 12m=`0.2975` |
| `chart` | ✅ PASS | 9s | M0 Macbeth 24 色卡 Unlit 最大误差 `0.075/255`（≤ 1/255） |
| `seam` | ✅ PASS | 27s | M2 脸/颈亮度与色调跳变：pixiv `1.0%/0.3%`, alicia `0.5%/0.8%`, seed-san `1.0%/1.4%` |
| `gray` | ✅ PASS | 9s | LT-05 灰模五材质最小成对 RMS：`skin-cloth=0.087`（> 0.08） |
| `compressed` | ✅ PASS | 42s | 3 模型显存降幅均 **-75.0%**（alicia `33.0→8.3 MB`, pixiv `70.7→17.7 MB`, seed-san `49.3→12.3 MB`） |
| `pbr` (01~08) | ✅ PASS | 49s | 白炉能量守恒（金属 `0.999~1.000` / 电介质 `1.000`）、镜像法线 P95 `1.5°`、AO/清漆/绒面/各向异性/Beer 透射/阴影耦合全过 |
| `perf` (256²) | ✅ PASS | 25s | DrawCall：pixiv `51`, alicia `56`, seed-san `52`（均 ≤ 60） |
| `webgl2` | ✅ PASS | 12s | LT-08 WebGL2 与 WebGPU 各材质平均亮度差 `0.0000` |

---

## 3. NVIDIA FLIP 视觉回归（跨硬件 SwiftShader → Tesla T4）

- **跨硬件门槛 `--cross`**（`mean ≤ 0.035, p99 ≤ 0.15`）：**26/27 PASS**
  - 27 视图 Overall Mean FLIP：**`0.01103`**（中位 P95 `0.02999`，中位 P99 `0.05867`）
  - 唯一未过项：`pbr02`（`mean=0.0205, p99=0.2358`），热图核查为右侧暗金属方块 1 像素竖直边界的硬件光栅化 tie-break 差异。

---

## 4. 真机 Tesla T4 单角色性能基准（WebGPU `timestamp-query`，20 帧均值）

| 模型 | 分辨率 | Draws | `hairDepth` | `eye` | `shadow` | `opaque` | `transparent` | `post` | **Total GPU** | **GPU 等效 FPS** |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `pixiv-sample` | 512×512 | 51 | 0.211ms | 0.288ms | 0.453ms | 1.797ms | 0.017ms | 1.016ms | **3.783ms** | **264.3 FPS** |
| `pixiv-sample` | 1280×720 | 51 | 0.220ms | 0.303ms | 0.464ms | 2.495ms | 0.031ms | 2.395ms | **5.909ms** | **169.2 FPS** |
| `pixiv-sample` | **1920×1080** | 51 | 0.284ms | 0.330ms | 0.466ms | 4.183ms | 0.057ms | **4.726ms** | **10.046ms** | **99.5 FPS** |
| `seed-san` | 512×512 | 52 | 0.124ms | 0.276ms | 0.468ms | 2.062ms | 0.178ms | 1.040ms | **4.148ms** | **241.1 FPS** |
| `seed-san` | 1280×720 | 52 | 0.149ms | 0.299ms | 0.473ms | 3.209ms | 0.185ms | 2.567ms | **6.882ms** | **145.3 FPS** |
| `seed-san` | **1920×1080** | 52 | 0.167ms | 0.322ms | 0.484ms | 5.059ms | 0.184ms | **4.997ms** | **11.212ms** | **89.2 FPS** |
| `alicia` | 512×512 | 56 | 0.146ms | 0.274ms | 0.447ms | 1.893ms | 0.269ms | 1.137ms | **4.166ms** | **240.0 FPS** |
| `alicia` | 1280×720 | 56 | 0.154ms | 0.287ms | 0.442ms | 2.537ms | 0.273ms | 2.371ms | **6.064ms** | **164.9 FPS** |
| `alicia` | **1920×1080** | 56 | 0.189ms | 0.296ms | 0.458ms | 3.744ms | 0.262ms | **4.489ms** | **9.438ms** | **106.0 FPS** |

> **关键性能洞察**：1080p 下 **`post` Pass 独占 4.49–5.00 ms（约占整帧 GPU 耗时 45–48%）**，是下一阶段性能预算优化的第一靶点。
