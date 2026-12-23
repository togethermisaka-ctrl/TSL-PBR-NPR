# 全网正统官方二游角色 Blender 完整渲染工程总库（零二创缝合怪）

> **收录红线**：100% 官方原版角色模型与比例（原神 / 崩铁 / 鸣潮 / 绝区零 / 明日方舟：终末地 / 少前2 / 战双 / 碧蓝档案），**严禁收录任何二创缝合怪、恶搞改模或 R18/NSFW 魔改 Rig**。
> 所有商业角色资产仅存放在用户私有 Google Drive `tsl-benchmark/`，严禁提交至公开 Git 仓库。

---

## 一、开箱即渲的完整 `.blend` 官方角色工程（自带着色器 / 绑定 / 打包贴图）

| 优先级 | 游戏 & 官方角色 | 作者 / 来源 | 完整渲染管线 & Blender 版本 | 获取方式 |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **明日方舟：终末地** — **陈千语 (`Chen.blend`, 50 MB)** | `kkskaguya`（基于新杨XIYAG 终末地 NPR 节点）<br>`https://github.com/kkskaguya/Endfield-Toon-Addon` | 32 套材质 + 54 张打包贴图 + `Chen_HC/HF/HR` 面部 SDF 辅助 + Geometry Nodes 描边 + CloudRig<br>**Goo Engine / Blender 4.x+** | **CLI 直连 `curl -L`**<br>`.../raw/refs/heads/main/endfield_toon_addon/presets/Chen.blend` |
| **2** | **绝区零 (ZZZ)** — **安比 (`Anby`) / 星见雅 (`Miyabi`) / 零号·安比 / 猫又 (`Nekomata`)** | **The Crabnuts** (`Kani_Natto_`)<br>• 安比：`https://crabnuts.gumroad.com/l/crabanbyrig`<br>• 星见雅：`https://crabnuts.gumroad.com/l/crabmiyabirig`<br>• 零号·安比：`https://crabnuts.gumroad.com/l/ulypf`<br>• 猫又：`https://crabnuts.gumroad.com/l/crabnekorig` | **新杨XIYAG / `@Just_ScaasI` ZZZ 官方级 NPR 着色器** + 全套动画绑定 + 面部控制器 + 物理裙摆 + 打包贴图<br>**Blender 4.2 / 4.3+** | **免费 (`$0+`) Gumroad**（浏览器零元购直下 `.blend`） |
| **3** | **鸣潮 (WuWa)** — **长离 / 珂莱塔 / 菲比 / 守岸人 / 椿 / 漂泊者(女) / 赞妮 / 芙露德莉斯 / 白芷** | **budiasa** (DeviantArt)<br>总目录：`https://www.deviantart.com/budiasa/gallery`<br>• 长离：`.../%5Bblend%5D-Changli---Wuthering-Waves-1181862590`<br>• 珂莱塔：`.../%5Bblend%5D-Carlotta---Wuthering-Waves-1181879660`<br>• 菲比：`.../%5Bblend%5D-Phoebe---Wuthering-Waves-1178702883` | **Jared Nyts 鸣潮 Toon 着色器** + 库洛原版 UE 骨骼与表情形态键 + 打包贴图<br>**Blender 4.2+** | **免费 DeviantArt**（登录直下 `.blend`） |
| **4** | **崩坏：星穹铁道 (HSR)** — **三月七 / 卡芙卡 / 镜流 / 银狼 / 姬子 / 托帕等** | **Petventh** (DeviantArt)<br>`https://www.deviantart.com/petventh` | 官方原版网格 + 预绑定 `.blend`（可一键升级 `StellarToon`）<br>**Blender 3.6 / 4.x** | **免费 DeviantArt**（登录直下） |
| **5** | **原神 (Genshin)** — **优菈 (`Eula`)**；**崩铁** — **星 (`Stelle`) / 萨姆 (`SAM`)** | **MapleBlade** (Gumroad 免费) / **Austin Nguyen** (Ko-fi 免费) | 官方原版网格 + 动画绑定 + 标准 EEVEE/Cycles 材质<br>**Blender 3.x / 4.x** | **免费 Gumroad / Ko-fi** |
| **6** | **明日方舟：终末地 / 少前2 / 异环 / 战双 / 碧蓝档案** | **Aplaybox (模之屋)** & **B站 UP 主（如新杨XIYAG）**<br>`https://www.aplaybox.com/` | 社区中文精调 NPR / SDF / ILM `.blend` 渲染工程（含终末地佩丽卡/陈千语/莱万汀、少前2可露凯/索米、战双深红囚影等）<br>**Blender 4.2–5.0 / Goo Engine** | **浏览器下载**（模之屋 / 百度网盘 / 夸克网盘） |

---

## 二、100% CLI 直连可拉取的「官方原版全角色库 + 社区一键渲染管线」（自动化跑批最优选）

适合 Colab T4/L4 与本地脚本零人工干预一键拉取、自动组装为完整 `.blend`：

### 2.1 官方原版角色网格与全套游戏贴图库（已验证 HTTP 200）

