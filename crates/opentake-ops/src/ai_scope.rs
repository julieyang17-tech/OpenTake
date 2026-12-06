//! Scope gate for edits that originate from an assistant.
//!
//! A manual inspector edit calls [`crate::command::apply`] directly and is not
//! checked here. An assistant edit must name a segment, one or more clips, or
//! one or more tracks. The edit is then rolled back when it changes anything
//! outside that target. Locked manual fields stay locked because assistant
//! property commands are forced to respect them.

use opentake_domain::{Clip, EpisodeSegment, Timeline};

use crate::command::{apply, EditCommand, EditError, EditResult};
use crate::editor_state::EditorState;
use crate::id::IdGen;

/// Target of one assistant edit. At least one selector must be non-empty.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AiEditScope {
    pub segment_id: Option<String>,
    pub clip_ids: Vec<String>,
    pub track_ids: Vec<String>,
}

impl AiEditScope {
    pub fn is_usable(&self) -> bool {
        self.segment_id
            .as_ref()
            .is_some_and(|id| !id.trim().is_empty())
            || self.clip_ids.iter().any(|id| !id.trim().is_empty())
            || self.track_ids.iter().any(|id| !id.trim().is_empty())
    }
}

pub fn force_ai_field_locks(command: EditCommand) -> EditCommand {
    match command {
        EditCommand::SetClipProperties {
            clip_ids,
            mut properties,
        } => {
            properties.respect_protected_fields = true;
            EditCommand::SetClipProperties {
                clip_ids,
                properties,
            }
        }
        EditCommand::SetClipPropertiesPerClip { assignments } => {
            let assignments = assignments
                .into_iter()
                .map(|mut assignment| {
                    assignment.properties.respect_protected_fields = true;
                    assignment
                })
                .collect();
            EditCommand::SetClipPropertiesPerClip { assignments }
        }
        other => other,
    }
}

pub fn assess_ai_edit(
    before: &Timeline,
    after: &Timeline,
    scope: Option<&AiEditScope>,
) -> Result<(), String> {
    if before == after {
        return Ok(());
    }
    match scope {
        Some(scope) if scope.is_usable() => ai_edit_stays_within_scope(before, after, scope),
        _ => Err(
            "AI edit requires a target range (segmentId, clipIds, or trackIds); unscoped timeline rebuilds are refused"
                .into(),
        ),
    }
}

pub fn resolve_ai_scope(
    before: &Timeline,
    command: &EditCommand,
    explicit: Option<&AiEditScope>,
) -> Option<AiEditScope> {
    if let Some(scope) = explicit {
        if scope.is_usable() {
            return Some(scope.clone());
        }
    }
    implied_ai_scope(before, command)
}

/// A command that already names clips or tracks carries its own range. Commands
/// that create a new arrangement, such as adding clips or rewriting settings,
/// do not: those need an explicit [`AiEditScope`].
pub fn implied_ai_scope(before: &Timeline, command: &EditCommand) -> Option<AiEditScope> {
    let mut clip_ids = named_clip_ids(command);
    let mut track_ids = named_track_ids(before, command);
    if let EditCommand::DeleteMedia { asset_ids } = command {
        clip_ids.extend(
            before
                .tracks
                .iter()
                .flat_map(|track| &track.clips)
                .filter(|clip| asset_ids.iter().any(|id| id == &clip.media_ref))
                .map(|clip| clip.id.clone()),
        );
    }
    if clip_ids.is_empty() && track_ids.is_empty() {
        return None;
    }
    clip_ids = expand_link_groups(before, &clip_ids);
    clip_ids.sort();
    clip_ids.dedup();
    track_ids.sort();
    track_ids.dedup();
    Some(AiEditScope {
        segment_id: None,
        clip_ids,
        track_ids,
    })
}

