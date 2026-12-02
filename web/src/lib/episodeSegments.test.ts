import { describe, expect, it } from "vitest";
import {
  defaultSegmentExportName,
  episodeSegmentsOverlap,
  formatSegmentRangeSummary,
  mainSegmentDurationStatus,
  nextEpisodeSegmentId,
  orderedEpisodeSegments,
  recommendedMainSegmentFrames,
  suggestEpisodeSegmentDraft,
  validateEpisodeSegmentDraft,
} from "./episodeSegments";
import type { EpisodeSegment, Timeline } from "./types";

function makeTimeline(overrides: Partial<Timeline> = {}): Timeline {
  return {
    fps: 30,
    width: 1920,
    height: 1080,
    settingsConfigured: true,
    tracks: [],
    episodeSegments: [],
    ...overrides,
  };
}

describe("episodeSegments helpers", () => {
  it("orders segments by startFrame then id without mutating input", () => {
    const raw: EpisodeSegment[] = [
      { id: "main-2", name: "正片 2", role: "main", startFrame: 300, endFrame: 600 },
      { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
      { id: "main-1", name: "正片 1", role: "main", startFrame: 90, endFrame: 300 },
    ];
    const ordered = orderedEpisodeSegments({ episodeSegments: raw });
    expect(ordered.map((s) => s.id)).toEqual(["intro", "main-1", "main-2"]);
    expect(raw[0]!.id).toBe("main-2");
  });

  it("allows touching half-open ranges and rejects overlapping ones", () => {
    expect(
      episodeSegmentsOverlap({ startFrame: 0, endFrame: 90 }, { startFrame: 90, endFrame: 200 }),
    ).toBe(false);
    expect(
      episodeSegmentsOverlap({ startFrame: 0, endFrame: 90 }, { startFrame: 89, endFrame: 200 }),
    ).toBe(true);
  });

  it("classifies main-segment 3-5 minute advisory range without blocking intro", () => {
    expect(recommendedMainSegmentFrames(30)).toEqual({ minFrames: 5400, maxFrames: 9000 });
    expect(mainSegmentDurationStatus("intro", 0, 90, 30)).toBeNull();
    expect(mainSegmentDurationStatus("main", 0, 1200, 30)).toBe("shorter");
    expect(mainSegmentDurationStatus("main", 90, 90 + 7200, 30)).toBe("inRange");
    expect(mainSegmentDurationStatus("main", 0, 10000, 30)).toBe("longer");
  });

  it("mints unique ids for intro and main roles", () => {
    expect(nextEpisodeSegmentId("intro", [])).toBe("intro");
    expect(
      nextEpisodeSegmentId("intro", [
        { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
      ]),
    ).toBe("intro-2");
    expect(
      nextEpisodeSegmentId("main", [
        { id: "main-1", name: "正片 1", role: "main", startFrame: 90, endFrame: 300 },
      ]),
    ).toBe("main-2");
  });

  it("suggests intro first, then main continuing from previous end to timeline end", () => {
    const labels = { introName: "片头", mainPrefix: "正片" };
    const empty = makeTimeline();
    expect(suggestEpisodeSegmentDraft(empty, null, labels)).toEqual({
      id: "intro",
      name: "片头",
      role: "intro",
      startFrame: 0,
      endFrame: 150,
    });

    const withIntro = makeTimeline({
      episodeSegments: [{ id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 }],
      tracks: [
        {
          id: "v1",
          type: "video",
          muted: false,
          hidden: false,
          syncLocked: true,
          clips: [
            {
              id: "c1",
              mediaRef: "m1",
              mediaType: "video",
              sourceClipType: "video",
              startFrame: 0,
              durationFrames: 600,
              trimStartFrame: 0,
              trimEndFrame: 0,
              speed: 1,
              volume: 1,
              fadeInFrames: 0,
              fadeOutFrames: 0,
              fadeInInterpolation: "linear",
              fadeOutInterpolation: "linear",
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
            },
          ],
        },
      ],
    });
    expect(suggestEpisodeSegmentDraft(withIntro, null, labels)).toEqual({
      id: "main-1",
      name: "正片 1",
      role: "main",
      startFrame: 90,
      endFrame: 600,
    });

    expect(
      suggestEpisodeSegmentDraft(withIntro, { startFrame: 120, endFrame: 420 }, labels),
    ).toEqual({
      id: "main-1",
      name: "正片 1",
      role: "main",
      startFrame: 120,
      endFrame: 420,
    });
  });

  it("validates drafts, allowing self-updates and touching ranges while catching overlaps", () => {
    const existing: EpisodeSegment[] = [
      { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
    ];
    expect(
      validateEpisodeSegmentDraft(
        { id: "main-1", name: "  ", role: "main", startFrame: 90, endFrame: 180 },
        existing,
      ),
    ).toEqual({ ok: false, reason: "emptyName" });
    expect(
      validateEpisodeSegmentDraft(
        { id: "main-1", name: "正片 1", role: "main", startFrame: 90, endFrame: 90 },
        existing,
      ),
    ).toEqual({ ok: false, reason: "invalidRange" });
    expect(
      validateEpisodeSegmentDraft(
        { id: "main-1", name: "正片 1", role: "main", startFrame: 60, endFrame: 180 },
        existing,
      ),
    ).toEqual({ ok: false, reason: "overlap", conflict: existing[0] });
    expect(
      validateEpisodeSegmentDraft(
        { id: "intro", name: " 新片头 ", role: "intro", startFrame: 0, endFrame: 120 },
        existing,
      ),
    ).toEqual({
      ok: true,
      segment: { id: "intro", name: "新片头", role: "intro", startFrame: 0, endFrame: 120 },
    });
  });

  it("formats range summaries and sanitizes single-segment export filenames", () => {
    expect(formatSegmentRangeSummary({ startFrame: 0, endFrame: 90 }, 30)).toBe(
      "00:00:00–00:03:00 · [0, 90)",
    );
    expect(defaultSegmentExportName("/tmp/My Film.opentake", "片头 / Intro", "mp4")).toBe(
      "My Film-片头 - Intro.mp4",
    );
    expect(defaultSegmentExportName(null, "正片 1", "mov")).toBe("Timeline-正片 1.mov");
  });
});
