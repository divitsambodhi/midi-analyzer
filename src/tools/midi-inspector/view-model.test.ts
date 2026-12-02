import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseMidi, tempoMap, type MidiEvent, type MidiFile } from "./index";
import { buildSchedule } from "../../utils/playback-schedule";
import * as keyDetection from "../../utils/key-detection";
import {
  buildInspectorViewModel,
  defaultSimplifyControls,
  resetForTrackChange,
  summarizeTracks,
} from "./view-model";

function note(tick: number, pitch: number, velocity = 80, channel = 0): MidiEvent {
  return { kind: "noteOn", delta: 0, tick, note: pitch, velocity, channel };
}

function off(tick: number, pitch: number, channel = 0): MidiEvent {
  return { kind: "noteOn", delta: 0, tick, note: pitch, velocity: 0, channel };
}

function makeMidi(tracksEvents: MidiEvent[][], endTick = 960): MidiFile {
  return {
    header: {
      format: 1,
      trackCount: tracksEvents.length,
      division: { kind: "ticksPerQuarter", ticksPerQuarter: 96 },
    },
    tracks: tracksEvents.map((events, index) => ({
      index,
      name: `Track ${index + 1}`,
      events,
      endTick,
    })),
  };
}

describe("view-model", () => {
  it("returns null detectedKey for an empty track (never claims C major)", () => {
    const parsed = makeMidi([[], [note(0, 62), off(96, 62)]]);
    const vm = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    });

    expect(vm.detectedKey).toBeNull();
    expect(vm.effectiveSourceKey).toBeNull();
    expect(vm.status.isEmpty).toBe(true);
    expect(vm.status.hasNotes).toBe(false);
    expect(vm.simplified.text).toBe("");
  });

  it("returns null detectedKey and marks drum-only tracks", () => {
    const parsed = makeMidi([[note(0, 36, 100, 9), off(48, 36, 9)]]);
    const vm = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    });
    const tracks = summarizeTracks(parsed);

    expect(vm.detectedKey).toBeNull();
    expect(vm.status.isDrumOnly).toBe(true);
    expect(tracks[0].isDrumOnly).toBe(true);
    expect(tracks[0].noteCount).toBe(0);
    expect(tracks[0].drumNoteCount).toBe(1);
  });

  it("calls detectKey with the selected track index for Smart mode", () => {
    const spy = vi.spyOn(keyDetection, "detectKey");
    try {
      const parsed = makeMidi([
        [],
        [
          { kind: "keySignature", delta: 0, tick: 0, sharpsFlats: 2, minor: false, key: "D major" },
          note(0, 62),
          off(96, 62),
          note(96, 64),
          off(192, 64),
        ],
      ]);

      const vm = buildInspectorViewModel({
        parsed,
        selectedTrack: 1,
        showOctave: true,
        layout: "continuous",
        ...defaultSimplifyControls(),
      });

      expect(spy).toHaveBeenCalledWith(parsed, 1);
      expect(vm.detectedKey).toMatchObject({ key: "D major", source: "metadata" });
      expect(vm.simplified.text).toBe("D4 E4");
    } finally {
      spy.mockRestore();
    }
  });

  it("resets manual key, octave steps, and simplification mode on track switch and reset", () => {
    const reset = defaultSimplifyControls();
    expect(reset).toEqual({
      manualSourceKey: null,
      mode: "smart",
      octaveSteps: 0,
      reduceChordsEnabled: false,
      reduceMode: "highest",
    });

    const switched = resetForTrackChange(2);
    expect(switched).toEqual({
      selectedTrack: 2,
      manualSourceKey: null,
      mode: "smart",
      octaveSteps: 0,
      reduceChordsEnabled: false,
      reduceMode: "highest",
    });
  });

  it("applies octave steps +/-1 as +/-12 semitones independently of key", () => {
    const parsed = makeMidi([[
      { kind: "keySignature", delta: 0, tick: 0, sharpsFlats: 0, minor: false, key: "C major" },
      note(0, 72), off(96, 72),
      note(96, 74), off(192, 74),
      note(192, 76), off(288, 76),
      note(288, 77), off(384, 77),
    ]]);

    const down = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      manualSourceKey: null,
      mode: "smart",
      octaveSteps: -1,
    });
    expect(down.simplified.text).toBe("C4 D4 E4 F4");

    const up = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      manualSourceKey: null,
      mode: "smart",
      octaveSteps: 1,
    });
    expect(up.simplified.text).toBe("C6 D6 E6 F6");
  });

  it("produces range warnings on overflow without emitting invalid note names", () => {
    const parsed = makeMidi([[
      { kind: "keySignature", delta: 0, tick: 0, sharpsFlats: 0, minor: false, key: "C major" },
      note(0, 127), off(96, 127),
      note(96, 60), off(192, 60),
    ]]);

    const vm = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      manualSourceKey: null,
      mode: "smart",
      octaveSteps: 1,
    });

    expect(vm.simplified.warnings).toHaveLength(1);
    expect(vm.simplified.warnings[0]).toMatchObject({ index: 0, original: 127, pitch: 139 });
    expect(vm.simplified.text).toBe("? C5");
    expect(vm.simplified.text).not.toMatch(/9|10/);
  });

});

