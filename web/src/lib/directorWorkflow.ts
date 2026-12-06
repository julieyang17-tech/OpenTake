/**
 * Pure AI Director workflow helpers: inspect raw media first (read-only),
 * align on Cozy Vlog vs Knowledge / Talking-Head style & episode narrative
 * (intro + 3–5 min main segments), then hand off to a strictly scoped
 * `editScope.segmentId` execution turn.
 *
 * Host filesystem paths (`item.path`, `item.proxyPath`, `item.thumbnail`) are
 * never included in generated prompts.
 */

import {
  buildDirectorMemoryPromptLines,
  type DirectorMemorySnapshot,
} from "./directorMemory";
import { formatSegmentRangeSummary } from "./episodeSegments";
import { buildStylePackPromptGuidance } from "./stylePacks";
import type { ChatMessage, EpisodeSegment, MediaFolder, MediaItem } from "./types";

export type DirectorStyleId = "auto" | "cozyVlog" | "knowledgeTalkingHead";
export type DirectorMediaScope = "all" | "selected";
export type DirectorStage = "watch" | "discuss" | "execute";
export type DirectorDiscussionPreset =
  | "confirmCozyVlog"
  | "confirmKnowledge"
  | "splitIntroAndMain"
  | "keepManualPolish";

export interface DirectorInspectionState {
  inspectedCount: number;
  mediaCatalogRead: boolean;
  mutatingToolCount: number;
  hasAssistantReply: boolean;
}

const INSPECTION_TOOL_NAMES = new Set([
  "inspect_media",
  "get_transcript",
  "search_media",
]);

const MUTATING_TOOL_NAMES = new Set([
  "add_clips",
  "insert_clips",
  "remove_clips",
  "remove_tracks",
  "move_clips",
  "set_clip_properties",
  "set_keyframes",
  "split_clip",
  "ripple_delete_ranges",
  "add_texts",
  "add_captions",
  "set_color_grade",
  "chroma_key",
  "set_mask",
  "apply_effect",
]);

/** Filter project media to ready, non-missing raw assets the Director can inspect. */
export function inspectableRawMedia(items: readonly MediaItem[]): MediaItem[] {
  return items.filter(
    (item) =>
      !item.missing &&
      item.type !== "text" &&
      item.generationStatus !== "generating" &&
      item.generationStatus !== "downloading" &&
      item.generationStatus !== "failed" &&
      item.generationStatus !== "cancelled",
  );
}

/** Resolve which raw assets are included in the Director's review pass. */
export function resolveDirectorTargetMedia(
  items: readonly MediaItem[],
  scope: DirectorMediaScope,
  selectedIds: ReadonlySet<string>,
): MediaItem[] {
  const ready = inspectableRawMedia(items);
  if (scope === "all") return ready;
  return ready.filter((item) => selectedIds.has(item.id));
}

/** Resolve nested folder names (e.g. "B-Roll / 咖啡") with cycle protection. */
export function folderPathLabel(
  folderId: string | null | undefined,
  folders: readonly MediaFolder[],
): string | null {
  if (!folderId) return null;
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const trail: string[] = [];
  const visited = new Set<string>();
  let currentId: string | null | undefined = folderId;
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const folder = byId.get(currentId);
    if (!folder) break;
    const trimmed = folder.name.trim();
    if (trimmed) trail.unshift(trimmed);
    currentId = folder.parentFolderId;
  }
  return trail.length > 0 ? trail.join(" / ") : null;
}

