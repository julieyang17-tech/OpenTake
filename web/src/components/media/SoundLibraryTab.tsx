/**
 * Previewable Sound-Effect (SFX) Catalog inside MediaPanel -> Audio -> Sound.
 *
 * Combines:
 * 1. Current project short/SFX audio items (preview, place at playhead, star to global SFX library)
 * 2. Cross-project global SFX library (`category === "sound"`, preview, add to project, import & place)
 * 3. Style-matched reference SFX cues auditioned on-device via Web Audio API + AI generation handoff
 *
 * Uses no `role="tablist"` / `role="tab"` and no `title="排序"` / `title="筛选"` buttons
 * so MediaPanel's accessibility and task-list contracts remain intact.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { AudioWaveform, Play, Plus, Sparkles, Square, Star, Upload } from "lucide-react";
import { useT } from "../../i18n";
import { assetUrl } from "../../lib/asset";
import { libraryFavorite, type LibraryImport } from "../../lib/libraryApi";
import {
  BUILTIN_SFX_CUES,
  createSoundPreviewController,
  filterBuiltinSfxCues,
  selectProjectSfxItems,
  type BuiltinSfxCue,
  type SoundPreviewController,
  type SoundStyleFilter,
} from "../../lib/soundCatalog";
import type { MediaItem } from "../../lib/types";
import { useChatStore } from "../../store/chatStore";
import { useDirectorStore } from "../../store/directorStore";
import { addMediaToTimeline } from "../../store/editActions";
import { selectEntries, sourceName, useLibraryStore } from "../../store/libraryStore";
import { importFilesViaDialog } from "../../store/mediaActions";
import { useMediaStore } from "../../store/mediaStore";
import { useEditorUiStore } from "../../store/uiStore";
import { Icon } from "../ui/Icon";

const STYLE_FILTERS: readonly SoundStyleFilter[] = [
  "all",
  "cozyVlog",
  "knowledgeTalkingHead",
  "transition",
];

const actionBtnStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  height: 24,
  padding: "0 7px",
  borderRadius: "var(--radius-sm)",
  border: "var(--bw-thin) solid var(--border-primary)",
  background: "var(--bg-base)",
  color: "var(--text-primary)",
  fontSize: "var(--fs-xs)",
  cursor: "pointer",
  whiteSpace: "nowrap",
} as const;

export function SoundLibraryTab({
  query,
  previewController,
  onPlace = addMediaToTimeline,
}: {
  query: string;
  previewController?: SoundPreviewController;
  onPlace?: (item: MediaItem) => Promise<unknown>;
}) {
  const t = useT();
  const locale: "zh-CN" | "en" = t("director.title") === "AI Director flow" ? "en" : "zh-CN";
  const entries = useLibraryStore((s) => s.entries);
  const loading = useLibraryStore((s) => s.loading);
  const refresh = useLibraryStore((s) => s.refresh);
  const importToProject = useLibraryStore((s) => s.importToProject);
  const projectItems = useMediaStore((s) => s.items);
  const folders = useMediaStore((s) => s.folders);
  const directorStyle = useDirectorStore((s) => s.styleHint);

  const [styleFilter, setStyleFilter] = useState<SoundStyleFilter>("all");
  const [showAllAudio, setShowAllAudio] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const internalControllerRef = useRef<SoundPreviewController | null>(null);
  if (!internalControllerRef.current) {
    internalControllerRef.current = previewController ?? createSoundPreviewController();
  }
  const controller = previewController ?? internalControllerRef.current;

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    return () => {
      controller.stop();
    };
  }, [controller]);

  const { sfxItems: projectSounds, totalProjectAudioCount } = useMemo(
    () => selectProjectSfxItems(projectItems, folders, query, showAllAudio),
    [projectItems, folders, query, showAllAudio],
  );

  const librarySounds = useMemo(
    () => selectEntries(entries, "sound", query, "recent"),
    [entries, query],
  );

  const referenceCues = useMemo(
    () => filterBuiltinSfxCues(BUILTIN_SFX_CUES, styleFilter, query, t),
    [styleFilter, query, t],
  );

  const togglePlayUrl = async (id: string, localPath: string | undefined | null) => {
    if (playingId === id) {
      controller.stop();
      setPlayingId(null);
      return;
    }
    setStatusMessage(null);
    const url = assetUrl(localPath);
    const result = await controller.playUrl(id, url, () => {
      setPlayingId((current) => (current === id ? null : current));
    });
    if (result.ok) {
      setPlayingId(id);
    } else {
      setPlayingId(null);
      setStatusMessage(t("media.sound.previewUnavailable"));
    }
  };

  const togglePlayCue = (cue: BuiltinSfxCue) => {
    if (playingId === cue.id) {
      controller.stop();
      setPlayingId(null);
      return;
    }
    setStatusMessage(null);
    const result = controller.playSynthCue(cue, () => {
      setPlayingId((current) => (current === cue.id ? null : current));
    });
    if (result.ok) {
      setPlayingId(cue.id);
    } else {
      setPlayingId(null);
      setStatusMessage(t("media.sound.previewUnavailable"));
    }
  };

  const handlePlaceProjectSound = async (item: MediaItem) => {
    if (busyId !== null) return;
    setBusyId(item.id);
    setStatusMessage(null);
    try {
      await onPlace(item);
      setStatusMessage(t("media.sound.placed", { name: item.name }));
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleStarProjectSound = async (item: MediaItem) => {
    if (!item.path || busyId !== null) return;
    setBusyId(`star:${item.id}`);
    setStatusMessage(null);
    try {
      await libraryFavorite(item.path, "audio", "sound");
      await refresh();
      setStatusMessage(t("media.sound.savedToLibrary", { name: item.name }));
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleImportAndPlace = async (entryId: string) => {
    if (busyId !== null) return;
    setBusyId(`place:${entryId}`);
    setStatusMessage(null);
    try {
      const added = await importToProject(entryId);
      if (!added) {
        setStatusMessage(t("media.sound.failed"));
        return;
      }
      const media = useMediaStore.getState().items.find((item) => item.id === added.id);
      if (media) {
        await onPlace(media);
        setStatusMessage(t("media.sound.placed", { name: added.name }));
      } else {
        setStatusMessage(t("media.sound.added", { name: added.name }));
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateCue = (cue: BuiltinSfxCue) => {
    const prompt = locale === "en" ? cue.promptEn : cue.promptZh;
    useChatStore.getState().setComposerDraft(prompt);
    const ui = useEditorUiStore.getState();
    if (!ui.agentPanelVisible) ui.toggleAgentPanel();
    setStatusMessage(t("media.sound.generatePrepared", { name: t(cue.labelKey) }));
  };

  return (
    <div
      data-testid="sound-catalog-tab"
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        padding: "var(--space-sm)",
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-md)",
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
        <button
          type="button"
          onClick={() => void importFilesViaDialog()}
          style={actionBtnStyle}
        >
          <Icon icon={Upload} size={11} />
          {t("media.sound.importLocal")}
        </button>
        {STYLE_FILTERS.map((filter) => {
          const active = styleFilter === filter;
          return (
            <button
              key={filter}
              type="button"
              aria-pressed={active}
              onClick={() => setStyleFilter(filter)}
              style={{
                ...actionBtnStyle,
                border: active
                  ? "var(--bw-thin) solid var(--accent-primary)"
                  : "var(--bw-thin) solid var(--border-primary)",
                background: active ? "var(--bg-elevated)" : "var(--bg-raised)",
                fontWeight: active ? 600 : 400,
              }}
            >
              {t(`media.sound.filter.${filter}`)}
            </button>
          );
        })}
      </div>

      {statusMessage ? (
        <div
          role="status"
          style={{
            fontSize: "var(--fs-xs)",
            color: "var(--text-secondary)",
          }}
        >
          {statusMessage}
        </div>
      ) : null}

      {/* Section 1: Current project SFX */}
      <section style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            flexWrap: "wrap",
          }}
        >
          <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}>
            {t("media.sound.section.project")} ({projectSounds.length})
          </strong>
          {totalProjectAudioCount > projectSounds.length || showAllAudio ? (
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: "var(--fs-xs)",
                color: "var(--text-tertiary)",
              }}
            >
              <input
                type="checkbox"
                checked={showAllAudio}
                onChange={(event) => setShowAllAudio(event.target.checked)}
              />
              {t("media.sound.showAllAudio", { count: totalProjectAudioCount })}
            </label>
          ) : null}
        </div>
        {projectSounds.length === 0 ? (
          <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
            {t("media.sound.projectEmpty")}
          </p>
        ) : (
          projectSounds.map((item) => {
            const isPlaying = playingId === item.id;
            return (
              <div
                key={item.id}
                data-project-sound-id={item.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  minHeight: 32,
                  padding: "3px var(--space-sm)",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--bg-raised)",
                  flexWrap: "wrap",
                }}
              >
                <button
                  type="button"
                  aria-label={`${isPlaying ? t("media.sound.stop") : t("media.sound.preview")}: ${item.name}`}
                  onClick={() => void togglePlayUrl(item.id, item.path)}
                  style={actionBtnStyle}
                >
                  <Icon icon={isPlaying ? Square : Play} size={10} />
                  {isPlaying ? t("media.sound.stop") : t("media.sound.preview")}
                </button>
                <span
                  style={{
                    flex: 1,
                    minWidth: 80,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    fontSize: "var(--fs-xs)",
                    color: "var(--text-primary)",
                  }}
                >
                  {item.name}
                </span>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void handlePlaceProjectSound(item)}
                  style={actionBtnStyle}
                >
                  <Icon icon={Plus} size={10} />
                  {t("media.sound.placeAtPlayhead")}
                </button>
                {item.path ? (
                  <button
                    type="button"
                    aria-label={`${t("media.sound.saveToLibrary")}: ${item.name}`}
                    disabled={busyId !== null}
                    onClick={() => void handleStarProjectSound(item)}
                    style={actionBtnStyle}
                  >
                    <Icon icon={Star} size={10} />
                  </button>
                ) : null}
              </div>
            );
          })
        )}
      </section>

      {/* Section 2: Global SFX library */}
      <section style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}>
          {t("media.sound.section.library")} ({librarySounds.length})
        </strong>
        {librarySounds.length === 0 ? (
          <div
            style={{
              padding: "var(--space-xs) 0",
              color: "var(--text-tertiary)",
              fontSize: "var(--fs-xs)",
            }}
          >
            {loading ? t("media.importing") : t("media.sound.empty")}
          </div>
        ) : (
          librarySounds.map((entry) => (
            <SoundRow
              key={entry.id}
              entryId={entry.id}
              name={sourceName(entry.source) || entry.id}
              isPlaying={playingId === entry.id}
              busyExternal={busyId !== null}
              onTogglePreview={() => void togglePlayUrl(entry.id, entry.storedPath ?? entry.source)}
              onImport={() => importToProject(entry.id)}
              onImportAndPlace={() => void handleImportAndPlace(entry.id)}
            />
          ))
        )}
      </section>

      {/* Section 3: Auditionable style SFX references */}
      <section style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}>
          {t("media.sound.section.reference")} ({referenceCues.length})
        </strong>
        {referenceCues.map((cue) => {
          const isPlaying = playingId === cue.id;
          const isRecommended =
            cue.recommendedStyle !== undefined && cue.recommendedStyle === directorStyle;
          return (
            <div
              key={cue.id}
              data-sfx-cue-id={cue.id}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                padding: "6px var(--space-sm)",
                borderRadius: "var(--radius-sm)",
                border: "var(--bw-thin) solid var(--border-subtle)",
                background: "var(--bg-raised)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  data-sfx-cue-preview={cue.id}
                  onClick={() => togglePlayCue(cue)}
                  style={actionBtnStyle}
                >
                  <Icon icon={isPlaying ? Square : Play} size={10} />
                  {isPlaying ? t("media.sound.stop") : t("media.sound.preview")}
                </button>
                <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-primary)" }}>
                  {t(cue.labelKey)}
                </strong>
                {isRecommended ? (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 2,
                      fontSize: "var(--fs-xxs)",
                      color: "var(--accent-primary)",
                    }}
                  >
                    <Icon icon={Sparkles} size={10} />
                    {t("media.sound.recommended")}
                  </span>
                ) : null}
                <button
                  type="button"
                  data-sfx-cue-generate={cue.id}
                  onClick={() => handleGenerateCue(cue)}
                  style={{ ...actionBtnStyle, marginLeft: "auto" }}
                >
                  <Icon icon={Sparkles} size={10} />
                  {t("media.sound.generateWithAi")}
                </button>
              </div>
              <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
                {t(cue.usageKey)}
              </span>
            </div>
          );
        })}
      </section>
    </div>
  );
}

