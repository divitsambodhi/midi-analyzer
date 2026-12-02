import { keySignatureName } from "../tools/midi-inspector";

function fromSignature(signature: number, minor: boolean) {
  return {
    name: keySignatureName(signature, minor),
    tonic: ((7 * signature + (minor ? 9 : 0)) % 12 + 12) % 12,
    mode: minor ? "minor" as const : "major" as const,
    signature,
    preferredAccidentals: signature < 0 ? "flats" as const : "sharps" as const,
  };
}

const signatures = Array.from({length: 15}, (_, i) => i - 7)
  .flatMap(sf => [fromSignature(sf, false), fromSignature(sf, true)]);

// Keep the six-sharp major and six-flat minor spellings for estimation ties.
export const keys = signatures.filter(k => Math.abs(k.signature) < 6 ||
  k.signature === (k.mode === "major" ? 6 : -6));

export function resolveKey(name: string) {
  const key = signatures.find(k => k.name === name);
  if (!key) throw new RangeError("Unknown key: " + name);
  return key;
}

export function relativeKey(name: string) {
  const key = resolveKey(name);
  return keySignatureName(key.signature, key.mode === "major");
}

const sharpNames = "C C# D D# E F F# G G# A A# B".split(" ");
const flatNames = "C Db D Eb E F Gb G Ab A Bb B".split(" ");

export function pitchToName(pitch: number, keyOrPrefer = "sharps", showOctave = true, middleC = 4) {
  const key = keyOrPrefer === "sharps" || keyOrPrefer === "flats" ? undefined : resolveKey(keyOrPrefer);
  const pc = ((pitch % 12) + 12) % 12;
  const names = (key?.preferredAccidentals ?? keyOrPrefer) === "flats" ? flatNames : sharpNames;
  let name = names[pc];
  let octave = Math.floor(pitch / 12) - 1 + (middleC - 4);
  const signature = key?.signature ?? 0;
  if (signature >= 6 && pc === 5) name = "E#";
  if (signature === 7 && pc === 0) { name = "B#"; octave--; }
  if (signature <= -6 && pc === 11) { name = "Cb"; octave++; }
  if (signature === -7 && pc === 4) name = "Fb";
  return name + (showOctave ? octave : "");
}
