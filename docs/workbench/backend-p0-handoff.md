# 后端 P0 进阶能力交接任务单（需 Rust + FFmpeg 环境）

> 状态：implementation-backed · 分支：`cursor/personal-vlog-workbench-3933` · 日期：2026-12-06
> 目标环境：具备 `rustc` / `cargo` / `ffmpeg` 的开发机或云端环境（已在 Google Cloud Ubuntu 24.04 + `rustc 1.100.1` + `ffmpeg 6.1.1` 上逐批编译实测）。
> 关联文档：[个人 Mac 初剪工作台](personal-mac-workbench.md)

全部 5 项后端 P0 核心能力均已完成源码实现：
- **第 1 批（已在云端 Linux 跑通 `cargo test`）**：`TextStyle.lineHeight` + `Fill.cornerRadius` 渲染、`EpisodeSegmentRole::Outro`、轨道/段落持久硬锁 `locked: bool` 与事务回滚拦截。
- **第 2 批（待云端 Linux 跑 FFmpeg 实测）**：分段内容哈希缓存 + 规格一致性校验 & 自动对齐 + FFmpeg `concat -c copy` 无损拼接（`crates/opentake-media/src/segment_concat.rs`）、本地 FFmpeg 镜头切分与晃动检测（`crates/opentake-media/src/screening.rs`）。

---

## 1. `TextStyle` 扩展行距与背景圆角渲染
- **涉及模块**：
  - `crates/opentake-domain/src/clip.rs`（`TextStyle` / `TextStylePatch` 新增 `#[serde(default)] pub line_height: Option<f32>`、`Fill.corner_radius: Option<f32>`，确保旧工程 JSON 兼容反序列化）
  - `crates/opentake-render/` 文字栅格化路径（应用行距倍率与背景圆角半径）
  - `web/src/lib/types.ts` & `web/src/components/inspector/TextTab.tsx`（接入两个滑块，走 `textStylePatch`）
- **验收**：`cargo test -p opentake-domain --test wire_schema`、工程 roundtrip 测试、预览栅格化单测。

## 2. `EpisodeSegmentRole::Outro`（片尾角色）
- **涉及模块**：
  - `crates/opentake-domain/src/timeline.rs`：`EpisodeSegmentRole` 增加 `Outro`（`#[serde(rename = "outro")]`）
  - `web/src/lib/types.ts`、`web/src/lib/episodeSegments.ts`、`web/src/components/media/EpisodeSegmentManager.tsx`：角色下拉增加「片尾」与默认命名。
- **验收**：`crates/opentake-project/tests/roundtrip.rs` 新增 `Outro` 保存重开测试 + `npm --prefix web test`。

## 3. 分段独立渲染缓存 + 整片导出自动规格对齐 & FFmpeg `concat -c copy` 无损拼接
- **涉及模块**：
  - `src-tauri/src/export.rs` & `crates/opentake-render/`：
    1. 为每个 `EpisodeSegment` 计算内容哈希（覆盖该段内 clip、effects、grade、text、audio 参数），命中缓存则跳过重渲，修改单段仅重渲该段；
    2. 整片导出时校验各段分辨率、帧率、像素格式、时间基与音频采样率，不一致时自动转码对齐到统一中间规格；
    3. 所有分段规格一致后，使用 FFmpeg concat demuxer（`-f concat -safe 0 -i list.txt -c copy`）执行无损拼接并做音画时长漂移校验。
- **验收**：合成多段测试夹具的集成导出测试，用 `ffprobe` 验证输出编码规格一致、总时长等于各段之和且音画零漂移。

## 4. 后端硬锁轨道与段落（持久化 `locked` 字段）
- **涉及模块**：
  - `crates/opentake-domain/src/timeline.rs`：`Track` 与 `EpisodeSegment` 新增 `#[serde(default)] pub locked: bool`
  - `crates/opentake-ops/src/command.rs` & `crates/opentake-ops/src/ai_scope.rs`：任何修改触及 `locked == true` 的轨道或段落时，在事务提交前拒绝并回滚（无论来自 Agent 还是误操作）
  - `web/src/store/timelineLockStore.ts` 改为镜像后端字段并通过 `setTrackProps` / `upsertEpisodeSegment` 持久化。
- **验收**：`crates/opentake-ops` 单测覆盖锁定轨道/段落拒绝修改并回滚 + 工程保存重开保留锁状态。

## 5. 导入期本地自动镜头切分与画面稳定度检测
- **涉及模块**：
  - `crates/opentake-media/` & `src-tauri/src/media.rs`：
    1. 后台低优先级分析任务（可取消、切工程自动中止）：基于 FFmpeg `scdet` / 帧差检测镜头切分点，并复用现有光流/运动估计产出每段稳定度评分（标记 `steady` / `shaky`）；
    2. 结果写入媒体元数据缓存，前端 `PersonalWorkbench` 直接读取自动标签（允许用户手动覆盖）。
- **验收**：合成稳镜头与抖动探针视频单测，验证分类准确且不阻塞导入与播放主线程。
