import type { ToolMeta } from "../types";

export const meta: ToolMeta = {
  slug: "midi-inspector",
  icon: "Piano",
  name: "MIDI Inspector+",
  description: "Inspect, simplify and play MIDI as flute-friendly notes, all in your browser.",
  category: "Audio",
  keywords: [
    "midi file viewer",
    "read midi file online",
    "smf parser",
    "midi event list",
    "inspect midi",
    "midi note events",
    "midi tempo and time signature",
  ],
  searchTerms: [
    "midi file viewer",
    "read midi",
    "smf parser",
    "midi events",
    "note events",
    "standard midi file",
    "midi channel viewer",
    "mid file reader",
    "gm program change names",
    "midi cc viewer",
  ],
  input: "File",
  output: "text/plain",
  options: [
    {
      kind: "select",
      id: "middleC",
      label: "Middle C octave",
      default: "4",
      options: [
        {
          value: "3",
          label: "C3 is note 60 (Yamaha style)",
          synonyms: ["yamaha", "c3", "roland style"],
        },
        {
          value: "4",
          label: "C4 is note 60 (scientific)",
          synonyms: ["scientific pitch notation", "c4", "spn"],
        },
        { value: "5", label: "C5 is note 60", synonyms: ["c5"] },
      ],
    },
  ],
  copy: {
    what: "Opens a Standard MIDI File, .mid or .midi, and shows what is inside it: tracks, events, key signature, and simplified flute-friendly natural notes with built-in playback.",
    how: "Drop a .mid file onto the file panel or pick one with the button to inspect its tracks, open Simple Notes, detect key, simplify accidentals, and play back locally.",
    why: "Your MIDI files never leave your device. Everything runs locally in your browser.",
    faq: [
      {
        q: "Why do the note names look an octave off?",
        a: "There is no agreed standard for which octave MIDI note 60 belongs to. Scientific pitch notation calls it C4, while many Yamaha and older sequencers call it C3. Use the middle C octave option to match whatever your DAW shows. The note numbers themselves never change, only the label.",
      },
      {
        q: "Can it read karaoke or compressed MIDI files?",
        a: "It reads Standard MIDI Files, the .mid and .midi format, including the lyrics and text events a karaoke file stores. It does not unpack the compressed .kar wrapper some karaoke tools use, or the XMF container, and it is not for audio like .mp3 or .wav, which are recordings rather than MIDI event data.",
      },
    ],
  },
};
