/**
 * Jianying / CapCut Desktop `draft_content.json` exporter (pure TypeScript).
 *
 * Converts an OpenTake `Timeline` + `MediaItem[]` (optionally clamped to a
 * single named `EpisodeSegment`) into Jianying / CapCut's microsecond-based
 * `draft_content.json` schema.
 *
 * Note: This generates the JSON project file only — it does not copy media
 * binaries or verify opening inside a specific third-party CapCut version.
 */

import type { EpisodeSegment, MediaItem, Rgba, Timeline, Track } from "./types";

export interface JianyingTimeRange {
  start: number;
  duration: number;
}

export interface JianyingVideoMaterial {
  id: string;
  material_name: string;
  path: string;
  type: "video" | "photo";
  width: number;
  height: number;
  duration: number;
}

export interface JianyingAudioMaterial {
  id: string;
  name: string;
  path: string;
  type: "extract_music" | "sound";
  duration: number;
}

export interface JianyingTextMaterial {
  id: string;
  type: "subtitle" | "text";
  content: string;
  font_size: number;
  text_color: string;
  alignment: number;
}

export interface JianyingSpeedMaterial {
  id: string;
  mode: number;
  speed: number;
  type: "speed";
}

export interface JianyingSegment {
  id: string;
  material_id: string;
  extra_material_refs: string[];
  source_timerange: JianyingTimeRange;
  target_timerange: JianyingTimeRange;
  speed: number;
  volume: number;
  visible: boolean;
  clip: {
    alpha: number;
    rotation: number;
    scale: { x: number; y: number };
    transform: { x: number; y: number };
  };
}

export interface JianyingTrack {
  id: string;
  type: "video" | "audio" | "text";
  flag: number;
  segments: JianyingSegment[];
}

export interface JianyingDraftContent {
  id: string;
  name: string;
  version: number;
  fps: number;
  duration: number;
  canvas_config: {
    width: number;
    height: number;
    ratio: string;
  };
  platform: {
    os: "mac";
    app_source: "opentake";
  };
  materials: {
    videos: JianyingVideoMaterial[];
    audios: JianyingAudioMaterial[];
    texts: JianyingTextMaterial[];
    speeds: JianyingSpeedMaterial[];
  };
  tracks: JianyingTrack[];
}

export function framesToMicroseconds(frames: number, fps: number): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  return Math.max(0, Math.round((frames / safeFps) * 1_000_000));
}

