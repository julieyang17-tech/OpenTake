# 个人 Mac 初剪工作台

> 状态：implementation-backed · 阶段：片段管理、AI 导演流程、风格包预设与工具切换、跨集导演记忆、效果与音效预览目录、单段导出、AI 范围 · 日期：2026-12-02
> 这是在现有 OpenTake（Rust + Tauri 2）上的小幅补充，不是新的在线剪辑，也不是从零做的剪辑器。
> 许可仍是仓库根目录的 GPL-3.0-or-later。这里没有复制闭源 Pro 源码。

## 你怎么用

在自己的 Mac 上打开 OpenTake 桌面应用，不通过网页，也不通过 Skill。

1. 新建或打开一个工程。素材留在本机，不上传。
2. 在左侧「素材」里导入并整理文件（可用文件夹分类）。上面的「个人初剪」只显示素材名称。
3. **先走 AI 导演看片与讨论（只看不改时间线）**：点「先让 AI 导演看素材（只看不改）」（或在 Agent 面板顶部的「AI 导演流程」里操作）。
   - **第 1 步（看素材）**：只带素材 `mediaRef`、名称、时长与分类文件夹名（绝不暴露本机绝对路径），要求 AI 先调用 `get_media` 与 `inspect_media` 实看画面与语音转写，严禁调用任何修改时间线的工具，再提出 **Cozy Vlog** 或 **知识口播 / 教学** 的风格建议与分段叙事草案。顶部状态徽章会根据真实工具调用实时显示「待看片」或「已看片 · N 次抽帧/转写」。
   - **第 2 步（讨论定调）**：一键拍板风格（Cozy Vlog / 知识口播·教学）、细化「每集片头 + 3–5 分钟正片」分段单、明确留给手动精调的边界（本阶段仍不改时间线）。
   - **第 3 步（按段执行）**：必须先在左侧「本集分段」保存命名片段；选定具体分段后，发送带 `editScope: {"segmentId": "..."}` 的局部执行指令，只在该分段范围内剪辑，绝不整片重写。
   - **风格包预设与工具切换**：选定 **Cozy Vlog** 或 **知识口播 / 教学** 风格包后，工作台会自动同步默认剪辑工具（指针/剃刀与对应检查器页签），提供 4 个风格快捷工具按钮（如 Cozy Vlog 的音乐/叠化/暖调/氛围音效，或知识口播的剃刀+字幕/重点标题卡/人声响度/提示音效），并在 AI 提示词中自动注入该风格的优先/避免工具与参数建议；同时支持一键插入风格标题卡、套用字幕样式（强制 `respectProtectedFields: true` 跳过已锁定字段）、套用画面色调（仅作用于选中画面或当前分段）与套用切点叠化转场，均走现有单步撤销命令。
   - **跨集导演记忆**：在 AI 导演流程顶部可展开「跨集记忆」面板，将默认风格、系列固定偏好（片头范式、节奏分段、字幕视觉、人声配乐、手调边界）、单条跨集规则与「本集分段/风格快照」仅保存在本机 `localStorage`（自动脱敏剥离 `/Users/...`、`C:\...`、`file://` 等绝对路径，不上传云端）。新建或打开下一集工程时自动沿用系列默认风格，并可按开关将跨集记忆注入三阶段导演提示词（当前工程实看素材、`editScope.segmentId` 与 `protectedFields` 始终优先）。
   - **效果与音效预览目录**：在左侧「特效」页签可按分类（基础滤镜、Cozy Vlog 氛围、知识口播 / 教学）搜索并实时预览 GPU 滤镜（支持 10%–100% 强度与「对比原片」切换）、色调与羽化暗角，确认满意后再一键套用到所选画面片段或一键还原；在「音频 → 音效」页签可试听当前项目短音效、跨集全局音效库与内置风格参考提示音（Web Audio 实时试听），支持直接放播放头、导入本地音效、收藏到全局音效库，或将参考音效一键转交 AI 生成。
