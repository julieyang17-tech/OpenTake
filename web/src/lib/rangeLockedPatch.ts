/**
 * Range-Locked AI Patch prompt builder + lightweight Before/After timeline
 * snapshot diff for verifying AI edits and triggering one-click Undo.
 */

import {
  buildDirectorMemoryPromptLines,
  type DirectorMemorySnapshot,
} from "./directorMemory";
import type { DirectorStyleId } from "./directorWorkflow";
import { formatSegmentRangeSummary, orderedEpisodeSegments } from "./episodeSegments";
import { formatTimecode } from "./geometry";
import { buildStylePackPromptGuidance } from "./stylePacks";
import { validRange, type TimelineRange } from "./timelineRange";
import type { Clip, EpisodeSegment, Timeline } from "./types";

export type RangeLockedPromptResult =
  | { ok: true; prompt: string; scopeSummary: string }
  | { ok: false; reason: "empty" | "locked"; lockedSegmentNames?: string[] };

function clipOverlapsRange(clip: Clip, startFrame: number, endFrame: number): boolean {
  const clipEnd = clip.startFrame + clip.durationFrames;
  return clip.startFrame < endFrame && clipEnd > startFrame;
}

function segmentOverlapsRange(segment: EpisodeSegment, startFrame: number, endFrame: number): boolean {
  return segment.startFrame < endFrame && segment.endFrame > startFrame;
}

function formatLocalClipSummary(clip: Clip, fps: number, locale: "zh-CN" | "en"): string {
  const startTc = formatTimecode(clip.startFrame, fps);
  const endTc = formatTimecode(clip.startFrame + clip.durationFrames, fps);
  const textSnippet = clip.textContent?.trim()
    ? ` "${clip.textContent.trim().slice(0, 40)}"`
    : "";
  if (locale === "en") {
    return `- [clipId: ${clip.id}] type=${clip.mediaType}, range=${startTc}–${endTc} ([${clip.startFrame}, ${clip.startFrame + clip.durationFrames}))${textSnippet}`;
  }
  return `- [clipId: ${clip.id}] 类型=${clip.mediaType}，区间=${startTc}–${endTc}（[${clip.startFrame}, ${clip.startFrame + clip.durationFrames})）${textSnippet}`;
}

/**
 * Build a strictly scoped Range-Locked AI Patch prompt from the user's current
 * selected clips OR marked `[I, O)` timeline range, refusing to target any
 * locked EpisodeSegment.
 */
