import { mount, flushPromises } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import MidiPanel from "./MidiPanel.vue";
import { meta } from "../../../tools/midi-inspector/meta";

it("copies the displayed chords and line breaks after changing octave visibility and manual key", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  vi.stubGlobal("isSecureContext", true);
  const wrapper = mount(MidiPanel, {props:{meta}});
  try {
    // C/E chord followed by a two-quarter rest and a D.
    const events = [0,0x90,60,80, 0,0x90,64,80, 12,0x80,60,0, 0,0x80,64,0,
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
    await click("Transpose Notes");
    const section = wrapper.get('section[aria-label^="Simple notes"]');
    for (const showOctave of [true,false]) {
      await section.get('input[type="checkbox"]').setValue(showOctave);
      const [original,transposed] = section.findAll("pre").map(p=>p.element.textContent);
      expect(original).toBe(showOctave ? "[C4 E4]\nD4" : "[C E]\nD");
      expect(transposed).toBe(showOctave ? "[A#3 D4]\nC4" : "[A# D]\nC");
      await click("Copy Notes");
      expect(write).toHaveBeenLastCalledWith(original);
      await click("Copy Transposed Notes");
      expect(write).toHaveBeenLastCalledWith(transposed);
    }
    await wrapper.get("#manual-source-key").setValue("C major");
    expect(section.findAll("pre")[1].element.textContent).toBe("[C E]\nD");
  } finally {
    wrapper.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
