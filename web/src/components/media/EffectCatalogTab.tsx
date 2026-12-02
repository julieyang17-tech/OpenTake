/**
 * Previewable visual effect & creative look catalog rendered in MediaPanel's
 * "特效 / Effects" tab.
 *
 * - Provides a live before/after preview stage (never mutates the timeline until
 *   the user clicks Apply).
 * - Preserves `[data-testid="effect-preset"][data-effect-name=...]` on the 3
 *   base GPU shaders (`grayscale`, `sepia`, `invert`) so existing contracts pass.
 * - Uses no `role="tablist"` / `role="tab"` so MediaPanel keeps exactly 2 tablists.
 */

import { useMemo, useState } from "react";
import { Eye, RotateCcw, Sparkles } from "lucide-react";
import { useT } from "../../i18n";
import { assetUrl } from "../../lib/asset";
import {
  buildShaderEffectPayload,
  computeEffectPreviewCss,
  EFFECT_CATALOG_ENTRIES,
  filterEffectCatalog,
  type EffectCatalogCategory,
  type EffectCatalogEntry,
} from "../../lib/effectCatalog";
import { setColorGrade, setEffects, setMasks } from "../../store/editActions";
import { useDirectorStore } from "../../store/directorStore";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import { useEditorUiStore } from "../../store/uiStore";
import { Icon } from "../ui/Icon";

const CATEGORIES: readonly EffectCatalogCategory[] = [
  "all",
  "shader",
  "cozyVlog",
  "knowledgeTalkingHead",
];

const chipStyle = {
  minHeight: 24,
  padding: "2px 8px",
  borderRadius: "var(--radius-sm)",
  border: "var(--bw-thin) solid var(--border-primary)",
  background: "var(--bg-raised)",
  color: "var(--text-primary)",
  fontSize: "var(--fs-xs)",
  cursor: "pointer",
} as const;

