/**
 * Concrete Style Pack presets & tool profiles for the personal Mac workbench:
 * - `cozyVlog`: Cozy Vlog (warm daily storytelling, pointer/music/dissolve/warm color)
 * - `knowledgeTalkingHead`: Knowledge / Talking-Head (razor/captions/voice clarity/callout titles)
 *
 * Pure module — no React, no localStorage, no `useI18nStore`.
 */

import type { InspectorTabId, MediaSubTabId, MediaTabId, ToolMode } from "../store/uiStore";
import type { DirectorStyleId } from "./directorWorkflow";
import type {
  Clip,
  ColorGradeInput,
  EpisodeSegment,
  TextAutoTrackEntryReq,
  TextStyle,
  TextStylePatch,
  Timeline,
  Transform,
  TransitionKind,
} from "./types";

export type StylePackId = "cozyVlog" | "knowledgeTalkingHead";

export interface StylePackQuickTool {
  id: string;
  labelKey: string;
  toolMode: ToolMode;
  mediaTab?: MediaTabId;
  mediaSubTab?: MediaSubTabId;
  inspectorTab?: InspectorTabId;
  openMediaPanel?: boolean;
  openInspectorPanel?: boolean;
}

export interface StylePackDefinition {
  id: StylePackId;
  labelKey: string;
  summaryKey: string;
  defaultToolMode: ToolMode;
  defaultMediaTab: MediaTabId;
  defaultInspectorTab: InspectorTabId;
  quickTools: ReadonlyArray<StylePackQuickTool>;
  agentToolProfile: {
    preferredTools: readonly string[];
    avoidedTools: readonly string[];
  };
  titlePreset: {
    defaultTextZh: string;
    defaultTextEn: string;
    durationSeconds: number;
    textStyle: TextStyle;
    textStylePatch: TextStylePatch;
    transform: Transform;
  };
  captionPreset: {
    textStyle: TextStyle;
    textStylePatch: TextStylePatch;
    centerX: number;
    centerY: number;
  };
  colorGradePreset: ColorGradeInput;
  transitionPreset: {
    kind: TransitionKind;
    durationSeconds: number;
  };
  audioMixPreset: {
    speechVolume: number;
    bgmVolume: number;
    fadeSeconds: number;
  };
}

export function isConcreteStylePackId(value: string): value is StylePackId {
  return value === "cozyVlog" || value === "knowledgeTalkingHead";
}

const COZY_TITLE_STYLE: TextStyle = {
  fontName: "Georgia",
  fontSize: 76,
  fontScale: 1,
  color: { r: 1, g: 0.97, b: 0.91, a: 1 },
  alignment: "center",
  shadow: {
    enabled: true,
    color: { r: 0, g: 0, b: 0, a: 0.45 },
    offsetX: 0,
    offsetY: -2,
    blur: 8,
  },
  background: {
    enabled: false,
    color: { r: 0, g: 0, b: 0, a: 0.45 },
  },
  border: {
    enabled: false,
    color: { r: 0, g: 0, b: 0, a: 1 },
  },
};

const COZY_CAPTION_STYLE: TextStyle = {
  fontName: "Helvetica",
  fontSize: 42,
  fontScale: 1,
  color: { r: 0.99, g: 0.97, b: 0.93, a: 1 },
  alignment: "center",
  shadow: {
    enabled: true,
    color: { r: 0, g: 0, b: 0, a: 0.55 },
    offsetX: 0,
    offsetY: -2,
    blur: 6,
  },
  background: {
    enabled: false,
    color: { r: 0, g: 0, b: 0, a: 0.5 },
  },
  border: {
    enabled: false,
    color: { r: 0, g: 0, b: 0, a: 1 },
  },
};

const KNOWLEDGE_TITLE_STYLE: TextStyle = {
  fontName: "Helvetica-Bold",
  fontSize: 84,
  fontScale: 1,
  color: { r: 1, g: 1, b: 1, a: 1 },
  alignment: "center",
  shadow: {
    enabled: true,
    color: { r: 0, g: 0, b: 0, a: 0.5 },
    offsetX: 0,
    offsetY: -2,
    blur: 6,
  },
  background: {
    enabled: true,
    color: { r: 0.08, g: 0.1, b: 0.14, a: 0.78 },
  },
  border: {
    enabled: false,
    color: { r: 0, g: 0, b: 0, a: 1 },
  },
};

