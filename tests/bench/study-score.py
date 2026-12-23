"""三联图（Blender | TSL | 差异×4）与分部位误差。用法：python study-score.py <Blender 目录> <对照输出目录>"""
import json
import sys
from pathlib import Path

import flip_evaluator as flip
import numpy as np
from PIL import Image

ref_dir, out = map(Path, sys.argv[1:3])
PART = {1: "face", 2: "hair", 3: "body", 4: "outline"}


def load(p):
    return np.asarray(Image.open(p).convert("RGB"), np.float32) / 255


def lab(rgb):
    c = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    xyz = c @ np.array([[0.4124564, 0.2126729, 0.0193339], [0.3575761, 0.7151522, 0.119192], [0.1804375, 0.072175, 0.9503041]])
    t = xyz / np.array([0.95047, 1, 1.08883])
    f = np.where(t > 216 / 24389, np.cbrt(t), (24389 / 27 * t + 16) / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


rows = {}
for p in sorted(out.glob("[rx]*-*_*.png")):
    name, view = p.stem.split("_", 1)
    if name.startswith("tri"):
        continue
    a, b = load(ref_dir / f"{view}.png"), load(p)
    ids = np.rint(load(out / f"ids_{view}.png")[..., 0] * 8).astype(int)
    d = np.linalg.norm(lab(a) - lab(b), axis=-1)
    fl = flip.evaluate(a, b, "LDR", applyMagma=False)[0].squeeze()
    rows.setdefault(name, {})[view] = {
        **{k: round(float(d[ids == i].mean()), 3) for i, k in PART.items() if (ids == i).any()},
        "all": round(float(d[(ids > 0) & (ids < 5)].mean()), 3),
        "p99": round(float(np.percentile(d[(ids > 0) & (ids < 5)], 99)), 2),
        "flip": round(float(fl[(ids > 0) & (ids < 5)].mean()), 4),
    }
    tri = np.concatenate([a, b, np.clip(np.abs(a - b) * 4, 0, 1)], 1)
    Image.fromarray((tri * 255).round().astype(np.uint8)).save(out / f"tri_{name}_{view}.png")
(out / "scores.json").write_text(json.dumps(rows, indent=2))
keys = [*PART.values(), "all", "p99", "flip"]
print("ΔE76（角色遮罩内，各视图平均）".ljust(20) + " ".join(k.rjust(8) for k in keys))
for n, v in rows.items():
    print(n.ljust(24) + " ".join(f"{np.mean([x[k] for x in v.values() if k in x]):8.3f}" for k in keys))
