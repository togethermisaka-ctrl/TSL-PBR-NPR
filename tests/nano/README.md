# nano banana 3 实测记录

走 DreamTo 代理，单价（2026-12-23 查自价格页）1K $0.01 / 2K $0.02 / 4K $0.03 / 8K $0.04，失败不扣费。
每次成功调用的提示词、参数、花费都在 `ledger.jsonl`；结果不可复现，所以采用的原图存为 `assets/*.webp`（无损）。

```bash
NODE_USE_ENV_PROXY=1 node scripts/nano-banana.mjs jobs.json   # 生成（Node 的 fetch 默认不走代理，必须加这个变量，否则 401）
python tests/nano/tools/measure.py                            # 量化 c / e
python tests/nano/tools/layers.py                             # 量化 b
node scripts/export-face-template.mjs pixiv-sample            # 导出脸部模板
PY=python sh tests/nano/tools/build_sdf.sh                    # 阴影九宫格 → public/sdf/*.png
python tests/nano/tools/build.py                              # 透明资产 → public/nano，改版模型 → public/assets/mod
```
Python 依赖：numpy pillow opencv-python-headless。

| 项 | 结论 | 数据 |
| :-- | :-- | :-- |
| a 透明素材 | **可用** | 提示词写明“铺满画布、根部切在上边缘”后，发片主体覆盖从 10.2% 升到 77.0%，半透明像素 21%。睫毛 4:1 画幅覆盖 30.6%。蕾丝四边无缝（首末行差 23.9/32.4，内部相邻行差最大 34.7/35.5）。进管线前要裁切、RGB 外扩、按 P98 提亮到白 |
| b 分层 | **单层抠图可用，一次拆多层不可靠** | 抠角色 / 抠头发：错位 ≤0.03 px，叠回 PSNR 39.6 / 38.3 dB。一次请求可返回 5 层（只计一次费），但叠回只有 19.4 dB：背包肩带同时在身体前后，单一层序表达不了，且会补画被遮挡处。`SVG_LAYERING` 返回 400，未继续 |
| c UV 重画 | **可用** | 原图 + 线框两张参考图：岛外平均差 0.25/255，侧缝平均色差 3.6/255，色差 >40 的缝点 0.8%。蒙版编辑岛外差 0.18~0.54，但接缝反而差一些（2.2%~3.8%）。前提是 UV 版面接近真实衣片（T 恤正反面）；碎片化图集没有测 |
| d Face SDF | **形状可用，角度不可用** | 九宫格一张图比逐张生成更一致，违反单调 ≤0.74%（合成时取累积交集消除）。直接用会不过门禁（一阶差分 0.0489）：40°~70° 几乎不变随后突跳。本地按面积分布重定时后 pixiv 0.0361、Seed-san 0.0308，优于程序化场的 0.0372 / 0.0386。Seed-san 那张头被画小了 22%~29%，靠轮廓自动配准（IoU 0.61→0.96），配不上时脚本拒绝输出 |
| e 法线 | **衣褶可用，微纹理不可用** | 输出不归一：\|n\| 均值 0.912，77% 像素偏离 1 超过 0.05，须本地归一。衣褶图旋度能量比 0.39（随机场 = 1），方向是 OpenGL 约定；针织微法线 0.93，等于噪声 |
| e 材质 ID | **逐像素遮罩可用，不能直接切网格** | 98.8% 像素为纯色，分区与 UV 岛 IoU 0.95（外溢 ≤11 px，当作出血）。T 恤网格太粗，83.1% 的三角形纯度 >95%，按三角形切会误分 3.75% 的面积 |

返回格式：不带透明时多为 JPEG（ID 图、二值图会有压缩噪声，需再次阈值化），`background: TRANSPARENT` 时为 PNG。
