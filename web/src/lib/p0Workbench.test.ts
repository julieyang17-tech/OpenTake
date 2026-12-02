import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, MediaItem, Timeline } from "./types";

const editMocks = vi.hoisted(() => ({
  currentTimeline: vi.fn(),
  mediaDurationFrames: vi.fn(() => 30),
  firstOpenCompatibleTrackIndex: vi.fn(() => 1),
  placeMedia: vi.fn(async () => ({ changed: true, affectedClipIds: ["sfx-clip-1"] })),
  linkClips: vi.fn(async () => {}),
  unlinkClips: vi.fn(async () => {}),
  setClipProperties: vi.fn(async () => {}),
  moveClips: vi.fn(async () => {}),
}));

vi.mock("../store/editActions", () => ({
  currentTimeline: editMocks.currentTimeline,
  mediaDurationFrames: editMocks.mediaDurationFrames,
  firstOpenCompatibleTrackIndex: editMocks.firstOpenCompatibleTrackIndex,
  placeMedia: editMocks.placeMedia,
  linkClips: editMocks.linkClips,
  unlinkClips: editMocks.unlinkClips,
  setClipProperties: editMocks.setClipProperties,
  moveClips: editMocks.moveClips,
}));

import {
  bindCueAudioToClip,
  findLinkedCueAudio,
  realignCueAudioToClip,
  toggleCueAudioEnabled,
  unbindCueAudio,
} from "./cueLink";
import {
  buildRangeLockedAiPrompt,
  captureTimelineSnapshot,
  diffTimelineSnapshots,
} from "./rangeLockedPatch";
import { findSlotSwapTarget } from "./slotSwap";

function makeClip(
  partial: Partial<Clip> & Pick<Clip, "id" | "mediaType" | "startFrame" | "durationFrames">,
): Clip {
  return {
    mediaRef: partial.mediaRef ?? `m-${partial.id}`,
    sourceClipType: partial.sourceClipType ?? partial.mediaType,
    trimStartFrame: 0,
    trimEndFrame: 0,
    speed: 1,
    volume: 1,
    fadeInFrames: 0,
    fadeOutFrames: 0,
    fadeInInterpolation: "smooth",
    fadeOutInterpolation: "smooth",
    opacity: 1,
    transform: {
      centerX: 0.5,
      centerY: 0.5,
      width: 1,
      height: 1,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
    },
    crop: { left: 0, top: 0, right: 0, bottom: 0 },
    ...partial,
  };
}

