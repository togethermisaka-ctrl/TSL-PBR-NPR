"""Export posed surface data for TSL experiments. No material substitution."""

import hashlib
import json
import os
from pathlib import Path

import bpy
import numpy as np

folder = Path(os.environ["QA_DIR"]).resolve()
scene_file = folder / "Firefly-study.blend"
qa = json.loads((folder / "qa.json").read_text())
if (
    qa["status"] != "REVIEW_REQUIRED"
    or hashlib.sha256(scene_file.read_bytes()).hexdigest() != qa["source_sha256"]
):
    raise ValueError("Need a matching audited scene and qa.json")
bpy.ops.wm.open_mainfile(filepath=str(scene_file), use_scripts=False, load_ui=False)
scene = bpy.context.scene
out = folder / "surface"
out.mkdir()
manifest = dict(source=qa["source_sha256"], parts=[], images={}, views=qa["views"])
# Blender +Z up to Three +Y up, preserving handedness.
basis = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]])
for name in ("Face", "Hair", "Body"):
    obj = scene.objects[name]
    for mod in obj.modifiers:
        if mod.type == "NODES":
            if not mod.name.startswith("Outlines"):
                raise ValueError(mod.name)
            mod.show_viewport = False
    bpy.context.view_layer.update()
    posed = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = posed.to_mesh()
    mesh.calc_loop_triangles()
    matrix = np.asarray(posed.matrix_world)
    xform = basis @ matrix[:3, :3]
    if np.linalg.det(xform) <= 0:
        raise ValueError("Unexpected mirrored transform")
    vertex = np.array([v.co[:] for v in mesh.vertices])
    pos = vertex @ xform.T + basis @ matrix[:3, 3]
    ids = np.array([loop.vertex_index for loop in mesh.loops])
    normals = np.array([n.vector[:] for n in mesh.corner_normals]) @ np.linalg.inv(
        xform
    )
    normals /= np.maximum(1e-10, np.linalg.norm(normals, axis=1, keepdims=True))
    attrs = {"position": pos[ids], "normal": normals}
    for i, layer in enumerate(mesh.uv_layers):
        attrs["uv" + (str(i) if i else "")] = np.array([p.uv[:] for p in layer.data])
    if "uv" not in attrs:
        raise ValueError(name)
    for i, mat in enumerate(mesh.materials):
        corners = np.array(
            [t.loops[:] for t in mesh.loop_triangles if t.material_index == i]
        ).ravel()
        if not len(corners):
            continue
        filename = f"{name}-{i}.bin"
        data = np.concatenate([a[corners].ravel() for a in attrs.values()]).astype(
            "<f4"
        )
        if not np.isfinite(data).all():
            raise ValueError(filename)
        (out / filename).write_bytes(data.tobytes())
        manifest["parts"].append(
            dict(
                mesh=name,
                material=mat.name,
                file=filename,
                count=len(corners),
                attributes=[[k, v.shape[1]] for k, v in attrs.items()],
                textures={
                    n.label: n.image.name
                    for n in mat.node_tree.nodes
                    if n.type == "TEX_IMAGE" and n.image
                },
            )
        )
    posed.to_mesh_clear()
for name, space in qa["textures"].items():
    if Path(name).name != name or not name.endswith(".png"):
        raise ValueError(name)
    raw = bpy.data.images[name].packed_file.data
    (out / name).write_bytes(raw)
    manifest["images"][name] = dict(space=space, sha256=hashlib.sha256(raw).hexdigest())
(out / "manifest.json").write_text(json.dumps(manifest, indent=2))
print("Surface parts", len(manifest["parts"]))
