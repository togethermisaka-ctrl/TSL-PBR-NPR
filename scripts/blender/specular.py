"""Controlled experiment: put the game's own specular values back on a copy.

The importer leaves every _SpecularColor black, so the study scene cannot test
the specular nodes. This changes numbers on the existing community shader group,
never its nodes, and writes a new scene. The result is NOT a reference image.
Usage: python specular.py <study.blend> <Material json folder> <new folder>
"""

import json
import sys
from pathlib import Path

import bpy

source, params, out = (Path(a).resolve() for a in sys.argv[-3:])
out.mkdir(parents=True)
bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False, load_ui=False)
changed = {}
for mat, name in {
    "HSR - Hair": "Firefly_Mat_Hair",
    "HSR - Body1_D": "Firefly_00_Mat_Body1_D",
    "HSR - Body1_S": "Firefly_00_Mat_Body1_S",
    "HSR - Body2_Trans": "Firefly_00_Mat_Body2_Trans",
}.items():
    values = {}

    def collect(node):
        if isinstance(node, dict):
            if set(node) == {"Key", "Value"}:
                values[node["Key"]] = node["Value"]
            for child in node.values():
                collect(child)
        elif isinstance(node, list):
            for child in node:
                collect(child)

    collect(json.loads((params / f"{name}.json").read_text()))
    (group,) = [
        n
        for n in bpy.data.materials[mat].node_tree.nodes
        if n.type == "GROUP" and n.node_tree.name == "Honkai: Star Rail Shader"
    ]
    for kind in ("Color", "Intensity", "Shininess", "Roughness"):
        for i in range(8):
            key = f"_Specular{kind}{i}"
            if key not in values:
                continue
            v = values[key]
            v = [v[c] for c in "rgba"] if isinstance(v, dict) else v
            group.inputs[key].default_value = v
            changed.setdefault(mat, {})[key] = v
if len(changed) != 4:
    raise ValueError("Missing material")
(out / "changed.json").write_text(json.dumps(changed, indent=2))
bpy.ops.wm.save_as_mainfile(filepath=str(out / "Firefly-study.blend"), copy=True)
