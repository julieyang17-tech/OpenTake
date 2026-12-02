import { describe, expect, it, vi } from "vitest";
import {
  buildShaderEffectPayload,
  computeEffectPreviewCss,
  EFFECT_CATALOG_ENTRIES,
  filterEffectCatalog,
} from "./effectCatalog";
import {
  BUILTIN_SFX_CUES,
  createSoundPreviewController,
  filterBuiltinSfxCues,
  selectProjectSfxItems,
  type PlayableAudioLike,
} from "./soundCatalog";
import type { MediaFolder, MediaItem } from "./types";

describe("effectCatalog helpers", () => {
  it("filters entries by category and search query", () => {
    const resolve = (key: string) => key;
    expect(filterEffectCatalog(EFFECT_CATALOG_ENTRIES, "shader", "", resolve).map((e) => e.id)).toEqual([
      "grayscale",
      "sepia",
      "invert",
    ]);
    expect(
      filterEffectCatalog(EFFECT_CATALOG_ENTRIES, "cozyVlog", "warm", resolve).map((e) => e.id),
    ).toEqual(["cozyWarmDaylight"]);
  });

  it("builds exact default shader payload at 100% and explicit amount below 100%", () => {
    expect(buildShaderEffectPayload("grayscale", 1)).toEqual({
      name: "grayscale",
      params: {},
      enabled: true,
    });
    expect(buildShaderEffectPayload("sepia", 0.45)).toEqual({
      name: "sepia",
      params: { amount: 0.45 },
      enabled: true,
    });
  });

  it("computes live preview CSS and returns identity when comparing original", () => {
    const grayscale = EFFECT_CATALOG_ENTRIES.find((e) => e.id === "grayscale")!;
    expect(computeEffectPreviewCss(grayscale, 0.6, false).filter).toContain("grayscale(60%)");
    expect(computeEffectPreviewCss(grayscale, 0.6, true)).toEqual({
      filter: "none",
      warmOverlayOpacity: 0,
      coolOverlayOpacity: 0,
      vignetteOverlay: null,
    });

    const vignette = EFFECT_CATALOG_ENTRIES.find((e) => e.id === "cozySoftVignette")!;
    expect(computeEffectPreviewCss(vignette, 1, false).vignetteOverlay).toContain("radial-gradient");

    const warm = EFFECT_CATALOG_ENTRIES.find((e) => e.id === "cozyWarmDaylight")!;
    expect(computeEffectPreviewCss(warm, 1, false).warmOverlayOpacity).toBeGreaterThan(0);
  });
});

describe("soundCatalog helpers & audition controller", () => {
  it("prioritizes short project audio and SFX-named folders/items unless showAllAudio is true", () => {
    const folders: MediaFolder[] = [{ id: "f-sfx", name: "常用音效" }];
    const items: MediaItem[] = [
      { id: "a1", name: "soft-pop.wav", type: "audio", duration: 0.8, hasAudio: true, favorite: false },
      { id: "a2", name: "coffee-bgm.mp3", type: "audio", duration: 185, hasAudio: true, favorite: false },
      { id: "a3", name: "ambient-rain.wav", type: "audio", duration: 45, hasAudio: true, favorite: false, folderId: "f-sfx" },
      { id: "v1", name: "clip.mov", type: "video", duration: 12, hasAudio: true, favorite: false },
    ];

    const prioritized = selectProjectSfxItems(items, folders, "", false);
    expect(prioritized.sfxItems.map((item) => item.id)).toEqual(["a1", "a3"]);
    expect(prioritized.totalProjectAudioCount).toBe(3);

    const all = selectProjectSfxItems(items, folders, "", true);
    expect(all.sfxItems.map((item) => item.id)).toEqual(["a1", "a2", "a3"]);

    expect(
      filterBuiltinSfxCues(BUILTIN_SFX_CUES, "knowledgeTalkingHead", "", (k) => k).map((c) => c.id),
    ).toEqual(["crisp-ding", "key-tick"]);
  });

  it("stops the previous preview before starting another and fails gracefully when audio is unavailable", async () => {
    const created: Array<{ pause: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn> }> = [];
    const controller = createSoundPreviewController({
      createAudio: () => {
        const mock: PlayableAudioLike & {
          pause: ReturnType<typeof vi.fn>;
          play: ReturnType<typeof vi.fn>;
        } = {
          play: vi.fn(async () => {}),
          pause: vi.fn(),
          currentTime: 0,
          onended: null,
          onerror: null,
        };
        created.push(mock);
        return mock;
      },
      createAudioContext: () => null,
    });

    const onEnd1 = vi.fn();
    const onEnd2 = vi.fn();
    expect(await controller.playUrl("s1", "asset:///sfx/pop.wav", onEnd1)).toEqual({ ok: true });
    expect(controller.activeId()).toBe("s1");

    expect(await controller.playUrl("s2", "asset:///sfx/ding.wav", onEnd2)).toEqual({ ok: true });
    expect(created[0]?.pause).toHaveBeenCalledTimes(1);
    expect(onEnd1).toHaveBeenCalledTimes(1);
    expect(controller.activeId()).toBe("s2");

    expect(await controller.playUrl("s3", null, vi.fn())).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(created[1]?.pause).toHaveBeenCalledTimes(1);
    expect(onEnd2).toHaveBeenCalledTimes(1);

    expect(controller.playSynthCue(BUILTIN_SFX_CUES[0], vi.fn())).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });
});
