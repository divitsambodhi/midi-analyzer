import { describe, expect, it, vi } from "vitest";
import type { MidiEvent, MidiFile } from "./index";
import * as keyDetection from "../../utils/key-detection";
import {
  buildInspectorViewModel,
  defaultTransposeControls,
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

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const value of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(value);
    }
  }
  return obj;
}

describe("view-model", () => {
  it("returns null detectedKey for an empty track (never claims C major)", () => {
    const parsed = makeMidi([[], [note(0, 62), off(96, 62)]]);
    const vm = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultTransposeControls(),
    });

    expect(vm.detectedKey).toBeNull();
    expect(vm.effectiveSourceKey).toBeNull();
    expect(vm.defaultTargetKey).toBeNull();
    expect(vm.status.isEmpty).toBe(true);
    expect(vm.status.hasNotes).toBe(false);
    expect(vm.transposed.text).toBe("");
  });

  it("returns null detectedKey and marks drum-only tracks", () => {
    const parsed = makeMidi([[note(0, 36, 100, 9), off(48, 36, 9)]]);
    const vm = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultTransposeControls(),
    });
    const tracks = summarizeTracks(parsed);

    expect(vm.detectedKey).toBeNull();
    expect(vm.status.isDrumOnly).toBe(true);
    expect(tracks[0].isDrumOnly).toBe(true);
    expect(tracks[0].noteCount).toBe(0);
    expect(tracks[0].drumNoteCount).toBe(1);
  });

  it("calls detectKey with the selected track index and defaults target key by mode", () => {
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
        ...defaultTransposeControls(),
      });

      expect(spy).toHaveBeenCalledWith(parsed, 1);
      expect(vm.detectedKey).toMatchObject({ key: "D major", source: "metadata" });
      expect(vm.defaultTargetKey).toBe("C major");
      expect(vm.transposed.semitones).toBe(-2);
      expect(vm.transposed.text).toBe("C4 D4");
    } finally {
      spy.mockRestore();
    }
  });

  it("resets manual key, target, octave steps, and cross-mode on track switch and reset", () => {
    const reset = defaultTransposeControls();
    expect(reset).toEqual({
      manualSourceKey: null,
      targetKey: null,
      octaveSteps: 0,
      allowCrossMode: false,
    });

    const switched = resetForTrackChange(2);
    expect(switched).toEqual({
      selectedTrack: 2,
      manualSourceKey: null,
      targetKey: null,
      octaveSteps: 0,
      allowCrossMode: false,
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
      targetKey: "C major",
      octaveSteps: -1,
      allowCrossMode: false,
    });
    expect(down.transposed.text).toBe("C4 D4 E4 F4");

    const up = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      manualSourceKey: null,
      targetKey: "C major",
      octaveSteps: 1,
      allowCrossMode: false,
    });
    expect(up.transposed.text).toBe("C6 D6 E6 F6");
  });

  it("produces range warnings on overflow without emitting invalid note names", () => {
    const parsed = makeMidi([[
      { kind: "keySignature", delta: 0, tick: 0, sharpsFlats: 0, minor: false, key: "C major" },
      note(0, 125), off(96, 125),
      note(96, 60), off(192, 60),
    ]]);

    const vm = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      manualSourceKey: null,
      targetKey: "F major",
      octaveSteps: 0,
      allowCrossMode: false,
    });

    expect(vm.transposed.warnings).toHaveLength(1);
    expect(vm.transposed.warnings[0]).toMatchObject({ index: 0, original: 125, pitch: 130 });
    expect(vm.transposed.text).toBe("? F4");
    expect(vm.transposed.text).not.toMatch(/9|10/);
  });

  it("does not mutate frozen input data and fits cross-mode by default", () => {
    const parsed = deepFreeze(
      makeMidi([[
        { kind: "keySignature", delta: 0, tick: 0, sharpsFlats: 0, minor: false, key: "C major" },
        note(0, 60), note(2, 64), note(3, 67),
        off(96, 60), off(96, 64), off(96, 67),
      ]]),
    );

    const blocked = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      manualSourceKey: null,
      targetKey: "A minor",
      octaveSteps: 0,
      allowCrossMode: false,
    });
    expect(blocked.transposed.text).toBe("[C4 E4 G4]");

    const allowed = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      manualSourceKey: null,
      targetKey: "A minor",
      octaveSteps: 0,
      allowCrossMode: true,
    });
    expect(allowed.transposed.text).toBe("[A3 C#4 E4]");
  });
});

it.each([3,4])("uses middle C %i for both outputs", middleC => {
  const vm = buildInspectorViewModel({parsed:makeMidi([[note(0,60),off(96,60)]]), selectedTrack:0,
    ...defaultTransposeControls(), manualSourceKey:"C major", middleC, showOctave:true, layout:"continuous"});
  expect(vm.originalNotes.text).toBe("C"+middleC);
  expect(vm.transposed.text).toBe("C"+middleC);
  expect(vm.transposed.pitches).toEqual([60]);
});