fn named_clip_ids(command: &EditCommand) -> Vec<String> {
    match command {
        EditCommand::SetClipProperties { clip_ids, .. }
        | EditCommand::RemoveClips { clip_ids }
        | EditCommand::SplitClips { clip_ids, .. }
        | EditCommand::SetColorGrade { clip_ids, .. }
        | EditCommand::SetChromaKey { clip_ids, .. }
        | EditCommand::SetMasks { clip_ids, .. }
        | EditCommand::SetEffects { clip_ids, .. }
        | EditCommand::DuplicateClips { clip_ids, .. }
        | EditCommand::RippleDeleteClips { clip_ids }
        | EditCommand::Link { clip_ids }
        | EditCommand::Unlink { clip_ids } => clip_ids.clone(),
        EditCommand::SetClipPropertiesPerClip { assignments } => assignments
            .iter()
            .map(|assignment| assignment.clip_id.clone())
            .collect(),
        EditCommand::MoveClips { moves } => moves.iter().map(|item| item.clip_id.clone()).collect(),
        EditCommand::TrimClips { edits } => edits.iter().map(|edit| edit.0.clone()).collect(),
        EditCommand::SplitClip { clip_id, .. }
        | EditCommand::SetKeyframes { clip_id, .. }
        | EditCommand::SetProtectedFields { clip_id, .. } => vec![clip_id.clone()],
        EditCommand::SwapClips { a, b } => vec![a.clone(), b.clone()],
        _ => Vec::new(),
    }
}

fn named_track_ids(before: &Timeline, command: &EditCommand) -> Vec<String> {
    let indexes: Vec<usize> = match command {
        EditCommand::RemoveTracks { track_indexes } => track_indexes.clone(),
        EditCommand::SetTrackProps { track_index, .. }
        | EditCommand::RippleDeleteRanges { track_index, .. }
        | EditCommand::InsertClips { track_index, .. } => vec![*track_index],
        EditCommand::AddClips { entries } => {
            entries.iter().map(|entry| entry.track_index).collect()
        }
        EditCommand::AddTexts { entries } => {
            entries.iter().map(|entry| entry.track_index).collect()
        }
        EditCommand::DuplicateClips {
            target_track_indexes,
            ..
        } => target_track_indexes.clone(),
        _ => Vec::new(),
    };
    indexes
        .into_iter()
        .filter_map(|index| before.tracks.get(index).map(|track| track.id.clone()))
        .collect()
}

fn expand_link_groups(timeline: &Timeline, clip_ids: &[String]) -> Vec<String> {
    let mut expanded = clip_ids.to_vec();
    let groups: Vec<String> = timeline
        .tracks
        .iter()
        .flat_map(|track| &track.clips)
        .filter(|clip| clip_ids.iter().any(|id| id == &clip.id))
        .filter_map(|clip| clip.link_group_id.clone())
        .collect();
    if groups.is_empty() {
        return expanded;
    }
    for clip in timeline.tracks.iter().flat_map(|track| &track.clips) {
        if clip
            .link_group_id
            .as_ref()
            .is_some_and(|group| groups.iter().any(|candidate| candidate == group))
            && !expanded.iter().any(|id| id == &clip.id)
        {
            expanded.push(clip.id.clone());
        }
    }
    expanded
}

pub fn apply_ai_edit(
    state: &mut EditorState,
    command: EditCommand,
    scope: Option<&AiEditScope>,
    ids: &dyn IdGen,
) -> Result<EditResult, EditError> {
    if matches!(command, EditCommand::Undo | EditCommand::Redo) {
        return apply(state, command, ids);
    }
    let before = state.timeline.clone();
    let resolved = resolve_ai_scope(&before, &command, scope);
    let result = apply(state, force_ai_field_locks(command), ids)?;
    if let Err(message) = assess_ai_edit(&before, &state.timeline, resolved.as_ref()) {
        if result.changed {
            apply(state, EditCommand::Undo, ids).map_err(|error| {
                EditError::Invalid(format!(
                    "AI edit was refused ({message}) and undo failed: {error:?}"
                ))
            })?;
        }
        return Err(EditError::Invalid(message));
    }
    Ok(result)
}

