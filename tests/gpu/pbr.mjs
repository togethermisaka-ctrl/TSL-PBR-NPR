// PBR-01~09（VERIFICATION 第 4 节）。数值用已知参数的合成球测，Khronos 资产用于切线、金属度贴图与截图。
import { readFileSync } from 'node:fs';
import { frame } from './harness.mjs';

const W = 768, H = 256;

/** 在页面里装好测试工具：合成球、读回、环境与灯光控制 */
async function lab(page) {
  await page.evaluate(async ([W, H]) => {
    const { engine, U } = window.__app, T = await import('/src/lookdev/pbrLab.ts');
    engine.scene.getObjectByName('floor').visible = false;
    U.outlinePx.value = 0; U.perspRemoval.value = 0;
    const from = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 31 ? NaN : s * (e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024)); };
    const L = window.__lab = {
      T,
      async env(name, key, ibl, az = 35, el = 30) { if (name) await engine.setEnvironment(name); Object.assign(engine.light, { intensity: key, ibl, az, el, kelvin: 6500 }); },
      set(balls) { return T.placeBalls(engine, balls); },
      async draw(debug = 0, alt = 0, { x = 0, y = 1, fov = 14 } = {}) {
        engine.controls.setLookAt(x, y, 6, x, y, 0, false); // 远机位，视线近似平行
        engine.camera.fov = fov; engine.camera.updateProjectionMatrix();
        engine.setDebug(debug, alt); engine.step(0); engine.pipeline.renderScene();
        await engine.renderer.backend.device.queue.onSubmittedWorkDone();
      },
      async read(rt = 'opaque', i = 0) {
        const px = await engine.renderer.readRenderTargetPixelsAsync(engine.pipeline[rt], 0, 0, W, H, i);
        return px instanceof Uint8Array ? Float32Array.from(px, (v) => v / 255) : Float32Array.from(px, from);
      },
      /** 每个球圆盘内（半径比例 k）的像素：[r,g,b,dx,dy]，dx/dy 为归一化圆盘坐标 */
      discs(px, meshes, k = 0.92) {
        return meshes.map((m) => {
          const c = m.getWorldPosition(m.position.clone()), e = c.clone(); e.y += m.userData.radius;
          c.project(engine.camera); e.project(engine.camera);
          const r = (e.y - c.y) * 0.5 * H, x = (c.x * 0.5 + 0.5) * W, y = (0.5 - c.y * 0.5) * H, out = [];
          for (let j = Math.ceil(y - r); j < y + r; j++) for (let i = Math.ceil(x - r); i < x + r; i++) {
            const u = (i + 0.5 - x) / r, v = (j + 0.5 - y) / r;
            if (u * u + v * v > k * k) continue;
            const o = (j * W + i) * 4; out.push([px[o], px[o + 1], px[o + 2], u, v]);
          }
          return out;
        });
      },
      /** 测一组球在某个诊断视图下的圆盘像素 */
      async measure(balls, debug = 0, alt = 0, k) { const ms = L.set(balls); await L.draw(debug, alt); return L.discs(await L.read(balls.some((b) => b.glass) ? 'transparent' : 'opaque'), ms, k); },
      /** 每个球都单独放在正中渲染：逐像素比较时视角完全一致 */
      async solo(balls, debug, alt, k) { const out = []; for (const b of balls) out.push(...await L.measure([b], debug, alt, k)); return out; },
      mean: (d) => d.reduce((s, p) => s + (p[0] + p[1] + p[2]) / 3, 0) / d.length,
      max: (d) => Math.max(...d.map((p) => Math.max(p[0], p[1], p[2]))),
      rms: (a, b) => Math.sqrt(a.reduce((s, p, i) => s + (p[0] - b[i][0]) ** 2 + (p[1] - b[i][1]) ** 2 + (p[2] - b[i][2]) ** 2, 0) / a.length / 3),
      bad: (ds) => ds.flat().filter((p) => !p.every(Number.isFinite)).length,
    };
  }, [W, H]);
}

const f = (x, n = 3) => x.toFixed(n);
const list = (a, n = 3) => a.map((x) => f(x, n)).join(' ');

