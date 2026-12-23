// 导出 Face SDF 绘制模板：node scripts/export-face-template.mjs [模型名=pixiv-sample] [尺寸=1024] [输出目录=tests/gpu/out]
import { writeFileSync } from 'node:fs';
import { start } from '../tests/gpu/harness.mjs';
const [, , model = 'pixiv-sample', size = 1024, dir = 'tests/gpu/out'] = process.argv;
const h = await start();
try {
  const { page, errors } = await h.open(`model=${model}`, [256, 256]);
  const b64 = await page.evaluate(async (n) => {
    const b = await window.__app.engine.exportFaceTemplate(n);
    const u = new Uint8Array(await b.arrayBuffer()); let s = '';
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
    return btoa(s);
  }, +size);
  writeFileSync(`${dir}/face_template_${model}.png`, Buffer.from(b64, 'base64'));
  console.log(`${dir}/face_template_${model}.png`, [...new Set(errors)].join('\n'));
} finally { await h.close(); }
