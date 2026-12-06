/**
 * Previewable visual effect & look catalog for the personal Mac workbench.
 *
 * Covers the closed GPU shader registry (`grayscale`, `sepia`, `invert`) plus
 * curated Cozy Vlog and Knowledge / Talking-Head looks backed by existing
 * `setColorGrade`, `setMasks`, and `setEffects` commands.
 */

import { newAdvertisedEffect, type AdvertisedEffectName } from "./effects";
import type { StylePackId } from "./stylePacks";
import type { ColorGradeInput, EffectInput, MaskInput } from "./types";

export type EffectCatalogCategory = "all" | "shader" | "cozyVlog" | "knowledgeTalkingHead";

export interface EffectCatalogEntry {
  id: string;
  category: Exclude<EffectCatalogCategory, "all">;
  labelKey: string;
  descKey: string;
  recommendedStyle?: StylePackId;
  /** Present on the 3 base GPU shader entries (`grayscale` / `sepia` / `invert`). */
  shaderEffectName?: AdvertisedEffectName;
  defaultAmount?: number;
  /** Optional additional shader effect applied alongside a creative look. */
  extraEffect?: EffectInput;
  colorGrade?: ColorGradeInput;
  vignetteMask?: MaskInput;
}

export interface EffectPreviewCss {
  filter: string;
  warmOverlayOpacity: number;
  coolOverlayOpacity: number;
  vignetteOverlay: string | null;
}

export const EFFECT_CATALOG_ENTRIES: readonly EffectCatalogEntry[] = [
  {
    id: "grayscale",
    category: "shader",
    labelKey: "inspector.effects.grayscale",
    descKey: "effectCatalog.grayscale.desc",
    shaderEffectName: "grayscale",
    defaultAmount: 1,
  },
  {
    id: "sepia",
    category: "shader",
    labelKey: "inspector.effects.sepia",
    descKey: "effectCatalog.sepia.desc",
    shaderEffectName: "sepia",
    defaultAmount: 1,
  },
  {
    id: "invert",
    category: "shader",
    labelKey: "inspector.effects.invert",
    descKey: "effectCatalog.invert.desc",
    shaderEffectName: "invert",
    defaultAmount: 1,
  },
  {
    id: "cozyWarmDaylight",
    category: "cozyVlog",
    labelKey: "effectCatalog.cozyWarmDaylight.name",
    descKey: "effectCatalog.cozyWarmDaylight.desc",
    recommendedStyle: "cozyVlog",
    colorGrade: {
      exposure: 0.06,
      temperature: 0.16,
      tint: 0.02,
      contrast: 0.95,
      saturation: 1.08,
    },
  },
  {
    id: "cozySoftSepia",
    category: "cozyVlog",
    labelKey: "effectCatalog.cozySoftSepia.name",
    descKey: "effectCatalog.cozySoftSepia.desc",
    recommendedStyle: "cozyVlog",
    colorGrade: {
      exposure: 0.04,
      temperature: 0.1,
      tint: 0.01,
      contrast: 0.94,
      saturation: 0.92,
    },
    extraEffect: { name: "sepia", params: { amount: 0.28 }, enabled: true },
  },
  {
    id: "cozySoftVignette",
    category: "cozyVlog",
    labelKey: "effectCatalog.cozySoftVignette.name",
    descKey: "effectCatalog.cozySoftVignette.desc",
    recommendedStyle: "cozyVlog",
    vignetteMask: {
      shape: {
        kind: "circle",
        center: { x: 0.5, y: 0.5 },
        radius: { x: 0.46, y: 0.46 },
      },
      feather: 0.24,
      invert: false,
    },
  },
  {
    id: "studioClean",
    category: "knowledgeTalkingHead",
    labelKey: "effectCatalog.studioClean.name",
    descKey: "effectCatalog.studioClean.desc",
    recommendedStyle: "knowledgeTalkingHead",
    colorGrade: {
      exposure: 0.04,
      temperature: -0.02,
      tint: 0,
      contrast: 1.08,
      saturation: 1.03,
    },
  },
  {
    id: "crispMonochrome",
    category: "knowledgeTalkingHead",
    labelKey: "effectCatalog.crispMonochrome.name",
    descKey: "effectCatalog.crispMonochrome.desc",
    recommendedStyle: "knowledgeTalkingHead",
    colorGrade: {
      exposure: 0.02,
      temperature: 0,
      tint: 0,
      contrast: 1.14,
      saturation: 0.85,
    },
    extraEffect: { name: "grayscale", params: { amount: 0.85 }, enabled: true },
  },
  {
    id: "speakerSpotlight",
    category: "knowledgeTalkingHead",
    labelKey: "effectCatalog.speakerSpotlight.name",
    descKey: "effectCatalog.speakerSpotlight.desc",
    recommendedStyle: "knowledgeTalkingHead",
    vignetteMask: {
      shape: {
        kind: "circle",
        center: { x: 0.5, y: 0.48 },
        radius: { x: 0.42, y: 0.44 },
      },
      feather: 0.2,
      invert: false,
    },
  },
];

