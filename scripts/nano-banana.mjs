// Nano Banana 3（DreamTo）客户端。结果不可复现，所以每次成功都把提示词、参数、花费记进账本。
// 鉴权由运行环境的网络代理注入，Node 需加 NODE_USE_ENV_PROXY=1；在别处使用时设 DREAMTO_API_KEY。
// 用法：node scripts/nano-banana.mjs jobs.json   （jobs = [{name,prompt,images?,base?,mask?,size?,aspect?,background?,task?,thinking?}]）
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const URL_ = 'https://api.dreamto.ai/v1beta/models/gemini-nano-banana-3:generateContent';
const PRICE = { '1K': 0.01, '2K': 0.02, '4K': 0.03, '8K': 0.04 }; // 2026-12-23 查自价格页；自定义宽高按 1K
export const BUDGET = Number(process.env.NANO_BUDGET ?? 3);

export const spent = (ledger) => (existsSync(ledger) ? readFileSync(ledger, 'utf8').trim().split('\n').filter(Boolean).reduce((s, l) => s + JSON.parse(l).cost, 0) : 0);

const img = (path, referenceType) => ({
  inlineData: { mimeType: /\.jpe?g$/i.test(path) ? 'image/jpeg' : 'image/png', data: readFileSync(path).toString('base64') },
  ...(referenceType ? { imageMetadata: { referenceType } } : {}),
});

export async function generate(job, outDir, ledger) {
  const { name, prompt, images = [], base, mask, size = '1K', aspect, background, task, thinking } = job;
  const cost = PRICE[size] ?? PRICE['1K'];
  if (spent(ledger) + cost > BUDGET) throw new Error(`超出预算 $${BUDGET}，停止`);
  const parts = [];
  if (prompt) parts.push({ text: prompt });
  if (base) parts.push(img(base, mask ? 'BASE_IMAGE' : undefined));
  if (mask) parts.push(img(mask, 'MASK'));
  for (const p of images) parts.push(img(p));
  const custom = /^\d+x\d+$/.test(size);
  const imageConfig = { imageSize: size, ...(aspect && !custom ? { aspectRatio: aspect } : {}), ...(background ? { background } : {}), ...(task ? { task } : {}) };
  const body = { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig, ...(thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}) } };
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.DREAMTO_API_KEY) headers['x-goog-api-key'] = process.env.DREAMTO_API_KEY;
  const t = Date.now();
  const res = await fetch(URL_, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(300_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status} ${text.slice(0, 400)}`);
  const out = JSON.parse(text).candidates?.[0]?.content?.parts ?? [];
  const found = out.filter((p) => p.inlineData);
  if (!found.length) throw new Error(`${name}: 没有返回图片 ${text.slice(0, 400)}`);
  mkdirSync(outDir, { recursive: true });
  const files = found.map((p, i) => {
    const ext = p.inlineData.mimeType.includes('svg') ? 'svg' : p.inlineData.mimeType.includes('jp') ? 'jpg' : 'png';
    const f = join(outDir, `${name}${i ? `_${i}` : ''}.${ext}`);
    writeFileSync(f, Buffer.from(p.inlineData.data, 'base64'));
    return basename(f);
  });
  mkdirSync(dirname(ledger), { recursive: true });
  appendFileSync(ledger, JSON.stringify({ date: new Date().toISOString(), name, files, cost, seconds: Math.round((Date.now() - t) / 1000), size, aspect, background, task, thinking, base: base && basename(base), mask: mask && basename(mask), images: images.map((p) => basename(p)), prompt }) + '\n');
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const jobs = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const outDir = resolve(process.argv[3] ?? 'tests/nano/out'), ledger = resolve('tests/nano/ledger.jsonl');
  let i = 0, bad = 0;
  await Promise.all(Array.from({ length: Math.min(8, jobs.length) }, async () => {
    while (i < jobs.length) {
      const j = jobs[i++];
      try { console.log('ok  ', j.name, (await generate(j, outDir, ledger)).join(' ')); } catch (e) { bad++; console.error('FAIL', e.message); }
    }
  }));
  console.log(`累计花费 $${spent(ledger).toFixed(2)}`);
  process.exit(bad ? 1 : 0);
}
