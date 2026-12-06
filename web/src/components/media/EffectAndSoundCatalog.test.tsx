// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Clip, Timeline } from "../../lib/types";
import type { SoundPreviewController } from "../../lib/soundCatalog";

const editMocks = vi.hoisted(() => ({
  setEffects: vi.fn(async () => {}),
  setColorGrade: vi.fn(async () => {}),
  setMasks: vi.fn(async () => {}),
  addMediaToTimeline: vi.fn(async () => {}),
}));

const libraryMocks = vi.hoisted(() => ({
  libraryFavorite: vi.fn(async () => ({
    id: "lib-new",
    type: "audio",
    category: "sound",
    favoritedAt: 2,
    source: "/sfx/pop.wav",
  })),
}));

vi.mock("../../store/editActions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../store/editActions")>();
  return {
    ...actual,
    setEffects: editMocks.setEffects,
    setColorGrade: editMocks.setColorGrade,
    setMasks: editMocks.setMasks,
    addMediaToTimeline: editMocks.addMediaToTimeline,
  };
});

vi.mock("../../lib/asset", () => ({
  assetUrl: (path: string | null | undefined) => (path ? `asset://${path}` : null),
}));

vi.mock("../../lib/libraryApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/libraryApi")>();
  return {
    ...actual,
    libraryFavorite: libraryMocks.libraryFavorite,
  };
});

import { useChatStore } from "../../store/chatStore";
import { useDirectorStore } from "../../store/directorStore";
import { useLibraryStore } from "../../store/libraryStore";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import { useEditorUiStore } from "../../store/uiStore";
import { EffectCatalogTab } from "./EffectCatalogTab";
import { SoundLibraryTab } from "./SoundLibraryTab";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function makeClip(overrides: Partial<Clip> = {}): Clip {
  return {
    id: "clip-1",
    mediaRef: "m1",
    mediaType: "video",
    sourceClipType: "video",
    startFrame: 0,
    durationFrames: 60,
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
    effects: [],
    ...overrides,
  };
}