export function filterEffectCatalog(
  entries: readonly EffectCatalogEntry[],
  category: EffectCatalogCategory,
  query: string,
  resolveText: (key: string) => string,
): EffectCatalogEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (category !== "all" && entry.category !== category) return false;
    if (!q) return true;
    const label = resolveText(entry.labelKey).toLowerCase();
    const desc = resolveText(entry.descKey).toLowerCase();
    return (
      label.includes(q) ||
      desc.includes(q) ||
      entry.id.toLowerCase().includes(q)
    );
  });
}

function clampAmount(amount: number): number {
  if (!Number.isFinite(amount)) return 1;
  return Math.max(0.1, Math.min(1, Math.round(amount * 100) / 100));
}

/**
 * Build the `EffectInput` payload for one of the 3 closed GPU shaders.
 * At default full strength (`1`), returns `newAdvertisedEffect(name)` with
 * empty `params: {}` to match the existing backend default contract.
 */
export function buildShaderEffectPayload(
  name: AdvertisedEffectName,
  amount: number = 1,
): EffectInput {
  const clamped = clampAmount(amount);
  if (Math.abs(clamped - 1) < 1e-6) {
    return newAdvertisedEffect(name);
  }
  return { name, params: { amount: clamped }, enabled: true };
}

/** Compute live CSS preview filter & vignette overlays for an EffectCatalogEntry. */
export function computeEffectPreviewCss(
  entry: EffectCatalogEntry,
  amount: number = 1,
  compareOriginal: boolean = false,
): EffectPreviewCss {
  if (compareOriginal) {
    return {
      filter: "none",
      warmOverlayOpacity: 0,
      coolOverlayOpacity: 0,
      vignetteOverlay: null,
    };
  }

  const filters: string[] = [];
  if (entry.colorGrade) {
    const exposure = entry.colorGrade.exposure ?? 0;
    const contrast = entry.colorGrade.contrast ?? 1;
    const saturation = entry.colorGrade.saturation ?? 1;
    const brightness = Math.max(0.5, Math.min(1.6, 1 + exposure * 1.4));
    filters.push(`brightness(${brightness.toFixed(2)})`);
    filters.push(`contrast(${contrast.toFixed(2)})`);
    filters.push(`saturate(${saturation.toFixed(2)})`);
  }

  if (entry.shaderEffectName) {
    const clamped = clampAmount(amount);
    filters.push(`${entry.shaderEffectName}(${Math.round(clamped * 100)}%)`);
  } else if (entry.extraEffect) {
    const extraAmt = clampAmount(entry.extraEffect.params?.amount ?? 1);
    filters.push(`${entry.extraEffect.name}(${Math.round(extraAmt * 100)}%)`);
  }

  const temp = entry.colorGrade?.temperature ?? 0;
  const warmOverlayOpacity = temp > 0 ? Math.min(0.24, temp * 1.1) : 0;
  const coolOverlayOpacity = temp < 0 ? Math.min(0.2, Math.abs(temp) * 1.2) : 0;

  let vignetteOverlay: string | null = null;
  if (entry.vignetteMask?.shape?.kind === "circle") {
    const { center, radius } = entry.vignetteMask.shape;
    const cx = Math.round(center.x * 100);
    const cy = Math.round(center.y * 100);
    const inner = Math.max(20, Math.round(Math.min(radius.x, radius.y) * 100));
    vignetteOverlay = `radial-gradient(ellipse at ${cx}% ${cy}%, transparent ${inner}%, rgba(0,0,0,0.68) 100%)`;
  }

  return {
    filter: filters.length > 0 ? filters.join(" ") : "none",
    warmOverlayOpacity,
    coolOverlayOpacity,
    vignetteOverlay,
  };
}
