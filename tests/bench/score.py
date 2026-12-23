"""下界对照的指标与拼图。全部在显示空间（sRGB 截图）上算，按我们的材质 ID 遮罩分部位。"""
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).parent / 'out'
KIND = {1: '脸', 2: '皮肤', 3: '头发', 8: '布料', 9: '金属', 10: '漆皮'}
ENVS = ['sunflowers_puresky', 'neon_photostudio', 'kiara_1_dawn']
SHOTS = ['bust', 'env_neon_photostudio', 'white', 'p_noon', 'p_rim', 'p_back', 'p_neon', 't_090']
load = lambda name: np.asarray(Image.open(OUT / f'{name}.png').convert('RGB'), float) / 255
luma = lambda c: c @ np.array([.2126, .7152, .0722])


def lab(c):
    c = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
    m = np.array([[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]])
    x = c @ m.T / np.array([.9505, 1, 1.089])
    f = np.where(x > .008856, np.cbrt(x), 7.787 * x + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


for model in ['pixiv-sample', 'seed-san']:
    ids = np.array(json.loads((OUT / f'{model}_bust.json').read_text())).reshape(256, 256)
    face = np.array(json.loads((OUT / f'{model}_face.json').read_text())).reshape(256, 256) == 1
    print(model)
    for who in ['mtoon', 'mtoon-matched', 'ours']:
        e = [lab(load(f'{model}_env_{n}_{who}')) for n in ENVS]
        d = sum(np.linalg.norm(e[i] - e[j], axis=-1) for i, j in [(0, 1), (1, 2), (0, 2)]) / 3
        env = ' '.join(f'{n}={d[ids == i].mean():.1f}' for i, n in KIND.items() if (ids == i).sum() > 150)
        cloth = load(f'{model}_white_{who}')[ids == 8] >= .996
        t = np.array([luma(load(f'{model}_t_{a:03d}_{who}'))[face].mean() for a in range(0, 360, 15)])
        print(f'  {who:13} 换环境 ΔE76: {env} | 强光布料过曝: 三通道 {cloth.all(-1).mean():.0%} 任一通道 {cloth.any(-1).mean():.0%}'
              f' | 转光脸部最大跳变/15° {np.abs(np.roll(t, -1) - t).max():.3f} 范围 {t.min():.3f}~{t.max():.3f}')
    sheet = Image.new('RGB', (256 * len(SHOTS), 512))
    for i, n in enumerate(SHOTS):
        for j, who in enumerate(['mtoon', 'ours']):
            sheet.paste(Image.open(OUT / f'{model}_{n}_{who}.png').convert('RGB'), (i * 256, j * 256))
            ImageDraw.Draw(sheet).text((i * 256 + 4, j * 256 + 4), f'{who} {n}', fill='red')
    sheet.save(OUT / f'sheet_{model}.png')
