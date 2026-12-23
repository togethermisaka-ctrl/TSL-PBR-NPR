"""Export posed surface data for TSL experiments. No material substitution."""

import hashlib
import json
import os
from pathlib import Path

import bpy
import numpy as np
from mathutils.kdtree import KDTree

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


def group_inputs(mat, tree_name):
    """Unlinked numbers on the material's shader group. Links are textures."""
    node = next(
        n
        for n in mat.node_tree.nodes
        if n.type == "GROUP" and n.node_tree and n.node_tree.name == tree_name
    )
    out = {}
    for s in node.inputs:
        if s.is_linked or not hasattr(s, "default_value"):
            continue
        v = s.default_value
        out[s.name] = list(v) if hasattr(v, "__len__") else v
    return out


def evaluated_hulls():
    """World-space vertices of the hull each Outlines modifier instances."""
    found = {}
    for inst in bpy.context.evaluated_depsgraph_get().object_instances:
        if not (inst.is_instance and inst.object.type == "MESH" and inst.parent):
            continue
        # The surface is instanced too; only the hull carries outline materials.
        mats = inst.object.data.materials
        if any(mat and mat.name.endswith(" Outlines") for mat in mats):
            m = np.array(inst.matrix_world)
            v = np.array([x.co[:] for x in inst.object.data.vertices])
            if inst.parent.name in found:
                raise ValueError("Two hulls on " + inst.parent.name)
            found[inst.parent.name] = v @ m[:3, :3].T + m[:3, 3]
    return found


def hull_offsets(world, hull):
    """Hull vertex minus source vertex, for every source vertex.

    The hull is made after Merge by Distance (0.1 mm). Merged vertices keep the
    order of their first source vertex, so group the same way and pair by index.
    """
    parent = np.arange(len(world))

    def root(i):
        while parent[i] != i:
            i = parent[i]
        return i

    tree = KDTree(len(world))
    for i, p in enumerate(world):
        tree.insert(p, i)
    tree.balance()
    for i, p in enumerate(world):
        for _, j, _ in tree.find_range(p, 1e-4):
            a, b = root(i), root(j)
            parent[max(a, b)] = min(a, b)
    first, group = np.unique([root(i) for i in range(len(world))], return_inverse=True)
    if len(first) != len(hull):
        raise ValueError(f"Hull has {len(hull)} vertices, expected {len(first)}")
    return hull[group] - world


hulls = evaluated_hulls()
for name in ("Face", "Hair", "Body"):
    obj = scene.objects[name]
    (outline,) = [m for m in obj.modifiers if m.type == "NODES"]
    thickness = outline.properties.inputs.Input_7.value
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
    # HSR 1.07 reads Col.r as shadow weight and Col.a as outline width.
    # FloatColor access returns scene-linear values, as the shader sees them.
    col = mesh.color_attributes["Col"]
    if col.domain != "CORNER":
        raise ValueError(name + " Col domain")
    attrs["color"] = np.array([c.color[:] for c in col.data])
    offset = hull_offsets(vertex @ matrix[:3, :3].T + matrix[:3, 3], hulls[name])
    if np.linalg.norm(offset, axis=1).max() > thickness * 0.01 + 2e-4:
        raise ValueError(name + " hull does not pair with its surface")
    attrs["outlineOffset"] = (offset @ basis.T)[ids]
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
                params=group_inputs(mat, "Honkai: Star Rail Shader"),
                outline=group_inputs(
                    bpy.data.materials[mat.name + " Outlines"], "Star Rail Outlines"
                ),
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