| 游戏 | 仓库 | 规模与内容 | CLI 稀疏拉取单角色示例 |
| :--- | :--- | :--- | :--- |
| **原神 (Genshin)** | **`zeroruka/GI-Assets`**（及 `m4urlclo0/GI-Assets`） | **108 个官方原版 `.fbx`**（芙宁娜 / 雷电将军 / 胡桃 / 纳西妲 / 玛薇卡 / 阿蕾奇诺 / 丝柯克等）+ 完整 `Diffuse / Lightmap / Normalmap / Shadow_Ramp / FaceLightmap / MetalMap` | `git clone --filter=blob:none --no-checkout --depth 1 https://github.com/zeroruka/GI-Assets.git && cd GI-Assets && git sparse-checkout set "Models/Characters/Furina" && git checkout` |
| **崩坏：星穹铁道 (HSR)** | **`m4urlclo0/AnimeGame-Assets`** | 全角色官方原版 `.fbx`（流萤 / 黄泉 / 卡芙卡 / 知更鸟 / 花火 / 三月七等）+ `Color / LightMap / Warm&Cool Ramp / FaceMap / ExpressionMap / Material JSON` | `git clone --filter=blob:none --no-checkout --depth 1 https://github.com/m4urlclo0/AnimeGame-Assets.git && cd AnimeGame-Assets && git sparse-checkout set "Assets/Characters/Firefly" && git checkout` |
| **绝区零 (ZZZ)** | **`baisha499/baisha-3d-models`** | **123 个官方原版 `.glb`**（星见雅 / 艾莲 / 简 / 柏妮思 / 凯撒 / 妮可 / 安比 / 铃 / 哲等，4–11 MB/个） | `curl -L -o miyabi.glb "https://raw.githubusercontent.com/baisha499/baisha-3d-models/main/models/hoshimi-miyabi/model.glb"` |
| **鸣潮 (WuWa)** | **`ZaneAtega/Three-js-Anime-Shader`** | 官方 UE4 解包 `.fbx` + 完整 `_D / _N / _ID / _HM / _HET / _LD / _FTM`（守岸人 / 尤诺 / 奥古斯塔 / 嘉贝莉娜 / 爱弥斯 / 德妮亚等） | `git sparse-checkout set "/assets/models/Shorekeeper.fbx" "/assets/models/textures/Shorekeeper/"` |
| **四游合集 (官方 MMD)** | **`Phoshco/gi`** (169) · **`Phoshco/hsr`** (114) · **`Phoshco/zzz`** (82) · **`Phoshco/ww`** (76) | **441 个官方 MMD `.pmx` + 贴图**（源自 `Phoshco/model-viewer` 官方清单一一核验） | `git clone --filter=blob:none --no-checkout --depth 1 https://github.com/Phoshco/gi.git && cd gi && git sparse-checkout set "chars/Albedo" && git checkout` |

### 2.2 配套社区官方级 Blender 着色器 `.blend` 与一键组装插件（全部 CLI 直连）

| 游戏 | 仓库 & 直链 | 适用 Blender 版本 |
| :--- | :--- | :--- |
| **原神** | **`festivities/Blender-miHoYo-Shaders`** (`HoYoverse - Genshin Impact v3.4.blend`) + **`Hoyotoon/HoyoToon-Blender`** + **`michael-gh1/Addons-And-Tools-For-Blender-miHoYo-Shaders`** | Blender 3.6–4.2 (EEVEE Legacy) / Goo Engine |
| **崩铁** | **`festivities/Blender-StellarToon`** (`StellarToon.blend`) + **`michael-gh1/Addons-And-Tools-For-Blender-miHoYo-Shaders`** | Goo Engine (Blender 3.6–4.2) |
| **绝区零** | **`fnoji/Blender-ZZZ-XIYAG-Shader`** (`XIYAG_ZZZ_Shader.blend`, 2.24 MB) + **`Jideeh1/Kytheras-ZZZ-Shader`** | Blender 4.2 / 4.3+ / 5.0+ |
| **鸣潮** | **`fnoji/Blender-WuWa-Jonn-Shader`** (`JONN_WW_SHADER_1.4.blend`, 12.97 MB) + **`akatsuki-cg/Wuwa_Setup_Wizard`** + **`nytsjared/Blender-WuWa-Character-Setup-GUSTLING`** | Blender 4.1–4.2 / Goo Engine |
| **终末地** | **`X-I-Y-A-G/character-material-bridge-blender`**（42 角色材质桥，v0.6.16）+ **`kkskaguya/Endfield-Toon-Addon`** | **Blender 5.3.0+ (EEVEE)** / Goo Engine |
| **通用跨游** | **`lvoxx/LSCherry`** (`LS Cherry.blend`, GPL-3.0) | Blender 4.2–5.3+ (EEVEE & Cycles) |

> **关键版本提示**：`Blender-miHoYo-Shaders`、`Gathering Wives` 等旧版社区工程面向 **Blender 3.6–4.2 (EEVEE Legacy / Goo Engine)**，在 Blender 5.3 中直接打开会出现旧混合节点变黑；在 **Colab T4（已配置 Blender 4.2.3 LTS + NVIDIA EGL 硬件加速）** 或 **Goo Engine** 中运行可 100% 还原社区原味渲染效果。
