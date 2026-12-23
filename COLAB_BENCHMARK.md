# 在 Colab 真硬件上运行

软件渲染证明不了性能和驱动差异，需要真硬件时用这份说明。做什么研究、守什么规则见 [BENCHMARK](BENCHMARK.md)。

## 准备

```bash
uv tool install google-colab-cli   # 已用 0.8.1 验证
colab sessions                     # 第一次会给出 Google 授权链接，在浏览器同意后填回授权码
colab usage                        # 查余额，不扣费
```

- 授权身份只留在本机，不写进仓库、Notebook 或模型包，也不要贴到任何公开位置。用完可在 Google 账号里撤销。
- 无人值守的环境可以改用 `--auth=adc`。

## 跑渲染门禁

```bash
# 自动申请 GPU → 跑完 → 释放
colab run --gpu T4 scripts/colab-bench.py -- --branch <分支> --suite gpu
```

`--suite` 可选 `all`、`unit`、`gpu`、`visual`、`lower`。脚本会写入 NVIDIA 的 Vulkan 与 EGL 配置，并设 `HW_GPU=1`，用真硬件跑渲染套件；检测到仍是软件渲染会报错退出。FLIP 自动用跨硬件门槛。

需要反复调试时用命名会话：

```bash
colab new --gpu T4 -s tsl-bench
colab exec -s tsl-bench -f scripts/colab-bench.py
colab download -s tsl-bench /content/bench_reports ./bench_reports/
colab stop -s tsl-bench
```

## 跑 Blender 样本

```bash
bash scripts/blender/colab.sh tests/bench/out/firefly-001   # 每次换新的输出目录
node tests/bench/check-study.mjs tests/bench/out/firefly-001/surface tests/bench/out/firefly-001
```

自动申请、渲染、下载并释放会话。检查 `qa.json` 里的 `device`：能用 CUDA 不代表 EEVEE 用了 GPU。细节见 [BLENDER_STUDY](docs/BLENDER_STUDY.md)。

## 注意

1. 每次都传 `-s <名字>`。结束后 `colab sessions` 确认没有遗留；只停止自己创建的会话。
2. 不在非交互环境里运行 `colab repl`、不带命令的 `colab ssh`、`colab drivemount`，它们会一直等输入。
3. IPython 的 `!cmd` 失败不会抛异常；用 `subprocess.run(..., check=True)`。
4. 某档 GPU 返回 400 表示没有配额，换 T4。
5. Colab 默认缺 Vulkan 与 EGL 的驱动描述文件，会退回软件渲染：

```bash
mkdir -p /etc/vulkan/icd.d /usr/share/glvnd/egl_vendor.d
echo '{"file_format_version":"1.0.0","ICD":{"library_path":"/usr/lib64-nvidia/libGLX_nvidia.so.0","api_version":"1.4.312"}}' > /etc/vulkan/icd.d/nvidia_icd.json
echo '{"file_format_version":"1.0.0","ICD":{"library_path":"/usr/lib64-nvidia/libEGL_nvidia.so.0"}}' > /usr/share/glvnd/egl_vendor.d/10_nvidia.json
```

私有 Google Drive 的 `tsl-benchmark/` 存放研究样本与 HDRI。商业角色资产只留在那里，不进公开仓库。

实测数据见 [docs/COLAB_T4_HARDWARE_BENCHMARK.md](docs/COLAB_T4_HARDWARE_BENCHMARK.md)。