export function EffectCatalogTab() {
  const t = useT();
  const timeline = useProjectStore((state) => state.timeline);
  const items = useMediaStore((state) => state.items);
  const selectedClipIds = useEditorUiStore((state) => state.selectedClipIds);
  const pushToast = useEditorUiStore((state) => state.pushToast);
  const directorStyle = useDirectorStore((state) => state.styleHint);

  const [category, setCategory] = useState<EffectCatalogCategory>("all");
  const [query, setQuery] = useState("");
  const [previewId, setPreviewId] = useState<string>(EFFECT_CATALOG_ENTRIES[0].id);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [shaderAmount, setShaderAmount] = useState<number>(1);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedVisualClips = useMemo(
    () =>
      timeline.tracks
        .flatMap((track) => track.clips)
        .filter((clip) => selectedClipIds.has(clip.id) && clip.mediaType !== "audio"),
    [timeline, selectedClipIds],
  );
  const selectedClip = selectedVisualClips.length === 1 ? selectedVisualClips[0] : undefined;
  const editable = selectedClip !== undefined;

  const selectedMediaPoster = useMemo(() => {
    if (!selectedClip) return null;
    const media = items.find((item) => item.id === selectedClip.mediaRef);
    if (!media) return null;
    const rawPath = media.thumbnail ?? (media.type === "image" ? media.path : null);
    return assetUrl(rawPath);
  }, [items, selectedClip]);

  const visibleEntries = useMemo(
    () => filterEffectCatalog(EFFECT_CATALOG_ENTRIES, category, query, t),
    [category, query, t],
  );

  const previewEntry =
    EFFECT_CATALOG_ENTRIES.find((entry) => entry.id === previewId) ??
    visibleEntries[0] ??
    EFFECT_CATALOG_ENTRIES[0];

  const previewCss = useMemo(
    () =>
      computeEffectPreviewCss(
        previewEntry,
        previewEntry.shaderEffectName ? shaderAmount : 1,
        compareOriginal,
      ),
    [previewEntry, shaderAmount, compareOriginal],
  );

  const hasTreatments = Boolean(
    selectedClip &&
      ((selectedClip.effects?.length ?? 0) > 0 ||
        selectedClip.colorGrade !== undefined ||
        (selectedClip.masks?.length ?? 0) > 0),
  );

  const applyEntry = async (entry: EffectCatalogEntry) => {
    if (!selectedClip || !editable || pendingId !== null) return;
    setPreviewId(entry.id);
    setPendingId(entry.id);
    setFeedback(null);
    try {
      if (entry.shaderEffectName) {
        const amount = previewId === entry.id ? shaderAmount : (entry.defaultAmount ?? 1);
        await setEffects([selectedClip.id], [
          ...(selectedClip.effects ?? []),
          buildShaderEffectPayload(entry.shaderEffectName, amount),
        ]);
      } else {
        if (entry.colorGrade) {
          await setColorGrade([selectedClip.id], structuredClone(entry.colorGrade));
        }
        if (entry.extraEffect) {
          await setEffects([selectedClip.id], [
            ...(selectedClip.effects ?? []),
            structuredClone(entry.extraEffect),
          ]);
        }
        if (entry.vignetteMask) {
          await setMasks([selectedClip.id], [structuredClone(entry.vignetteMask)]);
        }
      }
      setFeedback(t("effectCatalog.applied", { name: t(entry.labelKey) }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pushToast(`${t("media.tab.effect")}: ${message}`);
    } finally {
      setPendingId(null);
    }
  };

  const resetClipTreatments = async () => {
    if (!selectedClip || !editable || pendingId !== null) return;
    setPendingId("__reset__");
    setFeedback(null);
    try {
      if ((selectedClip.effects?.length ?? 0) > 0) {
        await setEffects([selectedClip.id], []);
      }
      if (selectedClip.colorGrade) {
        await setColorGrade([selectedClip.id], null);
      }
      if ((selectedClip.masks?.length ?? 0) > 0) {
        await setMasks([selectedClip.id], []);
      }
      setFeedback(t("effectCatalog.resetDone"));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      pushToast(`${t("media.tab.effect")}: ${message}`);
    } finally {
      setPendingId(null);
    }
  };

  return (
    <div
      data-testid="effect-catalog-tab"
      style={{
        flex: 1,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        gap: "var(--space-sm)",
        padding: "var(--space-sm)",
        overflowY: "auto",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <input
          type="search"
          aria-label={t("effectCatalog.searchPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("effectCatalog.searchPlaceholder")}
          style={{
            height: 26,
            padding: "0 var(--space-sm)",
            borderRadius: "var(--radius-sm)",
            border: "var(--bw-thin) solid var(--border-primary)",
            background: "var(--bg-raised)",
            color: "var(--text-primary)",
            fontSize: "var(--fs-xs)",
          }}
        />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(cat)}
                style={{
                  ...chipStyle,
                  border: active
                    ? "var(--bw-thin) solid var(--accent-primary)"
                    : "var(--bw-thin) solid var(--border-primary)",
                  background: active ? "var(--bg-elevated)" : "var(--bg-raised)",
                  fontWeight: active ? 600 : 400,
                }}
              >
                {t(`effectCatalog.category.${cat}`)}
              </button>
            );
          })}
        </div>
      </div>

      <div
        data-testid="effect-preview-stage"
        style={{
          border: "var(--bw-thin) solid var(--border-primary)",
          borderRadius: "var(--radius-sm)",
          background: "var(--bg-surface)",
          padding: 8,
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
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}>
            {t("effectCatalog.previewTitle")} · <strong>{t(previewEntry.labelKey)}</strong>
          </span>
          <button
            type="button"
            data-testid="effect-compare-toggle"
            aria-pressed={compareOriginal}
            onClick={() => setCompareOriginal((current) => !current)}
            style={{
              ...chipStyle,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              border: compareOriginal
                ? "var(--bw-thin) solid var(--accent-primary)"
                : "var(--bw-thin) solid var(--border-primary)",
            }}
          >
            <Icon icon={Eye} size={11} />
            {compareOriginal
              ? t("effectCatalog.comparingOriginal")
              : t("effectCatalog.compareOriginal")}
          </button>
        </div>

        <div
          data-testid="effect-preview-canvas"
          style={{
            position: "relative",
            height: 88,
            borderRadius: "var(--radius-xs-sm)",
            overflow: "hidden",
            border: "var(--bw-thin) solid var(--border-subtle)",
            background: "var(--bg-base)",
          }}
        >
          <div
            data-testid="effect-preview-surface"
            style={{
              position: "absolute",
              inset: 0,
              filter: previewCss.filter,
              background: selectedMediaPoster
                ? `center / cover no-repeat url("${selectedMediaPoster}")`
                : "linear-gradient(125deg, #d89b6a 0%, #c98a5b 32%, #4a7899 68%, #263647 100%)",
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "space-between",
              padding: 8,
            }}
          >
            <span
              style={{
                fontSize: "var(--fs-xs)",
                color: "#fff",
                textShadow: "0 1px 4px rgba(0,0,0,0.7)",
              }}
            >
              {t("effectCatalog.sampleCaption")}
            </span>
          </div>
          {previewCss.warmOverlayOpacity > 0 ? (
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                background: `rgba(255, 178, 92, ${previewCss.warmOverlayOpacity})`,
              }}
            />
          ) : null}
          {previewCss.coolOverlayOpacity > 0 ? (
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                background: `rgba(110, 175, 255, ${previewCss.coolOverlayOpacity})`,
              }}
            />
          ) : null}
          {previewCss.vignetteOverlay ? (
            <div
              aria-hidden="true"
              data-testid="effect-preview-vignette"
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                background: previewCss.vignetteOverlay,
              }}
            />
          ) : null}
        </div>

        {previewEntry.shaderEffectName ? (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: "var(--fs-xs)",
              color: "var(--text-secondary)",
            }}
          >
            <span>{t("effectCatalog.strength", { percent: Math.round(shaderAmount * 100) })}</span>
            <input
              type="range"
              aria-label={t("inspector.effects.amount")}
              min={10}
              max={100}
              step={5}
              value={Math.round(shaderAmount * 100)}
              onChange={(event) => setShaderAmount(Number(event.target.value) / 100)}
              style={{ flex: 1 }}
            />
          </label>
        ) : null}
      </div>

      {!editable ? (
        <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
          {t("effectCatalog.selectVisualHint")}
        </p>
      ) : hasTreatments ? (
        <div>
          <button
            type="button"
            style={{ ...chipStyle, display: "inline-flex", alignItems: "center", gap: 4 }}
            disabled={pendingId !== null}
            onClick={() => void resetClipTreatments()}
          >
            <Icon icon={RotateCcw} size={11} />
            {t("effectCatalog.resetClip")}
          </button>
        </div>
      ) : null}

      {feedback ? (
        <p
          role="status"
          style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}
        >
          {feedback}
        </p>
      ) : null}

      {visibleEntries.length === 0 ? (
        <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
          {t("effectCatalog.empty")}
        </p>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
            gap: "var(--space-xs)",
          }}
        >
          {visibleEntries.map((entry) => {
            const isPreviewed = previewEntry.id === entry.id;
            const isRecommended =
              entry.recommendedStyle !== undefined && entry.recommendedStyle === directorStyle;
            const swatch = computeEffectPreviewCss(entry, entry.defaultAmount ?? 1, false);
            return (
              <div
                key={entry.id}
                data-effect-card={entry.id}
                style={{
                  border: isPreviewed
                    ? "var(--bw-thin) solid var(--accent-primary)"
                    : "var(--bw-thin) solid var(--border-primary)",
                  borderRadius: "var(--radius-sm)",
                  background: "var(--bg-raised)",
                  padding: 6,
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                }}
              >
                <div
                  style={{
                    position: "relative",
                    height: 36,
                    borderRadius: "var(--radius-xs-sm)",
                    overflow: "hidden",
                    background:
                      "linear-gradient(125deg, #d89b6a 0%, #c98a5b 38%, #4a7899 74%, #263647 100%)",
                    filter: swatch.filter,
                  }}
                >
                  {swatch.vignetteOverlay ? (
                    <div
                      aria-hidden="true"
                      style={{
                        position: "absolute",
                        inset: 0,
                        background: swatch.vignetteOverlay,
                      }}
                    />
                  ) : null}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "var(--fs-xs)", color: "var(--text-primary)" }}>
                    {t(entry.labelKey)}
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
                      {t("effectCatalog.recommended")}
                    </span>
                  ) : null}
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: "var(--fs-xs)",
                    color: "var(--text-tertiary)",
                    lineHeight: 1.3,
                  }}
                >
                  {t(entry.descKey)}
                </p>
                <div style={{ display: "flex", gap: 4, marginTop: "auto" }}>
                  <button
                    type="button"
                    aria-pressed={isPreviewed}
                    onClick={() => {
                      setPreviewId(entry.id);
                      setCompareOriginal(false);
                      if (entry.shaderEffectName) {
                        setShaderAmount(entry.defaultAmount ?? 1);
                      }
                    }}
                    style={chipStyle}
                  >
                    {t("effectCatalog.previewButton")}
                  </button>
                  {entry.shaderEffectName ? (
                    <button
                      type="button"
                      data-testid="effect-preset"
                      data-effect-name={entry.shaderEffectName}
                      aria-label={t(entry.labelKey)}
                      disabled={!editable || pendingId !== null}
                      onClick={() => void applyEntry(entry)}
                      style={{
                        ...chipStyle,
                        flex: 1,
                        cursor: editable && pendingId === null ? "pointer" : "not-allowed",
                        opacity: editable && pendingId === null ? 1 : 0.5,
                      }}
                    >
                      {t(entry.labelKey)}
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="effect-catalog-apply"
                      data-effect-catalog-id={entry.id}
                      disabled={!editable || pendingId !== null}
                      onClick={() => void applyEntry(entry)}
                      style={{
                        ...chipStyle,
                        flex: 1,
                        cursor: editable && pendingId === null ? "pointer" : "not-allowed",
                        opacity: editable && pendingId === null ? 1 : 0.5,
                      }}
                    >
                      {t("effectCatalog.applyLook")}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