it.each([3, 4])("uses middle C %i for both outputs", middleC => {
  const vm = buildInspectorViewModel({
    parsed: makeMidi([[note(0, 60), off(96, 60)]]), selectedTrack: 0,
    ...defaultSimplifyControls(), manualSourceKey: "C major", middleC, showOctave: true, layout: "continuous"
  });
  expect(vm.originalNotes.text).toBe("C" + middleC);
  expect(vm.simplified.text).toBe("C" + middleC);
  expect(vm.simplified.pitches).toEqual([60]);
});

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const v of Object.values(obj as Record<string, unknown>)) deepFreeze(v);
  }
  return obj;
}

it("keeps frozen input unchanged, lets manual key beat detected, and is idempotent from original", () => {
  const parsed = deepFreeze(
    makeMidi([[
      { kind: "keySignature", delta: 0, tick: 0, sharpsFlats: 0, minor: false, key: "C major" },
      note(0, 60), note(1, 66),
      off(96, 60), off(96, 66),
      note(200, 61), off(296, 61),
    ]]),
  );

  // Detected is C major, manual D major should make Smart mode move F#4 -> G4 instead of F4
  const autoVm = buildInspectorViewModel({
    parsed,
    selectedTrack: 0,
    showOctave: true,
    layout: "multiline",
    manualSourceKey: null,
    mode: "smart",
    octaveSteps: 0,
  });
  expect(autoVm.effectiveSourceKey).toBe("C major");
  expect(autoVm.originalNotes.text).toBe("[C4 F#4]\nC#4");

  const manualOnce = buildInspectorViewModel({
    parsed,
    selectedTrack: 0,
    showOctave: true,
    layout: "multiline",
    manualSourceKey: "D major",
    mode: "smart",
    octaveSteps: 1,
  });
  const manualTwice = buildInspectorViewModel({
    parsed,
    selectedTrack: 0,
    showOctave: true,
    layout: "multiline",
    manualSourceKey: "D major",
    mode: "smart",
    octaveSteps: 1,
  });

  expect(manualOnce.effectiveSourceKey).toBe("D major");
  expect(manualOnce.simplified.text).toBe("[C5 G5]\nD5");
  expect(manualTwice).toEqual(manualOnce);
});

