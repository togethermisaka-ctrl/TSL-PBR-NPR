import sys, os, bpy, addon_utils
from pathlib import Path

assert bpy.app.version == (5, 3, 1)
bpy.ops.wm.read_factory_settings(use_empty=False)
root = Path(os.environ["W"])
sys.path.insert(0, str(root / "gacha"))
assert addon_utils.enable("setup_wizard", default_set=True)
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.context.scene.character_rigger_props.disable_rigging = True
folder = root / "Firefly"
from setup_wizard.import_order import set_active_character_directory

set_active_character_directory(str(folder))
kwargs = dict(
    game_type="HONKAI_STAR_RAIL",
    file_directory=str(folder),
    next_step_idx=-1,
    invoker_type="",
    high_level_step_name="",
)
for op in "import_model delete_empties import_materials replace_default_materials import_textures import_outlines setup_geometry_nodes import_outline_lightmaps import_material_data fix_transformations setup_head_driver".split():
    if op == "setup_head_driver":
        (arm,) = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
        arm.scale *= 100
        bpy.context.view_layer.update()
    print("STEP", op, flush=True)
    result = getattr(bpy.ops.genshin, op)(
        "EXEC_DEFAULT",
        **kwargs,
        **(
            {"filepath": str(next(folder.glob("*.fbx")))}
            if op == "import_model"
            else {
                "filepath": str(
                    root / "gacha/setup_wizard/shaders/hna/HSR_Shader_1.07.blend"
                )
            }
            if op == "import_materials"
            else {}
        ),
    )
    assert result == {"FINISHED"}, result
bpy.ops.wm.save_as_mainfile(filepath=str(root / "test.blend"))
