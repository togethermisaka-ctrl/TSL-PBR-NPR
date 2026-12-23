"""Run under Blender 5.3.1 or its bpy wheel. Never modify the input file."""

import hashlib
import json
import math
import os
from pathlib import Path

import bpy
import gpu

out = Path(os.environ["QA_OUT"]).resolve()
out.mkdir(exist_ok=False, parents=True)
source = Path(os.environ["QA_BLEND"]).resolve()


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


report = dict(
    status="BLOCKED",
    source_sha256=sha(source),
    blender=bpy.app.version_string,
    textures={},
    views={},
    materials=[],
    unbound=[],
    undefined=[],
)


def save():
    (out / "qa.json").write_text(json.dumps(report, indent=2, ensure_ascii=False))


def require(test, message):
    if not test:
        report["error"] = message
        save()
        raise RuntimeError(message)


save()
require(bpy.app.version == (5, 3, 1), "Use the validated Blender version")
if "_open_for_testing" in globals():
    globals()["_open_for_testing"](source)
else:
    bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False, load_ui=False)
scene = bpy.context.scene
require(
    scene.render.engine == "BLENDER_EEVEE" and scene.camera, "Expected EEVEE + camera"
)
require(
    scene.world
    and all(
        name in scene.objects
        for name in (
            "Head Driver",
            "Head Forward",
            "Head Up",
            "Main Light Direction",
            "Face Light Direction",
        )
    ),
    "Missing head/light controls",
)
head = scene.objects["Head Driver"].matrix_world.translation
require(1.35 < head.z < 1.65, "Incorrect driver scale")
require(
    scene.objects["Head Forward"].matrix_world.translation.y < head.y
    and scene.objects["Head Up"].matrix_world.translation.z > head.z,
    "Reversed head axes",
)
seen = set()


def walk(tree, path):
    if tree in seen:
        return
    seen.add(tree)
    for node in tree.nodes:
        key = path + "/" + node.name
        if node.bl_idname == "NodeUndefined":
            report["undefined"].append(key)
        if node.type == "GROUP":
            require(node.node_tree and not node.mute, "Missing/muted group " + key)
            walk(node.node_tree, key)
        if node.type == "TEX_IMAGE" and any(s.is_linked for s in node.outputs):
            img = node.image
            if not img:
                report["unbound"].append([tree.name, node.label])
                continue
            require(
                not node.mute and img.packed_file and min(img.size) > 0,
                "Invalid texture " + key,
            )
            report["textures"][img.name] = img.colorspace_settings.name


meshes = [o for o in scene.objects if o.type == "MESH" and not o.hide_render]
require(
    {o.name for o in meshes} == {"Face", "Body", "Hair"}, "Unexpected visible mesh set"
)
for obj in meshes:
    for mod in obj.modifiers:
        if mod.type == "NODES" and mod.show_render:
            require(mod.node_group, "Missing outline group")
            walk(mod.node_group, obj.name + "/outline")
    for mat in obj.data.materials:
        require(
            mat and mat.node_tree and mat.name.startswith("HSR - "),
            "Unexpected material",
        )
        report["materials"].append(mat.name)
        tree = mat.node_tree
        output = tree.get_output_node("EEVEE")
        require(
            output and output.inputs["Surface"].is_linked,
            "No material output " + mat.name,
        )
        link = output.inputs["Surface"].links[0]
        shader = link.from_node
        part = "EyeShadow" if mat.name == "HSR - EyeShadow" else obj.name
        require(
            shader.type == "GROUP"
            and shader.node_tree
            and shader.node_tree.name == "Honkai: Star Rail Shader"
            and link.from_socket.name.split() == [part, "Shader"],
            "Wrong shader output " + mat.name,
        )
        if part != "EyeShadow":
            for channel in ["Diffuse"] if part == "Face" else ["Diffuse", "LightMap"]:
                kind = "Color" if channel == "Diffuse" else "LightMap"
                suffix = ("_A_L" if kind == "Color" else "_L") if part == "Body" else ""
                expected = f"Avatar_Firefly_00_{part}_{kind}{suffix}.png"
                for component in ("Color", "Alpha"):
                    slot = shader.inputs[channel + " " + component]
                    require(slot.is_linked, "Disconnected " + slot.name)
                    incoming = slot.links[0]
                    tex = incoming.from_node
                    require(
                        tex.type == "TEX_IMAGE"
                        and tex.image
                        and tex.image.name == expected
                        and incoming.from_socket.name == component
                        and tex.inputs["Vector"].is_linked,
                        "Wrong texture/UV " + mat.name + "/" + slot.name,
                    )
        walk(tree, mat.name)