function makeTimeline(clip: Clip = makeClip()): Timeline {
  return {
    fps: 30,
    width: 1920,
    height: 1080,
    settingsConfigured: true,
    episodeSegments: [],
    tracks: [
      {
        id: "t1",
        type: "video",
        muted: false,
        hidden: false,
        syncLocked: true,
        clips: [clip],
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  useDirectorStore.getState().resetForTest();
  useProjectStore.setState({ timeline: makeTimeline() });
  useMediaStore.setState({ items: [], folders: [], importing: false, error: null });
  useEditorUiStore.setState({
    selectedClipIds: new Set(["clip-1"]),
    agentPanelVisible: false,
  });
  useChatStore.setState({ composerDraft: null });
  useLibraryStore.setState({
    entries: [],
    loading: false,
    error: null,
    refresh: vi.fn(async () => {}),
    importToProject: vi.fn(async () => ({
      id: "imported-sfx",
      name: "whoosh.wav",
      path: "/proj/whoosh.wav",
    })),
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

describe("EffectCatalogTab", () => {
  it("previews effects live without mutating the timeline and applies shader/look presets", async () => {
    useDirectorStore.setState({ styleHint: "cozyVlog" });
    await act(async () => root!.render(<EffectCatalogTab />));

    expect(container!.querySelectorAll('[role="tablist"]')).toHaveLength(0);
    expect(container!.querySelectorAll('[role="tab"]')).toHaveLength(0);

    // Live preview updates filter CSS and compare-original toggles it back to none
    const surface = () =>
      container!.querySelector<HTMLDivElement>('[data-testid="effect-preview-surface"]')!;
    expect(surface().style.filter).toContain("grayscale(100%)");
    expect(editMocks.setEffects).not.toHaveBeenCalled();

    const compareBtn = container!.querySelector<HTMLButtonElement>(
      '[data-testid="effect-compare-toggle"]',
    )!;
    await act(async () => compareBtn.click());
    expect(surface().style.filter).toBe("none");
    await act(async () => compareBtn.click());
    expect(surface().style.filter).toContain("grayscale(100%)");

    // Default 100% shader click preserves exact MediaPanel contract
    const grayscaleBtn = container!.querySelector<HTMLButtonElement>(
      '[data-testid="effect-preset"][data-effect-name="grayscale"]',
    )!;
    await act(async () => {
      grayscaleBtn.click();
      await Promise.resolve();
    });
    expect(editMocks.setEffects).toHaveBeenCalledWith("clip-1" ? ["clip-1"] : [], [
      { name: "grayscale", params: {}, enabled: true },
    ]);

    // Applying a Cozy Vlog look calls setColorGrade; vignette look calls setMasks
    const warmLookBtn = container!.querySelector<HTMLButtonElement>(
      '[data-testid="effect-catalog-apply"][data-effect-catalog-id="cozyWarmDaylight"]',
    )!;
    await act(async () => {
      warmLookBtn.click();
      await Promise.resolve();
    });
    expect(editMocks.setColorGrade).toHaveBeenCalledTimes(1);

    const vignetteBtn = container!.querySelector<HTMLButtonElement>(
      '[data-testid="effect-catalog-apply"][data-effect-catalog-id="cozySoftVignette"]',
    )!;
    await act(async () => {
      vignetteBtn.click();
      await Promise.resolve();
    });
    expect(editMocks.setMasks).toHaveBeenCalledTimes(1);
  });
});

describe("SoundLibraryTab", () => {
  it("auditions project, global library, and reference SFX cues, places at playhead, and stops on unmount", async () => {
    const mockController: SoundPreviewController = {
      activeId: vi.fn(() => null),
      playUrl: vi.fn(async () => ({ ok: true })),
      playSynthCue: vi.fn(() => ({ ok: true })),
      stop: vi.fn(),
    };

    useMediaStore.setState({
      items: [
        {
          id: "proj-sfx-1",
          name: "pop-short.wav",
          type: "audio",
          duration: 0.9,
          hasAudio: true,
          favorite: false,
          path: "/sfx/pop-short.wav",
        },
        {
          id: "imported-sfx",
          name: "whoosh.wav",
          type: "audio",
          duration: 1.2,
          hasAudio: true,
          favorite: false,
          path: "/proj/whoosh.wav",
        },
      ],
      folders: [],
      importing: false,
      error: null,
    });
    useLibraryStore.setState({
      entries: [
        {
          id: "lib-sfx-1",
          type: "audio",
          category: "sound",
          favoritedAt: 1,
          source: "/lib/whoosh.wav",
          storedPath: "/lib/whoosh.wav",
        },
      ],
    });

    await act(async () => {
      root!.render(
        <SoundLibraryTab
          query=""
          previewController={mockController}
          onPlace={editMocks.addMediaToTimeline}
        />,
      );
      await Promise.resolve();
    });

    // Respect MediaPanel's task-list and tablist invariants
    expect(container!.querySelectorAll('[role="tablist"]')).toHaveLength(0);
    expect(container!.querySelector('button[title="排序"]')).toBeNull();
    expect(container!.querySelector('button[title="筛选"]')).toBeNull();

    // Preview & place a project SFX
    const projRow = container!.querySelector<HTMLElement>('[data-project-sound-id="proj-sfx-1"]')!;
    const projPreviewBtn = projRow.querySelector<HTMLButtonElement>("button")!;
    await act(async () => {
      projPreviewBtn.click();
      await Promise.resolve();
    });
    expect(mockController.playUrl).toHaveBeenCalledWith(
      "proj-sfx-1",
      "asset:///sfx/pop-short.wav",
      expect.any(Function),
    );

    const placeBtn = [...projRow.querySelectorAll<HTMLButtonElement>("button")].find((btn) =>
      btn.textContent?.includes("放播放头"),
    )!;
    await act(async () => {
      placeBtn.click();
      await Promise.resolve();
    });
    expect(editMocks.addMediaToTimeline).toHaveBeenCalledTimes(1);

    // Audition built-in reference cue & hand off AI generation draft
    const cuePreviewBtn = container!.querySelector<HTMLButtonElement>(
      '[data-sfx-cue-preview="crisp-ding"]',
    )!;
    await act(async () => cuePreviewBtn.click());
    expect(mockController.playSynthCue).toHaveBeenCalledTimes(1);

    const cueGenBtn = container!.querySelector<HTMLButtonElement>(
      '[data-sfx-cue-generate="crisp-ding"]',
    )!;
    await act(async () => cueGenBtn.click());
    expect(useEditorUiStore.getState().agentPanelVisible).toBe(true);
    expect(useChatStore.getState().composerDraft).toContain("generate_audio");

    // Unmount stops active audio preview cleanly
    await act(async () => root!.unmount());
    root = null;
    expect(mockController.stop).toHaveBeenCalled();
  });
});
