# 上界二游角色视觉基准：Blender 社区着色器（`lvoxx/LSCherry`）vs TSL-PBR-NPR（原神 & 鸣潮）

> **核心原则**：下界（MToon）仅保留作 CI 防倒退底线；100% 视觉 QA 与优化目标锚定 **Blender 社区二游 PBR-NPR 上界（`lvoxx/LSCherry` `LS Cherry.blend` 原生节点组）** 与商业二游实机画质。

![Blender 社区着色器 LSCherry vs TSL-PBR-NPR WebGPU — 原神芙宁娜 & 鸣潮守岸人](./images/anime_blender_vs_tsl.png)

---

## 1. 私有 Google Drive 基准资产清单（`tsl-benchmark/`）

商业二游角色模型**严禁提交至公开 Git 仓库**，统一托管于私有 Google Drive `tsl-benchmark/` 目录（按需挂载至 Colab 或本地临时目录渲染）：

| 类别 | 文件路径（Google Drive `tsl-benchmark/`） | 用途 |
| :--- | :--- | :--- |
| **原神角色模型** | `assets/models/genshin_furina.glb` / `genshin_furina_clean.glb` | 芙宁娜（13 meshes, 11 textures），同模型对比 |
| **鸣潮角色模型** | `assets/models/wuwa_shorekeeper.tar.gz` / `wuwa_shorekeeper_clean.glb` | 守岸人（FBX + 38 张 PBR-NPR 贴图），同模型对比 |
| **开源基准角色** | `assets/models/Seed-san.vrm` | 可公开再分发的 VRM1 视觉回归基准角色 |
| **Khronos PBR 校准** | `assets/models/pbr/*.glb`（7 件） | MetalRough / NormalMirror / ClearCoat / Sheen / Anisotropy / Transmission / USDShaderBall |
| **Poly Haven HDRI** | `assets/hdri/*.hdr`（5 套） | `studio_small_09` / `sunflowers_puresky` / `kiara_1_dawn` / `kloppenheim_06_puresky` / `neon_photostudio` |
| **Blender 社区着色器** | `upper-bound-blender/*.tar.gz`（5 套） | `Blender-miHoYo-Shaders` / `Wuwa_Setup_Wizard` / `Blender-StellarToon` / `Kytheras-ZZZ-Shader` / `LSCherry` |
| **基准产出报告** | `reports/anime_blender_vs_tsl.png`、`reports/upper_bound_contact_sheet.png`、`reports/upper_bound_metrics.json` | 视觉上界对照图与 ΔE / 过曝指标 |

---

## 2. 肉眼视觉差距诊断（原神 · 芙宁娜 & 鸣潮 · 守岸人）

同模型、同半身/全身机位、同主光方位（`Az=45°, El=25°`）下，当前 TSL-PBR-NPR WebGPU 相对 Blender Cycles 上界暴露出 4 项核心视觉短板：

1. **整体画面发平、缺少体积暗部与 AO 深度**：Blender Cycles 在刘海下缘、颈部、裙摆褶皱与衣领夹角处形成自然柔和的层次阴影；TSL-PBR-NPR 当前间接光保底偏高且缺乏接触阴影/环境遮蔽层次，整体偏“贴纸感”。
2. **发丝与内轮廓描边脏点/断线**：芙宁娜发丝边缘与守岸人薄纱/蝴蝶结细节处出现颗粒状脏描边与断层，而干净的二游上界需要随距离衰减且无内轮廓噪点的精准边缘线。
3. **服饰 PBR 材质质感与对比度不足**：芙宁娜礼帽金饰、蓝白裙摆光泽与守岸人丝绸/薄纱层次在 TSL-PBR-NPR 中显得偏灰偏哑，缺少物理级 Fresnel 边缘反光与清晰的 Roughness 区分度。
4. **面部立体感与眼部通透度差距**：当前自动材质分类在非标准 VRM 命名模型上易漏判 `iris`/`eyeHighlight`/`brow`，导致眼球视差焦散与眼部高光 Selective Bloom 未充分发挥。

---

## 3. 代码级根因与下一步修复索引

- 核心着色器与能量守恒审计：[AUDIT_CODEX.md](./AUDIT_CODEX.md)
- 视觉 QA 深度审计（含 20+ Golden 与贴图/SDF 分析）：[AUDIT_VISUAL_QA_CODEX.md](./AUDIT_VISUAL_QA_CODEX.md)
- Colab Tesla T4 真硬件 WebGPU 验证与性能瓶颈：[COLAB_T4_HARDWARE_BENCHMARK.md](./COLAB_T4_HARDWARE_BENCHMARK.md)
