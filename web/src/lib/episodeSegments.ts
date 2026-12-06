/**
 * Pure episode-segment helpers mirroring the Rust domain rules in
 * `opentake-domain::timeline`. All frame ranges are half-open
 * `[startFrame, endFrame)` so adjacent segments may touch without overlapping.
 */

import { formatTimecode, totalFrames } from "./geometry";
import { validRange, type TimelineRange } from "./timelineRange";
import type { EpisodeSegment, EpisodeSegmentRole, Timeline } from "./types";

export interface EpisodeSegmentValidationError {
  ok: false;
  reason: "emptyId" | "emptyName" | "invalidRange" | "overlap";
  conflict?: EpisodeSegment;
}

export interface EpisodeSegmentValidationOk {
  ok: true;
  segment: EpisodeSegment;
}

export type EpisodeSegmentValidationResult =
  | EpisodeSegmentValidationOk
  | EpisodeSegmentValidationError;

export type MainSegmentDurationStatus = "inRange" | "shorter" | "longer" | null;

function normalizedFps(fps: number): number {
  return Number.isFinite(fps) && fps >= 1 ? Math.trunc(fps) : 30;
}

/** Return segments ordered by `startFrame` ascending, then `id` ascending. */
export function orderedEpisodeSegments(
  timeline: Pick<Timeline, "episodeSegments">,
): EpisodeSegment[] {
  return [...(timeline.episodeSegments ?? [])].sort((left, right) => {
    if (left.startFrame !== right.startFrame) {
      return left.startFrame - right.startFrame;
    }
    return left.id.localeCompare(right.id);
  });
}

/** Half-open overlap check (`left.endFrame === right.startFrame` is false). */
export function episodeSegmentsOverlap(
  left: Pick<EpisodeSegment, "startFrame" | "endFrame">,
  right: Pick<EpisodeSegment, "startFrame" | "endFrame">,
): boolean {
  return left.startFrame < right.endFrame && right.startFrame < left.endFrame;
}

/** Suggested main-film length at `fps`: 3 to 5 minutes (advisory only). */
export function recommendedMainSegmentFrames(fps: number): {
  minFrames: number;
  maxFrames: number;
} {
  const safeFps = normalizedFps(fps);
  return {
    minFrames: 3 * 60 * safeFps,
    maxFrames: 5 * 60 * safeFps,
  };
}

/** Advisory duration classification for `main` segments; never blocks saving. */
export function mainSegmentDurationStatus(
  role: EpisodeSegmentRole,
  startFrame: number,
  endFrame: number,
  fps: number,
): MainSegmentDurationStatus {
  if (role !== "main" || !Number.isInteger(startFrame) || !Number.isInteger(endFrame)) {
    return null;
  }
  const duration = endFrame - startFrame;
  if (duration <= 0) return null;
  const { minFrames, maxFrames } = recommendedMainSegmentFrames(fps);
  if (duration < minFrames) return "shorter";
  if (duration > maxFrames) return "longer";
  return "inRange";
}

/** Mint a unique, stable, human-readable segment id for a new segment. */
export function nextEpisodeSegmentId(
  role: EpisodeSegmentRole,
  existing: readonly EpisodeSegment[],
): string {
  const used = new Set(existing.map((segment) => segment.id));
  if (role === "intro") {
    if (!used.has("intro")) return "intro";
    let index = 2;
    while (used.has(`intro-${index}`)) index += 1;
    return `intro-${index}`;
  }
  if (role === "outro") {
    if (!used.has("outro")) return "outro";
    let index = 2;
    while (used.has(`outro-${index}`)) index += 1;
    return `outro-${index}`;
  }
  let index = 1;
  while (used.has(`main-${index}`)) index += 1;
  return `main-${index}`;
}

/** Suggest defaults for a new episode segment: intro first, then main sections. */
export function suggestEpisodeSegmentDraft(
  timeline: Timeline,
  selectedRange: TimelineRange | null,
  labels: { introName: string; mainPrefix: string },
): EpisodeSegment {
  const existing = orderedEpisodeSegments(timeline);
  const safeFps = normalizedFps(timeline.fps);
  const role: EpisodeSegmentRole = existing.length === 0 ? "intro" : "main";
  const introCount = existing.filter((segment) => segment.role === "intro").length;
  const mainCount = existing.filter((segment) => segment.role === "main").length;
  const name =
    role === "intro"
      ? introCount === 0
        ? labels.introName
        : `${labels.introName} ${introCount + 1}`
      : `${labels.mainPrefix} ${mainCount + 1}`;
  const id = nextEpisodeSegmentId(role, existing);

  const marked = validRange(selectedRange);
  if (
    marked &&
    !existing.some((segment) => episodeSegmentsOverlap(segment, marked))
  ) {
    return {
      id,
      name,
      role,
      startFrame: marked.startFrame,
      endFrame: marked.endFrame,
    };
  }

  const startFrame =
    existing.length > 0
      ? existing.reduce((maxEnd, segment) => Math.max(maxEnd, segment.endFrame), 0)
      : 0;
  const timelineEnd = totalFrames(timeline);
  const endFrame =
    timelineEnd > startFrame
      ? timelineEnd
      : startFrame + (role === "intro" ? 5 * safeFps : 4 * 60 * safeFps);

  return {
    id,
    name,
    role,
    startFrame,
    endFrame,
  };
}

/** Validate a draft segment against Rust domain rules and existing segments. */
export function validateEpisodeSegmentDraft(
  draft: EpisodeSegment,
  existing: readonly EpisodeSegment[],
): EpisodeSegmentValidationResult {
  const id = draft.id.trim();
  const name = draft.name.trim();
  if (!id) return { ok: false, reason: "emptyId" };
  if (!name) return { ok: false, reason: "emptyName" };
  if (
    !Number.isInteger(draft.startFrame) ||
    !Number.isInteger(draft.endFrame) ||
    draft.startFrame < 0 ||
    draft.endFrame <= draft.startFrame
  ) {
    return { ok: false, reason: "invalidRange" };
  }
  const normalized: EpisodeSegment = {
    id,
    name,
    role: draft.role,
    startFrame: draft.startFrame,
    endFrame: draft.endFrame,
  };
  const conflict = existing.find(
    (other) => other.id !== normalized.id && episodeSegmentsOverlap(other, normalized),
  );
  if (conflict) {
    return { ok: false, reason: "overlap", conflict };
  }
  return { ok: true, segment: normalized };
}

/** Format half-open `[startFrame, endFrame)` as timecode + frame interval. */
export function formatSegmentRangeSummary(
  segment: Pick<EpisodeSegment, "startFrame" | "endFrame">,
  fps: number,
): string {
  const safeFps = normalizedFps(fps);
  return `${formatTimecode(segment.startFrame, safeFps)}–${formatTimecode(segment.endFrame, safeFps)} · [${segment.startFrame}, ${segment.endFrame})`;
}

/** Derive a safe default export filename for a single episode segment. */
export function defaultSegmentExportName(
  projectPath: string | null,
  segmentName: string,
  ext: string,
): string {
  const base = projectPath
    ? (projectPath.split(/[\\/]/).pop() ?? projectPath).replace(/\.opentake$/i, "") || "Timeline"
    : "Timeline";
  const safeSegment = segmentName
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return `${base}-${safeSegment || "Segment"}.${ext}`;
}
