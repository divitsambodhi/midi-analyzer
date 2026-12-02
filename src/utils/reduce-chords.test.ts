import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseMidi } from "../tools/midi-inspector";
import { extractNotes } from "./simple-notes";
import { reduceChords } from "./reduce-chords";

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === "object" && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const v of Object.values(obj as Record<string, unknown>)) deepFreeze(v);
  }
  return obj;
}

function makeGroup(pitches: number[], startTick = 0, durationTicks = 48) {
  return pitches.map((pitch) => ({ pitch, startTick, durationTicks, channel: 0 }));
}

describe("reduceChords", () => {
  it("reduces 2-, 3-, and 4-note chords in highest, lowest, and nearest modes", () => {
    const groups = deepFreeze([
      makeGroup([60, 64], 0, 48),           // 2-note chord: C4 E4
      makeGroup([60, 64, 67], 48, 48),     // 3-note chord: C4 E4 G4
      makeGroup([57, 60, 64, 69], 96, 48), // 4-note chord: A3 C4 E4 A4
    ]);

    const hi = reduceChords(groups, { mode: "highest" });
    expect(hi.groups.map((g) => g.map((n) => n.pitch))).toEqual([[64], [67], [69]]);
    expect(hi.changedCount).toBe(3);
    expect(hi.total).toBe(3);

    const lo = reduceChords(groups, { mode: "lowest" });
    expect(lo.groups.map((g) => g.map((n) => n.pitch))).toEqual([[60], [60], [57]]);
    expect(lo.changedCount).toBe(3);

    // nearest: first uses highest (64), next nearest to 64 is 64, next nearest to 64 is 64
    const near = reduceChords(groups, { mode: "nearest" });
    expect(near.groups.map((g) => g.map((n) => n.pitch))).toEqual([[64], [64], [64]]);
    expect(near.changedCount).toBe(3);
  });

  it("uses highest for the first group or after an empty group, and breaks ties toward the higher pitch", () => {
    const groups = deepFreeze([
      makeGroup([60, 67], 0, 24),  // first group -> highest = 67
      makeGroup([64, 70], 24, 24), // |64-67|=3, |70-67|=3 -> tie goes to 70
      [],                          // empty group resets previous pitch
      makeGroup([55, 62], 48, 24), // after empty -> highest = 62
    ]);

    const near = reduceChords(groups, { mode: "nearest" });
    expect(near.groups.map((g) => g.map((n) => n.pitch))).toEqual([[67], [70], [], [62]]);
    expect(near.changedCount).toBe(3);
  });

  it("preserves timing, leaves single notes untouched, returns changedCount 0 when no chords, and is idempotent", () => {
    const singletons = deepFreeze([
      makeGroup([60], 10, 96),
      makeGroup([62], 106, 48),
    ]);
    const res = reduceChords(singletons, { mode: "highest" });
    expect(res.changedCount).toBe(0);
    expect(res.total).toBe(2);
    expect(res.groups).toEqual(singletons);

    const withChord = deepFreeze([makeGroup([60, 64], 15, 72), makeGroup([62], 90, 24)]);
    const once = reduceChords(withChord, { mode: "lowest" });
    expect(once.groups[0][0]).toMatchObject({ pitch: 60, startTick: 15, durationTicks: 72 });
    const twice = reduceChords(once.groups, { mode: "lowest" });
    expect(twice.changedCount).toBe(0);
    expect(twice.groups).toEqual(once.groups);
  });

  const fixturePath = resolve(import.meta.dirname, "../../../../test midi/Time Flows Ever Onward-edited.mid");
  it.skipIf(!existsSync(fixturePath))("reduces Accompaniment chords including t3913 [A4 C5] in all modes", () => {
    const parsed = parseMidi(readFileSync(fixturePath));
    const accompIdx = parsed.tracks.findIndex((t) => t.name === "Accompaniment");
    expect(accompIdx).toBeGreaterThanOrEqual(0);
    const extracted = extractNotes(parsed, accompIdx, { showOctave: true, layout: "continuous" });
    const groupCountBefore = extracted.groups.length;
    const t3913Idx = extracted.groups.findIndex((g) => g[0].startTick === 3913);
    expect(t3913Idx).toBeGreaterThan(0);
    expect(extracted.groups[t3913Idx].map((n) => n.pitch)).toEqual([69, 72]); // A4=69, C5=72

    const hi = reduceChords(extracted.groups, { mode: "highest" });
    const lo = reduceChords(extracted.groups, { mode: "lowest" });
    const near = reduceChords(extracted.groups, { mode: "nearest" });

    expect(hi.groups[t3913Idx][0].pitch).toBe(72); // C5
    expect(lo.groups[t3913Idx][0].pitch).toBe(69); // A4

    // Nearest at t3913 follows previous kept pitch
    const prevPitch = near.groups[t3913Idx - 1][0].pitch;
    const expectedNear =
      Math.abs(72 - prevPitch) <= Math.abs(69 - prevPitch) ? 72 : 69;
    expect(near.groups[t3913Idx][0].pitch).toBe(expectedNear);

    for (const r of [hi, lo, near]) {
      expect(r.groups.every((g) => g.length === 1)).toBe(true);
      expect(r.groups.flat()).toHaveLength(groupCountBefore);
    }
  });
});
