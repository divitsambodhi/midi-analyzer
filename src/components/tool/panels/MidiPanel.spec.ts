import { mount, flushPromises } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import MidiPanel from "./MidiPanel.vue";
import { meta } from "../../../tools/midi-inspector/meta";

it("copies the displayed chords and line breaks after changing octave visibility and manual key", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  vi.stubGlobal("isSecureContext", true);
  const wrapper = mount(MidiPanel, {props:{meta}});
  try {
    // C/F# chord followed by a two-quarter rest and a D.
    const events = [0,0x90,60,80, 0,0x90,66,80, 12,0x80,60,0, 0,0x80,66,0,
      0x81,0x40,0x90,62,80, 12,0x80,62,0, 0,0xff,0x2f,0];
    const bytes = new Uint8Array([77,84,104,100,0,0,0,6,0,0,0,1,0,96,
      77,84,114,107,0,0,0,events.length,...events]);
    const picker = wrapper.get('input[type="file"]');
    Object.defineProperty(picker.element, "files", {value: [new File([bytes], "chord.mid")]});
    await picker.trigger("change");
    await flushPromises();
    const click = async (label:string) => {
      const button = wrapper.findAll("button").find(b=>b.text() === label);
      expect(button, label).toBeDefined();
      await button!.trigger("click");
      await flushPromises();
    };
    await click("Simple Notes");
    await wrapper.get("#manual-source-key").setValue("D major");
    await wrapper.get('input[value="multiline"]').setValue(true);
    const section = wrapper.get('section[aria-label^="Simple notes"]');
    for (const showOctave of [true,false]) {
      await section.get('input[type="checkbox"]').setValue(showOctave);
      const [original,simplified] = section.findAll("pre").map(p=>p.element.textContent);
      expect(original).toBe(showOctave ? "[C4 F#4]\nD4" : "[C F#]\nD");
      expect(simplified).toBe(showOctave ? "[C4 G4]\nD4" : "[C G]\nD");
      await click("Copy Notes");
      expect(write).toHaveBeenLastCalledWith(original);
      await click("Copy Simplified Notes");
      expect(write).toHaveBeenLastCalledWith(simplified);
    }
    await wrapper.get("#manual-source-key").setValue("C major");
    expect(section.findAll("pre")[1].element.textContent).toBe("[C F]\nD");
  } finally {
    wrapper.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("shows error banner on malformed MIDI file and resets controls + playback on track switch", async () => {
  const wrapper = mount(MidiPanel, { props: { meta } });
  try {
    // 1. Malformed bytes show ErrorBanner
    const picker = wrapper.get('input[type="file"]');
    Object.defineProperty(picker.element, "files", {
      configurable: true,
      value: [new File([new TextEncoder().encode("not-a-midi")], "broken.mid")],
    });
    await picker.trigger("change");
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(true);

    // 2. Load valid 2-track MIDI file
    const t1 = [0, 0x90, 66, 80, 24, 0x80, 66, 0, 0, 0xff, 0x2f, 0];
    const t2 = [0, 0x90, 60, 80, 24, 0x80, 60, 0, 0, 0xff, 0x2f, 0];
    const bytes = new Uint8Array([
      77, 84, 104, 100, 0, 0, 0, 6, 0, 1, 0, 2, 0, 96,
      77, 84, 114, 107, 0, 0, 0, t1.length, ...t1,
      77, 84, 114, 107, 0, 0, 0, t2.length, ...t2,
    ]);
    Object.defineProperty(picker.element, "files", {
      configurable: true,
      value: [new File([bytes], "two-tracks.mid")],
    });
    await picker.trigger("change");
    await flushPromises();

    const simpleBtn = wrapper.findAll("button").find((b) => b.text() === "Simple Notes");
    await simpleBtn!.trigger("click");
    await flushPromises();

    // Mutate manual key, mode, octave
    await wrapper.get("#manual-source-key").setValue("D major");
    await wrapper.get('section[aria-label^="Simple notes"] select').setValue("D major");
    const plusOctave = wrapper.findAll("button").find((b) => b.text() === "+ Octave");
    await plusOctave!.trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("+1 octave");

    // Switch track -> resets manual key, mode, octave
    const track2Btn = wrapper.findAll('section[aria-label="Track selector"] button')[1];
    await track2Btn.trigger("click");
    await flushPromises();
    expect((wrapper.get("#manual-source-key").element as HTMLSelectElement).value).toBe("");
    expect(wrapper.text()).toContain("0 octaves");
  } finally {
    wrapper.unmount();
    vi.restoreAllMocks();
  }
});

function buildTwoNoteSmf(tracks: number[][]): Uint8Array<ArrayBuffer> {
  const body: number[] = [77, 84, 104, 100, 0, 0, 0, 6, 0, 1, (tracks.length >>> 8) & 0xff, tracks.length & 0xff, 0, 96];
  for (const t of tracks) {
    body.push(77, 84, 114, 107, (t.length >>> 24) & 0xff, (t.length >>> 16) & 0xff, (t.length >>> 8) & 0xff, t.length & 0xff, ...t);
  }
  const buf = new ArrayBuffer(body.length);
  const view = new Uint8Array(buf);
  view.set(body);
  return view;
}

it("BUG A & B & C: removes Live monitor, defaults to first track with notes, hides empty-track controls, and renders single message", async () => {
  const wrapper = mount(MidiPanel, { props: { meta } });
  try {
    // BUG B: No Live monitor tab or Web MIDI UI
    expect(wrapper.text()).not.toContain("Live monitor");
    expect(wrapper.find('[role="tablist"]').exists()).toBe(false);

    // BUG A: Track 1 = meta-only, Track 2 = Melody (D major), Track 3 = Drums-only, Track 4 = Accompaniment (C major)
    const metaTrack = [0, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, 0, 0xff, 0x2f, 0];
    const melodyTrack = [0, 0xff, 0x59, 0x02, 0x02, 0x00, 0, 0x90, 62, 80, 24, 0x80, 62, 0, 0, 0xff, 0x2f, 0];
    const drumsTrack = [0, 0x99, 36, 100, 24, 0x89, 36, 0, 0, 0xff, 0x2f, 0];
    const accompTrack = [0, 0xff, 0x59, 0x02, 0x00, 0x00, 0, 0x90, 60, 80, 24, 0x80, 60, 0, 0, 0xff, 0x2f, 0];
    const bytes = buildTwoNoteSmf([metaTrack, melodyTrack, drumsTrack, accompTrack]);

    const picker = wrapper.get('input[type="file"]');
    Object.defineProperty(picker.element, "files", {
      configurable: true,
      value: [new File([bytes], "multi.mid")],
    });
    await picker.trigger("change");
    await flushPromises();

    // Auto-selects first track with melodic notes (Track 2 = index 1)
    const trackButtons = wrapper.findAll('section[aria-label="Track selector"] button');
    expect(trackButtons[1].attributes("aria-current")).toBe("true");
    expect(trackButtons[0].text()).toContain("Zero notes");
    expect(trackButtons[0].text()).toContain("Tempo/meta only");

    // Open Simple Notes on Track 2 (Melody)
    const toggleBtn = () => wrapper.findAll("button").find((b) => /Simple Notes/.test(b.text()))!;
    expect(toggleBtn().attributes("disabled")).toBeUndefined();
    await toggleBtn().trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("D major");
    expect(wrapper.text()).toContain("Show octave numbers");

    // Switch to Track 1 (meta-only): hides all Simple Notes / Key / Simplify / Player controls and shows single message
    await trackButtons[0].trigger("click");
    await flushPromises();
    expect(toggleBtn().attributes("disabled")).toBeDefined();
    expect(toggleBtn().text()).toBe("Simple Notes");
    expect(wrapper.text()).not.toContain("Show octave numbers");
    expect(wrapper.text()).not.toContain("Note layout");
    expect(wrapper.text()).not.toContain("This track has no melodic notes.");
    expect(wrapper.text()).toContain("No notes in this track (tempo/meta events only). Choose another track.");

    // Switch to Track 3 (drums-only): single drums message, controls hidden
    await trackButtons[2].trigger("click");
    await flushPromises();
    expect(wrapper.text()).not.toContain("Show octave numbers");
    expect(wrapper.text()).toContain("This track only contains drums (channel 10). Choose another track.");

    // Switch to Track 4 (Accompaniment): panels restore automatically with reset state
    await trackButtons[3].trigger("click");
    await flushPromises();
    expect(toggleBtn().attributes("disabled")).toBeUndefined();
    expect(toggleBtn().text()).toBe("Hide Simple Notes");
    expect(wrapper.text()).toContain("Show octave numbers");

    // File with zero notes at all shows file-level message
    const noNotesBytes = buildTwoNoteSmf([metaTrack, drumsTrack]);
    const pickerEmpty = wrapper.get('input[type="file"]');
    Object.defineProperty(pickerEmpty.element, "files", {
      configurable: true,
      value: [new File([noNotesBytes], "empty-file.mid")],
    });
    await pickerEmpty.trigger("change");
    await flushPromises();
    expect(wrapper.text()).toContain("This file contains no notes.");

    // BUG C: Clear file and reload a file without time/key metadata -> shows "-" consistently, and zero-track file does not crash
    await wrapper.get('button[aria-label="Close this file"]').trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("Ready for a MIDI file");

    const zeroTrackBytes = buildTwoNoteSmf([]);
    const picker2 = wrapper.get('input[type="file"]');
    Object.defineProperty(picker2.element, "files", {
      configurable: true,
      value: [new File([zeroTrackBytes], "zero-tracks.mid")],
    });
    await picker2.trigger("change");
    await flushPromises();
    expect(wrapper.text()).toContain("This file contains zero tracks.");
    expect(wrapper.text()).toContain("Time / key");
  } finally {
    wrapper.unmount();
    vi.restoreAllMocks();
  }
});

it("Step 3: shows chord reducer only on tracks with chords, copies reduced text, restores chords, and renders legend", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  vi.stubGlobal("isSecureContext", true);
  const wrapper = mount(MidiPanel, { props: { meta } });
  try {
    // Track 1 has a chord [C4 F#4], Track 2 has single notes only
    const chordTrack = [0, 0x90, 60, 80, 0, 0x90, 66, 80, 24, 0x80, 60, 0, 0, 0x80, 66, 0, 0, 0xff, 0x2f, 0];
    const singleTrack = [0, 0x90, 62, 80, 24, 0x80, 62, 0, 0, 0xff, 0x2f, 0];
    const bytes = buildTwoNoteSmf([chordTrack, singleTrack]);

    const picker = wrapper.get('input[type="file"]');
    Object.defineProperty(picker.element, "files", {
      configurable: true,
      value: [new File([bytes], "chords.mid")],
    });
    await picker.trigger("change");
    await flushPromises();

    const simpleBtn = wrapper.findAll("button").find((b) => b.text() === "Simple Notes")!;
    await simpleBtn.trigger("click");
    await flushPromises();

    const switchBtn = () => wrapper.find('button[role="switch"]');
    expect(switchBtn().exists()).toBe(true);
    expect(switchBtn().text()).toContain("Chords -> single notes");
    expect(switchBtn().attributes("aria-pressed")).toBe("false");
    expect(wrapper.text()).toContain("How to read this");

    // Toggle on (Highest default -> F#4)
    await switchBtn().trigger("click");
    await flushPromises();
    expect(switchBtn().attributes("aria-pressed")).toBe("true");
    expect(wrapper.text()).toContain("1 chord reduced to single notes");

    const section = wrapper.get('section[aria-label^="Simple notes"]');
    const [origHi, simpHi] = section.findAll("pre").map((p) => p.element.textContent);
    expect(origHi).toBe("F#4");
    expect(simpHi).not.toContain("[");

    const copyNotesBtn = wrapper.findAll("button").find((b) => b.text() === "Copy Notes")!;
    await copyNotesBtn.trigger("click");
    expect(write).toHaveBeenLastCalledWith("F#4");

    // Switch mode to Lowest -> C4
    await wrapper.get('input[name="reduce-mode"][value="lowest"]').setValue(true);
    await flushPromises();
    expect(section.findAll("pre")[0].element.textContent).toBe("C4");

    // Toggle off -> restores chord [C4 F#4]
    await switchBtn().trigger("click");
    await flushPromises();
    expect(section.findAll("pre")[0].element.textContent).toBe("[C4 F#4]");

    // Switch to Track 2 (no chords) -> reducer button hidden
    const track2Btn = wrapper.findAll('section[aria-label="Track selector"] button')[1];
    await track2Btn.trigger("click");
    await flushPromises();
    expect(switchBtn().exists()).toBe(false);
  } finally {
    wrapper.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("keeps the newest selected file when a previous read fails late", async () => {
  const wrapper = mount(MidiPanel,{props:{meta}});
  try {
    const picker = wrapper.get('input[type="file"]');
    const slow = new File([],"old.mid");
    let reject!: () => void;
    slow.arrayBuffer = () => new Promise((_, fail) => { reject = () => fail(Error("stale read")); });
    async function select(file: File) {
      Object.defineProperty(picker.element,"files",{configurable:true,value:[file]});
      await picker.trigger("change");
    }
    await select(slow);
    await select(new File([buildTwoNoteSmf([[0,0xff,0x2f,0]])],"latest.mid"));
    await flushPromises();
    reject(); await flushPromises();
    expect(wrapper.text()).toContain("latest.mid");
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  } finally {wrapper.unmount();}
});
