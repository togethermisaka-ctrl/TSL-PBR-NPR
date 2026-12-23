"""Blender regression tests with in-memory mutations. Input is never saved."""

import json
import os
from pathlib import Path
import runpy
import tempfile

import bpy

render = Path(__file__).with_name("render.py")
original = bpy.ops.wm.open_mainfile


def wrong_ramp():
    tree = bpy.data.node_groups["Body_Ramp"]
    next(n for n in tree.nodes if n.type == "TEX_IMAGE").image = bpy.data.images[
        "Avatar_Sam_00_Warm_Ramp.png"
    ]


def wrong_space():
    bpy.data.images["W_160_Maid_FaceMap_00.png"].colorspace_settings.name = "sRGB"


def wrong_scale():
    bpy.data.objects["Art_Firefly_00"].scale *= 100
    bpy.context.view_layer.update()


def disconnected_lightmap():
    tree = bpy.data.materials["HSR - Hair"].node_tree
    tree.links.remove(tree.nodes["Group"].inputs["LightMap Color"].links[0])


with tempfile.TemporaryDirectory() as root:
    for mutation, expected in [
        (wrong_ramp, "Body_Warm_Ramp"),
        (wrong_space, "FaceMap"),
        (wrong_scale, "driver scale"),
        (disconnected_lightmap, "Disconnected"),
    ]:
        out = Path(root) / mutation.__name__
        os.environ["QA_OUT"] = str(out)

        def inject(path):
            original(filepath=str(path), use_scripts=False, load_ui=False)
            mutation()

        try:
            runpy.run_path(str(render), init_globals={"_open_for_testing": inject})
        except RuntimeError as err:
            assert expected in str(err), str(err)
            assert json.loads((out / "qa.json").read_text())["status"] == "BLOCKED"
            assert not list(out.glob("*.png"))
            print("Correctly rejected", mutation.__name__)
        else:
            raise AssertionError("Accepted " + mutation.__name__)
