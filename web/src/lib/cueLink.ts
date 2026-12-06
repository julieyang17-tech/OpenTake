/**
 * Cue Link helpers: bind an entrance sound effect (audio clip) to a text or
 * sticker clip (`text` / `image` / `lottie`), aligning start frames and linking
 * them via `linkGroupId` so dragging the text/sticker on the timeline
 * automatically moves the bound SFX in frame-accurate lockstep.
 */

import * as edit from "../store/editActions";
import type { Clip, MediaItem, PlaceMediaTargetReq, Timeline } from "./types";

/** Find the first audio clip linked to `clip` via shared `linkGroupId`. */
export function findLinkedCueAudio(timeline: Timeline, clip: Clip): Clip | null {
  if (!clip.linkGroupId) return null;
  for (const track of timeline.tracks) {
    if (track.type !== "audio") continue;
    for (const candidate of track.clips) {
      if (candidate.id !== clip.id && candidate.linkGroupId === clip.linkGroupId) {
        return candidate;
      }
    }
  }
  return null;
}

/** Find the track index containing `clipId`, or -1 if absent. */
export function findClipTrackIndex(timeline: Timeline, clipId: string): number {
  for (let i = 0; i < timeline.tracks.length; i++) {
    if (timeline.tracks[i].clips.some((clip) => clip.id === clipId)) return i;
  }
  return -1;
}

/**
 * Place `audioItem` at `clip.startFrame` on an open audio track and link both
 * clips into one `linkGroupId` so dragging the text/sticker moves the SFX too.
 */
export async function bindCueAudioToClip(
  clip: Clip,
  audioItem: MediaItem,
): Promise<{ audioClipId: string | null }> {
  const timeline = edit.currentTimeline();
  const durationFrames = edit.mediaDurationFrames(audioItem, timeline.fps);
  const existingTrackIndex = edit.firstOpenCompatibleTrackIndex(
    timeline,
    "audio",
    clip.startFrame,
    durationFrames,
    null,
  );
  const target: PlaceMediaTargetReq =
    existingTrackIndex !== null
      ? { kind: "existingTrack", trackId: timeline.tracks[existingTrackIndex].id }
      : { kind: "newTrack", trackType: "audio" };

  const result = await edit.placeMedia({
    target,
    entry: {
      mediaRef: audioItem.id,
      mediaType: "audio",
      sourceClipType: "audio",
      startFrame: clip.startFrame,
      durationFrames,
      hasAudio: true,
    },
  });
  const audioClipId = result?.affectedClipIds?.[0] ?? null;
  if (!audioClipId) return { audioClipId: null };
  await edit.linkClips([clip.id, audioClipId]);
  return { audioClipId };
}

/** Toggle the bound cue SFX on/off independently (volume 0 vs 1) without unlinking. */
export async function toggleCueAudioEnabled(audioClip: Clip, enabled: boolean): Promise<void> {
  await edit.setClipProperties([audioClip.id], { volume: enabled ? 1 : 0 });
}

/** Re-align a bound cue audio clip to match `clip.startFrame`. */
export async function realignCueAudioToClip(
  clip: Clip,
  audioClip: Clip,
  timeline: Timeline,
): Promise<void> {
  const trackIndex = findClipTrackIndex(timeline, audioClip.id);
  if (trackIndex < 0) return;
  await edit.moveClips([
    {
      clipId: audioClip.id,
      toTrack: trackIndex,
      toFrame: clip.startFrame,
    },
  ]);
}

/** Unlink the cue audio clip from the text/sticker clip. */
export async function unbindCueAudio(clip: Clip, audioClip: Clip): Promise<void> {
  await edit.unlinkClips([clip.id, audioClip.id]);
}
