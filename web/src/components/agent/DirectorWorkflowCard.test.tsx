// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, EpisodeSegment, MediaItem } from "../../lib/types";

const apiMocks = vi.hoisted(() => ({
  chatCancel: vi.fn(async () => {}),
  chatHistory: vi.fn(async () => []),
  chatHistoryAuthoritative: vi.fn(async () => []),
  chatSend: vi.fn(async () => {}),
  chatSessionSetOpen: vi.fn(async (id: string, isOpen: boolean) => ({
    id,
    messages: [],
    createdAt: 1,
    isOpen,
  })),
  chatSessions: vi.fn(async () => [
    { id: "chat-director", messages: [], createdAt: 1, isOpen: true },
  ]),
  onChatDelta: vi.fn(async () => () => {}),
  onChatToolCall: vi.fn(async () => () => {}),
  onChatDone: vi.fn(async () => () => {}),
}));

const editMocks = vi.hoisted(() => ({
  placeUserRoughCut: vi.fn(),
  addTextsAutoTrack: vi.fn(async () => ({ changed: true, affectedClipIds: ["title-1"] })),
  setClipProperties: vi.fn(async () => {}),
  setColorGrade: vi.fn(async () => {}),
  setTransition: vi.fn(async () => {}),
}));

vi.mock("../../lib/api", () => ({
  isTauri: true,
  ...apiMocks,
}));

vi.mock("../../store/editActions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../store/editActions")>();
  return {
    ...actual,
    placeUserRoughCut: editMocks.placeUserRoughCut,
    addTextsAutoTrack: editMocks.addTextsAutoTrack,
    setClipProperties: editMocks.setClipProperties,
    setColorGrade: editMocks.setColorGrade,
    setTransition: editMocks.setTransition,
  };
});

import { DIRECTOR_MEMORY_STORAGE_KEY } from "../../lib/directorMemory";
import { useChatStore } from "../../store/chatStore";
import { useDirectorMemoryStore } from "../../store/directorMemoryStore";
import { useDirectorStore } from "../../store/directorStore";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import { useSettingsStore } from "../../store/settingsStore";
import { useEditorUiStore } from "../../store/uiStore";
import { PersonalWorkbench } from "../media/PersonalWorkbench";
import { AgentPanel } from "./AgentPanel";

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

