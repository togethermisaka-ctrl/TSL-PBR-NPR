"""把采用的 nano 原图加工成可用资产，并生成改版模型（写到 public/assets/mod/，不覆盖原模型）。可重复执行。
python tests/nano/tools/build.py"""
import glob, io, os, sys
import cv2, numpy as np
from PIL import Image
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from vrm import Vrm, raster
A, PUB = 'tests/nano/assets/', 'public/nano/'
os.makedirs(PUB, exist_ok=True)

def alpha_asset(name, size, white=False):
    """裁到主体 → 透明处 RGB 外扩（否则双线性会把黑底混进边缘）→ 缩放"""
    a = np.array(Image.open(A + name + '.webp').convert('RGBA')); ys, xs = np.where(a[..., 3] > 8)
    a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]; op = a[..., 3] > 128
    _, lab = cv2.distanceTransformWithLabels((~op).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    col = np.zeros((lab.max() + 1, 3), np.uint8); col[lab[op]] = a[op][:, :3]
    rgb = np.where((a[..., 3] > 250)[..., None], a[..., :3], col[lab])
    if white: rgb = np.clip(rgb * (250 / np.percentile(rgb[op], 98)), 0, 255).astype(np.uint8)  # 供材质着色的贴图要归一到白
    Image.fromarray(cv2.resize(np.dstack([rgb, a[..., 3]]), size, interpolation=cv2.INTER_AREA)).save(PUB + name + '.png')

def normalize(name):
    n = np.array(Image.open(A + name + '.webp').convert('RGB')).astype(np.float32) / 255 * 2 - 1
    n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-4)
    return n

def add_normal(v, material, n, scale=1.0):
    f = io.BytesIO(); Image.fromarray(np.round((n * .5 + .5) * 255).astype(np.uint8)).save(f, 'PNG')
    v.j['images'].append({'name': 'nano_nml', 'mimeType': 'image/png', 'bufferView': v.add_view(f.getvalue())})
    v.j['textures'].append({'source': len(v.j['images']) - 1}); m = next(m for m in v.j['materials'] if m['name'] == material)
    m['normalTexture'] = {'index': len(v.j['textures']) - 1, 'scale': scale}

if __name__ == '__main__':
    alpha_asset('strand', (512, 512), white=True); alpha_asset('lash', (1024, 256)); alpha_asset('lace', (512, 512))
    src = 'public/assets/pixiv-sample.vrm'
    for tag, tex, nml in (('tops', True, False), ('tops-nml', True, True)):
        v = Vrm(src)  # (c) 2022 pixiv Inc.，VRM Public License 1.0，允许改编与再分发
        if tex: v.set_image(v.image_index('Tops_01_CLOTH'), Image.open(A + 'tops.webp').convert('RGB'))
        if nml: add_normal(v, 'Tops_01_CLOTH', normalize('tops_normal'))
        v.save(f'public/assets/mod/pixiv-{tag}.vrm')
    print('完成')
