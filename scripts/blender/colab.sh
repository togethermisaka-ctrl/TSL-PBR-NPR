#!/usr/bin/env bash
# Use a unique VM and never stop anyone else's session.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?new destination required}
mkdir -p "$(dirname "$out")"
mkdir "$out"
session="firefly-$(date +%s)-$$"
tar czf "$out/code.tgz" -C "$here" worker.sh export.py render.py import_firefly.py stage.py rebuild.sh firefly.sha256
colab new -s "$session" --gpu T4
trap 'colab stop -s "$session"' EXIT
colab upload -s "$session" "$out/code.tgz" /content/code.tgz
if [[ -n "${2:-}" ]]; then
    colab upload -s "$session" "$2" /content/Firefly-study.blend
fi
colab exec -s "$session" --timeout 1200 <<'PY'
import subprocess
subprocess.run(['tar','xf','/content/code.tgz'],cwd='/content',check=True)
subprocess.run(['bash','worker.sh'],cwd='/content',timeout=1100,check=True)
PY
colab download -s "$session" /content/firefly.tgz "$out/firefly.tgz"
tar xzf "$out/firefly.tgz" -C "$out"
python3 "$here/verify.py" "$out"
