import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, EpisodeSegment, Timeline } from "./types";

const editMocks = vi.hoisted(() => ({
  addTextsAutoTrack: vi.fn(),
  setClipProperties: vi.fn(),
  setColorGrade: vi.fn(),
  setTransition: vi.fn(),
  currentTimeline: vi.fn(),
}));

vi.mock("../store/editActions", () => ({
  addTextsAutoTrack: editMocks.addTextsAutoTrack,
  setClipProperties: editMocks.setClipProperties,
  setColorGrade: editMocks.setColorGrade,
  setTransition: editMocks.setTransition,
  currentTimeline: editMocks.currentTimeline,
}));

import { useEditorUiStore } from "../store/uiStore";
import {
  buildStylePackPromptGuidance,
  buildStylePackTitleEntry,
  getStylePack,
  resolvePresetTargetClips,
  STYLE_PACKS,
  transitionFramesForPack,
} from "./stylePacks";
import {
  activateStylePackQuickTool,
  applyStylePackCaptionStyle,
  applyStylePackColorGrade,
  applyStylePackTransition,
  insertStylePackTitleCard,
  syncStylePackWorkspaceTools,
} from "./stylePackActions";

function makeClip(partial: Partial<Clip> & Pick<Clip, "id" | "mediaType" | "startFrame" | "durationFrames">): Clip {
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
    episodeSegments: [],
    tracks: [
      {
        id: "t-video",
        type: "video",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [
          makeClip({ id: "v1", mediaType: "video", startFrame: 0, durationFrames: 60 }),
          makeClip({ id: "v2", mediaType: "video", startFrame: 60, durationFrames: 90 }),
        ],
      },
      {
        id: "t-text",
        type: "text",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [
          makeClip({ id: "txt1", mediaType: "text", startFrame: 10, durationFrames: 40, textContent: "Title" }),
          makeClip({
            id: "cap1",
            mediaType: "text",
            startFrame: 70,
            durationFrames: 40,
            captionGroupId: "grp-1",
            textContent: "Subtitle",
          }),
        ],
      },
    ],
  };
}

describe("stylePacks pure helpers", () => {
  it("resolves preset targets with selection > segment > captions priority and guards whole-timeline color grade", () => {
    const timeline = makeTimeline();
    const segIntro: EpisodeSegment = { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 60 };

    // Selection wins over segment
    expect(
      resolvePresetTargetClips({
        timeline,
        selectedClipIds: new Set(["v2"]),
        segment: segIntro,
        kind: "visual",
      }).map((c) => c.id),
    ).toEqual(["v2"]);

    // Segment fallback when nothing selected
    expect(
      resolvePresetTargetClips({
        timeline,
        selectedClipIds: new Set(),
        segment: segIntro,
        kind: "visual",
      }).map((c) => c.id),
    ).toEqual(["v1"]);

    // No selection & no segment -> visual returns empty (never grades whole timeline blindly)
    expect(
      resolvePresetTargetClips({
        timeline,
        selectedClipIds: new Set(),
        segment: null,
        kind: "visual",
      }),
    ).toEqual([]);

    // Text without selection/segment falls back to caption group clips only
    expect(
      resolvePresetTargetClips({
        timeline,
        selectedClipIds: new Set(),
        segment: null,
        kind: "text",
      }).map((c) => c.id),
    ).toEqual(["cap1"]);
  });

  it("builds title entries, clamps transition frames, and formats prompt tool guidance", () => {
    const cozy = getStylePack("cozyVlog")!;
    const entry = buildStylePackTitleEntry(cozy, 45, 30, "zh-CN");
    expect(entry.startFrame).toBe(45);
    expect(entry.durationFrames).toBe(105);
    expect(entry.textStyle.fontName).toBe("Georgia");
    expect(entry.transform.centerY).toBe(0.78);

    expect(transitionFramesForPack(cozy, 30, 12)).toBe(12);
    expect(transitionFramesForPack(cozy, 30, 40)).toBe(18);

    const zhGuide = buildStylePackPromptGuidance("knowledgeTalkingHead", "zh-CN").join("\n");
    expect(zhGuide).toContain("remove_filler_words");
    expect(zhGuide).toContain("auto_cut_to_beats");
    expect(buildStylePackPromptGuidance("auto", "zh-CN")).toEqual([]);
  });
});

describe("stylePackActions workspace switching and timeline writes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    editMocks.currentTimeline.mockReturnValue(makeTimeline());
    editMocks.addTextsAutoTrack.mockResolvedValue({ changed: true, affectedClipIds: ["new-txt"] });
    useEditorUiStore.setState({
      toolMode: "pointer",
      mediaPanelVisible: false,
      inspectorPanelVisible: false,
      mediaTab: "material",
      mediaSubTab: "import",
      inspectorTab: "text",
      activeFrame: 30,
      selectedClipIds: new Set(),
    });
  });

  it("syncs workspace tools without forcing hidden panels open, while quick tools open target tabs", () => {
    syncStylePackWorkspaceTools("knowledgeTalkingHead");
    expect(useEditorUiStore.getState().toolMode).toBe("razor");
    expect(useEditorUiStore.getState().inspectorTab).toBe("audio");
    expect(useEditorUiStore.getState().mediaPanelVisible).toBe(false);

    activateStylePackQuickTool(STYLE_PACKS.cozyVlog.quickTools[3]); // ambienceSfx
    expect(useEditorUiStore.getState().toolMode).toBe("pointer");
    expect(useEditorUiStore.getState().mediaPanelVisible).toBe(true);
    expect(useEditorUiStore.getState().mediaTab).toBe("audio");
    expect(useEditorUiStore.getState().mediaSubTab).toBe("sound");
  });

  it("applies title, caption (respecting protectedFields), color grade, and transition presets", async () => {
    const inserted = await insertStylePackTitleCard("cozyVlog", "zh-CN", "周日咖啡");
    expect(inserted.addedClipIds).toEqual(["new-txt"]);
    expect(editMocks.addTextsAutoTrack).toHaveBeenCalledTimes(1);
    expect(editMocks.addTextsAutoTrack.mock.calls[0]?.[0]?.[0]?.content).toBe("周日咖啡");
    expect(useEditorUiStore.getState().selectedClipIds.has("new-txt")).toBe(true);

    useEditorUiStore.setState({ selectedClipIds: new Set(["cap1"]) });
    const styled = await applyStylePackCaptionStyle("knowledgeTalkingHead", null);
    expect(styled.count).toBe(1);
    expect(editMocks.setClipProperties).toHaveBeenCalledWith(
      ["cap1"],
      expect.objectContaining({
        respectProtectedFields: true,
        textStylePatch: expect.objectContaining({ fontName: "Helvetica-Bold", fontSize: 50 }),
      }),
    );

    const segIntro: EpisodeSegment = { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 60 };
    useEditorUiStore.setState({ selectedClipIds: new Set() });
    const graded = await applyStylePackColorGrade("cozyVlog", segIntro);
    expect(graded.count).toBe(1);
    expect(editMocks.setColorGrade).toHaveBeenCalledWith(
      ["v1"],
      STYLE_PACKS.cozyVlog.colorGradePreset,
    );

    useEditorUiStore.setState({ selectedClipIds: new Set(["v1"]) });
    const tr = await applyStylePackTransition("cozyVlog");
    expect(tr).toEqual({ applied: true, durationFrames: 18 });
    expect(editMocks.setTransition).toHaveBeenCalledWith("v1", "v2", "crossDissolve", 18);
  });
});
