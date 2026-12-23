#!/usr/bin/env bash
# All writes go into a new scratch directory. Do not run in your normal Blender profile.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=${1:?supply new output directory}
mkdir -p "$(dirname "$dest")"
mkdir "$dest"
export W
W="$(cd "$1" && pwd)"
cd "$W"
export BLENDER_USER_CONFIG="$W/config" BLENDER_USER_SCRIPTS="$W/user-scripts"
mkdir Firefly
while read -r _ file; do
    file=${file#./}
    mkdir -p "Firefly/$(dirname "$file")"
    if [[ -n "${FIREFLY_SOURCE:-}" ]]; then
        cp "$FIREFLY_SOURCE/$file" "Firefly/$file"
    else
        curl --fail -sSL --retry 3 "https://raw.githubusercontent.com/m4urlclo0/AnimeGame-Assets/0215dcab38a9045bb5d4b3b9f5fc544de095ebf7/Assets/Characters/Firefly/$file" -o "Firefly/$file"
    fi
done < "$here/firefly.sha256"
(cd Firefly && shasum -a 256 -c "$here/firefly.sha256")
git init -q gacha
git -C gacha fetch -q --depth=1 https://github.com/PaoloESAN/gacha-setup.git f2efa801e6b83b1778e2d4e495264ae023e22d58
git -C gacha checkout -q --detach FETCH_HEAD
# The upstream selector ignores the operator filepath. Select the bundled
# HSR 1.07 asset via the existing Nya-compatible HSR material importer.
python3 - <<'PY'
from pathlib import Path
p = Path("gacha/setup_wizard/import_order.py")
s = p.read_text()
old = "'hsr', 'StellarToonV1.1.blend'"
assert s.count(old) == 1
p.write_text(s.replace(old, "'hna', 'HSR_Shader_1.07.blend'"))
PY
run() {
    if [[ -n "${BPY_PYTHON:-}" ]]; then
        "$BPY_PYTHON" "$@"
    else
        blender -b --factory-startup -Y --python-exit-code 1 -P "$@"
    fi
}
run "$here/import_firefly.py"
run "$here/stage.py"
