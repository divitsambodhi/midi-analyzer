import { expect, it } from "vitest";
import { naturalize, shiftOctaves } from "./naturalize";
import { resolveKey } from "./keys";

it.each(["smart","lower","higher"] as const)("snaps only black keys across all MIDI octaves in %s", mode => {
  const original = Array.from({length:128}, (_,i) => i);
  const result = naturalize(original,{mode});
  const white = [0,2,4,5,7,9,11];
  for (const [i,p] of result.pitches.flat().entries()) {
    expect(white).toContain(p % 12);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThanOrEqual(127);
    if (white.includes(i%12)) expect(p).toBe(i);
    else {
      expect(Math.abs(p-i)).toBe(1);
      if (mode !== "smart") expect(p-i).toBe(mode === "lower" ? -1 : 1);
    }
  }
});
it("prefers the unique scale neighbour in major and natural minor", () => {
  for (const name of ["G major","E minor"]) {
    expect(naturalize([60,66], {mode:"smart",key:resolveKey(name)}).pitches).toEqual([60,67]);
  }
});
it("breaks ties by previous pitch, next pitch, then lower", () => {
  expect(naturalize([69,66,60],{mode:"smart"}).pitches).toEqual([69,67,60]);
  expect(naturalize([66,66,69],{mode:"smart"}).pitches).toEqual([65,67,69]);
  expect(naturalize([66],{mode:"smart"}).pitches).toEqual([65]);
});
it("collapses only chord duplicates and preserves frozen input and repeated onsets", () => {
  const original = Object.freeze([Object.freeze([66,67]),67,67]);
  const result = naturalize(original,{mode:"higher"});
  expect(result).toEqual({pitches:[[67],67,67], changes:[{index:0,from:66,to:67}],
    merges:[{groupIndex:0,pitch:67}], changedCount:1,total:4});
  expect(naturalize(result.pitches,{mode:"higher"}).pitches).toEqual(result.pitches);
  expect(shiftOctaves(result.pitches,1).pitches).toEqual([[79],79,79]);
});
it.each([[0,-1,-12],[127,1,139]])("keeps out-of-range results and indices for %i", (p,steps,expected) => {
  expect(shiftOctaves([[60,p]],steps)).toEqual({pitches:[[60+steps*12,expected]],
    warnings:[{index:1,original:p,pitch:expected}]});
});
