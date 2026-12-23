"""nano banana 产物量化：python tests/nano/tools/measure.py   （先跑生成，产物在 tests/nano/out）"""
import glob, sys
from collections import defaultdict
import cv2, numpy as np
from PIL import Image
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from vrm import Vrm, raster

O, I = 'tests/nano/out/', 'tests/nano/in/'
load = lambda p: np.array(Image.open(glob.glob(p + '.*')[0]).convert('RGB')).astype(np.float32)

def seam_pairs(uv, pos, n=8):
    """同一条 3D 边在两个 UV 岛上的对应采样点"""
    e = defaultdict(list); k = lambda p: tuple(np.round(p, 5))
    for t in range(len(uv)):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            A, B, ua, ub = k(pos[t, a]), k(pos[t, b]), uv[t, a], uv[t, b]
            if B < A: A, B, ua, ub = B, A, ub, ua
            e[A, B].append((ua, ub, uv[t].mean(0)))
    out = []
    for v in e.values():
        if len(v) != 2 or np.abs(np.array(v[0][:2]) - np.array(v[1][:2])).max() < 1e-4: continue
        for s in np.linspace(0.06, 0.94, n):
            out.append([p[0] * (1 - s) + p[1] * s + (p[2] - (p[0] + p[1]) / 2) * 0.05 for p in v])  # 略向岛内收
    return np.array(out)

def sample(img, uv):
    h, w = img.shape[:2]
    return cv2.remap(img, (uv[:, 0] * w - 0.5).astype(np.float32)[None], (uv[:, 1] * h - 0.5).astype(np.float32)[None], cv2.INTER_LINEAR)[0]

def cloth(name, base, uv, pos):
    img = load(O + name); h, w = base.shape[:2]
    keep = raster(uv, (w, h), 10) == 0; inside = raster(uv, (w, h)) > 0
    d = np.abs(img - base).mean(2)
    ink = np.abs(img - np.median(img[keep], 0)).max(2) > 40
    pr = seam_pairs(uv, pos); s = np.abs(sample(img, pr[:, 0]) - sample(img, pr[:, 1])).mean(1); s0 = np.abs(sample(base, pr[:, 0]) - sample(base, pr[:, 1])).mean(1)
    print(f'[c] {name}: 保护区平均差 {d[keep].mean():.2f}/255 P99={np.percentile(d[keep], 99):.0f} | 岛内被重画 {100 * ink[inside].mean():.1f}% | '
          f'接缝平均色差 {s.mean():.1f} (原贴图 {s0.mean():.1f})，色差>40 的接缝点 {100 * (s > 40).mean():.1f}% / {len(s)}')

def normal(name, uv=None):
    n = load(O + name) / 255 * 2 - 1; L = np.linalg.norm(n, axis=2); sel = raster(uv, n.shape[1::-1]) > 0 if uv is not None else np.ones(L.shape, bool)
    print(f'[e] {name}: |n| 均值 {L[sel].mean():.3f} P1={np.percentile(L[sel], 1):.3f} P99={np.percentile(L[sel], 99):.3f}，偏离 1 超过 0.05 的像素 {100 * (np.abs(L[sel] - 1) > .05).mean():.1f}%，'
          f'z<=0 {100 * (n[..., 2][sel] <= 0).mean():.2f}%，平均倾斜 {n[..., 0][sel].mean():+.3f},{n[..., 1][sel].mean():+.3f}')

def matid(name, uv):
    a = load(O + name); pal = np.array([[0, 0, 0], [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]], np.float32)
    d = np.linalg.norm(a[:, :, None] - pal, axis=3); lab = d.argmin(2); ins = raster(uv, a.shape[1::-1]) > 0; fg = lab > 0
    dt = cv2.distanceTransform((~ins).astype(np.uint8), cv2.DIST_L2, 5); di = cv2.distanceTransform(ins.astype(np.uint8), cv2.DIST_L2, 5)
    miss = ins & ~fg
    print(f'[e] {name}: 严格纯色 {100 * (d.min(2) < 24).mean():.2f}%，与 UV 岛 IoU {(fg & ins).sum() / (fg | ins).sum():.4f}，岛内漏涂 {100 * miss.sum() / ins.sum():.3f}% (最深 {di[miss].max() if miss.any() else 0:.1f}px)，岛外溢出最远 {dt[fg].max():.1f}px')

if __name__ == '__main__':
    v = Vrm('public/assets/pixiv-sample.vrm'); uv, pos = v.triangles('Tops_01_CLOTH'); base = load(I + 'tops_base')
    for n in ('tops_ref', 'tops_mask', 'tops_mask2'): cloth(n, base, uv, pos)
    normal('tops_normal', uv); normal('knit_normal'); normal('knit_normal2'); matid('tops_id', uv)
