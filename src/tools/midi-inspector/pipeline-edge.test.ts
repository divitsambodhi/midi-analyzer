import { describe, expect, it, vi } from "vitest";
import { parseMidi, tempoMap } from "./index";
import { buildSmfBytes } from "./smf-fixture";
import { buildInspectorViewModel, defaultSimplifyControls } from "./view-model";
import { extractNotes } from "../../utils/simple-notes";
import { detectKey } from "../../utils/key-detection";
import * as estimator from "../../utils/key-estimator";
import { naturalize, shiftOctaves } from "../../utils/naturalize";
import { resolveKey } from "../../utils/keys";
import { buildSchedule } from "../../utils/playback-schedule";
import { createPlayer } from "../../utils/flute-synth";

function runPipeline(bytes: Uint8Array, trackIndex = 0, octaveSteps = 0) {
  const parsed = parseMidi(bytes);
  const extracted = extractNotes(parsed, trackIndex, { showOctave: true, layout: "continuous" });
  const key = extracted.notes.length > 0 ? detectKey(parsed, trackIndex) : null;
  const pitches = extracted.groups.map((g) => (g.length === 1 ? g[0].pitch : g.map((n) => n.pitch)));
  const nat = naturalize(pitches, { mode: "smart", key: key ? resolveKey(key.key) : undefined });
  const shifted = shiftOctaves(nat.pitches, octaveSteps);
  const schedule = buildSchedule(extracted.groups, shifted.pitches, {
    division: parsed.header.division,
    tempoMap: tempoMap(parsed),
    mode: "rhythm",
    bpm: 120,
    speed: 1,
  });
  return { parsed, extracted, key, nat, shifted, schedule };
}

