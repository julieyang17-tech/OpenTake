// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from "vitest";
import {
  buildDirectorMemoryPromptLines,
  decodeDirectorMemory,
  deriveSafeEpisodeLabel,
  DIRECTOR_MEMORY_STORAGE_KEY,
  emptyDirectorMemorySnapshot,
  MAX_DIRECTOR_MEMORY_NOTES,
  sanitizeMemoryText,
  summarizeTimelineSegmentsForMemory,
} from "./directorMemory";
import { useDirectorMemoryStore } from "../store/directorMemoryStore";

beforeEach(() => {
  localStorage.clear();
  useDirectorMemoryStore.getState().resetForTest();
});

describe("directorMemory codec & sanitization", () => {
  it("scrubs macOS, Windows, and file:// paths from memory text and episode labels", () => {
    const scrubbed = sanitizeMemoryText(
      "参考 /Users/julie/Private/Ep01.mov 和 file:///Volumes/SSD/bgm.wav 以及 C:\\Users\\julie\\clip.mp4",
    );
    expect(scrubbed).not.toContain("/Users/julie");
    expect(scrubbed).not.toContain("/Volumes/SSD");
    expect(scrubbed).not.toContain("C:\\Users");
    expect(scrubbed).toContain("[local-path]");

    expect(deriveSafeEpisodeLabel("/Users/julie/Movies/VlogEp02.opentake", "未命名")).toBe(
      "VlogEp02",
    );
    expect(deriveSafeEpisodeLabel(null, "第 2 集")).toBe("第 2 集");
  });

  it("decodes malformed or oversized payloads fail-closed with bounds", () => {
    expect(decodeDirectorMemory("not-json")).toEqual(emptyDirectorMemorySnapshot());

    const rawNotes = Array.from({ length: 30 }, (_, index) => ({
      id: `n-${index}`,
      category: "pacing",
      text: `Rule ${index} /Users/julie/secret.mov`,
      updatedAt: index,
    }));
    const decoded = decodeDirectorMemory(
      JSON.stringify({
        version: 1,
        preferredStyleId: "cozyVlog",
        includeInPrompts: true,
        autoSwitchWorkspaceTools: false,
        seriesProfile: {
          introFormula: "4秒手冲空镜 /Users/julie/raw.mov",
        },
        notes: rawNotes,
      }),
    );

    expect(decoded.preferredStyleId).toBe("cozyVlog");
    expect(decoded.autoSwitchWorkspaceTools).toBe(false);
    expect(decoded.seriesProfile.introFormula).not.toContain("/Users/julie");
    expect(decoded.notes).toHaveLength(MAX_DIRECTOR_MEMORY_NOTES);
    expect(decoded.notes[0]?.text).not.toContain("/Users/julie");
  });

  it("formats segment summaries and cross-episode prompt blocks, respecting includeInPrompts", () => {
    const summary = summarizeTimelineSegmentsForMemory(
      {
        fps: 30,
        episodeSegments: [
          { id: "intro", name: "片头", role: "intro", startFrame: 0, endFrame: 90 },
          { id: "main-1", name: "正片 1", role: "main", startFrame: 90, endFrame: 7290 },
        ],
      },
      "zh-CN",
    );
    expect(summary).toContain("片头「片头」");
    expect(summary).toContain("正片「正片 1」");

    const store = useDirectorMemoryStore.getState();
    store.setPreferredStyleId("cozyVlog");
    store.updateSeriesProfile({ introFormula: "固定 5 秒环境空镜加集数标题" });
    store.addMemoryNote("guardrail", "不要改动我锁定的标题位置");

    const lines = buildDirectorMemoryPromptLines(useDirectorMemoryStore.getState(), "zh-CN");
    const block = lines.join("\n");
    expect(block).toContain("跨集导演记忆");
    expect(block).toContain("Cozy Vlog");
    expect(block).toContain("固定 5 秒环境空镜加集数标题");
    expect(block).toContain("不要改动我锁定的标题位置");
    expect(block).toContain("editScope.segmentId");

    useDirectorMemoryStore.getState().setIncludeInPrompts(false);
    expect(buildDirectorMemoryPromptLines(useDirectorMemoryStore.getState(), "zh-CN")).toEqual([]);
  });

  it("persists cross-episode memory across reloads and clears cleanly", () => {
    const store = useDirectorMemoryStore.getState();
    store.setPreferredStyleId("knowledgeTalkingHead");
    store.saveEpisodeSummary({
      projectPath: "/Users/julie/Projects/TechEp01.opentake",
      fallbackLabel: "未命名",
      styleId: "knowledgeTalkingHead",
      timeline: {
        fps: 30,
        episodeSegments: [
          { id: "intro", name: "开场钩子", role: "intro", startFrame: 0, endFrame: 120 },
        ],
      },
      takeaway: "开头先抛结论效果更好",
      locale: "zh-CN",
    });

    const raw = localStorage.getItem(DIRECTOR_MEMORY_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(raw).not.toContain("/Users/julie");
    expect(raw).toContain("TechEp01");

    useDirectorMemoryStore.getState().resetForTest();
    expect(useDirectorMemoryStore.getState().preferredStyleId).toBeNull();

    useDirectorMemoryStore.getState().reloadFromStorage();
    expect(useDirectorMemoryStore.getState().preferredStyleId).toBe("knowledgeTalkingHead");
    expect(useDirectorMemoryStore.getState().recentEpisodes[0]?.episodeLabel).toBe("TechEp01");

    useDirectorMemoryStore.getState().clearAllMemory();
    expect(localStorage.getItem(DIRECTOR_MEMORY_STORAGE_KEY)).toBeNull();
    expect(useDirectorMemoryStore.getState().recentEpisodes).toEqual([]);
  });
});
