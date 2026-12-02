import { describe, expect, it } from "vitest";
import {
  buildDirectorDiscussPrompt,
  buildDirectorScopedExecutePrompt,
  buildDirectorWatchPrompt,
  deriveDirectorInspectionState,
  folderPathLabel,
  inspectableRawMedia,
  resolveDirectorTargetMedia,
} from "./directorWorkflow";
import type { ChatMessage, EpisodeSegment, MediaFolder, MediaItem } from "./types";

function makeMedia(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: "asset-1",
    name: "咖啡日常.mov",
    type: "video",
    duration: 42.34,
    hasAudio: true,
    favorite: false,
    path: "/Users/julie/Private/Footage/咖啡日常.mov",
    ...overrides,
  };
}

describe("directorWorkflow helpers", () => {
  it("filters out missing, text, and pending/failed generated assets", () => {
    const items: MediaItem[] = [
      makeMedia({ id: "v1", name: "a.mov", type: "video" }),
      makeMedia({ id: "a1", name: "voice.m4a", type: "audio" }),
      makeMedia({ id: "t1", name: "Title", type: "text" }),
      makeMedia({ id: "m1", name: "offline.mov", missing: true }),
      makeMedia({ id: "g1", name: "gen.mp4", generationStatus: "generating" }),
    ];
    expect(inspectableRawMedia(items).map((item) => item.id)).toEqual(["v1", "a1"]);
    expect(resolveDirectorTargetMedia(items, "all", new Set(["v1"])).map((i) => i.id)).toEqual([
      "v1",
      "a1",
    ]);
    expect(
      resolveDirectorTargetMedia(items, "selected", new Set(["a1"])).map((i) => i.id),
    ).toEqual(["a1"]);
  });

  it("builds nested folder breadcrumbs safely even when a cycle exists", () => {
    const folders: MediaFolder[] = [
      { id: "f1", name: "B-Roll" },
      { id: "f2", name: "咖啡", parentFolderId: "f1" },
      { id: "c1", name: "CycleA", parentFolderId: "c2" },
      { id: "c2", name: "CycleB", parentFolderId: "c1" },
    ];
    expect(folderPathLabel("f2", folders)).toBe("B-Roll / 咖啡");
    expect(folderPathLabel(null, folders)).toBeNull();
    expect(folderPathLabel("c1", folders)).toBe("CycleB / CycleA");
  });

  it("derives inspection vs mutation tool counts from chat messages", () => {
    const messages: ChatMessage[] = [
      {
        id: "m1",
        role: "assistant",
        content: "",
        toolCalls: [],
        blocks: [
          { type: "toolUse", id: "t1", name: "get_media", input: {} },
          { type: "toolUse", id: "t2", name: "inspect_media", input: { mediaRef: "asset-1", overview: true } },
          { type: "toolUse", id: "t3", name: "get_transcript", input: {} },
          { type: "text", text: "推荐 Cozy Vlog 风格，先定 15 秒片头。" },
        ],
        createdAt: 1,
      },
    ];
    expect(deriveDirectorInspectionState(messages)).toEqual({
      inspectedCount: 2,
      mediaCatalogRead: true,
      mutatingToolCount: 0,
      hasAssistantReply: true,
    });
  });

  it("builds a read-only watch prompt with mediaRefs and folders, without leaking host paths", () => {
    const prompt = buildDirectorWatchPrompt({
      media: [
        makeMedia({
          id: "asset-1",
          name: "周末做咖啡.mov",
          folderId: "f2",
          path: "/Users/julie/Private/secret-folder/周末做咖啡.mov",
        }),
      ],
      folders: [
        { id: "f1", name: "Vlog" },
        { id: "f2", name: "手冲", parentFolderId: "f1" },
      ],
      styleHint: "cozyVlog",
      episodeNote: "突出安静松弛的周末氛围",
      locale: "zh-CN",
    });

    expect(prompt).toContain("[mediaRef: asset-1]");
    expect(prompt).toContain("周末做咖啡.mov");
    expect(prompt).toContain("Vlog / 手冲");
    expect(prompt).toContain("inspect_media");
    expect(prompt).toContain("严禁改动时间线");
    expect(prompt).toContain("Cozy Vlog");
    expect(prompt).toContain("3–5 分钟");
    expect(prompt).not.toContain("/Users/julie");
    expect(prompt).not.toContain("secret-folder");
  });

  it("builds Stage 2 discussion prompts and Stage 3 scoped segment execution prompts", () => {
    const discuss = buildDirectorDiscussPrompt({
      preset: "confirmKnowledge",
      styleHint: "knowledgeTalkingHead",
      episodeNote: "讲清楚三个核心误区",
      locale: "zh-CN",
    });
    expect(discuss).toContain("知识口播 / 教学");
    expect(discuss).toContain("不要修改时间线");

    const segment: EpisodeSegment = {
      id: "main-1",
      name: "正片 1",
      role: "main",
      startFrame: 90,
      endFrame: 7290,
    };
    const execute = buildDirectorScopedExecutePrompt({
      segment,
      fps: 30,
      styleHint: "cozyVlog",
      episodeNote: "保留自然环境声",
      locale: "zh-CN",
    });
    expect(execute).toContain('editScope: {"segmentId": "main-1"}');
    expect(execute).toContain("[90, 7290)");
    expect(execute).toContain("Cozy Vlog");
    expect(execute).toContain("严禁改动范围外内容");
    expect(execute).toContain("已启用风格包");
    expect(execute).toContain("detect_beats");
  });

  it("embeds cross-episode director memory into prompts when enabled", () => {
    const prompt = buildDirectorWatchPrompt({
      media: [makeMedia({ id: "asset-1", name: "开场.mov" })],
      folders: [],
      styleHint: "knowledgeTalkingHead",
      episodeNote: "",
      memory: {
        version: 1,
        preferredStyleId: "knowledgeTalkingHead",
        includeInPrompts: true,
        autoSwitchWorkspaceTools: true,
        seriesProfile: {
          introFormula: "前 5 秒先给结论",
          pacingRule: "每段正片 3–4 分钟",
          subtitleAndVisualRule: "重点句加标题卡",
          audioAndBgmRule: "人声优先、BGM 轻铺",
          manualPolishBoundary: "锁定字号绝不覆盖",
        },
        notes: [
          {
            id: "n1",
            category: "guardrail",
            text: "不要切掉自然停顿",
            updatedAt: 1,
          },
        ],
        recentEpisodes: [],
      },
      locale: "zh-CN",
    });
    expect(prompt).toContain("跨集导演记忆");
    expect(prompt).toContain("前 5 秒先给结论");
    expect(prompt).toContain("不要切掉自然停顿");
    expect(prompt).toContain("remove_filler_words");
  });
});