describe("SMF pipeline edge cases", () => {
  it("handles empty track and meta-only track", () => {
    const emptyBytes = buildSmfBytes({ tracks: [[]] });
    const empty = runPipeline(emptyBytes, 0);
    expect(empty.extracted.notes).toEqual([]);
    expect(empty.key).toBeNull();
    expect(empty.schedule.events).toEqual([]);

    const metaBytes = buildSmfBytes({
      tracks: [[
        { kind: "trackName", delta: 0, name: "Conductor" },
        { kind: "tempo", delta: 0, microsecondsPerQuarter: 500000 },
        { kind: "timeSig", delta: 0, numerator: 4, denominatorPow: 2 },
        { kind: "keySig", delta: 0, sharpsFlats: 1, minor: false },
      ]],
    });
    const meta = runPipeline(metaBytes, 0);
    expect(meta.extracted.notes).toEqual([]);
    expect(meta.key).toBeNull();
    expect(meta.schedule.events).toEqual([]);
  });

  it("excludes drum channel 10 (index 9) by default and marks drum-only", () => {
    const bytes = buildSmfBytes({
      tracks: [[
        { kind: "noteOn", delta: 0, channel: 9, note: 36, velocity: 100 },
        { kind: "noteOn", delta: 48, channel: 9, note: 36, velocity: 0 },
      ]],
    });
    const parsed = parseMidi(bytes);
    const vm = buildInspectorViewModel({
      parsed,
      selectedTrack: 0,
      showOctave: true,
      layout: "continuous",
      ...defaultSimplifyControls(),
    });
    expect(vm.status.isDrumOnly).toBe(true);
    expect(vm.detectedKey).toBeNull();
    expect(vm.originalNotes.text).toBe("");
    expect(extractNotes(parsed, 0, { includeDrums: true }).notes).toHaveLength(1);
  });

  it("supports format 0, multi-channel in one track, running status, and vel-0 note-offs", () => {
    const bytes = buildSmfBytes({
      format: 0,
      tracks: [[
        { kind: "noteOn", delta: 0, channel: 0, note: 60, velocity: 90 },
        { kind: "noteOn", delta: 48, channel: 0, note: 60, velocity: 0, running: true },
        { kind: "noteOn", delta: 0, channel: 1, note: 64, velocity: 85 },
        { kind: "noteOn", delta: 48, channel: 1, note: 64, velocity: 0, running: true },
      ]],
    });
    const res = runPipeline(bytes, 0);
    expect(res.parsed.header.format).toBe(0);
    expect(res.extracted.text).toBe("C4 E4");
    expect(res.extracted.notes.map((n) => n.durationTicks)).toEqual([48, 48]);
  });

  it("integrates tempo changes and SMPTE division", () => {
    const tempoBytes = buildSmfBytes({
      division: { kind: "ppq", ppq: 100 },
      tracks: [[
        { kind: "tempo", delta: 0, microsecondsPerQuarter: 500000 },
        { kind: "noteOn", delta: 0, channel: 0, note: 60, velocity: 80 },
        { kind: "noteOn", delta: 100, channel: 0, note: 60, velocity: 0 },
        { kind: "tempo", delta: 0, microsecondsPerQuarter: 1000000 },
        { kind: "noteOn", delta: 0, channel: 0, note: 62, velocity: 80 },
        { kind: "noteOn", delta: 100, channel: 0, note: 62, velocity: 0 },
      ]],
    });
    const tempoRes = runPipeline(tempoBytes, 0);
    expect(tempoRes.schedule.events[0].startSec).toBeCloseTo(0);
    expect(tempoRes.schedule.events[1].startSec).toBeCloseTo(0.5);
    expect(tempoRes.schedule.totalSec).toBeCloseTo(1.5);

    const smpteBytes = buildSmfBytes({
      division: { kind: "smpte", fps: 25, ticksPerFrame: 4 },
      tracks: [[
        { kind: "noteOn", delta: 0, channel: 0, note: 60, velocity: 80 },
        { kind: "noteOff", delta: 100, channel: 0, note: 60 },
      ]],
    });
    const smpteRes = runPipeline(smpteBytes, 0);
    expect(smpteRes.parsed.header.division).toEqual({
      kind: "smpte",
      framesPerSecond: 25,
      ticksPerFrame: 4,
    });
    expect(smpteRes.schedule.totalSec).toBeCloseTo(1);
  });

  it("handles overlapping same-pitch notes, unmatched note-on at end, and orphan note-off", () => {
    const bytes = buildSmfBytes({
      tracks: [[
        { kind: "noteOff", delta: 0, channel: 0, note: 60 }, // orphan note-off
        { kind: "noteOn", delta: 10, channel: 0, note: 60, velocity: 80 }, // first C4 at 10
        { kind: "noteOn", delta: 10, channel: 0, note: 60, velocity: 80 }, // overlapping C4 at 20
        { kind: "noteOff", delta: 10, channel: 0, note: 60 }, // closes first C4 (dur=20)
        { kind: "noteOn", delta: 50, channel: 0, note: 64, velocity: 80 }, // unmatched E4 at 80
        { kind: "endOfTrack", delta: 20 }, // endTick = 100
      ]],
    });
    const res = runPipeline(bytes, 0);
    expect(res.extracted.notes).toHaveLength(3);
    expect(res.extracted.notes.map((n) => n.durationTicks)).toEqual([20, 80, 20]);
  });

  it("groups chord onsets within ppq/32 and splits beyond ppq/32", () => {
    const bytes = buildSmfBytes({
      division: { kind: "ppq", ppq: 96 }, // ppq / 32 = 3
      tracks: [[
        { kind: "noteOn", delta: 0, channel: 0, note: 60, velocity: 80 },
        { kind: "noteOn", delta: 3, channel: 0, note: 64, velocity: 80 }, // within 3 -> chord
        { kind: "noteOn", delta: 1, channel: 0, note: 67, velocity: 80 }, // tick 4 > 3 -> split
        { kind: "noteOff", delta: 40, channel: 0, note: 60 },
        { kind: "noteOff", delta: 0, channel: 0, note: 64 },
        { kind: "noteOff", delta: 0, channel: 0, note: 67 },
      ]],
    });
    const res = runPipeline(bytes, 0);
    expect(res.extracted.text).toBe("[C4 E4] G4");
  });

  it("handles boundary pitches 0, 1, 126, 127 through naturalize + octave shifts without wrapping", () => {
    const bytes = buildSmfBytes({
      tracks: [[
        { kind: "noteOn", delta: 0, channel: 0, note: 0, velocity: 80 },
        { kind: "noteOn", delta: 24, channel: 0, note: 1, velocity: 80 },
        { kind: "noteOn", delta: 24, channel: 0, note: 126, velocity: 80 },
        { kind: "noteOn", delta: 24, channel: 0, note: 127, velocity: 80 },
        { kind: "noteOff", delta: 24, channel: 0, note: 0 },
        { kind: "noteOff", delta: 0, channel: 0, note: 1 },
        { kind: "noteOff", delta: 0, channel: 0, note: 126 },
        { kind: "noteOff", delta: 0, channel: 0, note: 127 },
      ]],
    });
    const down = runPipeline(bytes, 0, -1);
    expect(down.shifted.warnings.length).toBeGreaterThanOrEqual(2);
    expect(down.shifted.pitches[0]).toBe(-12);
    expect(down.schedule.skipped.some((s) => s.pitch === -12)).toBe(true);
    expect(down.schedule.events[0].pitches).toEqual([]);

    const up = runPipeline(bytes, 0, 1);
    expect(up.shifted.warnings.some((w) => w.pitch > 127)).toBe(true);
    expect(up.schedule.skipped.some((s) => s.pitch > 127)).toBe(true);
  });

  it("never calls estimator when key metadata is present, flags differing signatures, and avoids NaN on single pitch", () => {
    const spy = vi.spyOn(estimator, "estimateKey");
    try {
      const withMeta = buildSmfBytes({
        tracks: [[
          { kind: "keySig", delta: 0, sharpsFlats: 2, minor: false },
          { kind: "keySig", delta: 24, sharpsFlats: -1, minor: false },
          { kind: "noteOn", delta: 0, channel: 0, note: 62, velocity: 80 },
          { kind: "noteOff", delta: 48, channel: 0, note: 62 },
        ]],
      });
      const metaRes = runPipeline(withMeta, 0);
      expect(spy).not.toHaveBeenCalled();
      expect(metaRes.key).toMatchObject({ key: "D major", source: "metadata", signatureChanged: true });

      const singlePitch = buildSmfBytes({
        tracks: [[
          { kind: "noteOn", delta: 0, channel: 0, note: 60, velocity: 80 },
          { kind: "noteOff", delta: 48, channel: 0, note: 60 },
        ]],
      });
      const noMetaRes = runPipeline(singlePitch, 0);
      expect(spy).toHaveBeenCalled();
      expect(Number.isFinite(noMetaRes.key!.confidence)).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("processes 20,000+ notes quickly without quadratic lag and schedules player lazily", async () => {
    const events: { kind: "noteOn"; delta: number; channel: number; note: number; velocity: number; running?: boolean }[] = [];
    for (let i = 0; i < 20050; i++) {
      events.push({ kind: "noteOn", delta: i === 0 ? 0 : 12, channel: 0, note: 60 + (i % 12), velocity: 80, running: i > 0 });
      events.push({ kind: "noteOn", delta: 12, channel: 0, note: 60 + (i % 12), velocity: 0, running: true });
    }
    const bytes = buildSmfBytes({ division: { kind: "ppq", ppq: 96 }, tracks: [events] });

    const t0 = performance.now();
    const res = runPipeline(bytes, 0);
    const elapsedMs = performance.now() - t0;

    expect(res.extracted.notes).toHaveLength(20050);
    expect(res.schedule.events).toHaveLength(20050);
    expect(elapsedMs).toBeLessThan(2000);

    // Verify lazy player scheduling: only voices within 1.5s lookahead are created on play()
    vi.useFakeTimers();
    let createdOscs = 0;
    const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
    const node = () => ({ connect: <T>(x: T): T => x, disconnect: vi.fn(), frequency: param(), gain: param(), detune: param(), start: vi.fn(), stop: vi.fn(), onended: () => {} });
    const ctx = {
      currentTime: 0, outputLatency: 0, state: "running", sampleRate: 48000, destination: node(),
      createGain: node, createDynamicsCompressor: node, createBiquadFilter: node,
      createBuffer: () => ({ getChannelData: () => new Float32Array(16) }),
      createBufferSource: node,
      createOscillator: () => { createdOscs++; return node(); },
      close: vi.fn(),
    };
    const player = createPlayer({
      audioContext: () => ctx as unknown as AudioContext,
      rafProvider: { request: () => 1, cancel: vi.fn() },
    });
    try {
      player.load(res.schedule);
      await player.play();
      // 3 oscillators per voice, ~12 notes/sec -> ~18 voices (< 150 oscs), far fewer than 20,050 * 3
      expect(createdOscs).toBeGreaterThan(0);
      expect(createdOscs).toBeLessThan(300);
    } finally {
      player.dispose();
      vi.useRealTimers();
    }
  });
});

describe("Malformed SMF inputs", () => {
  it.each([
    ["zero-length file", new Uint8Array(0)],
    ["wrong header", new TextEncoder().encode("RIFF\x00\x00\x00\x06\x00\x00\x00\x01\x00\x60")],
    ["non-MIDI bytes renamed .mid", new TextEncoder().encode("<html>not a midi file</html>")],
    ["truncated header", new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00])],
    [
      "huge declared track length",
      new Uint8Array([
        0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x01, 0x00, 0x60,
        0x4d, 0x54, 0x72, 0x6b, 0x7f, 0xff, 0xff, 0xff, 0x00, 0xff, 0x2f, 0x00,
      ]),
    ],
  ])("fails gracefully on %s", (_label, bytes) => {
    expect(() => parseMidi(bytes)).toThrow();
  });
});
