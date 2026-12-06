import { describe, expect, it } from "vitest";
import { buildSegmentConcatPlan, escapeConcatDemuxerPath } from "./segmentConcatPlan";

describe("segmentConcatPlan", () => {
  it("builds ordered concat entries, detects gaps, and emits ffmpeg concat copy script", () => {
    const plan = buildSegmentConcatPlan({
      timeline: {
        width: 1920,
        height: 1080,
        fps: 30,
        episodeSegments: [
          { id: "s2", name: "Main 1", role: "main", startFrame: 600, endFrame: 9600 },
          { id: "s1", name: "Intro", role: "intro", startFrame: 0, endFrame: 450 },
          { id: "s3", name: "Outro", role: "main", startFrame: 9600, endFrame: 10200 },
        ],
      },
      projectPath: "/Users/julie/Projects/Ep01.opentake",
      codec: "h264",
      ext: "mp4",
    });

    expect(plan.entries.map((e) => e.segment.name)).toEqual(["Intro", "Main 1", "Outro"]);
    expect(plan.entries[0].filename).toBe("Ep01-Intro.mp4");
    expect(plan.entries[1].filename).toBe("Ep01-Main 1.mp4");
    expect(plan.entries[2].filename).toBe("Ep01-Outro.mp4");
    expect(plan.outputFilename).toBe("Ep01-full-concat.mp4");
    expect(plan.gaps).toEqual([
      { afterSegmentName: "Intro", beforeSegmentName: "Main 1", gapFrames: 150 },
    ]);
    expect(plan.concatListText).toContain("file './Ep01-Intro.mp4'");
    expect(plan.shellScript).toContain("ffmpeg -y -f concat -safe 0");
    expect(plan.shellScript).toContain("-c copy -movflags +faststart");
    expect(plan.shellScript).toContain("ffprobe -v error");
  });

  it("escapes single quotes in concat demuxer paths", () => {
    expect(escapeConcatDemuxerPath("Julie's Vlog.mp4")).toBe("Julie'\\''s Vlog.mp4");
  });
});