const KNOWLEDGE_CAPTION_STYLE: TextStyle = {
  fontName: "Helvetica-Bold",
  fontSize: 50,
  fontScale: 1,
  color: { r: 1, g: 0.96, b: 0.72, a: 1 },
  alignment: "center",
  shadow: {
    enabled: true,
    color: { r: 0, g: 0, b: 0, a: 0.65 },
    offsetX: 0,
    offsetY: -2,
    blur: 6,
  },
  background: {
    enabled: true,
    color: { r: 0.06, g: 0.08, b: 0.12, a: 0.72 },
  },
  border: {
    enabled: false,
    color: { r: 0, g: 0, b: 0, a: 1 },
  },
};

function styleToPatch(style: TextStyle): TextStylePatch {
  return {
    fontName: style.fontName,
    fontSize: style.fontSize,
    fontScale: style.fontScale,
    color: structuredClone(style.color),
    alignment: style.alignment,
    shadow: structuredClone(style.shadow),
    background: structuredClone(style.background),
    border: structuredClone(style.border),
  };
}

export const STYLE_PACKS: Readonly<Record<StylePackId, StylePackDefinition>> = {
  cozyVlog: {
    id: "cozyVlog",
    labelKey: "stylePack.cozyVlog.name",
    summaryKey: "stylePack.cozyVlog.summary",
    defaultToolMode: "pointer",
    defaultMediaTab: "music",
    defaultInspectorTab: "video",
    quickTools: [
      {
        id: "bgmAndBeats",
        labelKey: "stylePack.tool.bgmAndBeats",
        toolMode: "pointer",
        mediaTab: "music",
        openMediaPanel: true,
      },
      {
        id: "softDissolve",
        labelKey: "stylePack.tool.softDissolve",
        toolMode: "pointer",
        mediaTab: "transition",
        openMediaPanel: true,
      },
      {
        id: "warmColor",
        labelKey: "stylePack.tool.warmColor",
        toolMode: "pointer",
        inspectorTab: "video",
        openInspectorPanel: true,
      },
      {
        id: "ambienceSfx",
        labelKey: "stylePack.tool.ambienceSfx",
        toolMode: "pointer",
        mediaTab: "audio",
        mediaSubTab: "sound",
        openMediaPanel: true,
      },
    ],
    agentToolProfile: {
      preferredTools: [
        "inspect_media",
        "search_media",
        "detect_beats",
        "add_clips",
        "set_clip_properties",
        "set_color_grade",
        "add_texts",
      ],
      avoidedTools: ["remove_filler_words", "tighten_silences"],
    },
    titlePreset: {
      defaultTextZh: "今日份慢记录",
      defaultTextEn: "Cozy Episode Title",
      durationSeconds: 3.5,
      textStyle: COZY_TITLE_STYLE,
      textStylePatch: styleToPatch(COZY_TITLE_STYLE),
      transform: {
        centerX: 0.5,
        centerY: 0.78,
        width: 1,
        height: 1,
        rotation: 0,
        flipHorizontal: false,
        flipVertical: false,
      },
    },
    captionPreset: {
      textStyle: COZY_CAPTION_STYLE,
      textStylePatch: styleToPatch(COZY_CAPTION_STYLE),
      centerX: 0.5,
      centerY: 0.88,
    },
    colorGradePreset: {
      exposure: 0.05,
      temperature: 0.14,
      tint: 0.02,
      contrast: 0.96,
      saturation: 1.06,
    },
    transitionPreset: {
      kind: "crossDissolve",
      durationSeconds: 0.6,
    },
    audioMixPreset: {
      speechVolume: 0.95,
      bgmVolume: 0.28,
      fadeSeconds: 0.5,
    },
  },
  knowledgeTalkingHead: {
    id: "knowledgeTalkingHead",
    labelKey: "stylePack.knowledgeTalkingHead.name",
    summaryKey: "stylePack.knowledgeTalkingHead.summary",
    defaultToolMode: "razor",
    defaultMediaTab: "subtitle",
    defaultInspectorTab: "audio",
    quickTools: [
      {
        id: "razorAndCaptions",
        labelKey: "stylePack.tool.razorAndCaptions",
        toolMode: "razor",
        mediaTab: "subtitle",
        openMediaPanel: true,
      },
      {
        id: "calloutTitle",
        labelKey: "stylePack.tool.calloutTitle",
        toolMode: "pointer",
        mediaTab: "text",
        inspectorTab: "text",
        openMediaPanel: true,
        openInspectorPanel: true,
      },
      {
        id: "voiceClarity",
        labelKey: "stylePack.tool.voiceClarity",
        toolMode: "pointer",
        inspectorTab: "audio",
        openInspectorPanel: true,
      },
      {
        id: "cueSfx",
        labelKey: "stylePack.tool.cueSfx",
        toolMode: "pointer",
        mediaTab: "audio",
        mediaSubTab: "sound",
        openMediaPanel: true,
      },
    ],
    agentToolProfile: {
      preferredTools: [
        "inspect_media",
        "get_transcript",
        "remove_filler_words",
        "tighten_silences",
        "split_clip",
        "ripple_delete_ranges",
        "add_captions",
        "add_texts",
      ],
      avoidedTools: ["auto_cut_to_beats"],
    },
    titlePreset: {
      defaultTextZh: "核心要点",
      defaultTextEn: "Key Takeaway",
      durationSeconds: 3,
      textStyle: KNOWLEDGE_TITLE_STYLE,
      textStylePatch: styleToPatch(KNOWLEDGE_TITLE_STYLE),
      transform: {
        centerX: 0.5,
        centerY: 0.22,
        width: 1,
        height: 1,
        rotation: 0,
        flipHorizontal: false,
        flipVertical: false,
      },
    },
    captionPreset: {
      textStyle: KNOWLEDGE_CAPTION_STYLE,
      textStylePatch: styleToPatch(KNOWLEDGE_CAPTION_STYLE),
      centerX: 0.5,
      centerY: 0.85,
    },
    colorGradePreset: {
      exposure: 0.03,
      temperature: -0.02,
      tint: 0,
      contrast: 1.06,
      saturation: 1.02,
    },
    transitionPreset: {
      kind: "crossDissolve",
      durationSeconds: 0.25,
    },
    audioMixPreset: {
      speechVolume: 1,
      bgmVolume: 0.12,
      fadeSeconds: 0.25,
    },
  },
};