4. 手动自选顺序初剪：勾选要用的素材，用上下箭头排好顺序，可以写一句标题；在「放置起点」里选择「从第 0 帧新开轨道」或「接在某一段之后」，然后点「按这个顺序放到时间线」。
5. 顺序就是你勾选的顺序。手动初剪这一步不分析画面，不自动分类，也不挑选效果。图片或没有时长的素材按 5 秒计算，其余时长按项目帧率向零取整。
6. 点时间线上的标题。右侧可以改字体、字号、颜色、对齐、装饰，以及水平和垂直位置。预览沿用现有文字渲染。
7. 需要保住手调结果时，勾选「锁定字号」「锁定字体、颜色、对齐和装饰」或「锁定位置」。之后的自动修改会跳过这些项。你自己仍然可以改。
8. 用窗口顶部现有的保存和导出。保存后再打开，文字参数、命名片段和锁定仍然在。
9. 在左侧「本集分段」界面管理命名片段（底层调用 `upsertEpisodeSegment` / `removeEpisodeSegment`）：可新建、重命名、切换「片头 / 正片」角色、设置半开帧区间 `[startFrame, endFrame)`，并可一键用入出点选区、上一段结尾到时间线末尾或当前播放头填充范围。正片会给出 3 到 5 分钟的非强制建议提示，短片头不会被拒绝；相邻片段可首尾相接，重叠会被拒绝。
10. 有命名片段后，时间线上方会出现「本集分段导航」条：点任意片段即可把播放头跳到该段起点并在标尺标出 `[startFrame, endFrame)`；点「AI 改此段」会打开 Agent 对话并填入带 `editScope: {"segmentId": "..."}` 与当前导演风格的局部修改草稿。
11. 下一段初剪不要总从第 0 帧新开一条轨道。在「个人初剪」里选择「放置起点」接在某一段后时，`placeUserRoughCut` 带上 `afterSegmentId`，从该片段的结束帧继续，并尽量复用已有画面轨和声音轨。不选时仍是原来的新轨道、从第 0 帧开始。
12. 只导出一段时，可在片段行或时间线分段条点「导出此段」，或在导出对话框的「导出范围」里选择某一片段（给现有 `exportVideo` 加上 `segmentId`）。选「整条时间线」则不带 `segmentId` 导出全片。另有明确帧范围的保存命令仍用那个范围。
13. Agent 改时间线时要带 `editScope`，里面至少有 `segmentId`、`clipIds` 或 `trackIds` 之一。没有范围、又会新铺片段或改整条时间线的调用会被拒绝，并且不会留下改动。已经点名了片段或轨道的修改，不能再碰到范围外的内容。手动检查器不走这道门。Agent 改属性时默认尊重已经锁定的字段。搜索工具原有的 `scope` 仍表示搜索范围，不是这段剪辑范围。

自动修改包括 Agent 的 `set_clip_properties`，以及检查器里接受一条 AI 建议、智能重构图。它们现在带上“尊重锁定”。只改字号时不会把颜色、对齐和装饰重置掉。

## 已实现

- 沿用现有导入、时间线、预览、工程保存和导出命令。
- AI 导演三阶段流程（`DirectorWorkflowCard` + 个人初剪入口）：先实看原始素材（只看不改时间线）→ 讨论并拍板 Cozy Vlog / 知识口播风格与分段叙事 → 绑定命名分段按 `editScope.segmentId` 局部执行，实时显示看片抽帧/转写状态。
- 风格包完整预设与工具切换（`stylePacks.ts` + `stylePackActions.ts`）：Cozy Vlog 与知识口播 / 教学两套风格包，包含工作台工具自动同步与快捷切换、AI 优先/避免工具引导、以及一键标题卡/字幕样式（尊重锁定字段）/画面色调/切点叠化转场预设。
- 跨集导演记忆（`directorMemory.ts` + `directorMemoryStore.ts`）：本机跨工程保存默认风格、系列偏好、自定义规则与往集分段快照，写入与注入提示词前自动剥离本机绝对路径，支持开关控制、单条删除与一键清空。
- 效果与音效预览目录（`EffectCatalogTab.tsx` + `SoundLibraryTab.tsx`）：视觉效果支持分类筛选、原片对比、强度调节实时预览与一键套用/还原；音效支持项目音效与全局音效库试听、直接放播放头、收藏入库，以及风格参考提示音 Web Audio 实时试听与 AI 生成交接。
- 预览安全区参考线与所见即所得文字微调（`SafeAreaOverlay.tsx` + `TextTab.tsx`）：预览画布底部支持一键切换「YouTube 16:9 安全区 / YouTube 片尾 End Screen 参考线」（仅预览叠加，不渲入成片）；文字检查器新增字号 `− / +` 快捷步进、背景/阴影透明度滑块与 6 组一键 Vlog / 口播配色预设。
- 段落加锁、选区限定发 AI 与修改前后对比撤销（`timelineLockStore.ts` + `rangeLockedPatch.ts` + `TimelineSegmentStrip.tsx` + `DirectorWorkflowCard.tsx`）：支持在时间线分段条一键锁定/解锁已确认段落（拦截 AI 误改）、一键仅把当前选中片段或 I/O 选区上下文发给 AI（带 `editScope`），并在 AI 修改后显示新增/修改/删除统计与一键撤销条。
- 轨道头一键锁轨（前后端护栏）与素材初筛缩略图墙（`TrackHeaderColumn.tsx` + `editActions.ts` + `PersonalWorkbench.tsx`）：每条轨道头新增编辑锁按钮，同时拦截锁定轨道上的 AI 修改与手动移动/删减/裁切/切分/换片操作；个人初剪素材面板支持「列表 / 缩略图墙」视图切换、手动标记「稳镜头 / 晃动 / 片头候选 / B-roll」筛选，并可直接拖入时间轴触发槽位换片。
- 剪映 / CapCut 草稿 JSON 导出与分段无损拼接脚本（`jianyingDraft.ts` + `segmentConcatPlan.ts` + `ExportDialog.tsx`）：在导出对话框新增「剪映 / CapCut 草稿 (.json)」模式，支持按整条时间线或单个命名分段导出微秒时间轴 `draft_content.json`（仅导出工程 JSON，不复制原始媒体文件，未在第三方剪映客户端实测打开）；当存在 2 个及以上命名分段时，支持一键下载带 `ffprobe` 规格一致性校验的 `ffmpeg -f concat -safe 0 ... -c copy` 无损拼接脚本（`.sh`）。
- 拖拽槽位换镜头（`slotSwap.ts` + `TimelineContainer.tsx`）：按住 `Option/Alt` 拖拽（或开启时间线「槽位换片」开关后直接拖拽）同类型素材到已有镜头上，原地调用 `swapMedia` 保留原槽位时长与节奏点，不触发 AI。
- 文字/贴纸入场音效绑定 Cue Link（`cueLink.ts` + `CueLinkSection.tsx`）：在文字或图片/Lottie 贴纸检查器中可绑定项目音效自动对齐起点帧并通过 `linkGroupId` 随拖动同步移动，支持独立静音开关、重新对齐与解除绑定。
- 用户自选顺序的初剪命令 `placeUserRoughCut`，一次撤销；界面支持选择从第 0 帧新开轨道或接在上一段后面继续铺。
- 命名片段 `upsertEpisodeSegment` / `removeEpisodeSegment` 及完整片段管理界面（新建、编辑、删除、片头/正片角色、3–5 分钟正片提示、入出点/播放头/上一段末尾快捷填区间、时间线分段条定位、限定片段发给 AI 对话），保存在工程里。
- 导出对话框与片段行支持选择单段导出（`segmentId`）或整条时间线导出。
- Agent 编辑必须带目标范围，并且默认尊重字段锁定。
- 文字局部更新 `textStylePatch`。
- 字段锁定 `setProtectedFields`，自动编辑跳过锁定字段，保存后仍在。
- 中文界面文案。