function makeTimeline(): Timeline {
  return {
    fps: 30,
    width: 1920,
    height: 1080,
    settingsConfigured: true,
    episodeSegments: [
      { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
      { id: "main-1", name: "正片 1", role: "main", startFrame: 90, endFrame: 300 },
    ],
    tracks: [
      {
        id: "t-v",
        type: "video",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [
          makeClip({ id: "v1", mediaRef: "m1", mediaType: "video", startFrame: 0, durationFrames: 90 }),
          makeClip({ id: "v2", mediaRef: "m2", mediaType: "video", startFrame: 90, durationFrames: 120 }),
        ],
      },
      {
        id: "t-a",
        type: "audio",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [
          makeClip({
            id: "a1",
            mediaRef: "sfx1",
            mediaType: "audio",
            startFrame: 120,
            durationFrames: 24,
            linkGroupId: "cue-grp",
          }),
        ],
      },
      {
        id: "t-t",
        type: "text",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [
          makeClip({
            id: "txt1",
            mediaRef: "text",
            mediaType: "text",
            startFrame: 120,
            durationFrames: 60,
            textContent: "核心观点",
            linkGroupId: "cue-grp",
          }),
        ],
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  editMocks.currentTimeline.mockReturnValue(makeTimeline());
});

describe("rangeLockedPatch", () => {
  it("blocks AI prompts overlapping locked segments and builds local-only editScope prompts", () => {
    const timeline = makeTimeline();

    const blocked = buildRangeLockedAiPrompt({
      timeline,
      selectedClipIds: new Set(["v1"]),
      selectedTimelineRange: null,
      lockedSegmentIds: ["intro"],
      styleHint: "cozyVlog",
      locale: "zh-CN",
    });
    expect(blocked).toEqual({
      ok: false,
      reason: "locked",
      lockedSegmentNames: ["片头"],
    });

    const allowed = buildRangeLockedAiPrompt({
      timeline,
      selectedClipIds: new Set(["txt1"]),
      selectedTimelineRange: null,
      lockedSegmentIds: ["intro"],
      styleHint: "knowledgeTalkingHead",
      locale: "zh-CN",
    });
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      expect(allowed.prompt).toContain('editScope: {"clipIds":["txt1"]}');
      expect(allowed.prompt).toContain("核心观点");
      expect(allowed.prompt).toContain("已加锁分段（严禁触碰）");
      expect(allowed.prompt).toContain("片头");
      expect(allowed.prompt).not.toContain("[clipId: v1]");
    }
  });

  it("diffs before and after timeline snapshots accurately", () => {
    const beforeTl = makeTimeline();
    const afterTl = structuredClone(beforeTl);
    afterTl.tracks[2].clips[0].textContent = "更新后的观点";
    afterTl.tracks[0].clips.push(
      makeClip({ id: "v3", mediaType: "video", startFrame: 210, durationFrames: 60 }),
    );
    afterTl.tracks[0].clips = afterTl.tracks[0].clips.filter((c) => c.id !== "v1");

    const diff = diffTimelineSnapshots(
      captureTimelineSnapshot(beforeTl),
      captureTimelineSnapshot(afterTl),
    );
    expect(diff).toEqual({
      addedCount: 1,
      removedCount: 1,
      modifiedCount: 1,
      textChangedCount: 1,
      hasChanges: true,
    });
  });
});

describe("slotSwap", () => {
  it("resolves a compatible single-link-group target clip and rejects mismatched types or multi-linked clips", () => {
    const timeline = makeTimeline();
    const target = findSlotSwapTarget(timeline, 0, 100, { id: "m-new", type: "video" });
    expect(target?.id).toBe("v2");

    // Same mediaRef rejected
    expect(findSlotSwapTarget(timeline, 0, 100, { id: "m2", type: "video" })).toBeNull();
    // Mismatched type rejected
    expect(findSlotSwapTarget(timeline, 0, 100, { id: "img-1", type: "image" })).toBeNull();
    // Multi-clip link group (a1 + txt1 share cue-grp) rejected
    expect(findSlotSwapTarget(timeline, 1, 125, { id: "sfx-new", type: "audio" })).toBeNull();
  });
});

describe("cueLink", () => {
  it("finds linked cue audio, binds new SFX aligned to startFrame, toggles mute, realigns, and unlinks", async () => {
    const timeline = makeTimeline();
    const txtClip = timeline.tracks[2].clips[0];
    const linked = findLinkedCueAudio(timeline, txtClip);
    expect(linked?.id).toBe("a1");

    const audioItem: MediaItem = {
      id: "sfx-pop",
      name: "pop.wav",
      type: "audio",
      duration: 1,
      hasAudio: true,
      favorite: false,
    };
    const bound = await bindCueAudioToClip(txtClip, audioItem);
    expect(bound.audioClipId).toBe("sfx-clip-1");
    expect(editMocks.placeMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        entry: expect.objectContaining({ mediaRef: "sfx-pop", startFrame: 120 }),
      }),
    );
    expect(editMocks.linkClips).toHaveBeenCalledWith(["txt1", "sfx-clip-1"]);

    await toggleCueAudioEnabled(linked!, false);
    expect(editMocks.setClipProperties).toHaveBeenCalledWith(["a1"], { volume: 0 });

    await realignCueAudioToClip(txtClip, linked!, timeline);
    expect(editMocks.moveClips).toHaveBeenCalledWith([
      { clipId: "a1", toTrack: 1, toFrame: 120 },
    ]);

    await unbindCueAudio(txtClip, linked!);
    expect(editMocks.unlinkClips).toHaveBeenCalledWith(["txt1", "a1"]);
  });
});