export function getStylePack(styleId: DirectorStyleId): StylePackDefinition | null {
  return isConcreteStylePackId(styleId) ? STYLE_PACKS[styleId] : null;
}

export function buildStylePackPromptGuidance(
  styleId: DirectorStyleId,
  locale: "zh-CN" | "en" = "zh-CN",
): string[] {
  const pack = getStylePack(styleId);
  if (!pack) return [];

  const preferred = pack.agentToolProfile.preferredTools.join(", ");
  const avoided = pack.agentToolProfile.avoidedTools.join(", ");

  if (locale === "en") {
    return [
      `[Active Style Pack: ${pack.id === "cozyVlog" ? "Cozy Vlog" : "Knowledge / Talking-Head"}]`,
      `- Preferred Agent tools: ${preferred}`,
      `- Avoid unless explicitly requested: ${avoided}`,
      `- Preset targets: title (${pack.titlePreset.textStyle.fontName} ${pack.titlePreset.textStyle.fontSize}px, y=${pack.titlePreset.transform.centerY}), captions (${pack.captionPreset.textStyle.fontName} ${pack.captionPreset.textStyle.fontSize}px, bg=${pack.captionPreset.textStyle.background.enabled ? "pill" : "none"}, y=${pack.captionPreset.centerY}), transition (${pack.transitionPreset.kind} ${pack.transitionPreset.durationSeconds}s), mix (speech ${Math.round(pack.audioMixPreset.speechVolume * 100)}% / BGM ${Math.round(pack.audioMixPreset.bgmVolume * 100)}%).`,
    ];
  }

  return [
    `【已启用风格包：${pack.id === "cozyVlog" ? "Cozy Vlog（温暖日常）" : "知识口播 / 教学"}】`,
    `- 优先工具：${preferred}`,
    `- 默认避免（除非我明确要求）：${avoided}`,
    `- 风格预设参考：标题（${pack.titlePreset.textStyle.fontName} ${pack.titlePreset.textStyle.fontSize}px，纵向位置 ${pack.titlePreset.transform.centerY}）、字幕（${pack.captionPreset.textStyle.fontName} ${pack.captionPreset.textStyle.fontSize}px，底框：${pack.captionPreset.textStyle.background.enabled ? "半透明底条" : "无底色"}，纵向位置 ${pack.captionPreset.centerY}）、转场（${pack.transitionPreset.kind} ${pack.transitionPreset.durationSeconds}s）、混音（人声 ${Math.round(pack.audioMixPreset.speechVolume * 100)}% / BGM ${Math.round(pack.audioMixPreset.bgmVolume * 100)}%）。`,
  ];
}