/** Inspect session messages to verify whether the AI actually watched raw media. */
export function deriveDirectorInspectionState(
  messages: readonly ChatMessage[],
): DirectorInspectionState {
  let inspectedCount = 0;
  let mediaCatalogRead = false;
  let mutatingToolCount = 0;
  let hasAssistantReply = false;

  for (const message of messages) {
    if (message.role !== "assistant") continue;
    if (message.blocks !== undefined) {
      for (const block of message.blocks) {
        if (block.type === "text" && block.text.trim().length > 0) {
          hasAssistantReply = true;
        } else if (block.type === "toolUse") {
          if (block.name === "get_media") mediaCatalogRead = true;
          if (INSPECTION_TOOL_NAMES.has(block.name)) inspectedCount += 1;
          if (MUTATING_TOOL_NAMES.has(block.name)) mutatingToolCount += 1;
        }
      }
    } else {
      if (message.content.trim().length > 0) hasAssistantReply = true;
      for (const call of message.toolCalls) {
        if (call.name === "get_media") mediaCatalogRead = true;
        if (INSPECTION_TOOL_NAMES.has(call.name)) inspectedCount += 1;
        if (MUTATING_TOOL_NAMES.has(call.name)) mutatingToolCount += 1;
      }
    }
  }

  return {
    inspectedCount,
    mediaCatalogRead,
    mutatingToolCount,
    hasAssistantReply,
  };
}

function styleLabel(styleHint: DirectorStyleId, locale: "zh-CN" | "en"): string {
  if (locale === "en") {
    if (styleHint === "cozyVlog") return "Cozy Vlog (warm daily storytelling)";
    if (styleHint === "knowledgeTalkingHead") return "Knowledge / Talking-Head (clear structured explanation)";
    return "Auto-recommend between Cozy Vlog and Knowledge / Talking-Head based on the raw footage";
  }
  if (styleHint === "cozyVlog") return "Cozy Vlog（温暖日常记录）";
  if (styleHint === "knowledgeTalkingHead") return "知识口播 / 教学（观点清晰、结构递进）";
  return "先看素材，再在「Cozy Vlog」与「知识口播 / 教学」之间判断推荐";
}

function formatDurationSeconds(duration: number): string {
  const safe = Number.isFinite(duration) && duration > 0 ? Math.round(duration * 10) / 10 : 0;
  return `${safe}s`;
}

/** Stage 1: read-only Director review of raw media before any timeline edits. */
export function buildDirectorWatchPrompt(options: {
  media: readonly MediaItem[];
  folders: readonly MediaFolder[];
  styleHint: DirectorStyleId;
  episodeNote: string;
  memory?: DirectorMemorySnapshot | null;
  locale?: "zh-CN" | "en";
}): string {
  const locale = options.locale ?? "zh-CN";
  const note = options.episodeNote.trim();
  const stylePackLines = buildStylePackPromptGuidance(options.styleHint, locale);
  const memoryLines = buildDirectorMemoryPromptLines(options.memory, locale);
  const assetLines = options.media.map((item) => {
    const folder = folderPathLabel(item.folderId, options.folders);
    if (locale === "en") {
      return `- [mediaRef: ${item.id}] ${item.name} (type: ${item.type}, duration: ${formatDurationSeconds(item.duration)}, audio: ${item.hasAudio ? "yes" : "no"}${folder ? `, folder: ${folder}` : ""})`;
    }
    return `- [mediaRef: ${item.id}] ${item.name}（类型：${item.type}，时长：${formatDurationSeconds(item.duration)}，含音轨：${item.hasAudio ? "是" : "否"}${folder ? `，分类：${folder}` : ""}）`;
  });

  if (locale === "en") {
    return [
      "[Director Stage 1 · Watch Raw Footage First · Read-Only]",
      "Act as my video director first. Inspect the actual raw media before proposing style and narrative.",
      `Style direction preference: ${styleLabel(options.styleHint, locale)}.`,
      ...(note ? [`Episode topic / notes: ${note}`] : []),
      ...(stylePackLines.length > 0 ? ["", ...stylePackLines] : []),
      ...(memoryLines.length > 0 ? ["", ...memoryLines] : []),
      "",
      "Target raw media:",
      ...assetLines,
      "",
      "Strict rules for this turn:",
      "1. Call get_media and inspect_media (use overview=true on videos for storyboard frames and speech transcript; inspect audio/images too). Never guess footage content from filenames.",
      "2. DO NOT mutate the timeline in this turn: do not call add_clips, insert_clips, remove_clips, move_clips, split_clip, ripple_delete_ranges, add_texts, or add_captions.",
      "3. Report back with:",
      "   - Raw footage inventory (what is actually seen/spoken, best moments, retakes/filler to cut);",
      "   - Recommended style (Cozy Vlog vs Knowledge / Talking-Head, pacing, voice vs BGM balance, caption density);",
      "   - Narrative breakdown: lock the episode Intro (intro) first, then split Main sections (main) into 3–5 minute parts with candidate mediaRefs for each part;",
      "   - 1–2 focused questions for me to confirm before any editing starts.",
    ].join("\n");
  }

  return [
    "【AI 导演阶段 1 · 先看原始素材 · 只看不改时间线】",
    "请你先当本集导演，先实际查看原始素材，再提出风格与叙事方案。",
    `风格倾向：${styleLabel(options.styleHint, locale)}。`,
    ...(note ? [`本集主题/补充说明：${note}`] : []),
    ...(stylePackLines.length > 0 ? ["", ...stylePackLines] : []),
    ...(memoryLines.length > 0 ? ["", ...memoryLines] : []),
    "",
    "本轮待看原始素材：",
    ...assetLines,
    "",
    "本轮严格规则：",
    "1. 请先调用 get_media 与 inspect_media（视频优先带 overview=true 看故事板抽帧与语音转写，音频看转写，图片看画面），逐条确认真实画面与说话内容，绝不要只凭文件名猜测。",
    "2. 本轮只看片与讨论方案，严禁改动时间线：不要调用 add_clips、insert_clips、remove_clips、move_clips、split_clip、ripple_delete_ranges、add_texts、add_captions 等任何写入工具。",
    "3. 看完后请按以下结构给我提案：",
    "   - 素材实看盘点：每条素材实际拍了什么/说了什么、亮点镜头与明显口误/废段；",
    "   - 风格建议：在「Cozy Vlog」与「知识口播 / 教学」中给出推荐与理由（含节奏、人声/环境声/BGM 比例、字幕密度）；",
    "   - 分段叙事草案：按「先锁定每集片头（intro），再按 3–5 分钟一段拆正片（main）」给出每段核心内容与拟用 mediaRef 顺序；",
    "   - 待我拍板的 1–2 个关键问题（等我确认后再进入分段剪辑）。",
  ].join("\n");
}