require(not report["undefined"], "Undefined nodes")
for group, label in report["unbound"]:
    require(
        group in ("_Stockings Body1", "_Stockings Body2") and label == "_Stockings",
        "Unexpected unbound texture " + group + "/" + label,
    )
for part in ("Hair", "Body", "Face"):
    for kind in ["Color"] if part == "Face" else ["Color", "LightMap", "Warm_Ramp"]:
        key = "Avatar_Firefly_00_" + part + "_" + kind
        require(
            any(
                name.startswith(key)
                and space == ("Non-Color" if kind == "LightMap" else "sRGB")
                for name, space in report["textures"].items()
            ),
            "Missing/wrong colorspace " + key,
        )
for group, expected in [
    ("Body_Ramp", "Avatar_Firefly_00_Body_Warm_Ramp.png"),
    ("Hair_Ramp", "Avatar_Firefly_00_Hair_Warm_Ramp.png"),
    ("_FaceMap", "W_160_Maid_FaceMap_00.png"),
    ("_Expression", "W_160_Maid_Face_ExpressionMap_00.png"),
]:
    require(
        any(
            n.type == "TEX_IMAGE"
            and n.image
            and n.image.name == expected
            and n.outputs[0].is_linked
            for n in bpy.data.node_groups[group].nodes
        ),
        "Incorrect binding " + group,
    )
    if group.startswith("_"):
        require(report["textures"].get(expected) == "Non-Color", expected)
save()
scene.render.image_settings.file_format = "PNG"
scene.render.resolution_percentage = 100
scene.render.use_border = False
scene.render.use_sequencer = False
cam = scene.camera
light = scene.objects["Main Light Direction"]
faces = {}
views = [
    ("full", 0, 0.81, 1.85, 1024),
    ("left", -55, 1.441, 0.48, 640),
    ("front", 0, 1.441, 0.48, 640),
    ("right", 55, 1.441, 0.48, 640),
]
# Eight paired conditions: head close-up, full front, profile and rear.
for view in ("body", "profile", "back"):
    for side, angle in (("left", -55), ("right", 55)):
        views.append((view + "_" + side, angle, 0.81, 1.85, 1024))
for name, angle, z, scale, size in views:
    yaw = math.radians({"profile": 90, "back": 180}.get(name.split("_")[0], 0))
    cam.location.x = 4 * math.sin(yaw)
    cam.location.y = -4 * math.cos(yaw)
    cam.rotation_euler.z = yaw
    light.rotation_euler.z = math.radians(angle)
    cam.location.z = z
    cam.data.ortho_scale = scale
    scene.render.resolution_x = scene.render.resolution_y = size
    bpy.context.view_layer.update()
    path = out / (name + ".png")
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    # Hash decoded pixels too. PNG metadata alone can differ between frames.
    import numpy as np

    image = bpy.data.images.load(str(path), check_existing=False)
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    rgb = pixels.reshape(size, size, 4)[:, :, :3]
    require(np.isfinite(rgb).all() and rgb.std() > 0.02, "Empty or invalid render")
    if size == 640:
        faces[name] = rgb[250:370, 255:385].copy()
    report["device"] = [
        gpu.platform.vendor_get(),
        gpu.platform.renderer_get(),
        gpu.platform.backend_type_get(),
    ]
    if os.getenv("QA_NVIDIA") == "1":
        require(
            "NVIDIA" in report["device"][0].upper(), "Hardware NVIDIA graphics required"
        )
    report["views"][name] = dict(
        sha256=sha(path),
        pixels_sha256=hashlib.sha256(rgb.tobytes()).hexdigest(),
        azimuth=angle,
        scale=scale,
        camera=[list(row) for row in cam.matrix_world],
        size=size,
    )
    save()
require(
    len({v["pixels_sha256"] for v in report["views"].values()}) == len(views),
    "Identical views",
)
report["cheek_rgb_delta"] = float(np.abs(faces["left"] - faces["right"]).mean())
require(report["cheek_rgb_delta"] > 0.001, "Face did not respond to light")
report["status"] = "REVIEW_REQUIRED"
save()
print(report["device"], report["status"])
