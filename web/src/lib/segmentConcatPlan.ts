/**
 * Lossless segment concat plan & FFmpeg script generator.
 *
 * When an episode is organized into named `EpisodeSegment` sections (e.g.
 * intro + main 1..N + outro) and exported individually with the same codec/
 * resolution/fps preset, this builds a deterministic FFmpeg `concat -c copy`
 * script with preflight spec-parity checks (resolution, codec, frame rate,
 * audio sample rate) so long videos assemble losslessly with zero A/V drift.
 */

import type { ExportCodec } from "./api";
import { defaultSegmentExportName, orderedEpisodeSegments } from "./episodeSegments";
import type { EpisodeSegment, Timeline } from "./types";

export interface SegmentConcatEntry {
  segment: EpisodeSegment;
  filename: string;
  durationSeconds: number;
}

export interface SegmentConcatGap {
  afterSegmentName: string;
  beforeSegmentName: string;
  gapFrames: number;
}

export interface SegmentConcatPlan {
  entries: SegmentConcatEntry[];
  gaps: SegmentConcatGap[];
  outputFilename: string;
  spec: {
    width: number;
    height: number;
    fps: number;
    codec: ExportCodec;
    ext: string;
    audioSampleRate: number;
  };
  concatListText: string;
  shellScript: string;
}

/** Escape a filename for FFmpeg concat demuxer single-quoted `file '...'` lines. */
export function escapeConcatDemuxerPath(filename: string): string {
  return filename.replace(/'/g, "'\\''");
}

/** Escape a string for POSIX shell single-quoted literals. */
export function escapeShellSingleQuoted(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function projectStem(projectPath: string | null): string {
  if (!projectPath) return "Timeline";
  const base = projectPath.split(/[\\/]/).pop() ?? projectPath;
  return base.replace(/\.opentake$/i, "") || "Timeline";
}

export function buildSegmentConcatPlan(params: {
  timeline: Pick<Timeline, "width" | "height" | "fps" | "episodeSegments">;
  projectPath: string | null;
  codec: ExportCodec;
  ext: string;
}): SegmentConcatPlan {
  const { timeline, projectPath, codec, ext } = params;
  const fps = timeline.fps > 0 ? timeline.fps : 30;
  const segments = orderedEpisodeSegments(timeline);

  const entries: SegmentConcatEntry[] = segments.map((segment) => ({
    segment,
    filename: defaultSegmentExportName(projectPath, segment.name, ext),
    durationSeconds: Math.max(0, (segment.endFrame - segment.startFrame) / fps),
  }));

  const gaps: SegmentConcatGap[] = [];
  for (let i = 1; i < segments.length; i++) {
    const prev = segments[i - 1];
    const curr = segments[i];
    if (curr.startFrame > prev.endFrame) {
      gaps.push({
        afterSegmentName: prev.name,
        beforeSegmentName: curr.name,
        gapFrames: curr.startFrame - prev.endFrame,
      });
    }
  }

  const stem = projectStem(projectPath);
  const outputFilename = `${stem}-full-concat.${ext}`;

  const concatListText =
    entries.map((entry) => `file './${escapeConcatDemuxerPath(entry.filename)}'`).join("\n") +
    (entries.length > 0 ? "\n" : "");

  const filesArrayLines = entries
    .map((entry) => `  ${escapeShellSingleQuoted(entry.filename)}`)
    .join("\n");

  const faststartFlag = ext.toLowerCase() === "mp4" ? " -movflags +faststart" : "";

  const shellScript = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    "# OpenTake lossless segment concat script (FFmpeg concat -c copy)",
    `# Target spec: ${timeline.width}x${timeline.height} @ ${fps} fps (${codec}), 48000 Hz stereo`,
    "",
    "command -v ffmpeg >/dev/null 2>&1 || { echo 'Error: ffmpeg not found in PATH' >&2; exit 1; }",
    "command -v ffprobe >/dev/null 2>&1 || { echo 'Error: ffprobe not found in PATH' >&2; exit 1; }",
    "",
    "SEGMENTS=(",
    filesArrayLines,
    ")",
    "",
    "if [ ${#SEGMENTS[@]} -lt 2 ]; then",
    "  echo 'Need at least 2 exported segment files to concatenate.' >&2",
    "  exit 1",
    "fi",
    "",
    "REF_SIG=\"\"",
    "LIST_FILE=\"$(mktemp -t opentake-concat.XXXXXX)\"",
    "trap 'rm -f \"$LIST_FILE\"' EXIT",
    "",
    "for f in \"${SEGMENTS[@]}\"; do",
    "  if [ ! -f \"$f\" ]; then",
    "    echo \"Missing exported segment: $f\" >&2",
    "    exit 1",
    "  fi",
    "  SIG=\"$(ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate -of csv=p=0 \"$f\")\"",
    "  ASIG=\"$(ffprobe -v error -select_streams a:0 -show_entries stream=codec_name,sample_rate,channels -of csv=p=0 \"$f\" || true)\"",
    "  FULL_SIG=\"${SIG}|${ASIG}\"",
    "  if [ -z \"$REF_SIG\" ]; then",
    "    REF_SIG=\"$FULL_SIG\"",
    "  elif [ \"$FULL_SIG\" != \"$REF_SIG\" ]; then",
    "    echo \"Spec mismatch on $f: got [$FULL_SIG], expected [$REF_SIG]\" >&2",
    "    echo 'Re-export segments with identical resolution/fps/codec before concat -c copy.' >&2",
    "    exit 2",
    "  fi",
    "  printf \"file '%s/%s'\\n\" \"$(pwd)\" \"${f//\\'/\\'\\\\\\'\\'}\" >> \"$LIST_FILE\"",
    "done",
    "",
    `OUTPUT=${escapeShellSingleQuoted(outputFilename)}`,
    `ffmpeg -y -f concat -safe 0 -i "$LIST_FILE" -c copy${faststartFlag} "$OUTPUT"`,
    "echo \"Done: $OUTPUT\"",
    "",
  ].join("\n");

  return {
    entries,
    gaps,
    outputFilename,
    spec: {
      width: timeline.width,
      height: timeline.height,
      fps,
      codec,
      ext,
      audioSampleRate: 48000,
    },
    concatListText,
    shellScript,
  };
}

/** Trigger a browser download for a UTF-8 text file (such as `.sh`). */
export function triggerTextFileDownload(
  filename: string,
  content: string,
  mimeType = "text/x-shellscript;charset=utf-8",
): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } finally {
    URL.revokeObjectURL(url);
  }
}
