// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Timeline } from "../../lib/types";

const editMocks = vi.hoisted(() => ({
  setClipProperties: vi.fn(async () => {}),
  setProtectedFields: vi.fn(async () => {}),
  placeMedia: vi.fn(async () => ({ changed: true, affectedClipIds: ["cue-a1"] })),
  linkClips: vi.fn(async () => {}),
  unlinkClips: vi.fn(async () => {}),
  moveClips: vi.fn(async () => {}),
}));

vi.mock("../../store/editActions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../store/editActions")>();
  return {
    ...actual,
    setClipProperties: editMocks.setClipProperties,
    setProtectedFields: editMocks.setProtectedFields,
    placeMedia: editMocks.placeMedia,
    linkClips: editMocks.linkClips,
    unlinkClips: editMocks.unlinkClips,
    moveClips: editMocks.moveClips,
  };
});

import { t } from "../../i18n";
import { useChatStore } from "../../store/chatStore";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import { useTimelineLockStore } from "../../store/timelineLockStore";
import { useEditorUiStore } from "../../store/uiStore";
import { SafeAreaOverlay } from "../preview/SafeAreaOverlay";
import { TimelineSegmentStrip } from "../timeline/TimelineSegmentStrip";
import { TextTab } from "./TextTab";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function makeTextClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: "txt-1",
    mediaRef: "text",
    mediaType: "text",
    sourceClipType: "text",
    startFrame: 60,
    durationFrames: 90,
    trimStartFrame: 0,
    trimEndFrame: 0,
    speed: 1,
    volume: 1,
    fadeInFrames: 0,
    fadeOutFrames: 0,
    fadeInInterpolation: "smooth",
    fadeOutInterpolation: "smooth",
    opacity: 1,
    textContent: "标题示例",
    textStyle: {
      fontName: "Helvetica-Bold",
      fontSize: 80,
      fontScale: 1,
      color: { r: 1, g: 1, b: 1, a: 1 },
      alignment: "center",
      shadow: { enabled: true, color: { r: 0, g: 0, b: 0, a: 0.6 }, offsetX: 0, offsetY: -2, blur: 6 },
      background: { enabled: true, color: { r: 0, g: 0, b: 0, a: 0.5 } },
      border: { enabled: false, color: { r: 0, g: 0, b: 0, a: 1 } },
    },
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
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useTimelineLockStore.getState().resetForTest();
  useEditorUiStore.setState({
    safeAreaGuide: "off",
    slotSwapMode: false,
    selectedClipIds: new Set(["txt-1"]),
    selectedTimelineRange: null,
    agentPanelVisible: false,
    toast: null,
  });
  useChatStore.setState({ composerDraft: null });
  const clip = makeTextClip();
  const timeline: Timeline = {
    fps: 30,
    width: 1920,
    height: 1080,
    settingsConfigured: true,
    episodeSegments: [
      { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 150 },
    ],
    tracks: [
      { id: "t-text", type: "text", muted: false, hidden: false, syncLocked: true, clips: [clip] },
      { id: "t-audio", type: "audio", muted: false, hidden: false, syncLocked: true, clips: [] },
    ],
  };
  useProjectStore.setState({ timeline });
  useMediaStore.setState({
    items: [
      {
        id: "sfx-1",
        name: "ding.wav",
        type: "audio",
        duration: 0.6,
        hasAudio: true,
        favorite: false,
      },
    ],
    folders: [],
    importing: false,
    error: null,
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("P0 WYSIWYG TextTab, SafeAreaOverlay, CueLink, and Segment Lock Strip", () => {
  it("renders SafeAreaOverlay modes only when active and supports TextTab +/- step & CueLink bind", async () => {
    await act(async () => root!.render(<SafeAreaOverlay mode="off" />));
    expect(container!.querySelector('[data-testid="preview-safe-area-overlay"]')).toBeNull();

    await act(async () => root!.render(<SafeAreaOverlay mode="youtubeEndScreen" />));
    const overlay = container!.querySelector('[data-testid="preview-safe-area-overlay"]');
    expect(overlay?.getAttribute("data-safe-area-mode")).toBe("youtubeEndScreen");

    const clip = makeTextClip();
    await act(async () => root!.render(<TextTab clip={clip} t={t} />));

    // Font size +4 step button
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-testid="text-font-size-inc"]')!.click(),
    );
    expect(editMocks.setClipProperties).toHaveBeenCalledWith(["txt-1"], {
      textStylePatch: { fontSize: 84 },
    });

    // Cue Link bind places SFX at frame 60 and links clips
    await act(async () => {
      container!.querySelector<HTMLButtonElement>('[data-testid="cue-link-bind"]')!.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(editMocks.placeMedia).toHaveBeenCalledTimes(1);
    expect(editMocks.linkClips).toHaveBeenCalledWith(["txt-1", "cue-a1"]);
  });

  it("locks segments in TimelineSegmentStrip, blocks locked AI patch, and toggles Slot Swap mode", async () => {
    const segments = useProjectStore.getState().timeline.episodeSegments!;
    await act(async () =>
      root!.render(<TimelineSegmentStrip segments={segments} fps={30} hasClips={true} />),
    );

    // Toggle Slot Swap mode
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-testid="slot-swap-mode-toggle"]')!.click(),
    );
    expect(useEditorUiStore.getState().slotSwapMode).toBe(true);

    // Lock intro segment, then try Range-Locked AI Patch -> blocked with toast
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-segment-lock-id="intro"]')!.click(),
    );
    expect(useTimelineLockStore.getState().isSegmentLocked("intro")).toBe(true);

    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-testid="range-locked-ai-btn"]')!.click(),
    );
    expect(useChatStore.getState().composerDraft).toBeNull();
    expect(useEditorUiStore.getState().toast?.message).toContain("片头");

    // Unlock intro segment -> Range-Locked AI Patch fills scoped composerDraft and opens AgentPanel
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-segment-lock-id="intro"]')!.click(),
    );
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-testid="range-locked-ai-btn"]')!.click(),
    );
    expect(useEditorUiStore.getState().agentPanelVisible).toBe(true);
    expect(useChatStore.getState().composerDraft).toContain('editScope: {"clipIds":["txt-1"]}');
  });
});