pub fn ai_edit_stays_within_scope(
    before: &Timeline,
    after: &Timeline,
    scope: &AiEditScope,
) -> Result<(), String> {
    if !scope.is_usable() {
        return Err(
            "AI edit requires a target range (segmentId, clipIds, or trackIds); unscoped timeline rebuilds are refused"
                .into(),
        );
    }
    if before.fps != after.fps
        || before.width != after.width
        || before.height != after.height
        || before.settings_configured != after.settings_configured
        || before.nested_sequences != after.nested_sequences
        || before.script_assembly_plans != after.script_assembly_plans
        || before.voice_models != after.voice_models
        || before.episode_segments != after.episode_segments
    {
        return Err(
            "AI edit changed timeline settings or episode structure outside the target range"
                .into(),
        );
    }
    if let Some(segment_id) = scope.segment_id.as_deref() {
        if !before
            .episode_segments
            .iter()
            .any(|segment| segment.id == segment_id)
        {
            return Err(format!("AI scope segment was not found: {segment_id}"));
        }
    }

    let before_ids: Vec<&str> = before
        .tracks
        .iter()
        .map(|track| track.id.as_str())
        .collect();
    let after_ids: Vec<&str> = after.tracks.iter().map(|track| track.id.as_str()).collect();
    let before_set: std::collections::HashSet<&str> = before_ids.iter().copied().collect();
    let after_set: std::collections::HashSet<&str> = after_ids.iter().copied().collect();
    for id in before_set.difference(&after_set) {
        let track = before
            .tracks
            .iter()
            .find(|track| track.id == *id)
            .expect("removed track id");
        if !track_is_in_scope(track.id.as_str(), &track.clips, scope, before, before) {
            return Err(format!(
                "AI edit removed track {id} outside the target range"
            ));
        }
    }
    for id in after_set.difference(&before_set) {
        let track = after
            .tracks
            .iter()
            .find(|track| track.id == *id)
            .expect("added track id");
        if !track_is_in_scope(track.id.as_str(), &track.clips, scope, before, after) {
            return Err(format!("AI edit added track {id} outside the target range"));
        }
    }
    let before_kept: Vec<_> = before_ids
        .iter()
        .copied()
        .filter(|id| after_set.contains(id))
        .collect();
    let after_kept: Vec<_> = after_ids
        .iter()
        .copied()
        .filter(|id| before_set.contains(id))
        .collect();
    if before_kept != after_kept {
        return Err("AI edit reordered tracks outside the target range".into());
    }
    for id in &before_kept {
        let left = before
            .tracks
            .iter()
            .find(|track| track.id == *id)
            .expect("kept before track");
        let right = after
            .tracks
            .iter()
            .find(|track| track.id == *id)
            .expect("kept after track");
        if (left.kind != right.kind
            || left.muted != right.muted
            || left.hidden != right.hidden
            || left.sync_locked != right.sync_locked)
            && !scope.track_ids.iter().any(|track_id| track_id == *id)
        {
            return Err(format!(
                "AI edit changed track {id} outside the target range"
            ));
        }
    }

    let before_clips = index_clips(before)?;
    let after_clips = index_clips(after)?;
    let mut ids: Vec<&str> = before_clips.keys().map(String::as_str).collect();
    for id in after_clips.keys() {
        if !before_clips.contains_key(id) {
            ids.push(id);
        }
    }
    for id in ids {
        match (before_clips.get(id), after_clips.get(id)) {
            (Some((before_track, before_clip)), None) => {
                if !clip_is_in_scope(before_track, before_clip, scope, before, before) {
                    return Err(format!(
                        "AI edit removed clip {id} outside the target range"
                    ));
                }
            }
            (None, Some((after_track, after_clip))) => {
                if !clip_is_in_scope(after_track, after_clip, scope, before, after) {
                    return Err(format!("AI edit added clip {id} outside the target range"));
                }
            }
            (Some((before_track, before_clip)), Some((after_track, after_clip))) => {
                if (before_track != after_track || before_clip != after_clip)
                    && (!clip_is_in_scope(before_track, before_clip, scope, before, before)
                        || !clip_is_in_scope(after_track, after_clip, scope, before, after))
                {
                    return Err(format!(
                        "AI edit changed clip {id} outside the target range"
                    ));
                }
            }
            (None, None) => {}
        }
    }
    Ok(())
}

