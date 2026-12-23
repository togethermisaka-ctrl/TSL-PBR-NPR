// 手动出图：node tests/gpu/shots.mjs '<query>' '<JSON 数组 [[name,cfg],...]>' [w] [h]
import { shot, start } from './harness.mjs';
const [, , query = '', list = '[]', w = 480, h = 640] = process.argv;
const h_ = await start();
try {
  const { page, errors } = await h_.open(query, [+w, +h]);
  for (const [name, cfg] of JSON.parse(list)) { const t = Date.now(); await shot(page, name, cfg); console.log(name, Date.now() - t, 'ms'); }
  console.log('messages:', [...new Set(errors)].slice(0, 12).join('\n') || 'none');
} finally { await h_.close(); }
