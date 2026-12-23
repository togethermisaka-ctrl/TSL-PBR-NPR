// 拉取测试资产到 public/assets（不入库）。已存在的文件会跳过。
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';

const GH = 'https://raw.githubusercontent.com';
const HDRI = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k';
const files = {
  // VRM Public License 1.0，允许商用/改编/再分发。(c) 2022 pixiv Inc.
  'pixiv-sample.vrm': `${GH}/pixiv/three-vrm/dev/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm`,
  // VRM Public License 1.0，要求署名：Seed-san (c) VirtualCast, Inc.
  'seed-san.vrm': `${GH}/vrm-c/vrm-specification/master/samples/Seed-san/vrm/Seed-san.vrm`,
  // VRM 0.x + 半透明发梢测试件。(c) DWANGO Co., Ltd.，使用条款见 https://3d.nicovideo.jp/alicia/rule.html
  'alicia.vrm': `${GH}/vrm-c/UniVRM/master/Tests/Models/Alicia_vrm-0.51/AliciaSolid_vrm-0.51.vrm`,
  // Poly Haven，CC0
  ...Object.fromEntries(
    ['sunflowers_puresky', 'studio_small_09', 'kiara_1_dawn', 'kloppenheim_06_puresky', 'neon_photostudio']
      .map((n) => [`${n}.hdr`, `${HDRI}/${n}_1k.hdr`]),
  ),
};

const out = new URL('../public/assets/', import.meta.url);
await mkdir(out, { recursive: true });
let failed = 0;
for (const [name, url] of Object.entries(files)) {
  const dst = new URL(name, out);
  if (existsSync(dst)) { console.log(`skip  ${name}`); continue; }
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    await writeFile(dst, buf);
    console.log(`ok    ${name}  ${(buf.length / 1e6).toFixed(1)} MB`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}: ${e.message}`);
  }
}
process.exit(failed ? 1 : 0);