function makeMedia(id: string, name: string, folderId?: string): MediaItem {
  return {
    id,
    name,
    type: "video",
    duration: 25,
    hasAudio: true,
    favorite: false,
    folderId: folderId ?? null,
    path: `/Users/julie/Private/${name}`,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useDirectorMemoryStore.getState().resetForTest();
  useDirectorStore.getState().resetForTest();
  useSettingsStore.setState({ byokProvider: "anthropic" });
  useProjectStore.setState({
    projectEpoch: 7,
    projectPath: "/tmp/Episode1.opentake",
    timelineVersion: 1,
    compatibilityReadOnly: false,
    timeline: {
      fps: 30,
      width: 1920,
      height: 1080,
      settingsConfigured: true,
      episodeSegments: [],
      tracks: [],
    },
  });
  useMediaStore.setState({
    items: [
      makeMedia("m1", "开场手冲.mov", "f1"),
      makeMedia("m2", "书桌口播.mov", "f2"),
    ],
    folders: [
      { id: "f1", name: "空镜" },
      { id: "f2", name: "口播" },
    ],
    importing: false,
    error: null,
  });
  useEditorUiStore.setState({
    agentPanelVisible: false,
    mediaPanelVisible: false,
    mediaTab: "audio",
    selectedMediaAssetIds: new Set(),
  });
  useChatStore.setState({
    sessionId: "chat-director",
    messages: [],
    streaming: false,
    streamingId: null,
    sessionMessages: {},
    sessionOrder: [],
    drafts: {},
    draftOrder: [],
    blockedMessageKeys: {},
    blockedMessageOrder: [],
    historyResyncRequests: {},
    resyncingSessionIds: {},
    resyncSessionOrder: [],
    deletedSessionIds: {},
    deletedSessionOrder: [],
    projectEpoch: null,
    projectPath: null,
    projectGeneration: 0,
    sessionVersions: {},
    composerDraft: null,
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

describe("AI Director workflow inside AgentPanel", () => {
  it("runs Stage 1 read-only footage watch without adding extra textareas, tabs, or localStorage writes", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    await act(async () => {
      root!.render(<AgentPanel />);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Preserve AgentPanel's single-textarea & session-tab invariants.
    expect(container!.querySelectorAll("textarea")).toHaveLength(1);
    expect(container!.querySelectorAll('[role="tab"]')).toHaveLength(1);
    expect(
      container!.querySelector('[data-testid="director-inspection-status"]')?.textContent,
    ).toContain("待看片");

    const noteInput = container!.querySelector<HTMLInputElement>(
      'input[aria-label="本集主题 / 备注（可选）"]',
    )!;
    await act(async () => setInputValue(noteInput, "周末咖啡与效率方法"));

    // Fill composer first and verify prompt contents + zero host path disclosure.
    await act(async () => buttonWithText("填入输入框微调").click());
    const composer = container!.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(composer.value).toContain("[mediaRef: m1]");
    expect(composer.value).toContain("空镜");
    expect(composer.value).toContain("inspect_media");
    expect(composer.value).toContain("严禁改动时间线");
    expect(composer.value).toContain("周末咖啡与效率方法");
    expect(composer.value).not.toContain("/Users/julie");

    // Direct send dispatches through chatSend without mutating the timeline.
    await act(async () => {
      buttonWithText("发给 AI 先看素材（不改时间线）").click();
      await Promise.resolve();
    });
    expect(apiMocks.chatSend).toHaveBeenCalledTimes(1);
    expect(apiMocks.chatSend.mock.calls[0]?.[1]).toContain("严禁改动时间线");
    expect(setItemSpy).not.toHaveBeenCalled();
    setItemSpy.mockRestore();
  });

  it("updates the inspection badge after inspect_media runs, supports Stage 2 discussion, and gates Stage 3 on named segments", async () => {
    const inspectedMessages: ChatMessage[] = [
      {
        id: "assistant-1",
        role: "assistant",
        content: "已看完两条素材，推荐 Cozy Vlog。",
        toolCalls: [],
        blocks: [
          { type: "toolUse", id: "call-1", name: "inspect_media", input: { mediaRef: "m1", overview: true } },
          { type: "toolUse", id: "call-2", name: "get_transcript", input: {} },
          { type: "text", text: "已看完两条素材，推荐 Cozy Vlog。" },
        ],
        createdAt: 2,
      },
    ];
    apiMocks.chatSessions.mockResolvedValueOnce([
      { id: "chat-director", messages: inspectedMessages, createdAt: 1, isOpen: true },
    ]);

    await act(async () => {
      root!.render(<AgentPanel />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(
      container!.querySelector('[data-testid="director-inspection-status"]')?.textContent,
    ).toContain("2");

    // Stage 2: lock Cozy Vlog style and populate read-only discussion prompt.
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-director-stage="discuss"]')!.click(),
    );
    await act(async () => buttonWithText("拍板：Cozy Vlog").click());
    expect(useDirectorStore.getState().styleHint).toBe("cozyVlog");
    const composer = container!.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(composer.value).toContain("Cozy Vlog");
    expect(composer.value).toContain("不要修改时间线");

    // Clicking "去左侧「本集分段」" opens media panel on material tab.
    await act(async () => buttonWithText("去左侧「本集分段」建片头/正片").click());
    expect(useEditorUiStore.getState().mediaPanelVisible).toBe(true);
    expect(useEditorUiStore.getState().mediaTab).toBe("material");

    // Stage 3: blocked when no named episode segments exist.
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-director-stage="execute"]')!.click(),
    );
    expect(container!.textContent).toContain("还没有命名片段");

    // Once segments exist, Stage 3 sends strictly scoped editScope.segmentId prompt.
    const segments: EpisodeSegment[] = [
      { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
      { id: "main-1", name: "正片 1", role: "main", startFrame: 90, endFrame: 7290 },
    ];
    await act(async () => {
      useProjectStore.setState((state) => ({
        timeline: { ...state.timeline, episodeSegments: segments },
      }));
    });
    const segSelect = container!.querySelector<HTMLSelectElement>('select[aria-label="目标分段"]')!;
    await act(async () => setSelectValue(segSelect, "main-1"));
    await act(async () => {
      buttonWithText("按已定方案让 AI 剪此段").click();
      await Promise.resolve();
    });

    expect(apiMocks.chatSend).toHaveBeenCalledTimes(1);
    const sent = String(apiMocks.chatSend.mock.calls[0]?.[1] ?? "");
    expect(sent).toContain('editScope: {"segmentId": "main-1"}');
    expect(sent).toContain("[90, 7290)");
    expect(sent).toContain("Cozy Vlog");
  });

  it("switches workspace tools and applies Style Pack presets while respecting protectedFields", async () => {
    useProjectStore.setState({
      projectEpoch: 7,
      projectPath: "/tmp/Episode1.opentake",
      timelineVersion: 1,
      compatibilityReadOnly: false,
      timeline: {
        fps: 30,
        width: 1920,
        height: 1080,
        settingsConfigured: true,
        episodeSegments: [
          { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
        ],
        tracks: [
          {
            id: "t-v",
            type: "video",
            muted: false,
            hidden: false,
            syncLocked: true,
            clips: [
              {
                id: "v1",
                mediaRef: "m1",
                mediaType: "video",
                sourceClipType: "video",
                startFrame: 0,
                durationFrames: 45,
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
              },
              {
                id: "v2",
                mediaRef: "m2",
                mediaType: "video",
                sourceClipType: "video",
                startFrame: 45,
                durationFrames: 45,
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
              },
            ],
          },
          {
            id: "t-t",
            type: "text",
            muted: false,
            hidden: false,
            syncLocked: true,
            clips: [
              {
                id: "cap1",
                mediaRef: "text",
                mediaType: "text",
                sourceClipType: "text",
                startFrame: 10,
                durationFrames: 30,
                trimStartFrame: 0,
                trimEndFrame: 0,
                speed: 1,
                volume: 1,
                fadeInFrames: 0,
                fadeOutFrames: 0,
                fadeInInterpolation: "smooth",
                fadeOutInterpolation: "smooth",
                opacity: 1,
                captionGroupId: "g1",
                textContent: "第一句字幕",
                transform: {
                  centerX: 0.5,
                  centerY: 0.85,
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
      },
    });
    useEditorUiStore.setState({
      toolMode: "pointer",
      mediaPanelVisible: false,
      inspectorPanelVisible: false,
      selectedClipIds: new Set(["v1"]),
    });

    await act(async () => {
      root!.render(<AgentPanel />);
      await Promise.resolve();
      await Promise.resolve();
    });

    const styleSelect = container!.querySelector<HTMLSelectElement>('select[aria-label="风格倾向"]')!;
    await act(async () => setSelectValue(styleSelect, "knowledgeTalkingHead"));

    expect(container!.querySelector('[data-testid="director-style-pack-panel"]')).not.toBeNull();
    expect(useEditorUiStore.getState().toolMode).toBe("razor");
    expect(useEditorUiStore.getState().inspectorTab).toBe("audio");

    // Quick tool switches panel & tab
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-style-quick-tool="razorAndCaptions"]')!.click(),
    );
    expect(useEditorUiStore.getState().mediaPanelVisible).toBe(true);
    expect(useEditorUiStore.getState().mediaTab).toBe("subtitle");

    // One-click presets call existing undoable editActions
    await act(async () => {
      buttonWithText("插入风格标题卡").click();
      await Promise.resolve();
    });
    expect(editMocks.addTextsAutoTrack).toHaveBeenCalledTimes(1);

    await act(async () => {
      buttonWithText("套用字幕样式").click();
      await Promise.resolve();
    });
    expect(editMocks.setClipProperties).toHaveBeenCalledWith(
      ["cap1"],
      expect.objectContaining({ respectProtectedFields: true }),
    );

    useEditorUiStore.setState({ selectedClipIds: new Set(["v1"]) });
    await act(async () => {
      buttonWithText("套用画面色调").click();
      await Promise.resolve();
    });
    expect(editMocks.setColorGrade).toHaveBeenCalledWith(["v1"], expect.any(Object));

    await act(async () => {
      buttonWithText("套用切点叠化").click();
      await Promise.resolve();
    });
    expect(editMocks.setTransition).toHaveBeenCalledWith("v1", "v2", "crossDissolve", 8);
  });

  it("persists cross-episode director memory without host paths and carries it into Episode 2", async () => {
    await act(async () => {
      root!.render(<AgentPanel />);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Select Cozy Vlog and save it as cross-episode default style
    const styleSelect = container!.querySelector<HTMLSelectElement>('select[aria-label="风格倾向"]')!;
    await act(async () => setSelectValue(styleSelect, "cozyVlog"));
    await act(async () => buttonWithText("设为跨集默认风格").click());

    // Open cross-episode memory panel and save series profile + rule + episode snapshot
    await act(async () =>
      container!.querySelector<HTMLButtonElement>('[data-testid="director-memory-toggle"]')!.click(),
    );
    expect(container!.querySelectorAll("textarea")).toHaveLength(1);
    expect(container!.querySelectorAll('[role="tab"]')).toHaveLength(1);

    const introInput = container!.querySelector<HTMLInputElement>('input[aria-label="片头固定范式"]')!;
    await act(async () => setInputValue(introInput, "固定 5 秒手冲空镜 /Users/julie/secret.mov"));
    await act(async () => buttonWithText("保存系列偏好").click());

    const ruleInput = container!.querySelector<HTMLInputElement>('input[aria-label="新增一条跨集规则"]')!;
    await act(async () => setInputValue(ruleInput, "永远保留自然环境声"));
    await act(async () => buttonWithText("记入跨集记忆").click());

    await act(async () => buttonWithText("沉淀本集分段与风格").click());

    const persisted = localStorage.getItem(DIRECTOR_MEMORY_STORAGE_KEY) ?? "";
    expect(persisted).toContain("cozyVlog");
    expect(persisted).toContain("Episode1");
    expect(persisted).toContain("永远保留自然环境声");
    expect(persisted).not.toContain("/Users/julie");

    // Switch to Episode 2 -> default style & cross-episode memory carry over into watch prompt
    await act(async () => {
      useProjectStore.setState({
        projectEpoch: 8,
        projectPath: "/tmp/Episode2.opentake",
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(useDirectorStore.getState().styleHint).toBe("cozyVlog");
    await act(async () => buttonWithText("填入输入框微调").click());
    const composer = container!.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(composer.value).toContain("跨集导演记忆");
    expect(composer.value).toContain("固定 5 秒手冲空镜");
    expect(composer.value).toContain("永远保留自然环境声");
    expect(composer.value).toContain("Episode1");
    expect(composer.value).not.toContain("/Users/julie");
  });
});

describe("PersonalWorkbench handoff to AI Director", () => {
  it("scopes the read-only watch prompt to checked raw media and opens AgentPanel without placing clips", async () => {
    await act(async () => root!.render(<PersonalWorkbench />));

    const firstCheckbox = container!.querySelector<HTMLInputElement>(
      'input[aria-label="把开场手冲.mov放进初剪"]',
    )!;
    await act(async () => firstCheckbox.click());
    await act(async () => buttonWithText("先让 AI 导演看素材（只看不改）").click());

    expect(editMocks.placeUserRoughCut).not.toHaveBeenCalled();
    expect(useEditorUiStore.getState().agentPanelVisible).toBe(true);
    expect(useDirectorStore.getState().stage).toBe("watch");
    expect(useDirectorStore.getState().mediaScope).toBe("selected");
    expect(useDirectorStore.getState().workbenchSelectedIds).toEqual(["m1"]);

    const draft = useChatStore.getState().composerDraft ?? "";
    expect(draft).toContain("[mediaRef: m1]");
    expect(draft).not.toContain("[mediaRef: m2]");
    expect(draft).toContain("严禁改动时间线");
    expect(draft).not.toContain("/Users/julie");
  });
});
