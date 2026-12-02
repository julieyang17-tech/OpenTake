/**
 * Pure Slot-Swap target resolution for dragging a replacement media asset onto
 * an existing timeline clip slot (preserving original slot duration, start
 * frame, trim, speed, and rhythm points — zero AI).
 */

import type { Clip, MediaItem, Timeline } from "./types";

/**
 * Resolve an existing timeline clip at `(trackIndex, frame)` that is eligible
 * for an in-place `swapMedia` with `draggedItem`:
 * - same `mediaType` (strict, matching backend `SwapMedia`)
 * - not a text clip
 * - not already using the same `mediaRef`
 * - single-clip link group (groupSize <= 1, matching `SwapMediaSection`)
 */
export function findSlotSwapTarget(
  timeline: Timeline,
  trackIndex: number,
  frame: number,
  draggedItem: Pick<MediaItem, "id" | "type">,
): Clip | null {
  if (draggedItem.type === "text") return null;
  const track = timeline.tracks[trackIndex];
  if (!track) return null;

  const hit = track.clips.find(
    (clip) =>
      frame >= clip.startFrame &&
      frame < clip.startFrame + clip.durationFrames &&
      clip.mediaType === draggedItem.type &&
      clip.mediaType !== "text" &&
      clip.mediaRef !== draggedItem.id,
  );
  if (!hit) return null;

  if (hit.linkGroupId) {
    const groupSize = timeline.tracks.reduce(
      (count, tr) => count + tr.clips.filter((c) => c.linkGroupId === hit.linkGroupId).length,
      0,
    );
    if (groupSize > 1) return null;
  }

  return hit;
}
