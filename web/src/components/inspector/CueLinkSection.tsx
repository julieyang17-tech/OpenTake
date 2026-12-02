/**
 * CueLinkSection — Inspector section for binding an entrance SFX clip to a
 * text or sticker clip (`text` / `image` / `lottie`), with automatic start-frame
 * alignment, drag-follow linkage (`linkGroupId`), and an independent on/off switch.
 */

import { useMemo, useState } from "react";
import { Link2, Unlink, Volume2, VolumeX } from "lucide-react";
import type { TFunction } from "../../i18n";
import {
  bindCueAudioToClip,
  findLinkedCueAudio,
  realignCueAudioToClip,
  toggleCueAudioEnabled,
  unbindCueAudio,
} from "../../lib/cueLink";
import { selectProjectSfxItems } from "../../lib/soundCatalog";
import type { Clip } from "../../lib/types";
import { useMediaStore } from "../../store/mediaStore";
import { useProjectStore } from "../../store/projectStore";
import { useEditorUiStore } from "../../store/uiStore";
import { Icon } from "../ui/Icon";

const btnStyle = {
  minHeight: 24,
  padding: "2px 7px",
  borderRadius: "var(--radius-xs-sm)",
  border: "var(--bw-thin) solid var(--border-primary)",
  background: "var(--bg-raised)",
  color: "var(--text-primary)",
  fontSize: "var(--fs-xs)",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
} as const;

export function CueLinkSection({ clip, t }: { clip: Clip; t: TFunction }) {
  const rootTimeline = useProjectStore((state) => state.timeline);
  const activeNestedSequenceId = useEditorUiStore((state) => state.activeNestedSequenceId);
  const timeline =
    rootTimeline.nestedSequences?.find((seq) => seq.id === activeNestedSequenceId)?.timeline ??
    rootTimeline;
  const items = useMediaStore((state) => state.items);
  const folders = useMediaStore((state) => state.folders);

  const [selectedAudioId, setSelectedAudioId] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const linkedAudio = useMemo(
    () => findLinkedCueAudio(timeline, clip),
    [timeline, clip],
  );
  const linkedAudioMedia = useMemo(
    () => (linkedAudio ? items.find((item) => item.id === linkedAudio.mediaRef) ?? null : null),
    [items, linkedAudio],
  );

  const audioCandidates = useMemo(() => {
    const { sfxItems } = selectProjectSfxItems(items, folders, "", false);
    if (sfxItems.length > 0) return sfxItems;
    return selectProjectSfxItems(items, folders, "", true).sfxItems;
  }, [items, folders]);

  const effectiveAudioId =
    audioCandidates.find((item) => item.id === selectedAudioId)?.id ??
    audioCandidates[0]?.id ??
    "";
  const chosenAudio = audioCandidates.find((item) => item.id === effectiveAudioId) ?? null;

  const openSoundCatalog = () => {
    const ui = useEditorUiStore.getState();
    if (!ui.mediaPanelVisible) ui.toggleMediaPanel();
    ui.setMediaTab("audio");
    ui.setMediaSubTab("sound");
  };

  const handleBind = async () => {
    if (!chosenAudio || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const result = await bindCueAudioToClip(clip, chosenAudio);
      setStatus(
        result.audioClipId
          ? t("cueLink.boundSuccess", { name: chosenAudio.name })
          : t("cueLink.bindFailed"),
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleEnabled = async () => {
    if (!linkedAudio || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      const nextEnabled = linkedAudio.volume <= 0;
      await toggleCueAudioEnabled(linkedAudio, nextEnabled);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleRealign = async () => {
    if (!linkedAudio || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      await realignCueAudioToClip(clip, linkedAudio, timeline);
      setStatus(t("cueLink.realigned"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleUnbind = async () => {
    if (!linkedAudio || busy) return;
    setBusy(true);
    setStatus(null);
    try {
      await unbindCueAudio(clip, linkedAudio);
      setStatus(t("cueLink.unbound"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const cueEnabled = linkedAudio ? linkedAudio.volume > 0 : false;
  const isAligned = linkedAudio ? linkedAudio.startFrame === clip.startFrame : true;

  return (
    <section
      data-testid="cue-link-section"
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      <div
        style={{
          fontSize: "var(--fs-xxs)",
          fontWeight: "var(--fw-semibold)",
          letterSpacing: "var(--tracking-wide)",
          color: "var(--text-muted)",
          textTransform: "uppercase",
        }}
      >
        {t("cueLink.title")}
      </div>
      <p style={{ margin: 0, fontSize: "var(--fs-xs)", color: "var(--text-tertiary)", lineHeight: 1.4 }}>
        {t("cueLink.help")}
      </p>

      {linkedAudio ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            padding: 6,
            borderRadius: "var(--radius-xs-sm)",
            border: "var(--bw-thin) solid var(--border-primary)",
            background: "var(--bg-base)",
          }}
        >
          <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-primary)" }}>
            {t("cueLink.boundLabel", {
              name: linkedAudioMedia?.name ?? linkedAudio.mediaRef,
            })}
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            <button
              type="button"
              data-testid="cue-link-toggle"
              aria-pressed={cueEnabled}
              disabled={busy}
              onClick={() => void handleToggleEnabled()}
              style={btnStyle}
            >
              <Icon icon={cueEnabled ? Volume2 : VolumeX} size={11} />
              {cueEnabled ? t("cueLink.enabled") : t("cueLink.muted")}
            </button>
            {!isAligned ? (
              <button
                type="button"
                data-testid="cue-link-realign"
                disabled={busy}
                onClick={() => void handleRealign()}
                style={btnStyle}
              >
                {t("cueLink.realign")}
              </button>
            ) : null}
            <button
              type="button"
              data-testid="cue-link-unbind"
              disabled={busy}
              onClick={() => void handleUnbind()}
              style={btnStyle}
            >
              <Icon icon={Unlink} size={11} />
              {t("cueLink.unbind")}
            </button>
          </div>
        </div>
      ) : audioCandidates.length === 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: "var(--fs-xs)", color: "var(--text-tertiary)" }}>
            {t("cueLink.noAudio")}
          </span>
          <div>
            <button type="button" style={btnStyle} onClick={openSoundCatalog}>
              {t("cueLink.openSoundCatalog")}
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <select
            aria-label={t("cueLink.selectAudio")}
            value={effectiveAudioId}
            disabled={busy}
            onChange={(event) => setSelectedAudioId(event.target.value)}
            style={{
              fontSize: "var(--fs-xs)",
              background: "var(--bg-raised)",
              color: "var(--text-primary)",
              border: "var(--bw-thin) solid var(--border-primary)",
              borderRadius: "var(--radius-xs)",
              padding: "3px 6px",
            }}
          >
            {audioCandidates.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            <button
              type="button"
              data-testid="cue-link-bind"
              disabled={busy || !chosenAudio}
              onClick={() => void handleBind()}
              style={btnStyle}
            >
              <Icon icon={Link2} size={11} />
              {t("cueLink.bind")}
            </button>
            <button type="button" style={btnStyle} onClick={openSoundCatalog}>
              {t("cueLink.openSoundCatalog")}
            </button>
          </div>
        </div>
      )}

      {status ? (
        <span role="status" style={{ fontSize: "var(--fs-xs)", color: "var(--text-secondary)" }}>
          {status}
        </span>
      ) : null}
    </section>
  );
}
