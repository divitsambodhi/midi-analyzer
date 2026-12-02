import type { MidiFile } from "./index";
import { detectKey } from "../../utils/key-detection";
import { keys } from "../../utils/keys";
import { extractNotes, trackNotes } from "../../utils/simple-notes";
import { transpose } from "../../utils/transpose";

export type NoteLayout = "continuous" | "multiline";
export type PitchItem = number | readonly number[];

export interface InspectorViewModelInput {
  parsed: MidiFile;
  selectedTrack: number;
  middleC?: number;
  showOctave: boolean;
  layout: NoteLayout;
  manualSourceKey: string | null;
  targetKey: string | null;
  octaveSteps: number;
  allowCrossMode: boolean;
}

export interface DetectedKeySummary {
  key: string;
  relativeKey: string;
  source: "metadata" | "estimated" | "manual";
  confidence: number;
  lowConfidence: boolean;
  signatureChanged: boolean;
  alternatives: { key: string; score: number }[];
}

export interface RangeWarning {
  index: number;
  chordIndex?: number;
  original: number;
  pitch: number;
}

export interface InspectorViewModel {
  originalNotes: {
    text: string;
    pitches: PitchItem[];
  };
  detectedKey: DetectedKeySummary | null;
  effectiveSourceKey: string | null;
  defaultTargetKey: string | null;
  effectiveTargetKey: string | null;
  transposed: {
    text: string;
    pitches: (number | number[])[];
    label: string;
    semitones: number;
    warnings: RangeWarning[];
  };
  status: {
    hasNotes: boolean;
    isEmpty: boolean;
    isDrumOnly: boolean;
    fluteOutOfRangeCount: number;
  };
}

export interface TrackSummary {
  index: number;
  name: string;
  instrumentName: string | null;
  eventCount: number;
  noteCount: number;
  drumNoteCount: number;
  isEmpty: boolean;
  isDrumOnly: boolean;
}

export interface TransposeControlState {
  manualSourceKey: string | null;
  targetKey: string | null;
  octaveSteps: number;
  allowCrossMode: boolean;
}

export const FLUTE_MIN_PITCH = 60; // C4
export const FLUTE_MAX_PITCH = 96; // C7

export const MAJOR_KEY_NAMES: readonly string[] = keys
  .filter((k) => k.mode === "major")
  .map((k) => k.name);

export const MINOR_KEY_NAMES: readonly string[] = keys
  .filter((k) => k.mode === "minor")
  .map((k) => k.name);

export function defaultTransposeControls(): TransposeControlState {
  return {
    manualSourceKey: null,
    targetKey: null,
    octaveSteps: 0,
    allowCrossMode: false,
  };
}

export function resetForTrackChange(nextTrack: number): TransposeControlState & { selectedTrack: number } {
  return {
    selectedTrack: nextTrack,
    ...defaultTransposeControls(),
  };
}

export function summarizeTracks(parsed: MidiFile): TrackSummary[] {
  return parsed.tracks.map((track, index) => {
    const melodic = trackNotes(parsed, index, false);
    const all = trackNotes(parsed, index, true);
    const drumNoteCount = all.length - melodic.length;
    const instrumentEvent = track.events.find(
      (e) => e.kind === "text" && e.metaType === 0x04 && e.text.trim().length > 0,
    );
    const instrumentName =
      instrumentEvent && instrumentEvent.kind === "text" ? instrumentEvent.text.trim() : null;
    return {
      index,
      name: track.name || `Track ${index + 1}`,
      instrumentName,
      eventCount: track.events.length,
      noteCount: melodic.length,
      drumNoteCount,
      isEmpty: all.length === 0,
      isDrumOnly: melodic.length === 0 && drumNoteCount > 0,
    };
  });
}

/** Extract top-level separators (' ' or '\n') between groups from extractNotes text. */
function extractGroupSeparators(text: string): string[] {
  const seps: string[] = [];
  let inChord = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "[") inChord = true;
    else if (ch === "]") inChord = false;
    else if (!inChord && (ch === " " || ch === "\n")) seps.push(ch);
  }
  return seps;
}

function formatTransposedText(spelled: (string | string[])[], originalText: string): string {
  const separators = extractGroupSeparators(originalText);
  return spelled.map((item, i) => (i ? separators[i - 1] : "") +
    (typeof item === "string" ? item : "[" + item.join(" ") + "]")).join("");
}

function countFluteOutOfRange(pitches: (number | number[])[]): number {
  let count = 0;
  for (const item of pitches) {
    if (typeof item === "number") {
      if (item < FLUTE_MIN_PITCH || item > FLUTE_MAX_PITCH) count++;
    } else {
      for (const p of item) {
        if (p < FLUTE_MIN_PITCH || p > FLUTE_MAX_PITCH) count++;
      }
    }
  }
  return count;
}

export function buildInspectorViewModel(input: InspectorViewModelInput): InspectorViewModel {
  const extracted = extractNotes(input.parsed, input.selectedTrack, {
    showOctave: input.showOctave,
    layout: input.layout,
    middleC: input.middleC,
  });
  const allTrackNotes = trackNotes(input.parsed, input.selectedTrack, true);
  const hasNotes = extracted.notes.length > 0;
  const isEmpty = allTrackNotes.length === 0;
  const isDrumOnly = !hasNotes && allTrackNotes.length > 0;

  const originalPitches: PitchItem[] = extracted.groups.map((group) =>
    group.length === 1 ? group[0].pitch : group.map((n) => n.pitch),
  );

  const detectedKey: DetectedKeySummary | null = hasNotes
    ? detectKey(input.parsed, input.selectedTrack)
    : null;

  const effectiveSourceKey = input.manualSourceKey ?? detectedKey?.key ?? null;
  const defaultTargetKey = effectiveSourceKey ? "C major" : null;
  const effectiveTargetKey = input.targetKey ?? defaultTargetKey;

  if (!hasNotes || !effectiveSourceKey || !effectiveTargetKey) {
    return {
      originalNotes: { text: extracted.text, pitches: originalPitches },
      detectedKey,
      effectiveSourceKey,
      defaultTargetKey,
      effectiveTargetKey,
      transposed: { label: "", text: "", pitches: [], semitones: 0, warnings: [] },
      status: {
        hasNotes,
        isEmpty,
        isDrumOnly,
        fluteOutOfRangeCount: 0,
      },
    };
  }

  const result = transpose(
    originalPitches,
    effectiveSourceKey,
    effectiveTargetKey,
    input.octaveSteps,
    { allowCrossMode: input.allowCrossMode, middleC: input.middleC, showOctave: input.showOctave },
  );

  return {
    originalNotes: { text: extracted.text, pitches: originalPitches },
    detectedKey,
    effectiveSourceKey,
    defaultTargetKey,
    effectiveTargetKey,
    transposed: {
      label: result.label,
      text: formatTransposedText(result.spelled, extracted.text),
      pitches: result.pitches,
      semitones: result.semitones,
      warnings: result.warnings,
    },
    status: {
      hasNotes,
      isEmpty,
      isDrumOnly,
      fluteOutOfRangeCount: countFluteOutOfRange(result.pitches),
    },
  };
}