/** 单条全局音效：试听按钮 + 波形图标 + 文件名 + 「添加到项目 / 导入并放播放头」。 */
function SoundRow({
  entryId,
  name,
  isPlaying,
  busyExternal,
  onTogglePreview,
  onImport,
  onImportAndPlace,
}: {
  entryId: string;
  name: string;
  isPlaying: boolean;
  busyExternal: boolean;
  onTogglePreview: () => void;
  onImport: () => Promise<LibraryImport | null>;
  onImportAndPlace: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleImport = async () => {
    if (busy || busyExternal) return;
    setBusy(true);
    const added = await onImport();
    setBusy(false);
    setFeedback(added ? t("media.sound.added", { name: added.name }) : t("media.sound.failed"));
    setTimeout(() => setFeedback(null), 1500);
  };

  return (
    <div
      data-library-sound-id={entryId}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        minHeight: 34,
        padding: "3px var(--space-sm)",
        borderRadius: "var(--radius-sm)",
        background: "var(--bg-raised)",
        flexWrap: "wrap",
      }}
    >
      <button
        type="button"
        aria-label={`${isPlaying ? t("media.sound.stop") : t("media.sound.preview")}: ${name}`}
        onClick={onTogglePreview}
        style={actionBtnStyle}
      >
        <Icon icon={isPlaying ? Square : Play} size={10} />
        {isPlaying ? t("media.sound.stop") : t("media.sound.preview")}
      </button>
      <Icon icon={AudioWaveform} size={13} />
      <span
        style={{
          flex: 1,
          minWidth: 80,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontSize: "var(--fs-sm)",
          color: "var(--text-primary)",
        }}
      >
        {name}
      </span>
      {feedback ? (
        <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>{feedback}</span>
      ) : (
        <div style={{ display: "inline-flex", gap: 4 }}>
          <button
            type="button"
            onClick={handleImport}
            disabled={busy || busyExternal}
            title={t("media.sound.add")}
            aria-label={t("media.sound.add")}
            style={{
              ...actionBtnStyle,
              border: "none",
              background: "var(--bg-prominent)",
              opacity: busy || busyExternal ? 0.6 : 1,
            }}
          >
            <Icon icon={Plus} size={11} />
            {t("media.sound.add")}
          </button>
          <button
            type="button"
            disabled={busy || busyExternal}
            onClick={onImportAndPlace}
            style={actionBtnStyle}
          >
            {t("media.sound.importAndPlace")}
          </button>
        </div>
      )}
    </div>
  );
}
