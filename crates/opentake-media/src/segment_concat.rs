//! Segment render cache hashing, stream-spec parity verification, automatic
//! spec alignment, and lossless FFmpeg `concat -c copy` assembly.

use std::path::{Path, PathBuf};
use std::process::Command;

use opentake_domain::{EpisodeSegment, Timeline};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::ff;

/// Unified target encoding specification for lossless segment concatenation.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentTargetSpec {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub video_codec: String,
    pub pix_fmt: String,
    pub audio_codec: String,
    pub audio_sample_rate: u32,
    pub audio_channels: u32,
}

impl SegmentTargetSpec {
    pub fn h264_mp4(width: u32, height: u32, fps: u32) -> Self {
        Self {
            width,
            height,
            fps: fps.max(1),
            video_codec: "h264".to_string(),
            pix_fmt: "yuv420p".to_string(),
            audio_codec: "aac".to_string(),
            audio_sample_rate: 48_000,
            audio_channels: 2,
        }
    }
}

/// Probed stream specification of one rendered segment file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentStreamSpec {
    pub video_codec: String,
    pub width: u32,
    pub height: u32,
    pub pix_fmt: String,
    pub frame_rate: String,
    pub video_duration_sec: f64,
    pub audio_codec: Option<String>,
    pub audio_sample_rate: Option<u32>,
    pub audio_channels: Option<u32>,
    pub audio_duration_sec: Option<f64>,
    pub container_duration_sec: f64,
}

/// Summary returned after lossless segment concatenation.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentConcatReport {
    pub output_path: PathBuf,
    pub segment_count: usize,
    pub normalized_count: usize,
    pub expected_duration_sec: f64,
    pub actual_duration_sec: f64,
    pub duration_drift_sec: f64,
    pub av_drift_sec: f64,
}

/// Deterministic SHA-256 content hash for one `EpisodeSegment`.
///
/// Covers the segment frame bounds, every track/clip overlapping
/// `[segment.start_frame, segment.end_frame)`, and the target export spec.
/// Modifying another non-overlapping segment leaves this hash unchanged so
/// cached segment renders can be reused verbatim.
pub fn segment_content_hash(
    timeline: &Timeline,
    segment: &EpisodeSegment,
    target: &SegmentTargetSpec,
) -> String {
    #[derive(Serialize)]
    struct SegmentHashInput<'a> {
        fps: i32,
        width: i32,
        height: i32,
        start_frame: i32,
        end_frame: i32,
        target: &'a SegmentTargetSpec,
        tracks: Vec<TrackSlice<'a>>,
    }

    #[derive(Serialize)]
    struct TrackSlice<'a> {
        id: &'a str,
        muted: bool,
        hidden: bool,
        clips: Vec<&'a opentake_domain::Clip>,
    }

    let tracks = timeline
        .tracks
        .iter()
        .filter_map(|track| {
            let clips: Vec<_> = track
                .clips
                .iter()
                .filter(|c| {
                    let end = c.start_frame.saturating_add(c.duration_frames);
                    c.start_frame < segment.end_frame && end > segment.start_frame
                })
                .collect();
            if clips.is_empty() {
                None
            } else {
                Some(TrackSlice {
                    id: &track.id,
                    muted: track.muted,
                    hidden: track.hidden,
                    clips,
                })
            }
        })
        .collect();

    let payload = SegmentHashInput {
        fps: timeline.fps,
        width: timeline.width,
        height: timeline.height,
        start_frame: segment.start_frame,
        end_frame: segment.end_frame,
        target,
        tracks,
    };

    let bytes = serde_json::to_vec(&payload).unwrap_or_default();
    let digest = Sha256::digest(&bytes);
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