export function buildRangeLockedAiPrompt(options: {
  timeline: Timeline;
  selectedClipIds: ReadonlySet<string>;
  selectedTimelineRange: TimelineRange | null;
  lockedSegmentIds: readonly string[];
  lockedTrackIds?: readonly string[];
  styleHint: DirectorStyleId;
  memory?: DirectorMemorySnapshot | null;
  locale?: "zh-CN" | "en";
}): RangeLockedPromptResult {
  const locale = options.locale ?? "zh-CN";
  const safeFps = Number.isFinite(options.timeline.fps) && options.timeline.fps > 0 ? options.timeline.fps : 30;
  const lockedTrackSet = new Set(options.lockedTrackIds ?? []);
  const clipTrackId = new Map<string, string>();
  const allClips: Clip[] = [];
  for (const track of options.timeline.tracks) {
    for (const clip of track.clips) {
      allClips.push(clip);
      clipTrackId.set(clip.id, track.id);
    }
  }
  const segments = orderedEpisodeSegments(options.timeline);
  const lockedSet = new Set(options.lockedSegmentIds);
  const lockedSegments = segments.filter((segment) => lockedSet.has(segment.id));

  const selectedClips = allClips.filter((clip) => options.selectedClipIds.has(clip.id));
  const markedRange = validRange(options.selectedTimelineRange);

  let targetClips: Clip[] = [];
  let matchedSegment: EpisodeSegment | null = null;
  let scopeJson = "";
  let scopeSummary = "";

  if (selectedClips.length > 0) {
    const touchedLockedTracks = selectedClips
      .map((clip) => clipTrackId.get(clip.id))
      .filter((trackId): trackId is string => Boolean(trackId && lockedTrackSet.has(trackId)));
    if (touchedLockedTracks.length > 0) {
      return {
        ok: false,
        reason: "locked",
        lockedSegmentNames: [...new Set(touchedLockedTracks)],
      };
    }
    // Refuse if any selected clip lies inside a locked segment.
    const touchedLocked = lockedSegments.filter((seg) =>
      selectedClips.some((clip) => clipOverlapsRange(clip, seg.startFrame, seg.endFrame)),
    );
    if (touchedLocked.length > 0) {
      return {
        ok: false,
        reason: "locked",
        lockedSegmentNames: touchedLocked.map((seg) => seg.name),
      };
    }
    targetClips = selectedClips;
    const ids = targetClips.map((clip) => clip.id);
    scopeJson = JSON.stringify({ clipIds: ids });
    scopeSummary =
      locale === "en"
        ? `${ids.length} selected clip(s)`
        : `当前选中的 ${ids.length} 个片段`;
  } else if (markedRange) {
    const touchedLocked = lockedSegments.filter((seg) =>
      segmentOverlapsRange(seg, markedRange.startFrame, markedRange.endFrame),
    );
    if (touchedLocked.length > 0) {
      return {
        ok: false,
        reason: "locked",
        lockedSegmentNames: touchedLocked.map((seg) => seg.name),
      };
    }
    const exactOrContaining = segments.find(
      (seg) =>
        markedRange.startFrame >= seg.startFrame && markedRange.endFrame <= seg.endFrame,
    );
    targetClips = allClips.filter((clip) =>
      clipOverlapsRange(clip, markedRange.startFrame, markedRange.endFrame),
    );
    if (exactOrContaining) {
      matchedSegment = exactOrContaining;
      scopeJson = JSON.stringify({ segmentId: exactOrContaining.id });
      scopeSummary =
        locale === "en"
          ? `segment “${exactOrContaining.name}” (${formatSegmentRangeSummary(exactOrContaining, safeFps)})`
          : `分段「${exactOrContaining.name}」（${formatSegmentRangeSummary(exactOrContaining, safeFps)}）`;
    } else if (targetClips.length > 0) {
      scopeJson = JSON.stringify({ clipIds: targetClips.map((clip) => clip.id) });
      scopeSummary = `${formatTimecode(markedRange.startFrame, safeFps)}–${formatTimecode(markedRange.endFrame, safeFps)} ([${markedRange.startFrame}, ${markedRange.endFrame}))`;
    } else {
      return { ok: false, reason: "empty" };
    }
  } else {
    return { ok: false, reason: "empty" };
  }

  const clipLines = targetClips.slice(0, 12).map((clip) => formatLocalClipSummary(clip, safeFps, locale));
  const styleLines = buildStylePackPromptGuidance(options.styleHint, locale);
  const memoryLines = buildDirectorMemoryPromptLines(options.memory, locale);
  const lockedGuardLines =
    lockedSegments.length > 0
      ? [
          locale === "en"
            ? `Locked segments (STRICTLY DO NOT TOUCH): ${lockedSegments.map((s) => `${s.name} (${formatSegmentRangeSummary(s, safeFps)})`).join(", ")}.`
            : `已加锁分段（严禁触碰）：${lockedSegments.map((s) => `「${s.name}」(${formatSegmentRangeSummary(s, safeFps)})`).join("、")}。`,
        ]
      : [];

  if (locale === "en") {
    const prompt = [
      `[Range-Locked AI Patch · ${scopeSummary}]`,
      `Edit ONLY inside this local scope. Always pass editScope: ${scopeJson} on every timeline-editing tool call.`,
      ...(matchedSegment ? [`Target segmentId: ${matchedSegment.id}`] : []),
      "Local clips in scope:",
      ...clipLines,
      ...lockedGuardLines,
      ...(styleLines.length > 0 ? ["", ...styleLines] : []),
      ...(memoryLines.length > 0 ? ["", ...memoryLines] : []),
      "Do not modify anything outside this scope, never rewrite the whole timeline, and respect all locked fields: ",
    ].join("\n");
    return { ok: true, prompt, scopeSummary };
  }

  const prompt = [
    `【局部锁区修改 · Range-Locked Patch · ${scopeSummary}】`,
    `请只修改这个局部范围，调用任何时间线编辑工具时务必带上 editScope: ${scopeJson}。`,
    ...(matchedSegment ? [`目标 segmentId：${matchedSegment.id}`] : []),
    "本选区内的局部片段上下文：",
    ...clipLines,
    ...lockedGuardLines,
    ...(styleLines.length > 0 ? ["", ...styleLines] : []),
    ...(memoryLines.length > 0 ? ["", ...memoryLines] : []),
    "严禁触碰选区外或已加锁分段的内容，不要重写整条时间线，尊重已锁定字段。具体修改要求：",
  ].join("\n");
  return { ok: true, prompt, scopeSummary };
}

export interface TimelineClipFingerprint {
  startFrame: number;
  durationFrames: number;
  trimStartFrame: number;
  mediaRef: string;
  textContent: string;
  volume: number;
  opacity: number;
  effectsCount: number;
  hasColorGrade: boolean;
}

export type TimelineEditSnapshot = ReadonlyMap<string, TimelineClipFingerprint>;

export interface TimelineSnapshotDiff {
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  textChangedCount: number;
  hasChanges: boolean;
}

export function captureTimelineSnapshot(timeline: Timeline): TimelineEditSnapshot {
  const map = new Map<string, TimelineClipFingerprint>();
  for (const track of timeline.tracks) {
    for (const clip of track.clips) {
      map.set(clip.id, {
        startFrame: clip.startFrame,
        durationFrames: clip.durationFrames,
        trimStartFrame: clip.trimStartFrame,
        mediaRef: clip.mediaRef,
        textContent: clip.textContent ?? "",
        volume: clip.volume,
        opacity: clip.opacity,
        effectsCount: clip.effects?.length ?? 0,
        hasColorGrade: clip.colorGrade !== undefined,
      });
    }
  }
  return map;
}

export function diffTimelineSnapshots(
  before: TimelineEditSnapshot,
  after: TimelineEditSnapshot,
): TimelineSnapshotDiff {
  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;
  let textChangedCount = 0;

  for (const [id, next] of after) {
    const prev = before.get(id);
    if (!prev) {
      addedCount += 1;
      continue;
    }
    const textChanged = prev.textContent !== next.textContent;
    const changed =
      textChanged ||
      prev.startFrame !== next.startFrame ||
      prev.durationFrames !== next.durationFrames ||
      prev.trimStartFrame !== next.trimStartFrame ||
      prev.mediaRef !== next.mediaRef ||
      prev.volume !== next.volume ||
      prev.opacity !== next.opacity ||
      prev.effectsCount !== next.effectsCount ||
      prev.hasColorGrade !== next.hasColorGrade;
    if (changed) modifiedCount += 1;
    if (textChanged) textChangedCount += 1;
  }

  for (const id of before.keys()) {
    if (!after.has(id)) removedCount += 1;
  }

  return {
    addedCount,
    removedCount,
    modifiedCount,
    textChangedCount,
    hasChanges: addedCount > 0 || removedCount > 0 || modifiedCount > 0,
  };
}
