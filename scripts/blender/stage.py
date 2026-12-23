import bpy as b, os
from pathlib import Path

w = Path(os.environ["W"])
b.ops.wm.open_mainfile(filepath=str(w / "test.blend"), use_scripts=False, load_ui=False)
s = b.context.scene
for o in s.objects:
    if o.name in ("Weapon", "Face_Mask"):
        o.hide_render = o.hide_viewport = True

b.context.view_layer.update()
for o in s.objects:
    if o.type == "MESH":
        print(o.name, o.dimensions[:])
        for m in o.data.materials:
            if m and m.node_tree:
                print(
                    m.name,
                    [
                        (n.label, n.image.name if n.image else "-")
                        for n in m.node_tree.nodes
                        if n.type == "TEX_IMAGE"
                    ],
                )
import sys

sys.path.insert(0, str(w / "gacha"))
from setup_wizard.utils.modifier_utils import set_modifier_property

for obj in s.objects:
    for mod in obj.modifiers:
        if mod.type == "NODES":
            set_modifier_property(mod, "Input_7", 0.2 / obj.matrix_world.to_scale().x)
            set_modifier_property(mod, "Input_8", 0.0)
            obj.update_tag()
b.ops.object.camera_add(location=(0, -4, 0.81), rotation=(1.57079632679, 0, 0))
s.camera = b.context.object
s.camera.data.type = "ORTHO"
s.camera.data.ortho_scale = 1.85
b.ops.object.light_add(type="SUN", rotation=(0.85, -0.48, -0.1))
b.context.object.data.energy = 2
s.view_settings.view_transform = "Standard"
s.render.engine = "BLENDER_EEVEE"
s.render.resolution_x = s.render.resolution_y = 768
s.render.resolution_percentage = 100
s.render.filepath = "//renders/firefly.png"
for part, image in [
    ("Body", "Avatar_Firefly_00_Body_Warm_Ramp.png"),
    ("Weapon", "Avatar_Sam_00_Warm_Ramp.png"),
]:
    next(
        n for n in b.data.node_groups[part + "_Ramp"].nodes if n.type == "TEX_IMAGE"
    ).image = b.data.images[image]
for screen in b.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.region_3d.view_perspective = "CAMERA"
            space.shading.type = "MATERIAL"
            space.shading.use_scene_lights = True
            space.shading.use_scene_world = True
b.ops.object.select_all(action="DESELECT")
s.objects["Face"].select_set(True)
b.context.view_layer.objects.active = s.objects["Face"]
b.ops.file.pack_all()
b.ops.wm.save_as_mainfile(filepath=str(w / "Firefly-study.blend"))