function rgbaToHex(color: Rgba | undefined): string {
  const r = Math.max(0, Math.min(255, Math.round((color?.r ?? 1) * 255)));
  const g = Math.max(0, Math.min(255, Math.round((color?.g ?? 1) * 255)));
  const b = Math.max(0, Math.min(255, Math.round((color?.b ?? 1) * 255)));
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function alignmentToCapCut(alignment: "left" | "center" | "right" | undefined): number {
  if (alignment === "left") return 0;
  if (alignment === "right") return 2;
  return 1;
}

function mapTrackType(type: Track["type"]): JianyingTrack["type"] {
  if (type === "audio") return "audio";
  if (type === "text") return "text";
  return "video";
}

function projectNameFromPath(projectPath: string | null | undefined): string {
  if (!projectPath) return "OpenTake Draft";
  const base = projectPath.split(/[\\/]/).filter(Boolean).pop() ?? "";
  return base.replace(/\.opentake$/i, "") || "OpenTake Draft";
}

/**
 * Build a Jianying / CapCut Desktop `draft_content.json` object from OpenTake's
 * timeline, media catalog, and optional target `EpisodeSegment`.
 */
export function buildJianyingDraftContent(options: {
  timeline: Timeline;
  media: readonly MediaItem[];
  projectPath?: string | null;
  segment?: EpisodeSegment | null;
}): JianyingDraftContent {
  const { timeline, media, projectPath, segment } = options;
  const safeFps = Number.isFinite(timeline.fps) && timeline.fps > 0 ? timeline.fps : 30;
  const mediaById = new Map(media.map((item) => [item.id, item]));

  const videos: JianyingVideoMaterial[] = [];
  const audios: JianyingAudioMaterial[] = [];
  const texts: JianyingTextMaterial[] = [];
  const speeds: JianyingSpeedMaterial[] = [];
  const tracks: JianyingTrack[] = [];

  const rangeStart = segment ? segment.startFrame : 0;
  const rangeEnd = segment ? segment.endFrame : Number.POSITIVE_INFINITY;

  let maxEndUs = 0;

  for (const track of timeline.tracks) {
    const jySegments: JianyingSegment[] = [];
    const orderedClips = [...track.clips].sort((a, b) => a.startFrame - b.startFrame);

    for (const clip of orderedClips) {
      const clipEnd = clip.startFrame + clip.durationFrames;
      if (clipEnd <= rangeStart || clip.startFrame >= rangeEnd) continue;

      const clampedStart = Math.max(clip.startFrame, rangeStart);
      const clampedEnd = Math.min(clipEnd, rangeEnd);
      const clampedDurationFrames = clampedEnd - clampedStart;
      if (clampedDurationFrames <= 0) continue;

      const headTrimDelta = clampedStart - clip.startFrame;
      const speed = Number.isFinite(clip.speed) && clip.speed > 0 ? clip.speed : 1;
      const targetStartUs = framesToMicroseconds(clampedStart - rangeStart, safeFps);
      const targetDurationUs = framesToMicroseconds(clampedDurationFrames, safeFps);
      const sourceStartUs = framesToMicroseconds(
        clip.trimStartFrame + Math.round(headTrimDelta * speed),
        safeFps,
      );
      const sourceDurationUs = framesToMicroseconds(
        Math.round(clampedDurationFrames * speed),
        safeFps,
      );
      maxEndUs = Math.max(maxEndUs, targetStartUs + targetDurationUs);

      const speedId = `speed_${clip.id}`;
      speeds.push({ id: speedId, mode: 0, speed, type: "speed" });

      let materialId = `mat_${clip.id}`;
      const asset = mediaById.get(clip.mediaRef);

      if (clip.mediaType === "text") {
        texts.push({
          id: materialId,
          type: clip.captionGroupId ? "subtitle" : "text",
          content: clip.textContent ?? "",
          font_size: clip.textStyle?.fontSize ?? 48,
          text_color: rgbaToHex(clip.textStyle?.color),
          alignment: alignmentToCapCut(clip.textStyle?.alignment),
        });
      } else if (clip.mediaType === "audio") {
        audios.push({
          id: materialId,
          name: asset?.name ?? clip.mediaRef,
          path: asset?.path ?? asset?.name ?? clip.mediaRef,
          type: "sound",
          duration: asset && asset.duration > 0
            ? Math.round(asset.duration * 1_000_000)
            : sourceDurationUs,
        });
      } else {
        videos.push({
          id: materialId,
          material_name: asset?.name ?? clip.mediaRef,
          path: asset?.path ?? asset?.name ?? clip.mediaRef,
          type: clip.mediaType === "image" ? "photo" : "video",
          width: asset?.width ?? timeline.width,
          height: asset?.height ?? timeline.height,
          duration: asset && asset.duration > 0
            ? Math.round(asset.duration * 1_000_000)
            : sourceDurationUs,
        });
      }

      jySegments.push({
        id: `seg_${clip.id}`,
        material_id: materialId,
        extra_material_refs: [speedId],
        source_timerange: { start: sourceStartUs, duration: sourceDurationUs },
        target_timerange: { start: targetStartUs, duration: targetDurationUs },
        speed,
        volume: track.muted ? 0 : clip.volume,
        visible: !track.hidden,
        clip: {
          alpha: clip.opacity,
          rotation: clip.transform.rotation,
          scale: { x: clip.transform.width, y: clip.transform.height },
          transform: {
            x: Number(((clip.transform.centerX - 0.5) * 2).toFixed(4)),
            y: Number(((0.5 - clip.transform.centerY) * 2).toFixed(4)),
          },
        },
      });
    }

    if (jySegments.length > 0) {
      tracks.push({
        id: `track_${track.id}`,
        type: mapTrackType(track.type),
        flag: 0,
        segments: jySegments,
      });
    }
  }

  const baseName = projectNameFromPath(projectPath);
  const draftName = segment ? `${baseName} - ${segment.name}` : baseName;

  return {
    id: `opentake_${segment ? segment.id : "full"}`,
    name: draftName,
    version: 360000,
    fps: safeFps,
    duration: segment ? framesToMicroseconds(segment.endFrame - segment.startFrame, safeFps) : maxEndUs,
    canvas_config: {
      width: timeline.width,
      height: timeline.height,
      ratio: "custom",
    },
    platform: {
      os: "mac",
      app_source: "opentake",
    },
    materials: {
      videos,
      audios,
      texts,
      speeds,
    },
    tracks,
  };
}

export function serializeJianyingDraft(draft: JianyingDraftContent): string {
  return `${JSON.stringify(draft, null, 2)}\n`;
}

/** Trigger a client-side file download of `draft_content.json` in WebView/browser. */
export function triggerJsonDownload(filename: string, jsonText: string): boolean {
  if (typeof document === "undefined" || typeof Blob === "undefined" || typeof URL === "undefined") {
    return false;
  }
  const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