/** Stage 2: align on style and segment narrative while keeping the timeline read-only. */
export function buildDirectorDiscussPrompt(options: {
  preset: DirectorDiscussionPreset;
  styleHint: DirectorStyleId;
  episodeNote: string;
  memory?: DirectorMemorySnapshot | null;
  locale?: "zh-CN" | "en";
}): string {
  const locale = options.locale ?? "zh-CN";
  const note = options.episodeNote.trim();
  const stylePackLines = buildStylePackPromptGuidance(options.styleHint, locale);
  const memoryLines = buildDirectorMemoryPromptLines(options.memory, locale);

  if (locale === "en") {
    const body =
      options.preset === "confirmCozyVlog"
        ? "Let's lock the style as Cozy Vlog (warm pacing, natural ambience/light BGM breathing room, understated captions). Update the intro + 3–5 min main segment plan accordingly."
        : options.preset === "confirmKnowledge"
          ? "Let's lock the style as Knowledge / Talking-Head (hook/thesis first, speech track as timing spine, clear section pacing and B-roll support). Update the intro + 3–5 min main segment plan accordingly."
          : options.preset === "splitIntroAndMain"
            ? "Please refine the episode outline into concrete named segments: lock the Intro (intro) hook first, then split Main sections (main) into 3–5 minute parts with suggested mediaRefs and target durations."
            : "Please mark which mid-stage tasks AI should handle per segment (rough cut, pacing cuts, base captions/transitions) vs simple late-stage tweaks I will polish manually in the inspector (font size/color/position, small SFX/BGM tweaks) to save quota.";
    return [
      "[Director Stage 2 · Style & Narrative Alignment · Read-Only]",
      body,
      ...(note ? [`Episode note: ${note}`] : []),
      ...(stylePackLines.length > 0 ? ["", ...stylePackLines] : []),
      ...(memoryLines.length > 0 ? ["", ...memoryLines] : []),
      "Keep the timeline unchanged in this turn — wait until I save the named segment and ask you to edit that exact segment.",
    ].join("\n");
  }

  const body =
    options.preset === "confirmCozyVlog"
      ? "风格方向先定为「Cozy Vlog（温暖生活记录）」：保留自然呼吸感、环境声与轻 BGM 留白，字幕克制。请按这个方向细化本集片头与正片叙事。"
      : options.preset === "confirmKnowledge"
        ? "风格方向先定为「知识口播 / 教学」：观点/结论先行、以口播音轨做节奏骨架、配合重点字幕与 B-roll。请按这个方向细化本集片头与正片叙事。"
        : options.preset === "splitIntroAndMain"
          ? "请把本集叙事细化为清晰的分段清单：先定「每集片头（intro）」的钩子与时长，再把正片按 3–5 分钟一段拆成「正片 1 / 正片 2…（main）」，列出每段拟用 mediaRef 和顺序。"
          : "请明确分工：中期粗剪、去口误/气口、转场与基础字幕交给 AI 按分段做；后期简单的字号/位置/颜色/音量与局部音效微调留给我自己在工作台手动改（不耗 AI 额度）。";

  return [
    "【AI 导演阶段 2 · 风格与叙事拍板 · 仍不改时间线】",
    body,
    ...(note ? [`补充说明：${note}`] : []),
    ...(stylePackLines.length > 0 ? ["", ...stylePackLines] : []),
    ...(memoryLines.length > 0 ? ["", ...memoryLines] : []),
    "本轮仍不要修改时间线，等我在左侧「本集分段」锁好片头/正片范围后再按指定分段开工。",
  ].join("\n");
}

