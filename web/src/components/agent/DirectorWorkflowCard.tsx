/**
 * Collapsible 3-stage AI Director Workflow bar rendered inside AgentPanel:
 *  1. Watch raw footage first (read-only inspect_media / transcript review)
 *  2. Discuss & lock style (Cozy Vlog vs Knowledge / Talking-Head) and narrative
 *  3. Execute inside one chosen named EpisodeSegment (`editScope.segmentId`)
 *
 * Also integrates:
 *  - Style Pack full presets & editor workspace tool switching
 *  - Cross-Episode Director Memory (local-only, path-scrubbed)
 *
 * Uses no <textarea> and no role="tab" so AgentPanel's composer and session-tab
 * accessibility contracts remain unchanged.
 */

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useT } from "../../i18n";
import {
  countDirectorMemoryItems,
  type DirectorMemoryCategory,
  type DirectorMemorySnapshot,
  type DirectorSeriesProfile,
} from "../../lib/directorMemory";
import {
  buildDirectorDiscussPrompt,
  buildDirectorScopedExecutePrompt,
  buildDirectorWatchPrompt,
  deriveDirectorInspectionState,
  inspectableRawMedia,
  resolveDirectorTargetMedia,
  type DirectorDiscussionPreset,
  type DirectorMediaScope,
  type DirectorStage,
  type DirectorStyleId,
} from "../../lib/directorWorkflow";
import {
  formatSegmentRangeSummary,
  orderedEpisodeSegments,
} from "../../lib/episodeSegments";
import {
  captureTimelineSnapshot,
  diffTimelineSnapshots,
  type TimelineEditSnapshot,
} from "../../lib/rangeLockedPatch";
import { getStylePack, isConcreteStylePackId } from "../../lib/stylePacks";
import {
  activateStylePackQuickTool,
  applyStylePackCaptionStyle,
  applyStylePackColorGrade,
  applyStylePackTransition,
  insertStylePackTitleCard,
} from "../../lib/stylePackActions";
import type { ChatMessage } from "../../lib/types";
import { useDirectorMemoryStore } from "../../store/directorMemoryStore";
import { useDirectorStore } from "../../store/directorStore";
import * as edit from "../../store/editActions";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import { useTimelineLockStore } from "../../store/timelineLockStore";
import { useEditorUiStore } from "../../store/uiStore";

const chipStyle = {
  minHeight: 24,
  padding: "2px 7px",
  borderRadius: "var(--radius-xs-sm)",
  border: "var(--bw-thin) solid var(--border-primary)",
  background: "var(--bg-raised)",
  color: "var(--text-primary)",
  fontSize: "var(--fs-xs)",
  cursor: "pointer",
} as const;

const MEMORY_CATEGORIES: readonly DirectorMemoryCategory[] = [
  "intro",
  "pacing",
  "visual",
  "audio",
  "guardrail",
];

