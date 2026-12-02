/**
 * Previewable Sound-Effect (SFX) catalog helpers and safe audition controller.
 *
 * Combines:
 * 1. Project audio SFX items (short clips or items in SFX/音效 folders)
 * 2. Cross-project global sound library entries (`category === "sound"`)
 * 3. Auditionable reference SFX cues synthesized on-device via Web Audio API
 *    (with zero network/binary assets and honest AI generation handoff)
 */

import { folderPathLabel } from "./directorWorkflow";
import type { StylePackId } from "./stylePacks";
import type { MediaFolder, MediaItem } from "./types";

export type SoundStyleFilter = "all" | "cozyVlog" | "knowledgeTalkingHead" | "transition";
export type SynthSfxKind = "softPop" | "warmSwoosh" | "crispDing" | "keyTick" | "warmChime";

export interface BuiltinSfxCue {
  id: string;
  styleFilter: Exclude<SoundStyleFilter, "all">;
  recommendedStyle?: StylePackId;
  labelKey: string;
  usageKey: string;
  promptZh: string;
  promptEn: string;
  durationMs: number;
  synthKind: SynthSfxKind;
}

export const BUILTIN_SFX_CUES: readonly BuiltinSfxCue[] = [
  {
    id: "soft-pop",
    styleFilter: "cozyVlog",
    recommendedStyle: "cozyVlog",
    labelKey: "media.sound.cue.softPop.name",
    usageKey: "media.sound.cue.softPop.usage",
    promptZh: "请用 generate_audio 生成一条 0.4 秒温暖柔和的木质气泡轻响（soft wooden pop）音效，适合 Cozy Vlog 字幕或小贴纸出现，音量克制不刺耳。",
    promptEn: "Use generate_audio to create a 0.4s soft warm wooden pop SFX suitable for a Cozy Vlog caption or sticker entrance.",
    durationMs: 220,
    synthKind: "softPop",
  },
  {
    id: "warm-swoosh",
    styleFilter: "transition",
    recommendedStyle: "cozyVlog",
    labelKey: "media.sound.cue.warmSwoosh.name",
    usageKey: "media.sound.cue.warmSwoosh.usage",
    promptZh: "请用 generate_audio 生成一条 0.6 秒柔和的空气翻页/轻刷过渡音效（gentle warm paper/air swoosh），适合 Cozy Vlog 章节叠化转场。",
    promptEn: "Use generate_audio to create a 0.6s gentle warm air/page swoosh SFX for a Cozy Vlog chapter dissolve transition.",
    durationMs: 360,
    synthKind: "warmSwoosh",
  },
  {
    id: "crisp-ding",
    styleFilter: "knowledgeTalkingHead",
    recommendedStyle: "knowledgeTalkingHead",
    labelKey: "media.sound.cue.crispDing.name",
    usageKey: "media.sound.cue.crispDing.usage",
    promptZh: "请用 generate_audio 生成一条 0.5 秒干净通透的重点提示音（clean minimal bell ding），适合知识口播/教学视频弹出核心要点标题卡。",
    promptEn: "Use generate_audio to create a 0.5s clean minimal bell ding SFX for a Knowledge / Talking-Head key-point callout.",
    durationMs: 320,
    synthKind: "crispDing",
  },
  {
    id: "key-tick",
    styleFilter: "knowledgeTalkingHead",
    recommendedStyle: "knowledgeTalkingHead",
    labelKey: "media.sound.cue.keyTick.name",
    usageKey: "media.sound.cue.keyTick.usage",
    promptZh: "请用 generate_audio 生成一条 0.25 秒干脆轻柔的机械轻敲/打字点缀音（subtle soft key click），适合口播要点逐条列表出现。",
    promptEn: "Use generate_audio to create a 0.25s subtle soft key-tick SFX for bullet points appearing in a talking-head explainer.",
    durationMs: 140,
    synthKind: "keyTick",
  },
  {
    id: "warm-chime",
    styleFilter: "transition",
    recommendedStyle: "cozyVlog",
    labelKey: "media.sound.cue.warmChime.name",
    usageKey: "media.sound.cue.warmChime.usage",
    promptZh: "请用 generate_audio 生成一条 0.9 秒温暖柔和的收尾双音风铃/电钢琴和弦（warm soft chime），适合片头定场或片尾收束。",
    promptEn: "Use generate_audio to create a 0.9s warm soft chime SFX for an intro reveal or gentle episode outro.",
    durationMs: 480,
    synthKind: "warmChime",
  },
];

const SFX_KEYWORD_RE = /sfx|sound|音效|提示|转场|whoosh|swoosh|pop|ding|click|chime|bell|foley/i;
const SHORT_SFX_MAX_SECONDS = 20;

/**
 * Select ready project audio items suitable for the SFX catalog.
 * When `showAllAudio` is false, prioritizes short clips (<= 20s) or items
 * whose name / folder matches SFX keywords.
 */
export function selectProjectSfxItems(
  items: readonly MediaItem[],
  folders: readonly MediaFolder[],
  query: string,
  showAllAudio: boolean,
): { sfxItems: MediaItem[]; totalProjectAudioCount: number } {
  const q = query.trim().toLowerCase();
  const readyAudio = items.filter((item) => item.type === "audio" && !item.missing);
  const matchingQuery = readyAudio.filter((item) => {
    if (!q) return true;
    const folder = (folderPathLabel(item.folderId, folders) ?? "").toLowerCase();
    return item.name.toLowerCase().includes(q) || folder.includes(q);
  });

  if (showAllAudio) {
    return { sfxItems: matchingQuery, totalProjectAudioCount: readyAudio.length };
  }

  const prioritized = matchingQuery.filter((item) => {
    const folder = folderPathLabel(item.folderId, folders) ?? "";
    const isShort = Number.isFinite(item.duration) && item.duration > 0 && item.duration <= SHORT_SFX_MAX_SECONDS;
    return isShort || SFX_KEYWORD_RE.test(item.name) || SFX_KEYWORD_RE.test(folder);
  });

  return { sfxItems: prioritized, totalProjectAudioCount: readyAudio.length };
}

