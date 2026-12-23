#!/usr/bin/env python3
"""
Remote Colab GPU Benchmark Runner for TSL-PBR-NPR.
Designed to be invoked via:
  colab run --gpu T4 scripts/colab-bench.py -- --suite all
  colab exec -s tsl-bench -f scripts/colab-bench.py
"""
import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

WORK_DIR = Path("/content/TSL-PBR-NPR")
REPORT_DIR = Path("/content/bench_reports")
DEFAULT_REPO = "https://github.com/togethermisaka-ctrl/TSL-PBR-NPR.git"


def run(cmd, cwd=None, env=None):
    print(f"\n>>> [RUN] {cmd}", flush=True)
    merged_env = os.environ.copy()
    if env:
        merged_env.update(env)
    subprocess.run(cmd, shell=True, check=True, cwd=cwd, env=merged_env)


# Colab 缺少这两个描述文件，Chromium 会退回软件渲染
DRIVERS = {
    "/etc/vulkan/icd.d/nvidia_icd.json": '{"file_format_version":"1.0.0","ICD":{"library_path":"/usr/lib64-nvidia/libGLX_nvidia.so.0","api_version":"1.4.312"}}',
    "/usr/share/glvnd/egl_vendor.d/10_nvidia.json": '{"file_format_version":"1.0.0","ICD":{"library_path":"/usr/lib64-nvidia/libEGL_nvidia.so.0"}}',
}
HW = {"HW_GPU": "1"}  # tests/gpu/harness.mjs：用真硬件，检测到软件渲染就报错


def ensure_node_and_repo(repo_url: str, branch: str):
    run("nvidia-smi")
    for path, text in DRIVERS.items():
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_text(text)

    # Ensure Node 20+
    node_ok = subprocess.run("node -v", shell=True, capture_output=True, text=True)
    if node_ok.returncode != 0 or not node_ok.stdout.strip().startswith(("v20", "v22", "v24")):
        run("curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y -qq nodejs")

    if not WORK_DIR.exists():
        run(f"git clone --depth 1 -b {branch} {repo_url} {WORK_DIR}")
    else:
        run("git fetch origin && git reset --hard origin/" + branch, cwd=WORK_DIR)

    run("npm ci", cwd=WORK_DIR)
    run("pip install -q -r tests/visual/requirements.txt", cwd=WORK_DIR)
    run("npm install --no-save playwright && npx playwright install --with-deps chromium", cwd=WORK_DIR)
    run("npm run assets", cwd=WORK_DIR)


def run_suites(suite: str):
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    py = sys.executable

    if suite in ("all", "unit"):
        run("npm test", cwd=WORK_DIR)

    if suite in ("all", "gpu"):
        run("npm run test:gpu", cwd=WORK_DIR, env=HW)

    if suite in ("all", "visual"):
        run("npm run test:visual -- --cross", cwd=WORK_DIR, env=HW | {"PYTHON": py})

    if suite in ("all", "lower"):
        run("npm run bench:lower", cwd=WORK_DIR, env=HW | {"PYTHON": py})
        bench_out = WORK_DIR / "tests" / "bench" / "out"
        if bench_out.exists():
            dst = REPORT_DIR / "lower_mtoon"
            if dst.exists():
                shutil.rmtree(dst)
            shutil.copytree(bench_out, dst)

    print(f"\n[DONE] Suite '{suite}' passed. Reports saved to {REPORT_DIR}", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default=DEFAULT_REPO)
    parser.add_argument("--branch", default="main")
    parser.add_argument("--suite", default="all", choices=["all", "unit", "gpu", "visual", "lower"])
    args, _ = parser.parse_known_args()

    ensure_node_and_repo(args.repo, args.branch)
    run_suites(args.suite)


if __name__ == "__main__":
    main()
