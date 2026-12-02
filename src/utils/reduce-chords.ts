export type ReduceMode = "highest" | "lowest" | "nearest";

export interface HasPitch {
  pitch: number;
}

function pickNote<T extends HasPitch>(
  group: readonly T[],
  mode: ReduceMode,
  prevPitch: number | null,
): T {
  const effectiveMode = mode === "nearest" && prevPitch === null ? "highest" : mode;
  let best = group[0];
  for (let i = 1; i < group.length; i++) {
    const candidate = group[i];
    if (effectiveMode === "highest") {
      if (candidate.pitch > best.pitch) best = candidate;
    } else if (effectiveMode === "lowest") {
      if (candidate.pitch < best.pitch) best = candidate;
    } else {
      const candDist = Math.abs(candidate.pitch - prevPitch!);
      const bestDist = Math.abs(best.pitch - prevPitch!);
      if (candDist < bestDist || (candDist === bestDist && candidate.pitch > best.pitch)) {
        best = candidate;
      }
    }
  }
  return best;
}

/**
 * Reduce multi-note chords to single notes while keeping group count, order,
 * and note timing intact. Never mutates the input groups.
 */
export function reduceChords<T extends HasPitch>(
  groups: readonly (readonly T[])[],
  opts: { mode: ReduceMode },
): { groups: T[][]; changedCount: number; total: number } {
  let changedCount = 0;
  let prevPitch: number | null = null;

  const out: T[][] = groups.map((group) => {
    if (group.length === 0) {
      prevPitch = null;
      return [];
    }
    if (group.length === 1) {
      prevPitch = group[0].pitch;
      return [group[0]];
    }
    changedCount++;
    const kept = pickNote(group, opts.mode, prevPitch);
    prevPitch = kept.pitch;
    return [kept];
  });

  return { groups: out, changedCount, total: groups.length };
}
