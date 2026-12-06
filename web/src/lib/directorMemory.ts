/**
 * Bounded, privacy-sanitized Cross-Episode Director Memory codec and prompt
 * formatter.
 *
 * Stores recurring creator style/narrative preferences and lightweight episode
 * structure summaries across `.opentake` projects on the local machine.
 * Absolute host file paths (`/Users/...`, `/Volumes/...`, `C:\...`, `file://`)
 * are scrubbed before persistence and before prompt injection.
 */

import { formatSegmentRangeSummary, orderedEpisodeSegments } from "./episodeSegments";
import { isConcreteStylePackId, type StylePackId } from "./stylePacks";
import type { Timeline } from "./types";

export const DIRECTOR_MEMORY_STORAGE_KEY = "opentake.directorMemory.v1";

export const MAX_DIRECTOR_MEMORY_NOTES = 20;
export const MAX_DIRECTOR_MEMORY_EPISODES = 12;
export const MAX_DIRECTOR_MEMORY_TEXT_CHARS = 200;
export const MAX_DIRECTOR_EPISODE_LABEL_CHARS = 80;

export type DirectorMemoryCategory = "intro" | "pacing" | "visual" | "audio" | "guardrail";

export interface DirectorSeriesProfile {
  introFormula: string;
  pacingRule: string;
  subtitleAndVisualRule: string;
  audioAndBgmRule: string;
  manualPolishBoundary: string;
}

export interface DirectorMemoryEntry {
  id: string;
  category: DirectorMemoryCategory;
  text: string;
  updatedAt: number;
}

export interface EpisodeDirectorSummary {
  id: string;
  episodeLabel: string;
  styleId: StylePackId | null;
  segmentSummary: string;
  takeaway: string;
  savedAt: number;
}

export interface DirectorMemorySnapshot {
  version: 1;
  preferredStyleId: StylePackId | null;
  includeInPrompts: boolean;
  autoSwitchWorkspaceTools: boolean;
  seriesProfile: DirectorSeriesProfile;
  notes: DirectorMemoryEntry[];
  recentEpisodes: EpisodeDirectorSummary[];
}

const VALID_CATEGORIES = new Set<DirectorMemoryCategory>([
  "intro",
  "pacing",
  "visual",
  "audio",
  "guardrail",
]);

const HOST_PATH_PATTERNS: readonly RegExp[] = [
  /file:\/\/[^\s,;，；)]+/gi,
  /(?:\/(?:Users|home|Volumes|private|var\/folders|tmp|opt|etc|Applications))\/[^\s,;，；)]+/gi,
  /[A-Za-z]:\\[^\s,;，；)]+/g,
];

export function emptySeriesProfile(): DirectorSeriesProfile {
  return {
    introFormula: "",
    pacingRule: "",
    subtitleAndVisualRule: "",
    audioAndBgmRule: "",
    manualPolishBoundary: "",
  };
}

export function emptyDirectorMemorySnapshot(): DirectorMemorySnapshot {
  return {
    version: 1,
    preferredStyleId: null,
    includeInPrompts: true,
    autoSwitchWorkspaceTools: true,
    seriesProfile: emptySeriesProfile(),
    notes: [],
    recentEpisodes: [],
  };
}

/** Collapse control characters, scrub local filesystem paths, and enforce length bounds. */
export function sanitizeMemoryText(
  raw: unknown,
  maxChars: number = MAX_DIRECTOR_MEMORY_TEXT_CHARS,
): string {
  if (typeof raw !== "string") return "";
  let cleaned = raw.replace(/[\r\n\t\0]+/g, " ").replace(/\s+/g, " ").trim();
  for (const pattern of HOST_PATH_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[local-path]");
  }
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  return cleaned.length > maxChars ? cleaned.slice(0, maxChars).trim() : cleaned;
}