export function filterBuiltinSfxCues(
  cues: readonly BuiltinSfxCue[],
  styleFilter: SoundStyleFilter,
  query: string,
  resolveText: (key: string) => string,
): BuiltinSfxCue[] {
  const q = query.trim().toLowerCase();
  return cues.filter((cue) => {
    if (styleFilter !== "all" && cue.styleFilter !== styleFilter) return false;
    if (!q) return true;
    const label = resolveText(cue.labelKey).toLowerCase();
    const usage = resolveText(cue.usageKey).toLowerCase();
    return label.includes(q) || usage.includes(q) || cue.id.toLowerCase().includes(q);
  });
}

export interface PlayableAudioLike {
  play: () => Promise<void> | void;
  pause: () => void;
  currentTime: number;
  onended: ((this: GlobalEventHandlers, ev: Event) => unknown) | (() => void) | null;
  onerror: OnErrorEventHandler | (() => void) | null;
}

export interface SoundPreviewResult {
  ok: boolean;
  reason?: "unavailable" | "playbackFailed";
}

export interface SoundPreviewController {
  activeId: () => string | null;
  playUrl: (
    id: string,
    url: string | null,
    onEnd: () => void,
  ) => Promise<SoundPreviewResult>;
  playSynthCue: (cue: BuiltinSfxCue, onEnd: () => void) => SoundPreviewResult;
  stop: () => void;
}

export function createSoundPreviewController(deps?: {
  createAudio?: (url: string) => PlayableAudioLike;
  createAudioContext?: () => AudioContext | null;
}): SoundPreviewController {
  let currentId: string | null = null;
  let currentAudio: PlayableAudioLike | null = null;
  let currentContext: AudioContext | null = null;
  let currentTimer: ReturnType<typeof setTimeout> | null = null;
  let currentOnEnd: (() => void) | null = null;

  const stop = () => {
    if (currentTimer !== null) {
      clearTimeout(currentTimer);
      currentTimer = null;
    }
    if (currentAudio) {
      currentAudio.onended = null;
      currentAudio.onerror = null;
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch {
        // Ignore media element teardown errors.
      }
      currentAudio = null;
    }
    if (currentContext) {
      try {
        void currentContext.close();
      } catch {
        // Ignore AudioContext close errors.
      }
      currentContext = null;
    }
    const notify = currentOnEnd;
    currentId = null;
    currentOnEnd = null;
    notify?.();
  };

  const resolveAudioContext = (): AudioContext | null => {
    if (deps?.createAudioContext) return deps.createAudioContext();
    if (typeof window === "undefined") return null;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      return new Ctor();
    } catch {
      return null;
    }
  };

  const playUrl = async (
    id: string,
    url: string | null,
    onEnd: () => void,
  ): Promise<SoundPreviewResult> => {
    stop();
    if (!url) return { ok: false, reason: "unavailable" };
    const createAudio =
      deps?.createAudio ??
      ((src: string) => {
        if (typeof Audio === "undefined") {
          throw new Error("Audio element unavailable");
        }
        return new Audio(src);
      });
    try {
      const audio = createAudio(url);
      currentId = id;
      currentAudio = audio;
      currentOnEnd = onEnd;
      audio.onended = () => {
        if (currentId === id) stop();
      };
      audio.onerror = () => {
        if (currentId === id) stop();
      };
      await audio.play();
      return { ok: true };
    } catch {
      stop();
      return { ok: false, reason: "playbackFailed" };
    }
  };

  const playSynthCue = (cue: BuiltinSfxCue, onEnd: () => void): SoundPreviewResult => {
    stop();
    const ctx = resolveAudioContext();
    if (!ctx) return { ok: false, reason: "unavailable" };
    try {
      const now = ctx.currentTime;
      const durSec = Math.max(0.08, cue.durationMs / 1000);
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.18, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + durSec);

      const osc = ctx.createOscillator();
      if (cue.synthKind === "softPop") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + durSec);
      } else if (cue.synthKind === "warmSwoosh") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(480, now + durSec * 0.5);
        osc.frequency.exponentialRampToValueAtTime(160, now + durSec);
      } else if (cue.synthKind === "crispDing") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(1046.5, now);
        osc.frequency.exponentialRampToValueAtTime(1318.5, now + durSec * 0.35);
      } else if (cue.synthKind === "keyTick") {
        osc.type = "square";
        osc.frequency.setValueAtTime(780, now);
        osc.frequency.exponentialRampToValueAtTime(260, now + durSec);
      } else {
        osc.type = "sine";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + durSec * 0.45);
      }

      osc.connect(gain);
      osc.start(now);
      osc.stop(now + durSec + 0.02);

      currentId = cue.id;
      currentContext = ctx;
      currentOnEnd = onEnd;
      currentTimer = setTimeout(() => {
        if (currentId === cue.id) stop();
      }, cue.durationMs + 40);
      return { ok: true };
    } catch {
      stop();
      return { ok: false, reason: "playbackFailed" };
    }
  };

  return {
    activeId: () => currentId,
    playUrl,
    playSynthCue,
    stop,
  };
}