export async function pbr(open, { check, clean }) {
  const only = process.env.PBR; // PBR=04 只跑一项
  const jobs = Object.entries(cases).filter(([k]) => !only || k.includes(only));
  if (!jobs.length) check('PBR', false, `没有匹配 PBR=${only} 的项目`);
  // 软件渲染吃 CPU，三页并行
  await Promise.all([0, 1, 2].map(async () => {
    while (jobs.length) {
      const [name, fn] = jobs.shift();
      const { page, errors } = await open('mode=pbr', [W, H]);
      await lab(page);
      try { await fn(page, (label, ok, detail) => check(`${name} ${label}`, ok, detail), open); } catch (e) { check(name, false, String(e.stack ?? e).slice(0, 500)); }
      clean(name, errors);
      await page.close();
    }
  }));
}

/** 色阶替代了余弦衰减，背光面也有暗部色，所以风格化材质的总反射能量必然大于 1。
 * neutral 行恒白，是理论上限 4；其余按实测留 5%，再高就要先说明理由 */
const BUDGET = { skin: 2.97, hair: 3.04, cloth: 1.84, stocking: 1.08, patent: 1.3, metal: 1.05, neutral: 4 };

const cases = {
  async 'PBR-01'(page, check, open) {
    const r = await page.evaluate(async () => {
      const L = window.__lab, R = [0, 0.25, 0.5, 0.75, 1], metal = (roughness) => ({ kind: 'metal', color: '#ffffff', roughness, metalness: 1 });
      await L.env('uniform:0.5', 0, 1);
      const furnace = (await L.measure(R.map(metal))).map((d) => L.mean(d) / 0.5);
      const plastic = (await L.measure(R.map((roughness) => ({ ...metal(roughness), metalness: 0 })))).map((d) => L.mean(d) / 0.5);
      await L.env('studio_small_09', 2.2, 0.85);
      const diff = Math.max(...(await L.measure(R.map(metal), 9, 2)).map(L.max));
      // 直接光峰值与 IBL 模糊度随粗糙度的变化：11 档分两批
      const S = Array.from({ length: 11 }, (_, i) => i / 10);
      const series = async (dbg, alt) => [...await L.measure(S.slice(0, 6).map(metal), dbg, alt), ...await L.measure(S.slice(5).map(metal), dbg, alt).then((x) => x.slice(1))];
      const direct = await series(9, 3), bad0 = L.bad(direct), peak = direct.map(L.max);
      await L.env(null, 0, 0.85);
      const ibl = await series(0, 0);
      const spread = ibl.map((d) => { const m = L.mean(d); return Math.sqrt(d.reduce((s, p) => s + ((p[0] + p[1] + p[2]) / 3 - m) ** 2, 0) / d.length); });
      return { furnace, plastic, diff, peak, spread, bad: bad0 + L.bad(ibl) };
    });
    check('白炉：纯金属各粗糙度反射率 = 1 ± 0.03', r.furnace.every((x) => Math.abs(x - 1) < 0.03), list(r.furnace));
    check('白炉：电介质不超能（≤ 1.02）', r.plastic.every((x) => x <= 1.02 && x > 0.8), list(r.plastic));
    check('纯金属漫反射 = 0', r.diff < 1e-4, `max=${f(r.diff, 5)}`);
    const mono = (a, eps) => a.every((x, i) => !i || x <= a[i - 1] * (1 + eps));
    check('直接光峰值随粗糙度单调下降，零 NaN', mono(r.peak, 0.001) && r.bad === 0, list(r.peak, 2));
    const step = r.spread.slice(1).map((x, i) => Math.abs(x - r.spread[i])), total = r.spread[0] - r.spread.at(-1);
    check('IBL 模糊度平滑无阶梯（单步 < 总变化 35%）', mono(r.spread, 0.02) && Math.max(...step) < total * 0.35, list(r.spread));

    // 官方资产：贴图驱动的金属度，金属像素不得有漫反射
    const { page: p } = await open('mode=pbr&asset=MetalRoughSpheres', [512, 512]);
    const a = await p.evaluate(async () => {
      const { engine, U } = window.__app; U.outlinePx.value = 0; engine.controls.setLookAt(0, 1, 3.3, 0, 1, 0, false);
      const read = async (d, alt) => {
        engine.setDebug(d, alt); engine.step(0); engine.pipeline.renderScene();
        const { DataUtils } = await import('/src/lookdev/pbrLab.ts');
        const px = await engine.renderer.readRenderTargetPixelsAsync(engine.pipeline.opaque, 0, 0, 512, 512, 0);
        return Float32Array.from(px, (h) => DataUtils.fromHalfFloat(h));
      };
      const orm = await read(4, 0), dif = await read(9, 2); let n = 0, worst = 0, other = 0;
      for (let i = 0; i < orm.length; i += 4) { if (orm[i] < 0.5) continue; const v = Math.max(dif[i], dif[i + 1], dif[i + 2]); if (orm[i + 2] > 0.995) { n++; worst = Math.max(worst, v); } else other = Math.max(other, v); }
      return { n, worst, other };
    });
    await p.close();
    check('MetalRoughSpheres 金属像素漫反射 ≈ 0', a.n > 2000 && a.worst < 0.01 && a.other > 0.2, `金属像素=${a.n} max=${f(a.worst, 4)}，非金属 max=${f(a.other)}`);
  },

  // 白炉没有直接光，查不出直接光路径的问题，所以单独测：黑场景必须黑、AO 必须压得住补光、直接光总反射能量有界
  async 'PBR-09'(page, check) {
    const r = await page.evaluate(async () => {
      const L = window.__lab, kinds = ['skin', 'hair', 'cloth', 'stocking', 'patent'];
      const { solidTexture } = L.T, black = solidTexture(0);
      const white = (kind, extra) => ({ kind, color: '#ffffff', ...extra });
      await L.env('uniform:0', 0, 1);
      const dark = (await L.measure([...kinds, 'metal'].map((k) => white(k)))).map(L.max);
      await L.env('uniform:0.5', 0, 1);
      const open = (await L.measure(kinds.map((k) => white(k)), 9, 2)).map(L.mean);
      const shut = (await L.measure(kinds.map((k) => white(k, { aoMap: black })), 9, 2)).map(L.max);
      // 球面反照率 = 2π∫ I(α) sinα dα / E：固定相机、转主光，α 从 5° 到 175°。补光、IBL 与暗部补光都关掉
      await L.env('uniform:0', 1, 1);
      window.__app.U.indirectMin.value.set(0, 0, 0);
      const balls = [...kinds.map((k) => white(k)), { kind: 'metal', color: '#ffffff', roughness: 0.6, metalness: 1 }, { kind: 'glass', color: '#ffffff', roughness: 0.6 }];
      const total = balls.map(() => 0), diffuse = balls.map(() => 0), ms = L.set(balls), N = 18;
      let low = 0;
      for (let i = 0; i < N; i++) {
        const a = ((i + 0.5) / N) * Math.PI, w = (2 * Math.PI * Math.sin(a) * Math.PI) / N;
        window.__app.engine.light.az = (a * 180) / Math.PI; window.__app.engine.light.el = 0;
        for (const [sum, dbg, alt] of [[total, 0, 0], [diffuse, 9, 2]]) {
          await L.draw(dbg, alt);
          L.discs(await L.read(), ms, 0.99).forEach((d, k) => { sum[k] += L.mean(d) * w; for (const p of d) low = Math.min(low, p[0], p[1], p[2]); });
        }
      }
      return { names: [...kinds, 'metal', 'neutral'], dark, open, shut, total, diffuse, low };
    });
    const row = (a, n = 2) => a.map((x, i) => `${r.names[i]} ${f(x, n)}`).join(' ');
    check('黑炉：没有光就是黑的', r.dark.every((x) => x < 1e-4), row(r.dark, 5));
    check('AO 全黑时间接漫反射归零', r.shut.every((x) => x < 1e-3) && r.open.every((x) => x > 0.02), row(r.shut, 5));
    check('直接光没有负辐射', r.low >= 0, `min=${r.low}`);
    check('直接光总反射能量（1 = 物理白）：金属守恒，风格化材质不超过声明的预算', r.total.every((x, i) => x <= BUDGET[r.names[i]]), `${row(r.total)}；其中漫反射 ${row(r.diffuse)}`);
  },

  async 'PBR-02'(page, check) {
    // 同一资产保留切线 / 去掉切线（GLTFLoader 会翻转 normalScale.y），两者法线都必须与真实几何一致
    const glb = readFileSync('public/assets/pbr/NormalTangentMirrorTest.glb'), n = glb.readUInt32LE(12);
    const json = JSON.parse(glb.toString('utf8', 20, 20 + n));
    for (const m of json.meshes) for (const p of m.primitives) delete p.attributes.TANGENT;
    const body = Buffer.from(JSON.stringify(json).padEnd(n, ' ')), bare = Buffer.concat([glb.subarray(0, 20), body, glb.subarray(20 + n)]);
    if (body.length !== n) throw new Error('GLB 头长度变化');
    await page.route('**/bare.glb', (r) => r.fulfill({ body: bare, contentType: 'model/gltf-binary' }));
    const run = (url) => page.evaluate(async (url) => {
      const { engine } = window.__app, L = window.__lab;
      await engine.loadAsset(url);
      const mesh = []; engine.scene.getObjectByName('pbr-asset').traverse((o) => { if (o.isMesh) mesh.push(o); });
      return L.T.mirrorTestError(L, mesh[0]);
    }, url);
    for (const [name, url] of [['带切线', '/assets/pbr/NormalTangentMirrorTest.glb'], ['无切线（屏幕导数）', '/bare.glb']]) {
      const r = await run(url);
      check(`${name}：镜像 UV 与真实几何法线夹角中位数 < 3°`, r.length === 3 && r.every((x) => x.n > 5000 && x.median < 3), r.map((x) => `${x.name}=${f(x.median, 2)}°(P95 ${f(x.p95, 1)}°)`).join(' '));
    }
  },

  async 'PBR-03'(page, check) {
    const r = await page.evaluate(async () => {
      const L = window.__lab, { U } = window.__app, ao = L.T.solidTexture(0.2);
      const pair = [{ kind: 'metal', color: '#c0c0c0', roughness: 0.35, metalness: 0 }, { kind: 'metal', color: '#c0c0c0', roughness: 0.35, metalness: 0, aoMap: ao }];
      await L.env('uniform:0.5', 3, 0);
      const s = await L.solo(pair, 9, 3), d = await L.solo(pair, 9, 0);
      await L.env(null, 0, 1);
      const floor = U.indirectMin.value.clone(); const kept = (await L.measure(pair, 9, 2)).map(L.mean);
      U.indirectMin.value.set(0, 0, 0);
      const i = (await L.measure(pair, 9, 2)).map(L.mean), sp = (await L.measure(pair, 9, 1)).map(L.mean);
      U.indirectMin.value.copy(floor);
      return { spec: L.max(s[0]), dSpec: L.rms(s[0], s[1]) / L.max(s[0]), dDiff: L.rms(d[0], d[1]) / L.max(d[0]), ind: i[1] / i[0], sp: sp[1] / sp[0], kept: kept[1] / kept[0] };
    });
    check('AO 不影响直接光高光与漫反射', r.spec > 0.5 && r.dSpec < 2e-3 && r.dDiff < 2e-3, `高光峰值=${f(r.spec, 2)} 相对差 高光=${f(r.dSpec, 5)} 漫反射=${f(r.dDiff, 5)}`);
    check('AO 0.2 时间接漫反射 = 0.2，间接高光同步减弱', Math.abs(r.ind - 0.2) < 0.01 && r.sp < 0.6, `漫反射×${f(r.ind)} 高光×${f(r.sp)}（含暗部保底时漫反射×${f(r.kept)}）`);
  },

  async 'PBR-04'(page, check) {
    const r = await page.evaluate(async () => {
      const L = window.__lab, bumps = L.T.bumpNormal(), dark = { kind: 'metal', color: '#000000', roughness: 0.6, metalness: 0 };
      const coat = { clearcoat: 1, clearcoatRoughness: 0.08, specularIntensity: 0 };
      await L.env('uniform:0.5', 0, 1);
      const furnace = (await L.measure([{ kind: 'patent', color: '#ffffff' }, { kind: 'patent', color: '#7a1f2c' }, { kind: 'metal', color: '#ffffff', roughness: 0.6, metalness: 0, physical: { clearcoat: 1, clearcoatRoughness: 0.08 } }], 0, 0, 0.98)).map((d) => L.max(d) / 0.5);
      await L.env(null, 3, 0);
      const [flat, base, both] = await L.solo([{ ...dark, physical: coat }, { ...dark, physical: coat, normalMap: bumps }, { ...dark, normalMap: bumps, physical: { ...coat, clearcoatNormalMap: bumps } }], 9, 3);
      // 底层衰减：无高光的白漫反射，减去清漆自身后应为 1 - F(θ)
      const white = { kind: 'metal', color: '#ffffff', roughness: 1, metalness: 0 };
      const two = [{ ...white, physical: { specularIntensity: 0 } }, { ...white, physical: { ...coat } }];
      const out = await L.solo(two), sp = await L.solo(two, 9, 3);
      let err = 0, n = 0, center = 0;
      out[1].forEach((p, i) => { const b = out[0][i][1] - sp[0][i][1]; if (b < 0.2) return; const c = Math.sqrt(1 - p[3] ** 2 - p[4] ** 2), F = 0.04 + 0.96 * (1 - c) ** 5, k = (p[1] - sp[1][i][1]) / b; err = Math.max(err, Math.abs(k - (1 - F))); n++; if (c > 0.995) center = k; });
      return { furnace, peak: L.max(flat), sameAsFlat: L.rms(flat, base) / L.max(flat), ownNormal: L.rms(flat, both) / L.max(flat), err, n, center };
    });
    check('白炉：漆皮与源材质清漆逐像素不超能（≤ 1.02）', r.furnace.every((x) => x <= 1.02), `白漆皮 / 红漆皮 / glTF 清漆 max=${list(r.furnace)}`);
    check('底层凹凸不影响清漆高光，清漆自带法线才影响', r.peak > 0.5 && r.sameAsFlat < 1e-3 && r.ownNormal > 0.005, `峰值=${f(r.peak, 1)} 底层凹凸差=${f(r.sameAsFlat, 5)} 清漆法线差=${f(r.ownNormal, 4)}`);
    check('底层按清漆 Fresnel 让出能量（误差 < 0.02）', r.n > 500 && r.err < 0.02, `正视保留=${f(r.center)} 最大误差=${f(r.err, 4)}`);
  },

  async 'PBR-05'(page, check) {
    const r = await page.evaluate(async () => {
      const L = window.__lab, { U } = window.__app;
      const balls = [{ kind: 'cloth', color: '#ffffff' }, { kind: 'cloth', color: '#16161a' }, { kind: 'stocking', color: '#1c1a20' }, { kind: 'cloth', color: '#101014', roughness: 0.75, metalness: 0, physical: { sheen: 1, sheenColor: L.T.color('#ffffff'), sheenRoughness: 0.3 } }];
      await L.env('uniform:0.5', 0, 1);
      const furnace = (await L.measure(balls, 0, 0, 0.98)).map((d) => L.max(d) / 0.5);
      await L.env(null, 0, 0); // 全黑：绒光不得自发光
      const dark = (await L.measure(balls, 9, 1)).map(L.max);
      await L.env(null, 1, 0); const one = await L.measure(balls, 9, 3); await L.env(null, 2, 0); const two = await L.measure(balls, 9, 3);
      const linear = one.map((d, i) => L.rms(d.map((p) => [p[0] * 2, p[1] * 2, p[2] * 2]), two[i]) / Math.max(L.max(two[i]), 1e-6));
      // 掠射泛光：正侧光下边缘 / 中心
      await L.env(null, 2.2, 0, 0, 0);
      const front = await L.measure(balls, 9, 3, 0.97), ring = (d, a, b) => { const q = d.filter((p) => { const t = Math.hypot(p[3], p[4]); return t >= a && t < b; }); return L.mean(q); };
      const graze = front.map((d) => ring(d, 0.88, 0.97) / Math.max(ring(d, 0.35, 0.5), 1e-6));
      // 暗场（TOD-04/05）：深色布边缘仍须是暗的
      const tod = {};
      for (const [name, hdri, key, ibl, az, el] of [['TOD-04', 'kloppenheim_06_puresky', 3, 0.65, 180, 15], ['TOD-05', 'neon_photostudio', 0.8, 0.55, -45, 25]]) {
        await L.env(hdri, key, ibl, az, el);
        tod[name] = (await L.measure(balls.slice(1, 3), 0, 0, 0.97)).map((d) => ring(d, 0.88, 0.97));
      }
      return { furnace, dark, linear, graze, tod };
    });
    check('白炉：布料 / 丝袜 / glTF 绒面不超能（≤ 1.02）', r.furnace.every((x) => x <= 1.02), `max=${list(r.furnace)}`);
    check('无光时绒光 = 0，且随光强线性', r.dark.every((x) => x < 1e-5) && r.linear.every((x) => x < 2e-3), `全黑 max=${list(r.dark, 6)} 线性误差=${list(r.linear, 5)}`);
    check('掠射处有泛光（边缘 / 中部 > 1.5）', r.graze.every((x) => x > 1.5), list(r.graze, 1));
    check('暗场下深色布与黑丝边缘平均亮度 < 0.18（不发灰）', Object.values(r.tod).flat().every((x) => x < 0.18), Object.entries(r.tod).map(([k, v]) => `${k} 布/丝=${list(v)}`).join(' '));
  },

  async 'PBR-06'(page, check) {
    const r = await page.evaluate(async () => {
      const L = window.__lab, b = (anisotropy, anisotropyRotation = 0) => ({ kind: 'metal', color: '#ffffff', roughness: 0.4, metalness: 1, physical: { anisotropy, anisotropyRotation } });
      await L.env('uniform:0.5', 3, 0, 0, 0);
      const ds = await L.solo([b(0), b(0.4), b(0.8), b(0.8, Math.PI / 2), b(0.8, Math.PI / 4)], 9, 3);
      return ds.map((d) => { // 高光二阶矩
        let s = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
        for (const p of d) { s += p[1]; mx += p[1] * p[3]; my += p[1] * p[4]; }
        mx /= s; my /= s;
        for (const p of d) { const x = p[3] - mx, y = p[4] - my; xx += p[1] * x * x; yy += p[1] * y * y; xy += p[1] * x * y; }
        const th = 0.5 * Math.atan2(2 * xy, xx - yy), m = (xx + yy) / 2, q = Math.hypot((xx - yy) / 2, xy);
        return { ratio: Math.sqrt((m + q) / (m - q)), xy: Math.sqrt(xx / yy), deg: (th * 180) / Math.PI };
      });
    });
    const [i, a, b2, c, d] = r, txt = r.map((x) => f(x.xy, 2)).join(' ');
    check('各向同性高光为圆', Math.abs(i.xy - 1) < 0.03, `x/y=${f(i.xy)}`);
    check('强度越大拉得越长', a.xy !== 1 && Math.abs(Math.log(a.xy)) > 0.1 && Math.abs(Math.log(b2.xy)) > Math.abs(Math.log(a.xy)) * 1.3, `x/y: 0/0.4/0.8/0.8+90°/0.8+45° = ${txt}`);
    check('旋转 90° 长轴互换，旋转 45° 长轴转 45° ± 8°', Math.abs(Math.log(b2.xy) + Math.log(c.xy)) < 0.15 && Math.abs(Math.abs(d.deg) - 45) < 8, `45° 时长轴=${f(d.deg, 1)}°`);
  },

  async 'PBR-07'(page, check) {
    const r = await page.evaluate(async () => {
      const { engine } = window.__app, L = window.__lab, T = L.T;
      await L.env('uniform:0.5', 0, 0);
      const glass = (physical, roughness = 0) => ({ kind: 'glass', color: '#ffffff', roughness, metalness: 0, glass: true, plane: true, physical: { transmission: 1, specularIntensity: 0, ...physical } });
      T.backWall(engine, true);
      L.set([]); await L.draw(); const n0 = await L.read('opaque', 1), bg = await L.read('opaque', 0);
      const col = [0.9, 0.5, 0.2], beer = (dist) => ({ thickness: 0.3, ior: 1, attenuationColor: T.linear(...col), attenuationDistance: dist });
      const ds = await L.measure([glass({ thickness: 0, ior: 1 }), glass(beer(0.6)), glass(beer(0.2))], 0, 0, 0.6);
      const n1 = await L.read('opaque', 1), alpha = await L.read('transparent', 0);
      let normalDiff = 0; for (let i = 0; i < n0.length; i++) normalDiff = Math.max(normalDiff, Math.abs(n0[i] - n1[i]));
      const avg = (d) => [0, 1, 2].map((k) => d.reduce((s, p) => s + p[k], 0) / d.length), base = avg(ds[0]);
      const wall = bg[(128 * 768 + 384) * 4];
      const got = ds.slice(1).map((d) => avg(d).map((v, k) => v / base[k])), want = [0.5, 1.5].map((t) => col.map((c) => c ** t));
      // 折射位移：45° 斜板前后的黑白分界线。期望值由 Snell 定律解析计算
      T.backWall(engine, false);
      const shift = [];
      for (const ior of [1, 1.33, 1.5, 2]) shift.push(await T.refractionShift(engine, L, glass({ thickness: 0.3, ior })));
      // 粗糙透射变糊
      const blur = []; for (const rough of [0, 0.3, 0.6]) blur.push(await T.edgeWidth(engine, L, glass({ thickness: 0, ior: 1.5 }, rough)));
      let hole = 0, inside = 0; for (let i = 3; i < alpha.length; i += 4) if (alpha[i] > 0) { inside++; if (alpha[i] < 0.999) hole++; }
      return { base: base.map((v) => v / wall), got, want, normalDiff, shift, blur, hole, inside, bad: L.bad(ds) };
    });
    check('清透玻璃（IOR 1）与背景一致（±1%），无黑边', r.base.every((x) => Math.abs(x - 1) < 0.01) && r.bad === 0 && r.inside > 1000 && r.hole === 0, `比值=${list(r.base)} 覆盖像素=${r.inside}`);
    check('厚度吸收符合 Beer 定律（±0.02）', r.got.every((g, i) => g.every((v, k) => Math.abs(v - r.want[i][k]) < 0.02)), r.got.map((g, i) => `${list(g)} / 理论 ${list(r.want[i])}`).join('；'));
    check('折射位移符合 IOR（误差 < 1.5 px）', r.shift.every((s) => Math.abs(s.got - s.want) < 1.5) && Math.abs(r.shift[3].got) > 5, r.shift.map((s) => `${s.ior}: ${f(s.got, 1)}/${f(s.want, 1)}px`).join(' '));
    check('粗糙度越大透射越糊', r.blur[1] > r.blur[0] * 2 && r.blur[2] > r.blur[1] * 1.3, `边缘宽度=${list(r.blur, 1)} px`);
    check('玻璃不改写法线缓冲', r.normalDiff === 0, `max 差=${r.normalDiff}`);
  },

  async 'PBR-08'(page, check) {
    const r = await page.evaluate(async () => {
      const { engine, U } = window.__app, L = window.__lab;
      const balls = [{ kind: 'skin', color: '#f6d3c2' }, { kind: 'metal', color: '#d8c08a', roughness: 0.22 }, { kind: 'stocking', color: '#1c1a20' }, { kind: 'patent', color: '#7a1f2c' }, { kind: 'cloth', color: '#f0f0f0' }];
      await L.env('studio_small_09', 3, 0.85);
      const lit = (await L.measure(balls, 9, 3)).map(L.max), diff = await L.measure(balls, 9, 0), alb = await L.measure(balls, 1, 0);
      const k = U.keyColor.value.toArray(); let over = 0;
      diff.forEach((d, i) => d.forEach((p, j) => { for (let c = 0; c < 3; c++) over = Math.max(over, p[c] - k[c] * alb[i][j][c]); }));
      const block = L.T.occluder(engine);
      const dark = (await L.measure(balls, 9, 3)).map(L.max), rest = (await L.measure(balls, 9, 1)).map(L.mean);
      block.removeFromParent();
      return { lit, dark, rest, over };
    });
    check('进入投影后直接光高光归零', r.lit.every((x) => x > 0.01) && r.dark.every((x) => x < 1e-4), `受光 max=${list(r.lit, 2)} → 阴影 max=${list(r.dark, 5)}`);
    check('阴影里保留 IBL 反射', r.rest[1] > 0.02 && r.rest[3] > 0.02, `金属=${f(r.rest[1])} 漆皮=${f(r.rest[3])}`);
    check('NPR 漫反射不超过物理上限 albedo·E/π', r.over < 2e-3, `最大超出=${f(r.over, 5)}`);
  },
};