fn index_clips(
    timeline: &Timeline,
) -> Result<std::collections::HashMap<String, (String, Clip)>, String> {
    let mut indexed = std::collections::HashMap::new();
    for track in &timeline.tracks {
        for clip in &track.clips {
            if indexed
                .insert(clip.id.clone(), (track.id.clone(), clip.clone()))
                .is_some()
            {
                return Err(format!("duplicate clip id {}", clip.id));
            }
        }
    }
    Ok(indexed)
}

fn track_is_in_scope(
    track_id: &str,
    clips: &[Clip],
    scope: &AiEditScope,
    segments_from: &Timeline,
    clips_from: &Timeline,
) -> bool {
    if scope.track_ids.iter().any(|id| id == track_id) {
        return true;
    }
    !clips.is_empty()
        && clips
            .iter()
            .all(|clip| clip_is_in_scope(track_id, clip, scope, segments_from, clips_from))
}

fn clip_is_in_scope(
    track_id: &str,
    clip: &Clip,
    scope: &AiEditScope,
    segments_from: &Timeline,
    clips_from: &Timeline,
) -> bool {
    if clip_matches_scope(track_id, clip, scope, segments_from) {
        return true;
    }
    clip.media_type == opentake_domain::ClipType::Audio
        && clips_from.tracks.iter().any(|track| {
            track.clips.iter().any(|other| {
                other.id != clip.id
                    && !other.media_ref.is_empty()
                    && other.media_ref == clip.media_ref
                    && other.start_frame == clip.start_frame
                    && other.end_frame() == clip.end_frame()
                    && clip_matches_scope(track.id.as_str(), other, scope, segments_from)
            })
        })
}

fn clip_matches_scope(
    track_id: &str,
    clip: &Clip,
    scope: &AiEditScope,
    timeline: &Timeline,
) -> bool {
    if scope.clip_ids.iter().any(|id| id == &clip.id) {
        return true;
    }
    if scope.track_ids.iter().any(|id| id == track_id) {
        return true;
    }
    scoped_segment(scope, timeline)
        .is_some_and(|segment| segment.contains_range(clip.start_frame, clip.end_frame()))
}