/// Probe a rendered segment file's video/audio stream specs via `ffprobe`.
pub fn probe_segment_spec(path: &Path) -> Result<SegmentStreamSpec, String> {
    let json = ff::ffprobe_json(path).map_err(|e| format!("ffprobe failed: {e}"))?;
    let streams = json
        .get("streams")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "ffprobe output missing streams array".to_string())?;

    let video = streams
        .iter()
        .find(|s| s.get("codec_type").and_then(|v| v.as_str()) == Some("video"))
        .ok_or_else(|| format!("no video stream in {}", path.display()))?;

    let audio = streams
        .iter()
        .find(|s| s.get("codec_type").and_then(|v| v.as_str()) == Some("audio"));

    let parse_f64 = |obj: &serde_json::Value, key: &str| -> Option<f64> {
        obj.get(key).and_then(|v| {
            v.as_f64()
                .or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok()))
        })
    };

    let container_duration_sec = json
        .get("format")
        .and_then(|f| parse_f64(f, "duration"))
        .unwrap_or(0.0);

    let video_duration_sec = parse_f64(video, "duration").unwrap_or(container_duration_sec);

    Ok(SegmentStreamSpec {
        video_codec: video
            .get("codec_name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        width: video.get("width").and_then(|v| v.as_u64()).unwrap_or(0) as u32,
        height: video.get("height").and_then(|v| v.as_u64()).unwrap_or(0) as u32,
        pix_fmt: video
            .get("pix_fmt")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        frame_rate: video
            .get("r_frame_rate")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        video_duration_sec,
        audio_codec: audio
            .and_then(|a| a.get("codec_name"))
            .and_then(|v| v.as_str())
            .map(ToString::to_string),
        audio_sample_rate: audio.and_then(|a| {
            a.get("sample_rate")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u32>().ok())
                .or_else(|| a.get("sample_rate").and_then(|v| v.as_u64()).map(|n| n as u32))
        }),
        audio_channels: audio
            .and_then(|a| a.get("channels"))
            .and_then(|v| v.as_u64())
            .map(|n| n as u32),
        audio_duration_sec: audio.and_then(|a| parse_f64(a, "duration")),
        container_duration_sec,
    })
}

fn parse_fps_ratio(rate: &str) -> Option<f64> {
    if let Some((num, den)) = rate.split_once('/') {
        let n = num.parse::<f64>().ok()?;
        let d = den.parse::<f64>().ok()?;
        if d > 0.0 {
            Some(n / d)
        } else {
            None
        }
    } else {
        rate.parse::<f64>().ok()
    }
}

/// Whether `spec` already matches `target` closely enough for stream-copy concat.
pub fn spec_matches_target(spec: &SegmentStreamSpec, target: &SegmentTargetSpec) -> bool {
    let fps_ok = parse_fps_ratio(&spec.frame_rate)
        .map(|actual| (actual - target.fps as f64).abs() < 0.05)
        .unwrap_or(false);
    let audio_ok = spec.audio_codec.as_deref() == Some(target.audio_codec.as_str())
        && spec.audio_sample_rate == Some(target.audio_sample_rate)
        && spec.audio_channels == Some(target.audio_channels);

    spec.video_codec == target.video_codec
        && spec.width == target.width
        && spec.height == target.height
        && spec.pix_fmt == target.pix_fmt
        && fps_ok
        && audio_ok
}

