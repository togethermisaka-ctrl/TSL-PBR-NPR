"""NVIDIA FLIP 比对 golden 与 out。失败时输出 误差热图 diff-<名>.png（基线 | 本次 | FLIP）。"""
import json
import sys
from pathlib import Path

import flip_evaluator as flip
import numpy as np
from PIL import Image

here = Path(__file__).parent
golden, out = here / "golden", here / "out"
cross = "--cross" in sys.argv
# VERIFICATION 4.2
limits = {"mean": 0.035, "p99": 0.15} if cross else {"mean": 0.015, "p95": 0.05, "max": 0.25}


def load(p):
    return np.asarray(Image.open(p).convert("RGB"), np.float32) / 255


names = sorted({p.stem for d in (golden, out) for p in d.glob("*.png") if not p.stem.startswith("diff-")})
if not any(golden.glob("*.png")):
    sys.exit("没有基线，先运行 npm run test:visual -- --update")
env = [json.loads((d / "env.json").read_text()) for d in (golden, out)]
if env[0] != env[1]:
    print(f"渲染环境与基线不同 {env[0]} → {env[1]}")
    if not cross:
        sys.exit("同环境门槛不适用：换硬件用 --cross；升级浏览器请重新生成基线并逐张确认")
failed, rows = 0, {}
for n in names:
    a, b = golden / f"{n}.png", out / f"{n}.png"
    if not (a.exists() and b.exists()):
        failed += 1
        print(f"FAIL  {n}  缺少{'本次截图' if a.exists() else '基线'}")
        continue
    ref, test = load(a), load(b)
    if ref.shape != test.shape:
        failed += 1
        print(f"FAIL  {n}  尺寸不同 {ref.shape} {test.shape}")
        continue
    err = flip.evaluate(ref, test, "LDR", applyMagma=False)[0].squeeze()
    s = {"mean": float(err.mean()), "p95": float(np.percentile(err, 95)), "p99": float(np.percentile(err, 99)), "max": float(err.max())}
    ok = all(s[k] <= v for k, v in limits.items())
    rows[n] = s | {"ok": ok}
    print(("PASS  " if ok else "FAIL  ") + n.ljust(14) + " ".join(f"{k}={v:.4f}" for k, v in s.items()))
    if not ok:
        failed += 1
        heat = flip.evaluate(ref, test, "LDR")[0]
        Image.fromarray((np.concatenate([ref, test, heat], 1) * 255).round().astype(np.uint8)).save(out / f"diff-{n}.png")
(out / "report.json").write_text(json.dumps({"limits": limits, "views": rows}, indent=2))
print(f"{len(names)} 个视图，门槛 {limits}：" + (f"{failed} 个未通过" if failed else "全部通过"))
sys.exit(1 if failed else 0)
