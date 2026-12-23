import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Box3, Vector3 } from 'three/webgpu';
import { cameraFor, surfaceGeometry } from './blender-study.mjs';

const dir = process.argv[2];
const read = name => readFile(join(dir, name));
const manifest = JSON.parse(await read('manifest.json'));
const parts = await Promise.all(manifest.parts.map(async part => {
  const bytes = await read(part.file);
  return { part, geo: surfaceGeometry(part, Uint8Array.from(bytes).buffer) };
}));
assert.equal(parts.length, 6);
const p = new Vector3();
for (const [name, view] of Object.entries(manifest.views)) {
  const camera = cameraFor(view);
  const box = new Box3();
  for (const { part, geo } of parts) {
    if (view.size === 640 && part.mesh !== 'Face') continue;
    const attr = geo.getAttribute('position');
    for (let i = 0; i < attr.count; i++) box.expandByPoint(p.fromBufferAttribute(attr, i).project(camera));
  }
  assert.ok(box.min.x > -1 && box.max.x < 1 && box.min.y > -1 && box.max.y < 1, name + ' clipping');
  assert.ok(box.min.z > -1 && box.max.z < 1 && box.max.y - box.min.y > 0.5, name + ' framing');
  console.log(name, box.getSize(p).toArray().map(x => x.toFixed(3)));
}

// Compare projected geometry to actual Blender pixels. Ignore depth and leave
// shader transparency, outlines and anti-aliasing as measurable residuals.
if (process.argv[3]) {
  const { default: sharp } = await import('sharp');
  const edge = (a,b,x,y) => (b.x-a.x)*(y-a.y) - (b.y-a.y)*(x-a.x);
  for (const [name, view] of Object.entries(manifest.views)) {
    const size = 384;
    const { data, info } = await sharp(join(process.argv[3], name + '.png'))
      .removeAlpha().resize(size, size).raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.channels, 3);
    const camera = cameraFor(view);
    const mask = new Uint8Array(size * size);
    const points = [new Vector3(), new Vector3(), new Vector3()];
    for (const { geo } of parts) {
      const attr = geo.getAttribute('position');
      for (let i = 0; i < attr.count; i += 3) {
        for (let j = 0; j < 3; j++) {
          const v = points[j].fromBufferAttribute(attr, i+j).project(camera);
          v.x = (1 + v.x) * size / 2;
          v.y = (1 - v.y) * size / 2;
        }
        const [a,b,c] = points;
        const sign = Math.sign(edge(a,b,c.x,c.y));
        if (!sign) continue;
        const x0 = Math.max(0, Math.floor(Math.min(a.x,b.x,c.x)));
        const x1 = Math.min(size, Math.ceil(Math.max(a.x,b.x,c.x)));
        const y0 = Math.max(0, Math.floor(Math.min(a.y,b.y,c.y)));
        const y1 = Math.min(size, Math.ceil(Math.max(a.y,b.y,c.y)));
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          if (edge(a,b,x+.5,y+.5)*sign >= 0 && edge(b,c,x+.5,y+.5)*sign >= 0 &&
              edge(c,a,x+.5,y+.5)*sign >= 0) mask[y*size+x] = 1;
        }
      }
    }
    let intersection = 0, union = 0;
    for (let i = 0; i < mask.length; i++) {
      const foreground = Math.max(...[0,1,2].map(k => Math.abs(data[3*i+k]-data[k]))) > 9;
      if (foreground && mask[i]) intersection++;
      if (foreground || mask[i]) union++;
    }
    const iou = intersection / union;
    console.log(name, 'silhouette IoU', iou.toFixed(4));
    assert.ok(iou > 0.85, name + ' projected silhouette mismatch');
  }
}