/// Re-encode one mismatched segment to the unified target spec so concat copy succeeds cleanly.
pub fn normalize_segment_to_spec(
    input: &Path,
    output: &Path,
    target: &SegmentTargetSpec,
) -> Result<(), String> {
    let vcodec = match target.video_codec.as_str() {
        "h264" => "libx264",
        "hevc" | "h265" => "libx265",
        other => other,
    };
    let vf = format!(
        "scale={}:{}:force_original_aspect_ratio=decrease,pad={}:{}:(ow-iw)/2:(oh-ih)/2,fps={},format={}",
        target.width, target.height, target.width, target.height, target.fps, target.pix_fmt
    );
    let status = Command::new(ff::ffmpeg_path())
        .arg("-y")
        .arg("-i")
        .arg(input)
        .args(["-vf", &vf])
        .args(["-c:v", vcodec])
        .args(["-pix_fmt", &target.pix_fmt])
        .args(["-video_track_timescale", "90000"])
        .args(["-c:a", &target.audio_codec])
        .args(["-ar", &target.audio_sample_rate.to_string()])
        .args(["-ac", &target.audio_channels.to_string()])
        .arg(output)
        .status()
        .map_err(|e| format!("failed to spawn ffmpeg for normalization: {e}"))?;

    if !status.success() {
        return Err(format!(
            "ffmpeg normalization exited with status {status} for {}",
            input.display()
        ));
    }
    Ok(())
}

fn escape_concat_path(path: &Path) -> String {
    path.to_string_lossy().replace('\'', "'\\''")
}

