# 研究样本目录

可能用于研究的社区工程与资产线索。**列在这里只表示“有人发布过”**，不表示已验证、已获授权，也不表示画质达标。使用规则见 [BENCHMARK](../BENCHMARK.md)。

- 状态“已复现”= 我们从固定版本重建并检查过；“线索”= 只查到来源，没有验证。
- 身份、节点完整性、成片视觉要分别验收。发布者声称的“官方”“开箱即用”一律当线索。
- 不收二创缝合、恶搞改模、成人向改模。
- 资产只放私有网盘，不进公开仓库。使用前自行确认许可。

## 完整角色工程

| 角色 | 来源 | 面向 | 状态 |
| :-- | :-- | :-- | :-- |
| 崩铁 流萤 | [资源](https://github.com/m4urlclo0/AnimeGame-Assets) + [gacha-setup](https://github.com/PaoloESAN/gacha-setup) 的 HSR 1.07 节点 | Blender 5.3.1 EEVEE | 已复现，见 [BLENDER_STUDY](BLENDER_STUDY.md) |
| 终末地 陈千语 | [Endfield-Toon-Addon](https://github.com/kkskaguya/Endfield-Toon-Addon) 的 `Chen.blend` | Goo Engine 4.2+ | 在原版 Blender 里有 37 个未定义节点，不可用；需要 Goo Engine |
| 绝区零 安比 / 星见雅 / 零号·安比 / 猫又 | The Crabnuts，Gumroad：[安比](https://crabnuts.gumroad.com/l/crabanbyrig)、[星见雅](https://crabnuts.gumroad.com/l/crabmiyabirig)、[零号·安比](https://crabnuts.gumroad.com/l/ulypf)、[猫又](https://crabnuts.gumroad.com/l/crabnekorig) | Blender 4.2 / 4.3 | 线索 |
| 鸣潮 长离 / 珂莱塔 / 菲比等 | [budiasa](https://www.deviantart.com/budiasa/gallery)，DeviantArt | Blender 4.2 | 线索 |
| 崩铁 三月七 / 卡芙卡 / 镜流等 | [Petventh](https://www.deviantart.com/petventh)，DeviantArt | Blender 3.6 / 4.x | 线索 |
| 原神 优菈；崩铁 星 / 萨姆 | MapleBlade（Gumroad）；Austin Nguyen（Ko-fi） | Blender 3.x / 4.x | 线索 |
| 终末地 / 少前 2 / 异环 / 战双 / 碧蓝档案 | [模之屋](https://www.aplaybox.com/) 与 B 站作者 | Blender 4.2～5.0 / Goo Engine | 线索，需浏览器下载 |

## 模型与贴图

| 游戏 | 仓库 | 内容 | 状态 |
| :-- | :-- | :-- | :-- |
| 崩铁 | [m4urlclo0/AnimeGame-Assets](https://github.com/m4urlclo0/AnimeGame-Assets) | FBX + 贴图 + 材质 JSON | 流萤 25 个文件已逐一校验 SHA-256，其余未验证 |
| 原神 | [zeroruka/GI-Assets](https://github.com/zeroruka/GI-Assets) | FBX + 贴图 | 线索 |
| 鸣潮 | [ZaneAtega/Three-js-Anime-Shader](https://github.com/ZaneAtega/Three-js-Anime-Shader) | FBX + 贴图 | 线索 |
| 四游 MMD | [Phoshco](https://github.com/Phoshco) 的 `gi`、`hsr`、`zzz`、`ww` | PMX + 贴图 | 线索；很可能缺少材质通道 |
| 绝区零 | 历史 GLB 样本 | — | 六份文件头是 ZZG1，不是标准 GLB，不可导入 |

只拉单个角色时用稀疏检出，例如：

```bash
git clone --filter=blob:none --no-checkout --depth 1 https://github.com/m4urlclo0/AnimeGame-Assets.git
cd AnimeGame-Assets && git sparse-checkout set "Assets/Characters/Firefly" && git checkout
```

## 着色器工程

| 针对 | 仓库 | 面向 | 状态 |
| :-- | :-- | :-- | :-- |
| 原神 | [Blender-miHoYo-Shaders](https://github.com/festivities/Blender-miHoYo-Shaders)、[HoyoToon-Blender](https://github.com/Hoyotoon/HoyoToon-Blender) | 3.6～4.2 / Goo Engine | 线索；在 5.3 里旧混合节点会变黑 |
| 崩铁 | [Blender-StellarToon](https://github.com/festivities/Blender-StellarToon) | Goo Engine 3.6～4.2 | 线索 |
| 绝区零 | [Blender-ZZZ-XIYAG-Shader](https://github.com/fnoji/Blender-ZZZ-XIYAG-Shader)、[Kytheras-ZZZ-Shader](https://github.com/Jideeh1/Kytheras-ZZZ-Shader) | 4.2～5.0 | 线索；旧工程有头发黑底叠层、LUT 直通、常量贴图的问题 |
| 鸣潮 | [Blender-WuWa-Jonn-Shader](https://github.com/fnoji/Blender-WuWa-Jonn-Shader)、[Wuwa_Setup_Wizard](https://github.com/akatsuki-cg/Wuwa_Setup_Wizard) | 4.1～4.2 / Goo Engine | 线索 |
| 终末地 | [character-material-bridge-blender](https://github.com/X-I-Y-A-G/character-material-bridge-blender) | 5.3 EEVEE | 线索 |
| 通用 | [LSCherry](https://github.com/lvoxx/LSCherry)（GPL-3.0） | 4.2～5.3 | 套在原神、鸣潮角色上出现灰脸，不适合 |

看重的不是“哪个最像游戏”，而是“哪个能回答一个普遍问题”，以及节点是否干净、版本是否固定、许可是否清楚。
