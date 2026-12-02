import { keys } from "./keys";

const profiles = {
  major: [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],
  minor: [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17],
};

export function estimateKey(histogram: number[]) {
  const mean = histogram.reduce((a,b) => a+b, 0) / 12;
  const centered = histogram.map(n => n - mean);
  const norm = Math.hypot(...centered);
  return keys.map(key => {
    const profile = profiles[key.mode];
    const average = profile.reduce((a,b) => a+b, 0) / 12;
    const rotated = centered.map((_, pc) => profile[(pc - key.tonic + 12) % 12] - average);
    const dot = centered.reduce((sum, count, pc) => sum + count * rotated[pc], 0);
    return {key: key.name, score: norm ? dot / (norm * Math.hypot(...rotated)) : 0};
  }).sort((a,b) => b.score - a.score || Number(b.key === "C major") - Number(a.key === "C major"));
}