/// Align any mismatched segment specs and execute lossless FFmpeg `concat -c copy`.
pub fn concat_segments_lossless(
    segment_paths: &[PathBuf],
    target: &SegmentTargetSpec,
    work_dir: &Path,
    output_path: &Path,
) -> Result<SegmentConcatReport, String> {
    if segment_paths.is_empty() {
        return Err("at least one segment file is required for concat".into());
    }
    std::fs::create_dir_all(work_dir)
        .map_err(|e| format!("failed to create concat work dir: {e}"))?;

    let mut ready_paths = Vec::with_capacity(segment_paths.len());
    let mut normalized_count = 0usize;
    let mut expected_duration_sec = 0.0f64;

    for (idx, seg_path) in segment_paths.iter().enumerate() {
        let probed = probe_segment_spec(seg_path)?;
        if spec_matches_target(&probed, target) {
            expected_duration_sec += probed.container_duration_sec;
            ready_paths.push(
                seg_path
                    .canonicalize()
                    .unwrap_or_else(|_| seg_path.clone()),
            );
        } else {
            let ext = seg_path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("mp4");
            let aligned_path = work_dir.join(format!("aligned_{idx:03}.{ext}"));
            normalize_segment_to_spec(seg_path, &aligned_path, target)?;
            let aligned_probe = probe_segment_spec(&aligned_path)?;
            expected_duration_sec += aligned_probe.container_duration_sec;
            normalized_count += 1;
            ready_paths.push(
                aligned_path
                    .canonicalize()
                    .unwrap_or(aligned_path),
            );
        }
    }

    let list_path = work_dir.join("concat_list.txt");
    let mut list_body = String::new();
    for path in &ready_paths {
        list_body.push_str(&format!("file '{}'\n", escape_concat_path(path)));
    }
    std::fs::write(&list_path, list_body)
        .map_err(|e| format!("failed to write concat list: {e}"))?;

    let mut cmd = Command::new(ff::ffmpeg_path());
    cmd.arg("-y")
        .args(["-f", "concat", "-safe", "0", "-i"])
        .arg(&list_path)
        .args(["-c", "copy"]);
    if output_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.eq_ignore_ascii_case("mp4"))
        .unwrap_or(false)
    {
        cmd.args(["-movflags", "+faststart"]);
    }
    cmd.arg(output_path);

    let status = cmd
        .status()
        .map_err(|e| format!("failed to spawn ffmpeg concat: {e}"))?;
    if !status.success() {
        return Err(format!("ffmpeg concat exited with status {status}"));
    }

    let out_probe = probe_segment_spec(output_path)?;
    let actual_duration_sec = out_probe.container_duration_sec;
    let duration_drift_sec = (actual_duration_sec - expected_duration_sec).abs();
    let av_drift_sec = out_probe
        .audio_duration_sec
        .map(|a| (out_probe.video_duration_sec - a).abs())
        .unwrap_or(0.0);

    Ok(SegmentConcatReport {
        output_path: output_path.to_path_buf(),
        segment_count: segment_paths.len(),
        normalized_count,
        expected_duration_sec,
        actual_duration_sec,
        duration_drift_sec,
        av_drift_sec,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use opentake_domain::{Clip, ClipType, EpisodeSegmentRole, Track};

    fn make_synthetic_mp4(path: &Path, width: u32, height: u32, fps: u32, secs: u32, freq: u32) {
        let status = Command::new(ff::ffmpeg_path())
            .args([
                "-y",
                "-f",
                "lavfi",
                "-i",
                &format!("testsrc=duration={secs}:size={width}x{height}:rate={fps}"),
                "-f",
                "lavfi",
                "-i",
                &format!("sine=frequency={freq}:sample_rate=48000:duration={secs}"),
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-video_track_timescale",
                "90000",
                "-c:a",
                "aac",
                "-ac",
                "2",
                "-ar",
                "48000",
                "-shortest",
            ])
            .arg(path)
            .status()
            .expect("spawn ffmpeg for synthetic fixture");
        assert!(status.success(), "synthetic fixture encode failed");
    }

    #[test]
    fn segment_content_hash_isolates_changes_per_segment() {
        let mut tl = Timeline::new();
        tl.fps = 30;
        let mut track = Track::new("v1", ClipType::Video);
        track.clips.push(Clip::new("c1", "m1", 0, 90));
        track.clips.push(Clip::new("c2", "m2", 90, 90));
        tl.tracks.push(track);

        let seg1 = EpisodeSegment {
            id: "intro".into(),
            name: "Intro".into(),
            role: EpisodeSegmentRole::Intro,
            start_frame: 0,
            end_frame: 90,
            locked: false,
        };
        let seg2 = EpisodeSegment {
            id: "main".into(),
            name: "Main".into(),
            role: EpisodeSegmentRole::Main,
            start_frame: 90,
            end_frame: 180,
            locked: false,
        };
        let spec = SegmentTargetSpec::h264_mp4(1920, 1080, 30);

        let h1_before = segment_content_hash(&tl, &seg1, &spec);
        let h2_before = segment_content_hash(&tl, &seg2, &spec);

        // Mutate only clip in segment 2; segment 1 hash must stay identical (cache hit).
        tl.tracks[0].clips[1].volume = 0.5;
        let h1_after = segment_content_hash(&tl, &seg1, &spec);
        let h2_after = segment_content_hash(&tl, &seg2, &spec);

        assert_eq!(h1_before, h1_after);
        assert_ne!(h2_before, h2_after);
    }

    #[test]
    fn concat_segments_aligns_mismatched_specs_and_preserves_av_sync() {
        if !ff::ffmpeg_available() || !ff::ffprobe_available() {
            return;
        }
        let dir = tempfile::tempdir().expect("tempdir");
        let seg1 = dir.path().join("seg1.mp4");
        let seg2 = dir.path().join("seg2.mp4");
        let out = dir.path().join("full.mp4");
        let work = dir.path().join("work");

        // seg1 matches target (320x180@30), seg2 has mismatched size (160x90@24).
        make_synthetic_mp4(&seg1, 320, 180, 30, 1, 440);
        make_synthetic_mp4(&seg2, 160, 90, 24, 1, 660);

        let target = SegmentTargetSpec::h264_mp4(320, 180, 30);
        let report = concat_segments_lossless(&[seg1, seg2], &target, &work, &out)
            .expect("concat segments");

        assert_eq!(report.segment_count, 2);
        assert_eq!(report.normalized_count, 1);
        assert!(
            report.duration_drift_sec < 0.15,
            "duration drift too large: {}",
            report.duration_drift_sec
        );
        assert!(
            report.av_drift_sec < 0.15,
            "A/V drift too large: {}",
            report.av_drift_sec
        );
        let final_spec = probe_segment_spec(&out).expect("probe output");
        assert!(spec_matches_target(&final_spec, &target));
    }
}
