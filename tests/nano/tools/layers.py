"""分层产物叠回原图：误差、逐层错位（ECC 亚像素平移）、覆盖冲突。"""
import glob, numpy as np, cv2
from PIL import Image
O, src = 'tests/nano/out/', np.array(Image.open('tests/nano/in/layer_src.png').convert('RGB')).astype(np.float32)
H, W = src.shape[:2]
def rd(n):
    a = np.array(Image.open(glob.glob(O + n + '.*')[0]).convert('RGBA').resize((W, H), Image.LANCZOS)).astype(np.float32); return a[..., :3], a[..., 3:] / 255
def shift(c, a):
    """层内容对原图的平移，像素"""
    m = (cv2.erode((a[..., 0] > .95).astype(np.uint8), np.ones((5, 5))) * 255).astype(np.uint8)
    g = lambda x: cv2.GaussianBlur(cv2.cvtColor(x.clip(0, 255).astype(np.uint8), cv2.COLOR_RGB2GRAY), (0, 0), 1.2).astype(np.float32)
    try: r, M = cv2.findTransformECC(g(src), g(c), np.eye(2, 3, dtype=np.float32), cv2.MOTION_TRANSLATION, (3, 200, 1e-6), m, 5); return f'dx={M[0, 2]:+.2f} dy={M[1, 2]:+.2f} 相关={r:.4f}'
    except cv2.error: return '对不齐'
def stack(names, tag):
    acc = None; print('==', tag)
    for i, n in enumerate(names):
        c, a = rd(n)
        if i == 0: acc = c; continue
        core = a[..., 0] > .95
        print(f'  {n}: 覆盖 {100 * (a > .03).mean():.1f}% 半透明 {100 * ((a > .03) & (a < .97)).mean():.1f}%  {shift(c, a)}  层内色差 {np.abs(c - src).mean(2)[core].mean():.2f}/255')
        acc = acc * (1 - a) + c * a
    d = np.abs(acc - src).mean(2); mse = ((acc - src) ** 2).mean()
    print(f'  叠回：平均差 {d.mean():.2f}/255  P95={np.percentile(d, 95):.1f} P99={np.percentile(d, 99):.1f}  PSNR={10 * np.log10(255 ** 2 / mse):.1f}dB  差>24 的像素 {100 * (d > 24).mean():.2f}%')
    Image.fromarray(np.concatenate([src, acc, np.repeat((d * 6)[..., None], 3, 2)], 1).clip(0, 255).astype(np.uint8)).resize((1536, 512)).save(f'tests/gpu/out/layers_{tag}.png')
stack(['lay_all', 'lay_all_1', 'lay_all_2', 'lay_all_3', 'lay_all_4'], 'all')
stack(['lay_bg', 'lay_char'], 'char'); stack(['lay_bg', 'lay_nohair', 'lay_hair'], 'hair')