/** Stage 3: strictly scoped segment execution respecting `editScope` and field locks. */
export function buildDirectorScopedExecutePrompt(options: {
  segment: EpisodeSegment;
  fps: number;
  styleHint: DirectorStyleId;
  episodeNote: string;
  memory?: DirectorMemorySnapshot | null;
  locale?: "zh-CN" | "en";
}): string {
  const locale = options.locale ?? "zh-CN";
  const note = options.episodeNote.trim();
  const rangeSummary = formatSegmentRangeSummary(options.segment, options.fps);
  const stylePackLines = buildStylePackPromptGuidance(options.styleHint, locale);
  const memoryLines = buildDirectorMemoryPromptLines(options.memory, locale);

  if (locale === "en") {
    return [
      `[Director Stage 3 · Scoped Segment Edit · segmentId: ${options.segment.id}]`,
      `Edit ONLY segment “${options.segment.name}” (role: ${options.segment.role}, segmentId: ${options.segment.id}, range: ${rangeSummary}).`,
      `Agreed style: ${styleLabel(options.styleHint, locale)}.`,
      ...(note ? [`Episode note: ${note}`] : []),
      ...(stylePackLines.length > 0 ? ["", ...stylePackLines] : []),
      ...(memoryLines.length > 0 ? ["", ...memoryLines] : []),
      `Always pass editScope: {"segmentId": "${options.segment.id}"} on every timeline-editing tool call.`,
      "Never modify anything outside this segment, never rewrite the whole timeline, respect all locked manual fields, and leave simple visual/BGM tweaks for manual polishing: ",
    ].join("\n");
  }

  return [
    `【AI 导演阶段 3 · 限定分段执行 · segmentId: ${options.segment.id}】`,
    `请只修改片段「${options.segment.name}」（角色：${options.segment.role === "intro" ? "片头" : options.segment.role === "outro" ? "片尾" : "正片"}，segmentId: ${options.segment.id}，范围：${rangeSummary}）。`,
    `沿用已讨论风格：${styleLabel(options.styleHint, locale)}。`,
    ...(note ? [`本集备忘：${note}`] : []),
    ...(stylePackLines.length > 0 ? ["", ...stylePackLines] : []),
    ...(memoryLines.length > 0 ? ["", ...memoryLines] : []),
    `调用编辑工具时务必带上 editScope: {"segmentId": "${options.segment.id}"}，严禁改动范围外内容或重写整条时间线，尊重已锁定字段，简单样式/位置/音量微调留给我手动完成：`,
  ].join("\n");
}
