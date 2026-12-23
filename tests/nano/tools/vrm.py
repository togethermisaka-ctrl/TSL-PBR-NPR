"""最小 GLB/VRM 读写：取贴图、取 UV/索引、替换贴图或材质后另存。绝不覆盖原文件。"""
import io, json, os, struct
import numpy as np
from PIL import Image

CT = {5120: 'i1', 5121: 'u1', 5122: 'i2', 5123: 'u2', 5125: 'u4', 5126: 'f4'}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

class Vrm:
    def __init__(self, path):
        self.path = path
        b = open(path, 'rb').read()
        n = struct.unpack('<I', b[12:16])[0]
        self.j = json.loads(b[20:20 + n]); bin_ = b[28 + n:]
        self.views = [bin_[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in self.j['bufferViews']]

    def accessor(self, i):
        a = self.j['accessors'][i]; v = self.j['bufferViews'][a['bufferView']]
        dt = np.dtype('<' + CT[a['componentType']]); c = NC[a['type']]; st = v.get('byteStride') or dt.itemsize * c
        raw = np.frombuffer(self.views[a['bufferView']], np.uint8)[a.get('byteOffset', 0):]
        idx = np.arange(a['count'])[:, None] * st + np.arange(dt.itemsize * c)
        return raw[idx].copy().view(dt).reshape(a['count'], c)

    def prims(self, material):
        for m in self.j['meshes']:
            for p in m['primitives']:
                if self.j['materials'][p['material']]['name'] == material: yield p

    def triangles(self, material):
        """(T,3,2) UV，v 向下（glTF/图像约定）；同时返回 (T,3,3) 位置"""
        uv, pos = [], []
        for p in self.prims(material):
            i = self.accessor(p['indices']).reshape(-1, 3)
            uv.append(self.accessor(p['attributes']['TEXCOORD_0'])[i]); pos.append(self.accessor(p['attributes']['POSITION'])[i])
        return np.concatenate(uv), np.concatenate(pos)

    def image_index(self, material):
        m = next(m for m in self.j['materials'] if m['name'] == material)
        return self.j['textures'][m['pbrMetallicRoughness']['baseColorTexture']['index']]['source']

    def image(self, i):
        return Image.open(io.BytesIO(self.views[self.j['images'][i]['bufferView']]))

    def set_image(self, i, img):
        f = io.BytesIO(); img.save(f, 'PNG'); self.j['images'][i]['mimeType'] = 'image/png'
        self.views[self.j['images'][i]['bufferView']] = f.getvalue()

    def add_view(self, data):
        self.j['bufferViews'].append({'buffer': 0}); self.views.append(data); return len(self.views) - 1

    def save(self, path):
        assert os.path.abspath(path) != os.path.abspath(self.path), '不允许覆盖原模型'
        os.makedirs(os.path.dirname(path), exist_ok=True)
        out = b''
        for v, d in zip(self.j['bufferViews'], self.views):
            out += b'\0' * (-len(out) % 4); v['byteOffset'] = len(out); v['byteLength'] = len(d); out += d
        out += b'\0' * (-len(out) % 4); self.j['buffers'] = [{'byteLength': len(out)}]
        js = json.dumps(self.j, ensure_ascii=False).encode(); js += b' ' * (-len(js) % 4)
        open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(out)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out), 0x004E4942) + out)

def raster(uv, size, pad=0):
    """UV 三角形覆盖遮罩，size=(w,h)，pad=外扩像素"""
    import cv2
    w, h = size; m = np.zeros((h, w), np.uint8)
    for t in uv: cv2.fillConvexPoly(m, np.round(t * [w, h] * 16).astype(np.int32), 255, lineType=8, shift=4)
    return cv2.dilate(m, np.ones((pad * 2 + 1,) * 2, np.uint8)) if pad else m

def wireframe(uv, size, img, color=(255, 0, 90)):
    import cv2
    a = np.array(img.convert('RGB').resize(size)); w, h = size
    for t in uv: cv2.polylines(a, [np.round(t * [w, h] * 16).astype(np.int32)], True, color, 1, cv2.LINE_AA, 4)
    return Image.fromarray(a)