function clipMatchesKind(clip: Clip, kind: "text" | "visual"): boolean {
  if (kind === "text") return clip.mediaType === "text";
  return clip.mediaType === "video" || clip.mediaType === "image";
}

function clipOverlapsSegment(clip: Clip, segment: EpisodeSegment): boolean {
  const clipEnd = clip.startFrame + clip.durationFrames;
  return clip.startFrame < segment.endFrame && clipEnd > segment.startFrame;
}

/**
 * Resolve which timeline clips a one-click style preset should target:
 * 1. Selected matching clips (explicit user selection always wins);
 * 2. Else matching clips overlapping the active EpisodeSegment;
 * 3. Else for `"text"` only, existing caption clips (`captionGroupId` set);
 *    visual color grading never mutates the whole timeline without selection or segment.
 */
export function resolvePresetTargetClips(options: {
  timeline: Timeline;
  selectedClipIds: ReadonlySet<string>;
  segment: EpisodeSegment | null;
  kind: "text" | "visual";
}): Clip[] {
  const allMatching = options.timeline.tracks
    .flatMap((track) => track.clips)
    .filter((clip) => clipMatchesKind(clip, options.kind));

  const selected = allMatching.filter((clip) => options.selectedClipIds.has(clip.id));
  if (selected.length > 0) return selected;

  if (options.segment) {
    const inSegment = allMatching.filter((clip) => clipOverlapsSegment(clip, options.segment!));
    if (inSegment.length > 0) return inSegment;
  }

  if (options.kind === "text") {
    return allMatching.filter((clip) => Boolean(clip.captionGroupId));
  }

  return [];
}

export function buildStylePackTitleEntry(
  pack: StylePackDefinition,
  startFrame: number,
  fps: number,
  locale: "zh-CN" | "en" = "zh-CN",
  customText?: string,
): TextAutoTrackEntryReq {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const durationFrames = Math.max(1, Math.round(pack.titlePreset.durationSeconds * safeFps));
  const trimmed = customText?.trim();
  const content =
    trimmed && trimmed.length > 0
      ? trimmed
      : locale === "en"
        ? pack.titlePreset.defaultTextEn
        : pack.titlePreset.defaultTextZh;

  return {
    startFrame: Math.max(0, Math.round(startFrame)),
    durationFrames,
    content,
    textStyle: structuredClone(pack.titlePreset.textStyle),
    transform: structuredClone(pack.titlePreset.transform),
  };
}

export function transitionFramesForPack(
  pack: StylePackDefinition,
  fps: number,
  maximumDurationFrames: number,
): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const maxFrames = Math.max(1, Math.floor(maximumDurationFrames));
  const desired = Math.max(1, Math.round(pack.transitionPreset.durationSeconds * safeFps));
  return Math.min(maxFrames, desired);
}
