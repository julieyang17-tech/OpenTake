// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EpisodeSegment, MediaItem, Timeline } from "../../lib/types";

const editMocks = vi.hoisted(() => ({
  placeUserRoughCut: vi.fn(),
  upsertEpisodeSegment: vi.fn(),
  removeEpisodeSegment: vi.fn(),
}));

vi.mock("../../store/editActions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../store/editActions")>();
  return {
    ...actual,
    placeUserRoughCut: editMocks.placeUserRoughCut,
    upsertEpisodeSegment: editMocks.upsertEpisodeSegment,
    removeEpisodeSegment: editMocks.removeEpisodeSegment,
  };
});

import { useChatStore } from "../../store/chatStore";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import { useEditorUiStore } from "../../store/uiStore";
import { TimelineSegmentStrip } from "../timeline/TimelineSegmentStrip";
import { EpisodeSegmentManager } from "./EpisodeSegmentManager";
import { PersonalWorkbench } from "./PersonalWorkbench";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  setter?.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function buttonWithText(text: string): HTMLButtonElement {
  const found = [...(container?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
    (button) => button.textContent?.trim() === text,
  );
  expect(found, `button "${text}"`).toBeDefined();
  return found!;
}

function timelineWithSegments(segments: EpisodeSegment[], withClip = true): Timeline {
  return {
    fps: 30,
    width: 1920,
    height: 1080,
    settingsConfigured: true,
    episodeSegments: segments,
    tracks: withClip
      ? [
          {
            id: "v1",
            type: "video",
            muted: false,
            hidden: false,
            syncLocked: true,
            clips: [
              {
                id: "clip-1",
                mediaRef: "media-1",
                mediaType: "video",
                sourceClipType: "video",
                startFrame: 0,
                durationFrames: 300,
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
        ]
      : [],
  };
}

function mediaItem(id: string, name: string): MediaItem {
  return {
    id,
    name,
    type: "video",
    duration: 4,
    hasAudio: true,
    favorite: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  editMocks.placeUserRoughCut.mockResolvedValue({
    changed: true,
    actionName: "Place User Rough Cut",
    affectedClipIds: [],
    timelineVersion: 1,
    summary: "",
  });
  editMocks.upsertEpisodeSegment.mockResolvedValue({
    changed: true,
    actionName: "Upsert Episode Segment",
    affectedClipIds: [],
    timelineVersion: 1,
    summary: "",
  });
  editMocks.removeEpisodeSegment.mockResolvedValue({
    changed: true,
    actionName: "Remove Episode Segment",
    affectedClipIds: [],
    timelineVersion: 1,
    summary: "",
  });
  useProjectStore.setState({
    projectEpoch: 1,
    projectPath: "/tmp/Episode.opentake",
    timelineVersion: 1,
    compatibilityReadOnly: false,
    timeline: timelineWithSegments([]),
  });
  useMediaStore.setState({
    items: [mediaItem("m1", "开场.mov"), mediaItem("m2", "主体.mov")],
    folders: [],
    importing: false,
    error: null,
  });
  useEditorUiStore.setState({
    currentFrame: 0,
    activeFrame: 0,
    selectedTimelineRange: null,
    activeSegmentId: null,
    exportDialogOpen: false,
    exportSegmentId: null,
    agentPanelVisible: false,
  });
  useChatStore.setState({ composerDraft: null });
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

describe("EpisodeSegmentManager", () => {
  it("creates an intro segment and a touching main segment, while rejecting overlaps", async () => {
    await act(async () => root!.render(<EpisodeSegmentManager />));

    const nameInput = container!.querySelector<HTMLInputElement>('input[aria-label="片段名称"]')!;
    const roleSelect = container!.querySelector<HTMLSelectElement>('select[aria-label="分段类型"]')!;
    const startInput = container!.querySelector<HTMLInputElement>('input[aria-label="起始帧"]')!;
    const endInput = container!.querySelector<HTMLInputElement>('input[aria-label="结束帧"]')!;

    await act(async () => {
      setInputValue(nameInput, "每集片头");
      setSelectValue(roleSelect, "intro");
      setInputValue(startInput, "0");
      setInputValue(endInput, "90");
    });
    await act(async () => {
      buttonWithText("保存片段").click();
      await Promise.resolve();
    });

    expect(editMocks.upsertEpisodeSegment).toHaveBeenCalledWith({
      id: "intro",
      name: "每集片头",
      role: "intro",
      startFrame: 0,
      endFrame: 90,
    });

    // Mirror persisted intro in the store, then verify overlapping range is rejected.
    await act(async () => {
      useProjectStore.setState({
        timeline: timelineWithSegments([
          { id: "intro", name: "每集片头", role: "intro", startFrame: 0, endFrame: 90 },
        ]),
      });
    });

    await act(async () => {
      setInputValue(nameInput, "正片 1");
      setSelectValue(roleSelect, "main");
      setInputValue(startInput, "60");
      setInputValue(endInput, "300");
    });
    await act(async () => {
      buttonWithText("保存片段").click();
      await Promise.resolve();
    });
    expect(editMocks.upsertEpisodeSegment).toHaveBeenCalledTimes(1);
    expect(container!.querySelector('[role="alert"]')?.textContent).toContain("每集片头");

    // Touching range [90, 7290) is accepted.
    await act(async () => {
      setInputValue(startInput, "90");
      setInputValue(endInput, "7290");
    });
    await act(async () => {
      buttonWithText("保存片段").click();
      await Promise.resolve();
    });
    expect(editMocks.upsertEpisodeSegment).toHaveBeenLastCalledWith({
      id: "main-1",
      name: "正片 1",
      role: "main",
      startFrame: 90,
      endFrame: 7290,
    });
  });

  it("edits, locates, exports, scopes AI, and removes an existing segment", async () => {
    const intro: EpisodeSegment = {
      id: "intro",
      name: "片头",
      role: "intro",
      startFrame: 0,
      endFrame: 90,
    };
    const main1: EpisodeSegment = {
      id: "main-1",
      name: "正片 1",
      role: "main",
      startFrame: 90,
      endFrame: 300,
    };
    useProjectStore.setState({ timeline: timelineWithSegments([intro, main1]) });

    await act(async () => root!.render(<EpisodeSegmentManager />));

    const mainRow = container!.querySelector<HTMLElement>('[data-episode-segment-id="main-1"]')!;
    expect(mainRow.textContent).toContain("首尾相接");

    const rowButton = (label: string) =>
      [...mainRow.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) => button.textContent?.trim() === label,
      )!;

    // Locate moves playhead and marks half-open range.
    await act(async () => rowButton("定位").click());
    expect(useEditorUiStore.getState().currentFrame).toBe(90);
    expect(useEditorUiStore.getState().selectedTimelineRange).toEqual({
      startFrame: 90,
      endFrame: 300,
    });
    expect(useEditorUiStore.getState().activeSegmentId).toBe("main-1");

    // Export opens ExportDialog targeted to this segment.
    await act(async () => rowButton("导出此段").click());
    expect(useEditorUiStore.getState().exportDialogOpen).toBe(true);
    expect(useEditorUiStore.getState().exportSegmentId).toBe("main-1");

    // AI edit populates composerDraft with explicit segmentId scope and opens AgentPanel.
    await act(async () => rowButton("AI 改此段").click());
    expect(useEditorUiStore.getState().agentPanelVisible).toBe(true);
    expect(useChatStore.getState().composerDraft).toContain("main-1");
    expect(useChatStore.getState().composerDraft).toContain("[90, 300)");

    // Edit preserves existing id when saving updated name/range.
    await act(async () => rowButton("编辑").click());
    const nameInput = container!.querySelector<HTMLInputElement>('input[aria-label="片段名称"]')!;
    await act(async () => setInputValue(nameInput, "正片第一段"));
    await act(async () => {
      buttonWithText("更新片段").click();
      await Promise.resolve();
    });
    expect(editMocks.upsertEpisodeSegment).toHaveBeenCalledWith({
      id: "main-1",
      name: "正片第一段",
      role: "main",
      startFrame: 90,
      endFrame: 300,
    });

    // Delete calls removeEpisodeSegment.
    await act(async () => {
      rowButton("删除").click();
      await Promise.resolve();
    });
    expect(editMocks.removeEpisodeSegment).toHaveBeenCalledWith("main-1");
  });
});

describe("PersonalWorkbench rough-cut continuation after segment", () => {
  it("omits afterSegmentId by default and passes it when continuing after a segment", async () => {
    useProjectStore.setState({
      timeline: timelineWithSegments([
        { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
      ]),
    });

    await act(async () => root!.render(<PersonalWorkbench />));

    const includeCheckbox = container!.querySelector<HTMLInputElement>(
      'input[aria-label="把开场.mov放进初剪"]',
    )!;
    await act(async () => includeCheckbox.click());

    // Default: start at frame 0 on new tracks (afterSegmentId undefined).
    await act(async () => {
      buttonWithText("按这个顺序放到时间线").click();
      await Promise.resolve();
    });
    expect(editMocks.placeUserRoughCut).toHaveBeenLastCalledWith(
      [{ mediaRef: "m1", mediaType: "video", durationFrames: 120, hasAudio: true }],
      "",
      150,
      undefined,
    );

    // Select continuing after intro segment.
    const afterSelect = container!.querySelector<HTMLSelectElement>('select[aria-label="放置起点"]')!;
    await act(async () => setSelectValue(afterSelect, "intro"));
    await act(async () => {
      buttonWithText("按这个顺序放到时间线").click();
      await Promise.resolve();
    });
    expect(editMocks.placeUserRoughCut).toHaveBeenLastCalledWith(
      [{ mediaRef: "m1", mediaType: "video", durationFrames: 120, hasAudio: true }],
      "",
      150,
      "intro",
    );
  });
});

describe("TimelineSegmentStrip", () => {
  it("renders ordered segments and focuses or exports on click", async () => {
    const segments: EpisodeSegment[] = [
      { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
      { id: "main-1", name: "正片 1", role: "main", startFrame: 90, endFrame: 300 },
    ];
    await act(async () =>
      root!.render(<TimelineSegmentStrip segments={segments} fps={30} hasClips />),
    );

    const pill = container!.querySelector<HTMLButtonElement>('[data-timeline-segment-id="main-1"]')!;
    await act(async () => pill.click());
    expect(useEditorUiStore.getState().currentFrame).toBe(90);
    expect(useEditorUiStore.getState().selectedTimelineRange).toEqual({
      startFrame: 90,
      endFrame: 300,
    });

    const exportBtn = container!.querySelector<HTMLButtonElement>(
      'button[aria-label="导出此段: 片头"]',
    )!;
    await act(async () => exportBtn.click());
    expect(useEditorUiStore.getState().exportDialogOpen).toBe(true);
    expect(useEditorUiStore.getState().exportSegmentId).toBe("intro");
  });
});