export function DirectorWorkflowCard({
  messages,
  interactionLocked,
  canSendDirect,
  onSendPrompt,
  onFillComposer,
}: {
  messages: readonly ChatMessage[];
  interactionLocked: boolean;
  canSendDirect: boolean;
  onSendPrompt: (text: string) => Promise<void> | void;
  onFillComposer: (text: string) => void;
}) {
  const t = useT();
  const locale: "zh-CN" | "en" = t("director.title") === "AI Director flow" ? "en" : "zh-CN";
  const items = useMediaStore((state) => state.items);
  const folders = useMediaStore((state) => state.folders);
  const timeline = useProjectStore((state) => state.timeline);
  const projectPath = useProjectStore((state) => state.projectPath);
  const compatibilityReadOnly = useProjectStore((state) => state.compatibilityReadOnly);
  const selectedMediaAssetIds = useEditorUiStore((state) => state.selectedMediaAssetIds);

  const expanded = useDirectorStore((state) => state.expanded);
  const stage = useDirectorStore((state) => state.stage);
  const styleHint = useDirectorStore((state) => state.styleHint);
  const mediaScope = useDirectorStore((state) => state.mediaScope);
  const workbenchSelectedIds = useDirectorStore((state) => state.workbenchSelectedIds);
  const episodeNote = useDirectorStore((state) => state.episodeNote);
  const targetSegmentId = useDirectorStore((state) => state.targetSegmentId);

  const setExpanded = useDirectorStore((state) => state.setExpanded);
  const setStage = useDirectorStore((state) => state.setStage);
  const selectStylePack = useDirectorStore((state) => state.selectStylePack);
  const setMediaScope = useDirectorStore((state) => state.setMediaScope);
  const setEpisodeNote = useDirectorStore((state) => state.setEpisodeNote);
  const setTargetSegmentId = useDirectorStore((state) => state.setTargetSegmentId);

  const preferredStyleId = useDirectorMemoryStore((state) => state.preferredStyleId);
  const includeInPrompts = useDirectorMemoryStore((state) => state.includeInPrompts);
  const autoSwitchWorkspaceTools = useDirectorMemoryStore(
    (state) => state.autoSwitchWorkspaceTools,
  );
  const seriesProfile = useDirectorMemoryStore((state) => state.seriesProfile);
  const memoryNotes = useDirectorMemoryStore((state) => state.notes);
  const recentEpisodes = useDirectorMemoryStore((state) => state.recentEpisodes);
  const setPreferredStyleId = useDirectorMemoryStore((state) => state.setPreferredStyleId);
  const setIncludeInPrompts = useDirectorMemoryStore((state) => state.setIncludeInPrompts);
  const setAutoSwitchWorkspaceTools = useDirectorMemoryStore(
    (state) => state.setAutoSwitchWorkspaceTools,
  );
  const updateSeriesProfile = useDirectorMemoryStore((state) => state.updateSeriesProfile);
  const addMemoryNote = useDirectorMemoryStore((state) => state.addMemoryNote);
  const removeMemoryNote = useDirectorMemoryStore((state) => state.removeMemoryNote);
  const saveEpisodeSummary = useDirectorMemoryStore((state) => state.saveEpisodeSummary);
  const removeEpisodeSummary = useDirectorMemoryStore((state) => state.removeEpisodeSummary);
  const clearAllMemory = useDirectorMemoryStore((state) => state.clearAllMemory);

  const [stylePackOpen, setStylePackOpen] = useState(true);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [presetBusy, setPresetBusy] = useState(false);
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);
  const [memoryFeedback, setMemoryFeedback] = useState<string | null>(null);
  const [profileDraft, setProfileDraft] = useState<DirectorSeriesProfile>(seriesProfile);
  const [noteCategory, setNoteCategory] = useState<DirectorMemoryCategory>("pacing");
  const [noteDraft, setNoteDraft] = useState("");
  const [beforeEditSnapshot, setBeforeEditSnapshot] = useState<TimelineEditSnapshot | null>(null);
  const lockedSegmentIds = useTimelineLockStore((state) => state.lockedSegmentIds);
  const toggleSegmentLock = useTimelineLockStore((state) => state.toggleSegmentLock);

  useEffect(() => {
    setProfileDraft(seriesProfile);
  }, [seriesProfile]);

  const memorySnapshot = useMemo<DirectorMemorySnapshot>(
    () => ({
      version: 1,
      preferredStyleId,
      includeInPrompts,
      autoSwitchWorkspaceTools,
      seriesProfile,
      notes: memoryNotes,
      recentEpisodes,
    }),
    [
      preferredStyleId,
      includeInPrompts,
      autoSwitchWorkspaceTools,
      seriesProfile,
      memoryNotes,
      recentEpisodes,
    ],
  );
  const memoryCount = useMemo(
    () => countDirectorMemoryItems(memorySnapshot),
    [memorySnapshot],
  );

  const activeStylePack = useMemo(() => getStylePack(styleHint), [styleHint]);
  const allMedia = useMemo(() => inspectableRawMedia(items), [items]);
  const effectiveSelectedIds = useMemo(
    () =>
      workbenchSelectedIds.length > 0
        ? new Set(workbenchSelectedIds)
        : selectedMediaAssetIds,
    [workbenchSelectedIds, selectedMediaAssetIds],
  );
  const selectedMedia = useMemo(
    () => resolveDirectorTargetMedia(items, "selected", effectiveSelectedIds),
    [items, effectiveSelectedIds],
  );
  const effectiveScope: DirectorMediaScope =
    mediaScope === "selected" && selectedMedia.length > 0 ? "selected" : "all";
  const targetMedia = effectiveScope === "selected" ? selectedMedia : allMedia;

  const inspection = useMemo(() => deriveDirectorInspectionState(messages), [messages]);
  const orderedSegments = useMemo(() => orderedEpisodeSegments(timeline), [timeline]);
  const activeSegment =
    orderedSegments.find((segment) => segment.id === targetSegmentId) ??
    orderedSegments[0] ??
    null;
  const activeSegmentLocked =
    activeSegment !== null && lockedSegmentIds.includes(activeSegment.id);
  const currentSnapshot = useMemo(() => captureTimelineSnapshot(timeline), [timeline]);
  const postEditDiff = useMemo(
    () => (beforeEditSnapshot ? diffTimelineSnapshots(beforeEditSnapshot, currentSnapshot) : null),
    [beforeEditSnapshot, currentSnapshot],
  );

  const openSegmentsPanel = () => {
    const ui = useEditorUiStore.getState();
    if (!ui.mediaPanelVisible) ui.toggleMediaPanel();
    ui.setMediaTab("material");
    ui.focusPanel("media", true);
  };

  const watchPrompt = useMemo(
    () =>
      buildDirectorWatchPrompt({
        media: targetMedia,
        folders,
        styleHint,
        episodeNote,
        memory: memorySnapshot,
        locale,
      }),
    [targetMedia, folders, styleHint, episodeNote, memorySnapshot, locale],
  );

  const executePrompt = useMemo(
    () =>
      activeSegment
        ? buildDirectorScopedExecutePrompt({
            segment: activeSegment,
            fps: timeline.fps,
            styleHint,
            episodeNote,
            memory: memorySnapshot,
            locale,
          })
        : "",
    [activeSegment, timeline.fps, styleHint, episodeNote, memorySnapshot, locale],
  );

  const applyDiscussionPreset = (preset: DirectorDiscussionPreset) => {
    let nextStyle: DirectorStyleId = styleHint;
    if (preset === "confirmCozyVlog") {
      nextStyle = "cozyVlog";
      selectStylePack("cozyVlog");
    } else if (preset === "confirmKnowledge") {
      nextStyle = "knowledgeTalkingHead";
      selectStylePack("knowledgeTalkingHead");
    }
    const prompt = buildDirectorDiscussPrompt({
      preset,
      styleHint: nextStyle,
      episodeNote,
      memory: memorySnapshot,
      locale,
    });
    onFillComposer(prompt);
  };

  const runPresetAction = async (action: () => Promise<string>) => {
    if (presetBusy || compatibilityReadOnly) return;
    setPresetBusy(true);
    setPresetFeedback(null);
    try {
      const feedback = await action();
      setPresetFeedback(feedback);
    } catch (error) {
      setPresetFeedback(error instanceof Error ? error.message : String(error));
    } finally {
      setPresetBusy(false);
    }
  };

  const handleSaveProfile = () => {
    updateSeriesProfile(profileDraft);
    setMemoryFeedback(t("directorMemory.savedProfile"));
  };

  const handleAddMemoryNote = () => {
    if (!addMemoryNote(noteCategory, noteDraft)) return;
    setNoteDraft("");
    setMemoryFeedback(t("directorMemory.savedProfile"));
  };

  const handleCaptureEpisode = () => {
    const saved = saveEpisodeSummary({
      projectPath,
      fallbackLabel: episodeNote.trim() || (locale === "en" ? "Current episode" : "当前剧集"),
      styleId: isConcreteStylePackId(styleHint) ? styleHint : null,
      timeline,
      takeaway: episodeNote,
      locale,
    });
    setMemoryFeedback(t("directorMemory.capturedEpisode", { name: saved.episodeLabel }));
  };

  const handleClearMemory = () => {
    clearAllMemory();
    setNoteDraft("");
    setMemoryFeedback(t("directorMemory.cleared"));
  };

  const stages: ReadonlyArray<{ id: DirectorStage; label: string }> = [
    { id: "watch", label: t("director.stage.watch") },
    { id: "discuss", label: t("director.stage.discuss") },
    { id: "execute", label: t("director.stage.execute") },
  ];

  return (
    <section
      aria-label={t("director.title")}
      data-testid="director-workflow-card"
      style={{
        flexShrink: 0,
        borderBottom: "var(--bw-hairline) solid var(--border-subtle)",
        background: "var(--bg-surface)",
        padding: "6px var(--space-md)",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flexWrap: "wrap" }}>
          <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-primary)" }}>
            {t("director.title")}
          </strong>
          <span
            data-testid="director-inspection-status"
            style={{
              fontSize: "var(--fs-xs)",
              padding: "1px 6px",
              borderRadius: "var(--radius-xs-sm)",
              background: "var(--bg-elevated)",
              color:
                inspection.inspectedCount > 0
                  ? "var(--text-primary)"
                  : "var(--text-secondary)",
            }}
          >
            {inspection.inspectedCount > 0
              ? t("director.status.inspected", { count: inspection.inspectedCount })
              : t("director.status.pending")}
          </span>
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <button
            type="button"
            data-testid="director-memory-toggle"
            aria-expanded={memoryOpen}
            onClick={() => setMemoryOpen((open) => !open)}
            style={{
              ...chipStyle,
              border: memoryOpen
                ? "var(--bw-thin) solid var(--accent-primary)"
                : "var(--bw-thin) solid var(--border-primary)",
            }}
          >
            {t("directorMemory.toggle", { count: memoryCount })}
          </button>
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? t("director.collapse") : t("director.expand")}
            onClick={() => setExpanded(!expanded)}
            style={{
              ...chipStyle,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              minWidth: 24,
              padding: "2px 4px",
            }}
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        </div>
      </div>

      {memoryOpen ? (
        <div
          data-testid="director-memory-panel"
          style={{
            border: "var(--bw-thin) solid var(--border-primary)",
            borderRadius: "var(--radius-xs-sm)",
            background: "var(--bg-base)",
            padding: 6,
            display: "flex",
            flexDirection: "column",
            gap: 6,
            maxHeight: 280,
            overflowY: "auto",
          }}
        >
          <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-primary)" }}>
            {t("directorMemory.title")}
          </strong>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: "var(--fs-xs)",
              color: "var(--text-secondary)",
            }}
          >
            <input
              type="checkbox"
              checked={includeInPrompts}
              onChange={(event) => setIncludeInPrompts(event.target.checked)}
            />
            {t("directorMemory.includeInPrompts")}
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("directorMemory.introFormula")}
            <input
              type="text"
              aria-label={t("directorMemory.introFormula")}
              value={profileDraft.introFormula}
              onChange={(event) =>
                setProfileDraft((current) => ({ ...current, introFormula: event.target.value }))
              }
              placeholder={t("directorMemory.introFormulaPlaceholder")}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("directorMemory.pacingRule")}
            <input
              type="text"
              aria-label={t("directorMemory.pacingRule")}
              value={profileDraft.pacingRule}
              onChange={(event) =>
                setProfileDraft((current) => ({ ...current, pacingRule: event.target.value }))
              }
              placeholder={t("directorMemory.pacingRulePlaceholder")}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("directorMemory.subtitleAndVisualRule")}
            <input
              type="text"
              aria-label={t("directorMemory.subtitleAndVisualRule")}
              value={profileDraft.subtitleAndVisualRule}
              onChange={(event) =>
                setProfileDraft((current) => ({
                  ...current,
                  subtitleAndVisualRule: event.target.value,
                }))
              }
              placeholder={t("directorMemory.subtitleAndVisualRulePlaceholder")}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("directorMemory.audioAndBgmRule")}
            <input
              type="text"
              aria-label={t("directorMemory.audioAndBgmRule")}
              value={profileDraft.audioAndBgmRule}
              onChange={(event) =>
                setProfileDraft((current) => ({ ...current, audioAndBgmRule: event.target.value }))
              }
              placeholder={t("directorMemory.audioAndBgmRulePlaceholder")}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("directorMemory.manualPolishBoundary")}
            <input
              type="text"
              aria-label={t("directorMemory.manualPolishBoundary")}
              value={profileDraft.manualPolishBoundary}
              onChange={(event) =>
                setProfileDraft((current) => ({
                  ...current,
                  manualPolishBoundary: event.target.value,
                }))
              }
              placeholder={t("directorMemory.manualPolishBoundaryPlaceholder")}
            />
          </label>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            <button type="button" style={chipStyle} onClick={handleSaveProfile}>
              {t("directorMemory.saveProfile")}
            </button>
            <button type="button" style={chipStyle} onClick={handleCaptureEpisode}>
              {t("directorMemory.captureEpisode")}
            </button>
            {memoryCount > 0 ? (
              <button type="button" style={chipStyle} onClick={handleClearMemory}>
                {t("directorMemory.clearAll")}
              </button>
            ) : null}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
            <select
              aria-label={t("directorMemory.noteCategory")}
              value={noteCategory}
              onChange={(event) => setNoteCategory(event.target.value as DirectorMemoryCategory)}
            >
              {MEMORY_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t(`directorMemory.category.${category}`)}
                </option>
              ))}
            </select>
            <input
              type="text"
              aria-label={t("directorMemory.noteInput")}
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              placeholder={t("directorMemory.notePlaceholder")}
              style={{ flex: 1, minWidth: 120 }}
            />
            <button
              type="button"
              style={chipStyle}
              disabled={noteDraft.trim().length === 0}
              onClick={handleAddMemoryNote}
            >
              {t("directorMemory.addNote")}
            </button>
          </div>

          {memoryNotes.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              {memoryNotes.map((entry) => (
                <div
                  key={entry.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    fontSize: "var(--fs-xs)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <span>
                    [{t(`directorMemory.category.${entry.category}`)}] {entry.text}
                  </span>
                  <button
                    type="button"
                    style={chipStyle}
                    aria-label={`${t("directorMemory.remove")}: ${entry.text}`}
                    onClick={() => removeMemoryNote(entry.id)}
                  >
                    {t("directorMemory.remove")}
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {recentEpisodes.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
                {t("directorMemory.recentEpisodes")}
              </span>
              {recentEpisodes.map((ep) => (
                <div
                  key={ep.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    fontSize: "var(--fs-xs)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <span>
                    {ep.episodeLabel}
                    {ep.styleId ? ` · ${t(`stylePack.${ep.styleId}.name`)}` : ""} ·{" "}
                    {ep.segmentSummary}
                    {ep.takeaway ? ` · ${ep.takeaway}` : ""}
                  </span>
                  <button
                    type="button"
                    style={chipStyle}
                    aria-label={`${t("directorMemory.remove")}: ${ep.episodeLabel}`}
                    onClick={() => removeEpisodeSummary(ep.id)}
                  >
                    {t("directorMemory.remove")}
                  </button>
                </div>
              ))}
            </div>
          ) : memoryCount === 0 ? (
            <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
              {t("directorMemory.empty")}
            </p>
          ) : null}

          {memoryFeedback ? (
            <p
              role="status"
              style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}
            >
              {memoryFeedback}
            </p>
          ) : null}
        </div>
      ) : null}

      {expanded ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {stages.map((entry) => {
              const active = stage === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-director-stage={entry.id}
                  aria-pressed={active}
                  onClick={() => setStage(entry.id)}
                  style={{
                    ...chipStyle,
                    border: active
                      ? "var(--bw-thin) solid var(--accent-primary)"
                      : "var(--bw-thin) solid var(--border-primary)",
                    background: active ? "var(--bg-elevated)" : "var(--bg-raised)",
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("director.style")}
            <select
              aria-label={t("director.style")}
              value={styleHint}
              disabled={interactionLocked}
              onChange={(event) => selectStylePack(event.target.value as DirectorStyleId)}
            >
              <option value="auto">{t("director.style.auto")}</option>
              <option value="cozyVlog">{t("director.style.cozyVlog")}</option>
              <option value="knowledgeTalkingHead">
                {t("director.style.knowledgeTalkingHead")}
              </option>
            </select>
          </label>

          {activeStylePack ? (
            <div
              data-testid="director-style-pack-panel"
              style={{
                border: "var(--bw-thin) solid var(--border-primary)",
                borderRadius: "var(--radius-xs-sm)",
                background: "var(--bg-base)",
                padding: 6,
                display: "flex",
                flexDirection: "column",
                gap: 5,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                }}
              >
                <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-primary)" }}>
                  {t(activeStylePack.labelKey)}
                </strong>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <button
                    type="button"
                    style={chipStyle}
                    disabled={preferredStyleId === activeStylePack.id}
                    onClick={() => setPreferredStyleId(activeStylePack.id)}
                  >
                    {preferredStyleId === activeStylePack.id
                      ? t("stylePack.isSeriesDefault")
                      : t("stylePack.setSeriesDefault")}
                  </button>
                  <button
                    type="button"
                    aria-expanded={stylePackOpen}
                    aria-label={stylePackOpen ? t("stylePack.collapse") : t("stylePack.expand")}
                    onClick={() => setStylePackOpen((open) => !open)}
                    style={{
                      ...chipStyle,
                      minWidth: 24,
                      padding: "2px 4px",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {stylePackOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  </button>
                </div>
              </div>

              {stylePackOpen ? (
                <>
                  <p
                    style={{
                      margin: 0,
                      fontSize: "var(--fs-xs)",
                      color: "var(--text-tertiary)",
                      lineHeight: 1.35,
                    }}
                  >
                    {t(activeStylePack.summaryKey)}
                  </p>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: "var(--fs-xs)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={autoSwitchWorkspaceTools}
                      onChange={(event) => setAutoSwitchWorkspaceTools(event.target.checked)}
                    />
                    {t("stylePack.autoSwitchTools")}
                  </label>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
                      {t("stylePack.quickToolsLabel")}
                    </span>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {activeStylePack.quickTools.map((tool) => (
                        <button
                          key={tool.id}
                          type="button"
                          data-style-quick-tool={tool.id}
                          style={chipStyle}
                          onClick={() => activateStylePackQuickTool(tool)}
                        >
                          {t(tool.labelKey)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p
                    style={{
                      margin: 0,
                      fontSize: "var(--fs-xs)",
                      color: "var(--text-tertiary)",
                      lineHeight: 1.35,
                    }}
                  >
                    {t("stylePack.agentToolsHint", {
                      preferred: activeStylePack.agentToolProfile.preferredTools.slice(0, 4).join(", "),
                      avoided: activeStylePack.agentToolProfile.avoidedTools.join(", "),
                    })}
                  </p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
                      {t("stylePack.presetsLabel")}
                    </span>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      <button
                        type="button"
                        style={chipStyle}
                        disabled={presetBusy || compatibilityReadOnly}
                        onClick={() =>
                          void runPresetAction(async () => {
                            await insertStylePackTitleCard(
                              activeStylePack.id,
                              locale,
                              episodeNote,
                            );
                            return t("stylePack.feedback.titleInserted", {
                              style: t(activeStylePack.labelKey),
                            });
                          })
                        }
                      >
                        {t("stylePack.applyTitle")}
                      </button>
                      <button
                        type="button"
                        style={chipStyle}
                        disabled={presetBusy || compatibilityReadOnly}
                        onClick={() =>
                          void runPresetAction(async () => {
                            const result = await applyStylePackCaptionStyle(
                              activeStylePack.id,
                              activeSegment,
                            );
                            return result.count > 0
                              ? t("stylePack.feedback.captionsApplied", {
                                  style: t(activeStylePack.labelKey),
                                  count: result.count,
                                })
                              : t("stylePack.feedback.captionsNone");
                          })
                        }
                      >
                        {t("stylePack.applyCaptions")}
                      </button>
                      <button
                        type="button"
                        style={chipStyle}
                        disabled={presetBusy || compatibilityReadOnly}
                        onClick={() =>
                          void runPresetAction(async () => {
                            const result = await applyStylePackColorGrade(
                              activeStylePack.id,
                              activeSegment,
                            );
                            return result.count > 0
                              ? t("stylePack.feedback.colorApplied", {
                                  style: t(activeStylePack.labelKey),
                                  count: result.count,
                                })
                              : t("stylePack.feedback.colorNone");
                          })
                        }
                      >
                        {t("stylePack.applyColor")}
                      </button>
                      <button
                        type="button"
                        style={chipStyle}
                        disabled={presetBusy || compatibilityReadOnly}
                        onClick={() =>
                          void runPresetAction(async () => {
                            const result = await applyStylePackTransition(activeStylePack.id);
                            return result.applied
                              ? t("stylePack.feedback.transitionApplied", {
                                  frames: result.durationFrames,
                                })
                              : t("stylePack.feedback.transitionNone");
                          })
                        }
                      >
                        {t("stylePack.applyTransition")}
                      </button>
                    </div>
                  </div>
                  {presetFeedback ? (
                    <p
                      role="status"
                      style={{
                        margin: 0,
                        fontSize: "var(--fs-xs)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {presetFeedback}
                    </p>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}

          <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}>
            {t("director.note")}
            <input
              type="text"
              aria-label={t("director.note")}
              value={episodeNote}
              disabled={interactionLocked}
              onChange={(event) => setEpisodeNote(event.target.value)}
              placeholder={t("director.notePlaceholder")}
            />
          </label>

          {stage === "watch" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label
                style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: "var(--fs-xs)" }}
              >
                {t("director.mediaScope")}
                <select
                  aria-label={t("director.mediaScope")}
                  value={effectiveScope}
                  disabled={interactionLocked}
                  onChange={(event) => setMediaScope(event.target.value as DirectorMediaScope)}
                >
                  <option value="all">
                    {t("director.mediaScope.all", { count: allMedia.length })}
                  </option>
                  {selectedMedia.length > 0 ? (
                    <option value="selected">
                      {t("director.mediaScope.selected", { count: selectedMedia.length })}
                    </option>
                  ) : null}
                </select>
              </label>
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--fs-xs)",
                  color: "var(--text-tertiary)",
                  lineHeight: 1.4,
                }}
              >
                {targetMedia.length === 0
                  ? t("director.watchNeedMedia")
                  : t("director.watchRule")}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={!canSendDirect || interactionLocked || targetMedia.length === 0}
                  onClick={() => void onSendPrompt(watchPrompt)}
                >
                  {t("director.watchSend")}
                </button>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked || targetMedia.length === 0}
                  onClick={() => onFillComposer(watchPrompt)}
                >
                  {t("director.fillComposer")}
                </button>
              </div>
            </div>
          ) : stage === "discuss" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--fs-xs)",
                  color: "var(--text-tertiary)",
                  lineHeight: 1.4,
                }}
              >
                {t("director.discussRule")}
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked}
                  onClick={() => applyDiscussionPreset("confirmCozyVlog")}
                >
                  {t("director.discuss.confirmCozyVlog")}
                </button>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked}
                  onClick={() => applyDiscussionPreset("confirmKnowledge")}
                >
                  {t("director.discuss.confirmKnowledge")}
                </button>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked}
                  onClick={() => applyDiscussionPreset("splitIntroAndMain")}
                >
                  {t("director.discuss.splitIntroAndMain")}
                </button>
                <button
                  type="button"
                  style={chipStyle}
                  disabled={interactionLocked}
                  onClick={() => applyDiscussionPreset("keepManualPolish")}
                >
                  {t("director.discuss.keepManualPolish")}
                </button>
              </div>
              <button type="button" style={chipStyle} onClick={openSegmentsPanel}>
                {t("director.openSegments")}
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--fs-xs)",
                  color: "var(--text-tertiary)",
                  lineHeight: 1.4,
                }}
              >
                {t("director.executeRule")}
              </p>
              {inspection.inspectedCount === 0 ? (
                <p
                  style={{
                    margin: 0,
                    fontSize: "var(--fs-xs)",
                    color: "var(--text-secondary)",
                    lineHeight: 1.4,
                  }}
                >
                  {t("director.executeUninspectedHint")}
                </p>
              ) : null}
              {orderedSegments.length === 0 ? (
                <>
                  <p
                    style={{
                      margin: 0,
                      fontSize: "var(--fs-xs)",
                      color: "var(--text-secondary)",
                      lineHeight: 1.4,
                    }}
                  >
                    {t("director.executeNoSegments")}
                  </p>
                  <button type="button" style={chipStyle} onClick={openSegmentsPanel}>
                    {t("director.openSegments")}
                  </button>
                </>
              ) : (
                <>
                  <label
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                      fontSize: "var(--fs-xs)",
                    }}
                  >
                    {t("director.targetSegment")}
                    <select
                      aria-label={t("director.targetSegment")}
                      value={activeSegment?.id ?? ""}
                      disabled={interactionLocked}
                      onChange={(event) => setTargetSegmentId(event.target.value)}
                    >
                      {orderedSegments.map((segment) => (
                        <option key={segment.id} value={segment.id}>
                          {t(`segments.role.${segment.role}`)} · {segment.name} (
                          {formatSegmentRangeSummary(segment, timeline.fps)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                    <button
                      type="button"
                      style={chipStyle}
                      disabled={
                        !canSendDirect ||
                        interactionLocked ||
                        !activeSegment ||
                        activeSegmentLocked
                      }
                      onClick={() => {
                        setBeforeEditSnapshot(captureTimelineSnapshot(timeline));
                        void onSendPrompt(executePrompt);
                      }}
                    >
                      {t("director.executeSend")}
                    </button>
                    <button
                      type="button"
                      style={chipStyle}
                      disabled={interactionLocked || !activeSegment || activeSegmentLocked}
                      onClick={() => onFillComposer(executePrompt)}
                    >
                      {t("director.fillComposer")}
                    </button>
                  </div>
                  {activeSegment && activeSegmentLocked ? (
                    <div
                      role="status"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                        fontSize: "var(--fs-xs)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <span>{t("rangePatch.segmentLockedNotice", { name: activeSegment.name })}</span>
                      <button
                        type="button"
                        style={chipStyle}
                        onClick={() => toggleSegmentLock(activeSegment.id)}
                      >
                        {t("rangePatch.unlockNow")}
                      </button>
                    </div>
                  ) : null}
                  {postEditDiff?.hasChanges ? (
                    <div
                      data-testid="director-diff-bar"
                      role="status"
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: 6,
                        padding: "4px 6px",
                        borderRadius: "var(--radius-xs-sm)",
                        border: "var(--bw-thin) solid var(--accent-primary)",
                        background: "var(--bg-base)",
                        fontSize: "var(--fs-xs)",
                        color: "var(--text-primary)",
                      }}
                    >
                      <span>
                        {t("rangePatch.diffSummary", {
                          added: postEditDiff.addedCount,
                          modified: postEditDiff.modifiedCount,
                          removed: postEditDiff.removedCount,
                        })}
                      </span>
                      <button
                        type="button"
                        data-testid="director-diff-undo"
                        style={chipStyle}
                        onClick={() => {
                          void edit.undo();
                          setBeforeEditSnapshot(null);
                        }}
                      >
                        {t("rangePatch.undoAiEdit")}
                      </button>
                      <button
                        type="button"
                        style={chipStyle}
                        onClick={() => setBeforeEditSnapshot(null)}
                      >
                        {t("rangePatch.dismissDiff")}
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