/** Extract only the safe project basename (never parent directories) for episode memory. */
export function deriveSafeEpisodeLabel(
  projectPath: string | null | undefined,
  fallbackLabel: string,
): string {
  if (typeof projectPath === "string" && projectPath.trim().length > 0) {
    const trimmed = projectPath.trim().replace(/[\\/]+$/, "");
    const lastSegment = trimmed.split(/[\\/]/).filter(Boolean).pop() ?? "";
    const withoutExt = lastSegment.replace(/\.opentake$/i, "");
    const safe = sanitizeMemoryText(withoutExt, MAX_DIRECTOR_EPISODE_LABEL_CHARS);
    if (safe.length > 0 && safe !== "[local-path]") return safe;
  }
  return sanitizeMemoryText(fallbackLabel, MAX_DIRECTOR_EPISODE_LABEL_CHARS) || "Untitled Episode";
}

function validTimestamp(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

/** Fail-closed schema decoder for localStorage cross-episode director memory. */
export function decodeDirectorMemory(raw: string | null): DirectorMemorySnapshot {
  const fallback = emptyDirectorMemorySnapshot();
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<DirectorMemorySnapshot> | null;
    if (!parsed || typeof parsed !== "object") return fallback;

    const preferredStyleId =
      typeof parsed.preferredStyleId === "string" && isConcreteStylePackId(parsed.preferredStyleId)
        ? parsed.preferredStyleId
        : null;
    const includeInPrompts =
      typeof parsed.includeInPrompts === "boolean" ? parsed.includeInPrompts : true;
    const autoSwitchWorkspaceTools =
      typeof parsed.autoSwitchWorkspaceTools === "boolean"
        ? parsed.autoSwitchWorkspaceTools
        : true;

    const rawProfile =
      parsed.seriesProfile && typeof parsed.seriesProfile === "object"
        ? (parsed.seriesProfile as Partial<DirectorSeriesProfile>)
        : {};
    const seriesProfile: DirectorSeriesProfile = {
      introFormula: sanitizeMemoryText(rawProfile.introFormula),
      pacingRule: sanitizeMemoryText(rawProfile.pacingRule),
      subtitleAndVisualRule: sanitizeMemoryText(rawProfile.subtitleAndVisualRule),
      audioAndBgmRule: sanitizeMemoryText(rawProfile.audioAndBgmRule),
      manualPolishBoundary: sanitizeMemoryText(rawProfile.manualPolishBoundary),
    };

    const notes: DirectorMemoryEntry[] = [];
    const seenNoteIds = new Set<string>();
    if (Array.isArray(parsed.notes)) {
      for (const candidate of parsed.notes) {
        if (notes.length >= MAX_DIRECTOR_MEMORY_NOTES) break;
        if (!candidate || typeof candidate !== "object") continue;
        const item = candidate as Partial<DirectorMemoryEntry>;
        const id = sanitizeMemoryText(item.id, 64);
        const text = sanitizeMemoryText(item.text);
        if (
          !id ||
          !text ||
          seenNoteIds.has(id) ||
          typeof item.category !== "string" ||
          !VALID_CATEGORIES.has(item.category as DirectorMemoryCategory)
        ) {
          continue;
        }
        seenNoteIds.add(id);
        notes.push({
          id,
          category: item.category as DirectorMemoryCategory,
          text,
          updatedAt: validTimestamp(item.updatedAt),
        });
      }
    }

    const recentEpisodes: EpisodeDirectorSummary[] = [];
    const seenEpisodeIds = new Set<string>();
    if (Array.isArray(parsed.recentEpisodes)) {
      for (const candidate of parsed.recentEpisodes) {
        if (recentEpisodes.length >= MAX_DIRECTOR_MEMORY_EPISODES) break;
        if (!candidate || typeof candidate !== "object") continue;
        const item = candidate as Partial<EpisodeDirectorSummary>;
        const id = sanitizeMemoryText(item.id, 64);
        const episodeLabel = sanitizeMemoryText(item.episodeLabel, MAX_DIRECTOR_EPISODE_LABEL_CHARS);
        if (!id || !episodeLabel || seenEpisodeIds.has(id)) continue;
        seenEpisodeIds.add(id);
        const styleId =
          typeof item.styleId === "string" && isConcreteStylePackId(item.styleId)
            ? item.styleId
            : null;
        recentEpisodes.push({
          id,
          episodeLabel,
          styleId,
          segmentSummary: sanitizeMemoryText(item.segmentSummary),
          takeaway: sanitizeMemoryText(item.takeaway),
          savedAt: validTimestamp(item.savedAt),
        });
      }
    }

    return {
      version: 1,
      preferredStyleId,
      includeInPrompts,
      autoSwitchWorkspaceTools,
      seriesProfile,
      notes,
      recentEpisodes,
    };
  } catch {
    return fallback;
  }
}

