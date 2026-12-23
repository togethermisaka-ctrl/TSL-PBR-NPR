#!/usr/bin/env bash
set -euo pipefail
# Private userspace driver in a disposable working directory. Never replace a kernel driver.
driver=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1)
pkg=libnvidia-gl-${driver%%.*}
version=$(apt-cache madison "$pkg" | awk -v v="$driver-" 'index($3,v)==1 && !found {print $3;found=1}')
[[ -n "$version" ]] || { echo "No NVIDIA GL package matching $driver"; exit 1; }
apt-get download "$pkg=$version"
dpkg-deb -x "$pkg"_*.deb nv
lib="$PWD/nv/usr/lib/x86_64-linux-gnu"
egl="$PWD/nv/usr/share/glvnd/egl_vendor.d/10_nvidia.json"
test -s "$egl" && test -s "$lib/libEGL_nvidia.so.$driver" || exit 1
uv venv --python 3.13 env
export BPY_PYTHON="$PWD/env/bin/python"
uv pip install --python "$BPY_PYTHON" bpy==5.3.1
if [[ ! -f Firefly-study.blend ]]; then
    bash rebuild.sh build > build.log 2>&1 || { tail -40 build.log; exit 1; }
    cp build/Firefly-study.blend .
fi
export LD_LIBRARY_PATH="$lib:${LD_LIBRARY_PATH:-}" __EGL_VENDOR_LIBRARY_FILENAMES="$egl"
export QA_NVIDIA=1 QA_BLEND="$PWD/Firefly-study.blend" QA_OUT="$PWD/result"
# Cold NVIDIA shader compilation can stall on the first EGL context.
# Exercise EEVEE in a separate bounded process before opening the character.
timeout -k 5 50 "$BPY_PYTHON" -u - <<'WARM' || echo "Warmup failed. The scene still must pass the device check."
import bpy, gpu
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_percentage = 10
bpy.ops.render.render()
print("Warmup", gpu.platform.renderer_get())
WARM
if timeout -k 5 150 "$BPY_PYTHON" -u render.py; then
    echo "Rendered"
else
    code=$?
    [[ "$code" == 124 ]] || exit "$code"
    if [[ -d result ]]; then mv result timeout-result; fi
    timeout -k 5 240 "$BPY_PYTHON" -u render.py
fi
cp Firefly-study.blend result/
QA_DIR="$PWD/result" "$BPY_PYTHON" export.py
if [[ -f build.log ]]; then cp build.log result/; fi
tar czf /content/firefly.tgz -C result .