fn scoped_segment<'a>(scope: &AiEditScope, timeline: &'a Timeline) -> Option<&'a EpisodeSegment> {
    let segment_id = scope.segment_id.as_deref()?;
    timeline
        .episode_segments
        .iter()
        .find(|segment| segment.id == segment_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::command::ClipProperties;
    use crate::id::SeqIdGen;
    use opentake_domain::{
        Clip, ClipType, EpisodeSegment, EpisodeSegmentRole, ProtectedField, TextStyle, Track,
    };

    fn scoped_timeline() -> EditorState {
        let mut state = EditorState::default();
        state.timeline.fps = 30;
        state.timeline.episode_segments.push(EpisodeSegment {
            id: "main-1".into(),
            name: "主体一".into(),
            role: EpisodeSegmentRole::Main,
            start_frame: 0,
            end_frame: 120,
            locked: false,
        });
        let mut inside = Track::new("track-main", ClipType::Video);
        let mut clip = Clip::new("inside", "media", 0, 30);
        clip.text_content = Some("原句".into());
        clip.text_style = Some(TextStyle {
            font_size: 64.0,
            ..TextStyle::default()
        });
        clip.protected_fields = vec![ProtectedField::TextFontSize];
        inside.clips.push(clip);
        let mut outside = Track::new("track-later", ClipType::Video);
        outside.clips.push(Clip::new("outside", "media", 200, 30));
        state.timeline.tracks.push(inside);
        state.timeline.tracks.push(outside);
        state
    }

    #[test]
    fn unscoped_ai_edit_is_refused_and_leaves_the_timeline_unchanged() {
        let mut state = scoped_timeline();
        let ids = SeqIdGen::default();
        let before = state.timeline.clone();
        let error = apply_ai_edit(
            &mut state,
            EditCommand::SetTimelineSettings {
                fps: 24,
                width: 1280,
                height: 720,
            },
            None,
            &ids,
        )
        .expect_err("missing scope");
        assert!(format!("{error:?}").contains("target range"), "{error:?}");
        assert_eq!(state.timeline, before);
        assert_eq!(state.undo_depth(), 0);

        apply_ai_edit(
            &mut state,
            EditCommand::SetClipProperties {
                clip_ids: vec!["inside".into()],
                properties: Box::new(ClipProperties {
                    opacity: Some(0.25),
                    respect_protected_fields: false,
                    ..ClipProperties::default()
                }),
            },
            None,
            &ids,
        )
        .expect("named clip is a target");
        assert_eq!(state.timeline.tracks[0].clips[0].opacity, 0.25);
        assert_eq!(state.timeline.tracks[1].clips[0].opacity, 1.0);
        assert_eq!(state.timeline.fps, 30);
    }

    #[test]
    fn scoped_ai_edit_cannot_change_a_clip_outside_the_segment_and_keeps_locks() {
        let mut state = scoped_timeline();
        let ids = SeqIdGen::default();
        let scope = AiEditScope {
            segment_id: Some("main-1".into()),
            ..AiEditScope::default()
        };
        let error = apply_ai_edit(
            &mut state,
            EditCommand::SetClipProperties {
                clip_ids: vec!["outside".into()],
                properties: Box::new(ClipProperties {
                    opacity: Some(0.1),
                    ..ClipProperties::default()
                }),
            },
            Some(&scope),
            &ids,
        )
        .expect_err("outside segment");
        assert!(format!("{error:?}").contains("outside"), "{error:?}");
        assert_eq!(state.timeline.tracks[1].clips[0].opacity, 1.0);
        assert_eq!(state.undo_depth(), 0);

        apply_ai_edit(
            &mut state,
            EditCommand::SetClipProperties {
                clip_ids: vec!["inside".into()],
                properties: Box::new(ClipProperties {
                    opacity: Some(0.4),
                    text_style: Some(TextStyle {
                        font_size: 12.0,
                        ..TextStyle::default()
                    }),
                    respect_protected_fields: false,
                    ..ClipProperties::default()
                }),
            },
            Some(&scope),
            &ids,
        )
        .expect("in scope");
        let clip = &state.timeline.tracks[0].clips[0];
        assert_eq!(clip.opacity, 0.4);
        assert_eq!(clip.text_style.as_ref().unwrap().font_size, 64.0);
        assert_eq!(state.timeline.tracks[1].clips[0].id, "outside");
        assert_eq!(state.timeline.tracks[1].clips[0].opacity, 1.0);
    }

    #[test]
    fn clip_scope_does_not_authorize_another_clip() {
        let mut state = scoped_timeline();
        let ids = SeqIdGen::default();
        let scope = AiEditScope {
            clip_ids: vec!["inside".into()],
            ..AiEditScope::default()
        };
        let error = apply_ai_edit(
            &mut state,
            EditCommand::RemoveClips {
                clip_ids: vec!["outside".into()],
            },
            Some(&scope),
            &ids,
        )
        .expect_err("other clip");
        assert!(format!("{error:?}").contains("outside"), "{error:?}");
        assert_eq!(state.timeline.tracks.len(), 2);
    }
}