export function countDirectorMemoryItems(snapshot: DirectorMemorySnapshot): number {
  const profileCount = Object.values(snapshot.seriesProfile).filter((v) => v.trim().length > 0).length;
  return (
    (snapshot.preferredStyleId ? 1 : 0) +
    profileCount +
    snapshot.notes.length +
    snapshot.recentEpisodes.length
  );
}

export function hasDirectorMemoryContent(snapshot: DirectorMemorySnapshot): boolean {
  return countDirectorMemoryItems(snapshot) > 0;
}

export function summarizeTimelineSegmentsForMemory(
  timeline: Pick<Timeline, "fps" | "episodeSegments">,
  locale: "zh-CN" | "en" = "zh-CN",
): string {
  const ordered = orderedEpisodeSegments(timeline);
  if (ordered.length === 0) {
    return locale === "en" ? "No named segments saved yet" : "尚未保存命名分段";
  }
  const parts = ordered.slice(0, 6).map((segment) => {
    const roleLabel =
      locale === "en"
        ? segment.role === "intro"
          ? "Intro"
          : segment.role === "outro"
            ? "Outro"
            : "Main"
        : segment.role === "intro"
          ? "片头"
          : segment.role === "outro"
            ? "片尾"
            : "正片";
    return `${roleLabel}「${segment.name}」(${formatSegmentRangeSummary(segment, timeline.fps)})`;
  });
  const suffix = ordered.length > 6 ? (locale === "en" ? ` +${ordered.length - 6} more` : ` 等共 ${ordered.length} 段`) : "";
  return sanitizeMemoryText(`${parts.join("；")}${suffix}`, MAX_DIRECTOR_MEMORY_TEXT_CHARS);
}

function styleDisplayName(styleId: StylePackId, locale: "zh-CN" | "en"): string {
  if (locale === "en") {
    return styleId === "cozyVlog" ? "Cozy Vlog" : "Knowledge / Talking-Head";
  }
  return styleId === "cozyVlog" ? "Cozy Vlog（温暖日常）" : "知识口播 / 教学";
}

function categoryDisplayName(category: DirectorMemoryCategory, locale: "zh-CN" | "en"): string {
  if (locale === "en") {
    switch (category) {
      case "intro":
        return "Intro";
      case "pacing":
        return "Pacing";
      case "visual":
        return "Visual/Captions";
      case "audio":
        return "Audio/BGM";
      case "guardrail":
        return "Guardrail";
    }
  }
  switch (category) {
    case "intro":
      return "片头";
    case "pacing":
      return "节奏";
    case "visual":
      return "字幕/视觉";
    case "audio":
      return "声音/配乐";
    case "guardrail":
      return "AI 禁区";
  }
}

/**
 * Format active Cross-Episode Director Memory lines for Stage 1 / 2 / 3 prompts.
 * Returns `[]` when memory is disabled or empty.
 */
