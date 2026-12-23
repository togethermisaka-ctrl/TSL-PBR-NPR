"""角度二值图 → Face SDF 阈值图（灰度，值=变暗时的 θ/π，光从图像左侧来）。
python tests/nano/tools/face_sdf.py <输出.png> <模板alpha.png> [--raw] <角度=文件> ...   文件可写 grid.jpg#行,列,每边格数"""
import sys, numpy as np, cv2
from PIL import Image
N = 512
def load(spec, sil=None, M=None):
    path, _, cell = spec.partition('#'); a = np.array(Image.open(path).convert('L'), np.float32)
    if cell:
        r, c, n = map(int, cell.split(',')); s = a.shape[0] / n; a = a[round(r * s):round((r + 1) * s), round(c * s):round((c + 1) * s)]
    m = cv2.resize(a, (N, N), interpolation=cv2.INTER_AREA) > 127
    if M is not None: m = cv2.warpAffine(m.astype(np.uint8), M, (N, N), flags=cv2.INTER_NEAREST) > 0
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))  # 抹掉模型画出的嘴缝、五官线
    return m > 0 if sil is None else clean((m > 0) & sil, sil)
def clean(m, sil):
    """去掉小的孤立亮点；脸内部的孤立暗块只留最大的一块（鼻影），其余是嘴角、五官的误画"""
    n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8))
    for i in range(1, n):
        if st[i, 4] < 0.006 * sil.sum(): m = m & (lab != i)
    dark = sil & ~m; n, lab, st, _ = cv2.connectedComponentsWithStats(dark.astype(np.uint8))
    rim = cv2.dilate((~sil).astype(np.uint8), np.ones((9, 9))) > 0
    inner = [i for i in range(1, n) if not (rim & (lab == i)).any()]
    for i in sorted(inner, key=lambda i: -st[i, 4])[1:]: m = m | (lab == i)
    return m
def register(first, sil):
    """最小角度那张几乎全亮，拿它的包围盒对齐模板轮廓：图像模型常把头整体画小或画偏。返回 2x3 仿射"""
    box = lambda m: (lambda y, x: (x.min(), y.min(), x.max(), y.max()))(*np.where(m))
    iou = lambda m: (m & sil).sum() / (m | sil).sum()
    before = iou(first); a, b = box(first), box(sil)
    sx, sy = (b[2] - b[0]) / (a[2] - a[0]), (b[3] - b[1]) / (a[3] - a[1])
    M = np.array([[sx, 0, b[0] - a[0] * sx], [0, sy, b[1] - a[1] * sy]], np.float32)
    after = iou(cv2.warpAffine(first.astype(np.uint8), M, (N, N), flags=cv2.INTER_NEAREST) > 0)
    print(f'  轮廓 IoU {before:.3f} → 配准后 {after:.3f}（缩放 {sx:.3f},{sy:.3f}）')
    if max(before, after) < 0.93: raise SystemExit('轮廓对不上模板，拒绝输出：重新生成这张图')
    return M if after > before else None
def build(masks, sil, verbose=True):
    """masks: {角度: 受光}。先强制单调（取累积交集），再按到相邻两条边界的距离插值"""
    ang = sorted(masks); prev = sil.copy(); rep = []; mono = {}
    for a in ang:
        m = masks[a]; rep.append((a, m[sil].mean(), (m & ~prev)[sil].mean())); prev = prev & m; mono[a] = prev
    if verbose:
        for a, l, v in rep: print(f'  {a:4d}°  受光 {100 * l:5.1f}%  违反单调 {100 * v:.2f}%')
    keys = [0] + ang; M = [sil] + [mono[a] for a in ang]; T = np.zeros((N, N), np.float32)
    D = lambda m: cv2.distanceTransform(m.astype(np.uint8), cv2.DIST_L2, 5)
    for k, a in enumerate(keys):
        last = k == len(keys) - 1; nxt = np.zeros_like(sil) if last else M[k + 1]; b = 180 if last else keys[k + 1]
        band = M[k] & ~nxt; d1 = D(np.pad(M[k], 1))[1:-1, 1:-1]
        t = d1 / max(d1[band].max(), 1) if last or not nxt.any() else d1 / np.maximum(d1 + D(~nxt), 1e-3)
        T[band] = (a + (b - a) * t[band]) / 180
    return T, rep
def finish(T, sil, blur=3.0):
    # 轮廓线上二值图与模板差 1~3px，先内缩再用最近的脸内值外填，最后轻微模糊消除折线
    sil = cv2.erode(sil.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    _, lab = cv2.distanceTransformWithLabels((~sil).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    val = np.zeros(lab.max() + 1, np.float32); val[lab[sil]] = T[sil]
    return np.clip(cv2.GaussianBlur(val[lab], (0, 0), blur), 0.03, 0.97)
def retime(T, sil):
    """直方图匹配到圆柱解析解：保留每个像素入影的先后次序，只重排角度，让受光面积匀速变化。
    图像模型画得出形状，但估不准角度（常见：40°~70° 几乎不动，随后突然跳变）"""
    y, x = np.mgrid[0:N, 0:N] / (N - 1) * 2 - 1
    w = sil & (np.abs(x) < 0.9)
    ref = np.sort(0.5 + np.arcsin(np.clip(-x[w] * 0.98, -1, 1)) / np.pi * 1.02)
    src = np.sort(T[w]); q = np.linspace(0, 1, 257)
    a, b = np.quantile(src, q), np.quantile(ref, q); a = np.maximum.accumulate(a + np.arange(257) * 1e-7)
    return np.interp(T, a, b).astype(np.float32)
def silhouette(p):
    return cv2.resize(np.array(Image.open(p).convert('RGBA'))[..., 3], (N, N), interpolation=cv2.INTER_AREA) > 127
if __name__ == '__main__':
    raw_time = '--raw' in sys.argv; out, tpl, *items = [a for a in sys.argv[1:] if a != '--raw']; sil = silhouette(tpl)
    raw = {int(k): f for k, f in (i.split('=', 1) for i in items)}
    M = register(load(raw[min(raw)]), sil)
    T, _ = build({a: load(f, sil, M) for a, f in raw.items()}, sil)
    T = T if raw_time else retime(T, sil)
    Image.fromarray(np.round(finish(T, sil) * 255).astype(np.uint8)).save(out); print('写出', out)
