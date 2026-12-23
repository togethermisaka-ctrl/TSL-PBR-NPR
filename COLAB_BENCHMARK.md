# COLAB_BENCHMARK.md — Agent 一键使用 `google-colab-cli` 在远端 GPU 跑 Benchmark 指南
> **Blender 学习入口**　先读 [流萤复现与 TSL 对照](docs/BLENDER_STUDY.md)。从项目根目录执行 `bash scripts/blender/colab.sh tests/bench/out/firefly-001`，每次更换输出目录。旧 21 张成片全部撤出正式上界。自动检查最多返回 `REVIEW_REQUIRED`。学习样本与正式上界分开。


> 本指南面向 **Claude Code / Antigravity / 任意终端 Agent** 与开发者：使用官方 **`google-colab-cli`**（`uv tool install google-colab-cli`），无需打开浏览器，直接从命令行申请 Colab GPU（`T4` / `L4` / `A100` / `H100`），跑完 **Tier-2 Hardware GPU 门禁 + 下界 MToon 对照 + NVIDIA FLIP 视觉回归 + Blender 4.x 上界渲染**，并把结果拉回本地。

---

## 1. 环境准备与认证（一次性配置）

```bash
# 安装官方 google-colab-cli（推荐 uv）
uv tool install google-colab-cli
colab version

# 验证当前登录身份与算力积分余额（只读，不扣费）
colab whoami
colab usage
```

* **认证方式**：
  * **交互式 OAuth2（默认）**：首次运行 `colab whoami` / `colab sessions` 会输出一个 Google 授权 URL，浏览器批准后粘贴 authorization code 即可缓存到本地 Keyring。
  * **无头 / Agent 推荐 ADC（`--auth=adc`）**：
    ```bash
    gcloud auth application-default login \
      --scopes=openid,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/colaboratory
    ```
    之后命令前加 `--auth=adc`：`colab --auth=adc new --gpu L4 -s tsl-bench`。

---

## 2. 一键全自动运行（`colab run` 跑完自动释放 GPU 省积分）

仓库已内置远端执行脚本 [`scripts/colab-bench.py`](./scripts/colab-bench.py)，支持直接用 `colab run` 一键执行：

```bash
# 方式 A：一次性任务（自动申请 L4 GPU -> 跑完整 Benchmark -> 自动销毁释放，最省积分！）
colab run --gpu L4 scripts/colab-bench.py -- --repo https://github.com/togethermisaka-ctrl/TSL-PBR-NPR.git --suite all

# 若账号 L4 紧张，可切 T4 或 A100：
colab run --gpu T4 scripts/colab-bench.py -- --suite gpu
```

## 3. 持久化命名会话（多轮迭代调试，避免重复 `npm ci`）

```bash
# 1. 创建命名会话（务必显式传 -s <name>）
colab new --gpu L4 -s tsl-bench

# 2. 在会话中跑本地脚本（内核状态持久化，无需手动上传脚本）
colab exec -s tsl-bench -f scripts/colab-bench.py

# 3. 单独跑一条 shell 命令并检查退出码（推荐用 colab ssh --）
colab ssh -s tsl-bench -- 'cd /content/TSL-PBR-NPR && npm run test:gpu -- pbr'

# 4. 下载基准报告与拼图回本地
colab download -s tsl-bench /content/bench_reports ./bench_reports/

# 5. 【重要】用完务必销毁会话停止计费！
colab stop -s tsl-bench
```

---

## 4. Google Drive `tsl-benchmark` 资产库对接

所有大体积测试资产与社区 Blender PBR-NPR 上界工程已预置于 Google Drive 目录 **`MyDrive/tsl-benchmark/`**：
* `TSL-PBR-NPR-main.tar.gz`：工程代码快照
* `colab_tsl_benchmark.ipynb`：可直接双击在 Colab Web 打开的交互式 Notebook
* `scripts/blender_render_upper_bound.py`：Blender 4.x 无头上界渲染脚本（同 FOV / 同 HDRI / 360° 转光）
* `upper-bound-blender/`：社区模板、导入工具及 STUDY 学习工程。模板需独立验证，不能默认交给 Cycles
* `assets/models/Seed-san.vrm`、`assets/models/pbr/*.glb`（7 个 Khronos 校准球）、`assets/hdri/*.hdr`（5 套 Poly Haven 1K HDRI）

---

## 5. Agent 操作 `colab` CLI 的 5 条避坑铁律

1. **永远传 `-s <name>`**：不传 `-s` 会生成随机 6 位 hex 名，后续命令极难追踪。
2. **禁止在 Agent 非 TTY 环境中调用交互式命令**：绝不运行 `colab repl`、无参数的 `colab ssh`、`colab auth` 或 `colab drivemount`（它们依赖人类 TTY，会直接卡死）。
3. **检查 Shell 退出码**：IPython `!cmd` 不会在 shell 返回非 0 时抛异常；请用 `colab ssh -s <name> -- '<cmd>'` 或在 Python 脚本里用 `subprocess.run(..., check=True)`。
4. **GPU 档位回退**：支持 `--gpu T4|L4|G4|A100|H100`；若某档位返回 `400`（无配额），自动降级到 `--gpu T4`。
5. **跑完必 `stop`**：持久化会话只要 Kernel 活着就会持续消耗算力积分，任务结束必须 `colab stop -s <name>`，不得停止其他会话。

---

## 6. Colab 无头真硬件 NVIDIA Vulkan / WebGPU 必配修复（已于 Tesla T4 实测通过）

默认 Colab 容器缺失 Vulkan ICD JSON 且 `tests/gpu/harness.mjs` 默认走 SwiftShader，直接运行会退回软件渲染。要跑通**真硬件 NVIDIA Vulkan/WebGPU**：

```bash
# 1. 写入 NVIDIA Vulkan ICD 与 GLVND EGL 配置（修复 vulkaninfo "Found no drivers!"）
sudo mkdir -p /etc/vulkan/icd.d /usr/share/glvnd/egl_vendor.d
cat <<'EOF' | sudo tee /etc/vulkan/icd.d/nvidia_icd.json
{"file_format_version":"1.0.0","ICD":{"library_path":"/usr/lib64-nvidia/libGLX_nvidia.so.0","api_version":"1.4.312"}}
EOF
cat <<'EOF' | sudo tee /usr/share/glvnd/egl_vendor.d/10_nvidia.json
{"file_format_version":"1.0.0","ICD":{"library_path":"/usr/lib64-nvidia/libEGL_nvidia.so.0"}}
EOF

# 2. 确保 playwright 位于 node_modules（npx playwright install 不会写入 node_modules）
npm install --no-save playwright
```

- **Chromium 启动参数必须包含 `--disable-vulkan-surface`**（缺少该参数会导致 WebGPU 静默回退 SwiftShader）：
  `['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-vulkan-surface', '--no-sandbox']`
- 完整 Tesla T4 实测报告（10/10 GPU 套件 PASS、26/27 `--cross` FLIP PASS、1080p 89–106 GPU FPS）见 [docs/COLAB_T4_HARDWARE_BENCHMARK.md](./docs/COLAB_T4_HARDWARE_BENCHMARK.md)。