export function buildDirectorMemoryPromptLines(
  snapshot: DirectorMemorySnapshot | null | undefined,
  locale: "zh-CN" | "en" = "zh-CN",
): string[] {
  if (!snapshot || !snapshot.includeInPrompts || !hasDirectorMemoryContent(snapshot)) {
    return [];
  }

  const lines: string[] = [];
  if (locale === "en") {
    lines.push("[Cross-Episode Director Memory (Series Continuity Preferences)]");
    if (snapshot.preferredStyleId) {
      lines.push(`- Series default style: ${styleDisplayName(snapshot.preferredStyleId, locale)}`);
    }
    if (snapshot.seriesProfile.introFormula) {
      lines.push(`- Intro formula: ${snapshot.seriesProfile.introFormula}`);
    }
    if (snapshot.seriesProfile.pacingRule) {
      lines.push(`- Pacing & segments: ${snapshot.seriesProfile.pacingRule}`);
    }
    if (snapshot.seriesProfile.subtitleAndVisualRule) {
      lines.push(`- Captions & visual: ${snapshot.seriesProfile.subtitleAndVisualRule}`);
    }
    if (snapshot.seriesProfile.audioAndBgmRule) {
      lines.push(`- Voice & BGM: ${snapshot.seriesProfile.audioAndBgmRule}`);
    }
    if (snapshot.seriesProfile.manualPolishBoundary) {
      lines.push(`- Manual-polish boundary: ${snapshot.seriesProfile.manualPolishBoundary}`);
    }
    for (const note of snapshot.notes.slice(0, 8)) {
      lines.push(`- [${categoryDisplayName(note.category, locale)}] ${note.text}`);
    }
    for (const ep of snapshot.recentEpisodes.slice(0, 3)) {
      const stylePart = ep.styleId ? ` · ${styleDisplayName(ep.styleId, locale)}` : "";
      const takePart = ep.takeaway ? ` · Note: ${ep.takeaway}` : "";
      lines.push(`- Past episode (${ep.episodeLabel}${stylePart}): ${ep.segmentSummary}${takePart}`);
    }
    lines.push(
      "Priority rule: Cross-episode memory guides continuity, while the current project's inspected raw media, explicit editScope.segmentId, and locked fields always take precedence.",
    );
    return lines;
  }

  lines.push("【跨集导演记忆（往集延续偏好）】");
  if (snapshot.preferredStyleId) {
    lines.push(`- 系列默认风格：${styleDisplayName(snapshot.preferredStyleId, locale)}`);
  }
  if (snapshot.seriesProfile.introFormula) {
    lines.push(`- 片头固定范式：${snapshot.seriesProfile.introFormula}`);
  }
  if (snapshot.seriesProfile.pacingRule) {
    lines.push(`- 节奏与分段习惯：${snapshot.seriesProfile.pacingRule}`);
  }
  if (snapshot.seriesProfile.subtitleAndVisualRule) {
    lines.push(`- 字幕与视觉习惯：${snapshot.seriesProfile.subtitleAndVisualRule}`);
  }
  if (snapshot.seriesProfile.audioAndBgmRule) {
    lines.push(`- 人声与配乐习惯：${snapshot.seriesProfile.audioAndBgmRule}`);
  }
  if (snapshot.seriesProfile.manualPolishBoundary) {
    lines.push(`- AI 禁区 / 手调边界：${snapshot.seriesProfile.manualPolishBoundary}`);
  }
  for (const note of snapshot.notes.slice(0, 8)) {
    lines.push(`- [${categoryDisplayName(note.category, locale)}] ${note.text}`);
  }
  for (const ep of snapshot.recentEpisodes.slice(0, 3)) {
    const stylePart = ep.styleId ? ` · ${styleDisplayName(ep.styleId, locale)}` : "";
    const takePart = ep.takeaway ? ` · 复盘：${ep.takeaway}` : "";
    lines.push(`- 往集参考（${ep.episodeLabel}${stylePart}）：${ep.segmentSummary}${takePart}`);
  }
  lines.push(
    "优先级约定：跨集记忆仅作系列风格与结构延续参考；当前工程的实际素材（inspect_media）、本集命名分段范围（editScope.segmentId）与已锁定字段（protectedFields）优先级最高。",
  );
  return lines;
}
