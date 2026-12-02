import { describe, expect, it } from "vitest";
import {
  buildJianyingDraftContent,
  framesToMicroseconds,
  serializeJianyingDraft,
} from "./jianyingDraft";
import type { Clip, EpisodeSegment, MediaItem, Timeline } from "./types";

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

describe("jianyingDraft exporter", () => {
  const media: MediaItem[] = [
    {
      id: "m1",
      name: "coffee.mov",
      path: "/Users/julie/Footage/coffee.mov",
      type: "video",
      duration: 10,
      width: 1920,
      height: 1080,
      hasAudio: true,
      favorite: false,
    },
    {
      id: "a1",
      name: "pop.wav",
      path: "/Users/julie/SFX/pop.wav",
      type: "audio",
      duration: 0.5,
      hasAudio: true,
      favorite: false,
    },
  ];

  const timeline: Timeline = {
    fps: 30,
    width: 1920,
    height: 1080,
    settingsConfigured: true,
    episodeSegments: [
      { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 60 },
      { id: "main-1", name: "正片 1", role: "main", startFrame: 60, endFrame: 180 },
    ],
    tracks: [
      {
        id: "tv",
        type: "video",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [
          makeClip({ id: "v1", mediaRef: "m1", mediaType: "video", startFrame: 0, durationFrames: 120 }),
        ],
      },
      {
        id: "ta",
        type: "audio",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [
          makeClip({ id: "aud1", mediaRef: "a1", mediaType: "audio", startFrame: 90, durationFrames: 15 }),
        ],
      },
      {
        id: "tt",
        type: "text",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [
          makeClip({
            id: "txt1",
            mediaRef: "text",
            mediaType: "text",
            startFrame: 90,
            durationFrames: 60,
            captionGroupId: "cap",
            textContent: "你好世界",
            textStyle: {
              fontName: "Helvetica-Bold",
              fontSize: 48,
              fontScale: 1,
              color: { r: 1, g: 0.9, b: 0.5, a: 1 },
              alignment: "center",
              shadow: { enabled: true, color: { r: 0, g: 0, b: 0, a: 0.5 }, offsetX: 0, offsetY: -2, blur: 6 },
              background: { enabled: false, color: { r: 0, g: 0, b: 0, a: 0.5 } },
              border: { enabled: false, color: { r: 0, g: 0, b: 0, a: 1 } },
            },
          }),
        ],
      },
    ],
  };

  it("exports a complete microsecond-timed Jianying draft JSON for the full timeline", () => {
    expect(framesToMicroseconds(30, 30)).toBe(1_000_000);

    const draft = buildJianyingDraftContent({
      timeline,
      media,
      projectPath: "/tmp/Episode1.opentake",
    });

    expect(draft.name).toBe("Episode1");
    expect(draft.fps).toBe(30);
    expect(draft.duration).toBe(5_000_000); // 150 frames @ 30fps
    expect(draft.materials.videos).toHaveLength(1);
    expect(draft.materials.audios).toHaveLength(1);
    expect(draft.materials.texts).toHaveLength(1);
    expect(draft.materials.texts[0]?.type).toBe("subtitle");
    expect(draft.materials.texts[0]?.content).toBe("你好世界");
    expect(draft.tracks).toHaveLength(3);

    const serialized = serializeJianyingDraft(draft);
    expect(() => JSON.parse(serialized)).not.toThrow();
  });

  it("clamps clips and rebases timestamps to 0 when exporting a single EpisodeSegment", () => {
    const mainSeg: EpisodeSegment = timeline.episodeSegments![1];
    const draft = buildJianyingDraftContent({
      timeline,
      media,
      projectPath: "/tmp/Episode1.opentake",
      segment: mainSeg,
    });

    expect(draft.name).toBe("Episode1 - 正片 1");
    expect(draft.duration).toBe(4_000_000); // 120 frames @ 30fps

    const videoSeg = draft.tracks.find((tr) => tr.type === "video")!.segments[0];
    // Original v1 was [0, 120), clamped to [60, 180) -> target [0, 60) = 2s, source starts at 60 = 2s
    expect(videoSeg.target_timerange).toEqual({ start: 0, duration: 2_000_000 });
    expect(videoSeg.source_timerange).toEqual({ start: 2_000_000, duration: 2_000_000 });

    const textSeg = draft.tracks.find((tr) => tr.type === "text")!.segments[0];
    // Original txt1 was [90, 150) -> rebased relative to frame 60 -> [30, 90) = start 1s, dur 2s
    expect(textSeg.target_timerange).toEqual({ start: 1_000_000, duration: 2_000_000 });
  });
});