## 未实现

- **后端 P0 引擎补齐（详见 [后端 P0 交接任务单](backend-p0-handoff.md)）**：
  - `TextStyle.lineHeight` 行距与 `Fill.cornerRadius` 圆角抗锯齿渲染（`opentake-domain` + `opentake-render` + `TextTab.tsx` 滑块，已在云端 Linux 跑通 `cargo test`）；
  - `EpisodeSegmentRole::Outro` 片尾角色与工程保存/重开往返测试（已在云端 Linux 跑通 `cargo test`）；
  - 轨道与段落持久化 `locked: bool` 后端硬锁，事务提交前拒绝修改并回滚（已在云端 Linux 跑通 `cargo test`）；
  - 分段内容哈希缓存、规格一致性校验/自动转码对齐与 FFmpeg `concat -c copy` 无损拼接（`crates/opentake-media/src/segment_concat.rs`）；
  - 导入期本地 FFmpeg 镜头切分与稳镜头/晃动分类引擎（`crates/opentake-media/src/screening.rs`）。
- 按效果类型自动选择。
- 教学整句、完整动作演示。
- 多机位。
- 剪映工程、口播、访谈时间线。
- 模型训练，或让程序理解私人素材内容。
- 新的品牌外观、账号和付费接口。

## 本轮未测，不能写成已经通过

- Mac 安装包、签名、公证。
- 在真实 Mac 上的点击、预览和导出。
- 4K HEVC 性能。
- 剪映能否打开导出的成片或工程。
- 云端 Linux 没有 Metal。现有合成器只启用 `wgsl` 和 `metal`。本轮在这台机器上运行 `cargo test -p opentake-render --test gpu_smoke`，五条合成测试都打印 `no suitable GPU adapter available` 后跳过。因此没有可解码的应用导出成片，不能把 GPU 导出说成已通过。

要在 Mac 上验收，需要一台可运行的 macOS 构建环境或用户明确同意后的本机操作。本轮不在用户的 Mac 上安装或写入。

## Mac 打包路线（2026-11-25 复核）

现有 `.github/workflows/release.yml` 能在 `macos-14` 上打出 ARM64 `.app` 和 `.dmg`，但只服务 `appergb/OpenTake` 的 tag 发布，并且要求 `TAURI_SIGNING_PRIVATE_KEY`。本 fork 不走这条发布流程，也不取签名密钥。

新增 `.github/workflows/mac-adhoc-test-bundle.yml` 只接受手动 `workflow_dispatch`。它在公开仓库的标准 `macos-14` 上做 ad-hoc 签名的 app 和 DMG，关闭 updater 产物，上传 Actions artifact，不创建 Release。本环境是 `x86_64-unknown-linux-gnu`，没有 macOS SDK，不能交叉产出 `.app`。这个 workflow 文件已准备好，但没有被触发。

本机 ffmpeg 可以编码并解码一份标注为 `OPENTAKE_SYNTHETIC_4K_HEVC_NOT_USER_MEDIA` 的 8 帧 3840×2160 HEVC。那只是合成探针，不是应用导入、预览或 GPU 导出。