describe("empty-track and edge-state view-model rules", () => {
  it("exposes trackHasNotes and emptyReason ('none' | 'meta-only' | 'drums-only') + defaultFirstNoteTrackIndex", async () => {
    const mod = await import("./view-model");
    const emptyVm = mod.buildInspectorViewModel({
      parsed: makeMidi([[{ kind: "tempo", delta: 0, tick: 0, microsecondsPerQuarter: 500000, bpm: 120 }]]),
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    }) as Record<string, unknown>;
    expect(emptyVm.trackHasNotes).toBe(false);
    expect(emptyVm.emptyReason).toBe("meta-only");

    const drumsVm = mod.buildInspectorViewModel({
      parsed: makeMidi([[note(0, 36, 100, 9), off(48, 36, 9)]]),
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    }) as Record<string, unknown>;
    expect(drumsVm.trackHasNotes).toBe(false);
    expect(drumsVm.emptyReason).toBe("drums-only");

    const notesVm = mod.buildInspectorViewModel({
      parsed: makeMidi([[note(0, 60), off(48, 60)]]),
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    }) as Record<string, unknown>;
    expect(notesVm.trackHasNotes).toBe(true);
    expect(notesVm.emptyReason).toBe("none");
  });

  it("handles zero-track MidiFile gracefully without throwing", () => {
    const zeroTrack: MidiFile = {
      header: { format: 1, trackCount: 0, division: { kind: "ticksPerQuarter", ticksPerQuarter: 96 } },
      tracks: [],
    };
    const vm = buildInspectorViewModel({
      parsed: zeroTrack,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    }) as Record<string, unknown>;
    expect(vm.trackHasNotes).toBe(false);
    expect(vm.emptyReason).toBe("meta-only");
    expect(vm.detectedKey).toBeNull();
  });

  const fixturePath = resolve(import.meta.dirname, "../../../../../test midi/Time Flows Ever Onward-edited.mid");
  it.skipIf(!existsSync(fixturePath))("reports meta-only on Track 1 and none on Melody in test fixture", () => {
    const parsed = parseMidi(readFileSync(fixturePath));
    const track1Vm = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    }) as Record<string, unknown>;
    expect(track1Vm.trackHasNotes).toBe(false);
    expect(track1Vm.emptyReason).toBe("meta-only");

    const melodyIdx = parsed.tracks.findIndex((t) => t.name === "Melody");
    const melodyVm = buildInspectorViewModel({
      parsed,
      selectedTrack: melodyIdx,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    }) as Record<string, unknown>;
    expect(melodyVm.trackHasNotes).toBe(true);
    expect(melodyVm.emptyReason).toBe("none");
    expect(melodyVm.chordCount).toBe(0);

    const accompIdx = parsed.tracks.findIndex((t) => t.name === "Accompaniment");
    const unreduced = buildInspectorViewModel({
      parsed,
      selectedTrack: accompIdx,
      showOctave: true,
      layout: "multiline",
      ...defaultSimplifyControls(),
      reduceChordsEnabled: false,
      reduceMode: "highest",
    });
    const reduced = buildInspectorViewModel({
      parsed,
      selectedTrack: accompIdx,
      showOctave: true,
      layout: "multiline",
      ...defaultSimplifyControls(),
      reduceChordsEnabled: true,
      reduceMode: "highest",
    });
    const restored = buildInspectorViewModel({
      parsed,
      selectedTrack: accompIdx,
      showOctave: true,
      layout: "multiline",
      ...defaultSimplifyControls(),
      reduceChordsEnabled: false,
      reduceMode: "highest",
    });

    expect(unreduced.chordCount).toBeGreaterThan(0);
    expect(reduced.reducedChordCount).toBe(unreduced.chordCount);
    expect(restored.originalNotes).toEqual(unreduced.originalNotes);
    expect(restored.simplified).toEqual(unreduced.simplified);

    // Simplified after reduce has no chords and no black keys
    expect(reduced.originalNotes.text).not.toContain("[");
    expect(reduced.simplified.text).not.toContain("[");
    const naturals = new Set([0, 2, 4, 5, 7, 9, 11]);
    expect(reduced.simplified.pitches.every((p) => typeof p === "number" && naturals.has(((p % 12) + 12) % 12))).toBe(true);

    // Playback schedule startSec matches unreduced exactly
    const schedOpts = {
      division: parsed.header.division,
      tempoMap: tempoMap(parsed),
      mode: "rhythm" as const,
      bpm: 120,
      speed: 1,
    };
    const sUnreduced = buildSchedule(unreduced.groups, unreduced.simplified.pitches, schedOpts);
    const sReduced = buildSchedule(reduced.groups, reduced.simplified.pitches, schedOpts);
    expect(sReduced.events.map((e) => e.startSec)).toEqual(sUnreduced.events.map((e) => e.startSec));
  });

  it("resets reduceChordsEnabled and reduceMode in defaults and track switch", () => {
    expect(defaultSimplifyControls()).toMatchObject({
      reduceChordsEnabled: false,
      reduceMode: "highest",
    });
    expect(resetForTrackChange(1)).toMatchObject({
      selectedTrack: 1,
      reduceChordsEnabled: false,
      reduceMode: "highest",
    });
  });
});
