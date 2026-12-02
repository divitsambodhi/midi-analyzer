<script setup lang="ts">
import FlutePlayer from "../FlutePlayer.vue";
import PlayableNotes from "../PlayableNotes.vue";
import { watch, nextTick, computed, onUnmounted, ref, shallowRef } from "vue";
import { X } from "@lucide/vue";
import type { ToolMeta } from "@/tools/types";
import { ToolError } from "@/tools/types";
import { formatBytes } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import CopyButton from "@/components/tool/CopyButton.vue";
import ErrorBanner from "@/components/tool/ErrorBanner.vue";
import FileDrop from "@/components/tool/FileDrop.vue";
import {
  controllerName,
  durationSeconds,
  formatDivision,
  formatDuration,
  middleCOctave,
  noteCount,
  noteName,
  parseMidi,
  tempoMap,
  type MidiEvent,
  type MidiFile,
} from "@/tools/midi-inspector/index";
import {
  buildInspectorViewModel,
  defaultSimplifyControls,
  firstNoteTrackIndex,
  MAJOR_KEY_NAMES,
  MINOR_KEY_NAMES,
  resetForTrackChange,
  summarizeTracks,
  type NoteLayout,
} from "@/tools/midi-inspector/view-model";

/**
 * Bespoke panel for MIDI Inspector+.
 * Reads a dropped .mid/.midi file with `parseMidi` and renders the header,
 * per-track event list, Simple Notes, key detection, natural-note simplification,
 * and built-in Web Audio flute playback.
 */
defineProps<{ meta: ToolMeta }>();

/* ================================================================ */
/* FILE inspector                                                   */
/* ================================================================ */

const fileName = ref("");
const fileSize = ref(0);
const file = shallowRef<MidiFile | null>(null);
const fileError = ref<{ message: string; fix?: string } | null>(null);
const middleC = ref("4");
const selectedTrack = ref(0);

/* MIDI Inspector+ (Simple Notes, Key, Simplify) ----------------- */

const showSimpleNotes = ref(false);
const showOctave = ref(true);
const noteLayout = ref<NoteLayout>("multiline");
const manualSourceKey = ref<string | null>(null);
const simplifyMode = ref(defaultSimplifyControls().mode);
const octaveSteps = ref(0);
const reduceChordsEnabled = ref(defaultSimplifyControls().reduceChordsEnabled);
const reduceMode = ref(defaultSimplifyControls().reduceMode);

const flute = ref<InstanceType<typeof FlutePlayer>>();
const playSource = ref<"simplified"|"originalNotes">("simplified");
const playingGroup = ref<number|null>(null);
const fileVersion = ref(0);
watch(file,()=>{fileVersion.value++;playingGroup.value=null;},{flush:"sync"});
watch([selectedTrack,manualSourceKey,simplifyMode,octaveSteps,reduceChordsEnabled,reduceMode],()=>flute.value?.stop(),{flush:"sync"});
async function playNote(source:typeof playSource.value,index:number){
  playSource.value=source;
  await nextTick();
  await flute.value?.play(index);
}
function applyControlDefaults() {
  flute.value?.stop();
  const defaults = defaultSimplifyControls();
  manualSourceKey.value = defaults.manualSourceKey;
  simplifyMode.value = defaults.mode;
  octaveSteps.value = defaults.octaveSteps;
  reduceChordsEnabled.value = defaults.reduceChordsEnabled;
  reduceMode.value = defaults.reduceMode;
}

function selectTrack(index: number) {
  flute.value?.stop();
  const next = resetForTrackChange(index);
  selectedTrack.value = next.selectedTrack;
  manualSourceKey.value = next.manualSourceKey;
  simplifyMode.value = next.mode;
  octaveSteps.value = next.octaveSteps;
  reduceChordsEnabled.value = next.reduceChordsEnabled;
  reduceMode.value = next.reduceMode;
}


/** How many event rows to render before the list is cut off, to keep it snappy. */
const MAX_EVENT_ROWS = 800;

function toToolError(e: unknown): { message: string; fix?: string } {
  return e instanceof ToolError
    ? { message: e.message, fix: e.fix }
    : { message: e instanceof Error ? e.message : String(e) };
}

let readVersion = 0;
async function readFile(picked: File) {
  const version = ++readVersion;
  flute.value?.stop();
  try {
    const buffer = await picked.arrayBuffer();
    if (version !== readVersion) return;
    const parsed = parseMidi(new Uint8Array(buffer));
    file.value = parsed;
    fileName.value = picked.name;
    fileSize.value = picked.size;
    fileError.value = null;
    showSimpleNotes.value = false;
    selectTrack(firstNoteTrackIndex(parsed));
  } catch (e) {
    if (version !== readVersion) return;
    file.value = null;
    fileName.value = "";
    fileSize.value = 0;
    fileError.value = toToolError(e);
    showSimpleNotes.value = false;
    applyControlDefaults();
  }
}

function onFiles(files: File[]) {
  const picked = files[0];
  if (picked) void readFile(picked);
}

function clearFile() {
  readVersion++;
  file.value = null;
  fileName.value = "";
  fileSize.value = 0;
  fileError.value = null;
  showSimpleNotes.value = false;
  applyControlDefaults();
}

/* derived summary ------------------------------------------------- */

const octave = computed(() => middleCOctave({ middleC: middleC.value }));

const FORMAT_LABELS: Record<number, string> = {
  0: "single track",
  1: "multi track, one timeline",
  2: "multi track, independent patterns",
};

const summary = computed(() => {
  const f = file.value;
  if (!f) return null;
  const firstTempo = tempoMap(f)[0];
  let timeSig = "";
  let keySig = "";
  for (const track of f.tracks) {
    for (const event of track.events) {
      if (!timeSig && event.kind === "timeSignature") {
        timeSig = `${event.numerator}/${event.denominator}`;
      }
      if (!keySig && event.kind === "keySignature") keySig = event.key;
    }
  }
  return {
    format: `${f.header.format}`,
    formatLabel: FORMAT_LABELS[f.header.format] ?? "unknown",
    trackCount: f.tracks.length,
    declared: f.header.trackCount,
    division: formatDivision(f.header.division),
    notes: noteCount(f),
    duration: formatDuration(durationSeconds(f)),
    tempo: firstTempo ? `${Math.round(firstTempo.bpm)} BPM` : "not set",
    tempoDetail: firstTempo
      ? `${firstTempo.microsecondsPerQuarter} usec/quarter`
      : "defaults to 120 BPM",
    timeSig: timeSig || "-",
    keySig: keySig || "-",
    isFormat2: f.header.format === 2,
  };
});

const tracks = computed(() => file.value?.tracks ?? []);
const activeTrack = computed(() => tracks.value[selectedTrack.value] ?? null);
const trackSummaries = computed(() => (file.value ? summarizeTracks(file.value) : []));
const playTempos = computed(()=>file.value ? tempoMap(file.value.header.format===2
  ? {...file.value, tracks:[file.value.tracks[selectedTrack.value]]} : file.value) : []);
const viewModel = computed(() => {
  if (!file.value) return null;
  return buildInspectorViewModel({
    parsed: file.value,
    selectedTrack: selectedTrack.value,
    middleC: octave.value,
    showOctave: showOctave.value,
    layout: noteLayout.value,
    manualSourceKey: manualSourceKey.value,
    mode: simplifyMode.value,
    octaveSteps: octaveSteps.value,
    reduceChordsEnabled: reduceChordsEnabled.value,
    reduceMode: reduceMode.value,
  });
});


function formatOctaveShiftLabel(steps: number): string {
  if (steps === 0) return "0 octaves";
  const sign = steps > 0 ? "+" : "";
  return `${sign}${steps} ${Math.abs(steps) === 1 ? "octave" : "octaves"}`;
}

const changedGroupIndices = computed<ReadonlySet<number>>(() => {
  const vm = viewModel.value;
  if (!vm || vm.simplified.changes.length === 0) return new Set<number>();
  const changedFlat = new Set(vm.simplified.changes.map((c) => c.index));
  const groups = new Set<number>();
  let flatIdx = 0;
  for (let g = 0; g < vm.groups.length; g++) {
    const len = vm.groups[g].length;
    for (let k = 0; k < len; k++) {
      if (changedFlat.has(flatIdx++)) groups.add(g);
    }
  }
  return groups;
});

const resultSummaryAnnouncement = computed(() => {
  const vm = viewModel.value;
  if (!vm || !vm.trackHasNotes) return "";
  const keyText = vm.detectedKey ? `${vm.detectedKey.key} (${vm.detectedKey.source})` : "Unknown key";
  return `Track ${selectedTrack.value + 1}: ${vm.originalNotes.pitches.length} groups, ${keyText}, ${vm.simplified.changedCount} of ${vm.simplified.total} notes changed.`;
});

/** Turn a decoded event into one readable line. Presentation only; decoding is in logic. */
function eventLine(event: MidiEvent): string {
  const ch = "channel" in event ? ` ch ${event.channel + 1}` : "";
  switch (event.kind) {
    case "noteOn":
      return `note on   ${noteName(event.note, octave.value)}  vel ${event.velocity}${ch}`;
    case "noteOff":
      return `note off  ${noteName(event.note, octave.value)}${ch}`;
    case "polyAftertouch":
      return `aftertouch ${noteName(event.note, octave.value)} ${event.pressure}${ch}`;
    case "controlChange":
      return `cc        ${controllerName(event.controller)} = ${event.value}${ch}`;
    case "programChange":
      return `program   ${event.program}${ch}`;
    case "channelAftertouch":
      return `pressure  ${event.pressure}${ch}`;
    case "pitchBend":
      return `pitchbend ${event.value}${ch}`;
    case "tempo":
      return `tempo     ${Math.round(event.bpm)} BPM`;
    case "timeSignature":
      return `timesig   ${event.numerator}/${event.denominator}`;
    case "keySignature":
      return `keysig    ${event.key}`;
    case "text":
      return `${event.label.toLowerCase()}: ${event.text}`;
    case "sequenceNumber":
      return `sequence  ${event.number}`;
    case "channelPrefix":
      return `channel prefix ${event.channel + 1}`;
    case "portPrefix":
      return `port prefix ${event.port}`;
    case "sysex":
      return `sysex     ${event.byteLength} bytes`;
    case "endOfTrack":
      return `end of track`;
    default:
      return `meta ${event.metaType} (${event.byteLength} bytes)`;
  }
}

interface EventRow {
  key: number;
  tick: number;
  text: string;
}

const eventRows = computed<EventRow[]>(() => {
  const track = activeTrack.value;
  if (!track) return [];
  return track.events.slice(0, MAX_EVENT_ROWS).map((event, i) => ({
    key: i,
    tick: event.tick,
    text: eventLine(event),
  }));
});

const hiddenEventCount = computed(() => {
  const track = activeTrack.value;
  if (!track) return 0;
  return Math.max(0, track.events.length - MAX_EVENT_ROWS);
});

/** The whole selected track as copyable text. */
const eventListText = computed(() => {
  const track = activeTrack.value;
  if (!track) return "";
  return track.events.map((event) => `t${event.tick}\t${eventLine(event)}`).join("\n");
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-col gap-4 rounded-[18px] border bg-card p-5 shadow-[var(--sh-sm)] sm:p-6">
      <!-- Input -->
      <div class="flex flex-col gap-2">
        <span class="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
          MIDI file
        </span>
        <FileDrop
          v-if="file"
          compact
          accept=".mid,.midi,audio/midi,audio/x-midi"
          :label="fileName"
          :hint="formatBytes(fileSize)"
          @files="onFiles"
        >
          <template #actions>
            <Button variant="ghost" size="icon-sm" aria-label="Close this file" @click="clearFile">
              <X class="size-3.5" />
            </Button>
          </template>
        </FileDrop>
        <FileDrop
          v-else
          accept=".mid,.midi,audio/midi,audio/x-midi"
          label="Drop a .mid or .midi file here or click to choose"
          hint="The file is parsed in this tab: your files and inputs never leave your device."
          @files="onFiles"
        />
      </div>

      <!-- Error -->
      <ErrorBanner v-if="fileError" :message="fileError.message" :hint="fileError.fix" />

      <!-- Empty helper -->
      <div
        v-if="!file && !fileError"
        class="rounded-[12px] border border-dashed bg-secondary/50 px-4 py-5 text-sm text-muted-foreground"
      >
        <p class="font-medium text-foreground">Ready for a MIDI file</p>
        <p class="mt-1">
          Drop or choose a <code class="font-mono">.mid</code> or <code class="font-mono">.midi</code> file above to inspect tracks, detect key, simplify accidentals to natural flute-friendly notes, and listen back locally.
        </p>
      </div>

      <!-- Summary -->
      <template v-if="file && summary">
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Format</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.format }}
            </div>
            <div class="text-xs text-muted-foreground">
              {{ summary.formatLabel }}
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Tracks</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.trackCount }}
            </div>
            <div
              v-if="summary.trackCount !== summary.declared"
              class="text-xs text-muted-foreground"
            >
              header says {{ summary.declared }}
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Notes</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.notes }}
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Duration</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.duration }}
            </div>
            <div v-if="summary.isFormat2" class="text-xs text-muted-foreground">
              approx (format 2)
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Tempo</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.tempo }}
            </div>
            <div class="text-xs text-muted-foreground">
              {{ summary.tempoDetail }}
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Time / key</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.timeSig }}
            </div>
            <div class="text-xs text-muted-foreground">
              {{ summary.keySig }}
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>{{ summary.division }}</span>
          <span class="flex items-center gap-2">
            <Label for="midi-octave" class="text-xs text-muted-foreground">Middle C</Label>
            <select
              id="midi-octave"
              v-model="middleC"
              class="rounded-[8px] border bg-card px-2 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="3">C3 = 60</option>
              <option value="4">C4 = 60</option>
              <option value="5">C5 = 60</option>
            </select>
          </span>
        </div>

        <!-- File-level no-notes notice -->
        <p
          v-if="viewModel && !viewModel.fileHasNotes"
          role="status"
          aria-live="polite"
          class="rounded-[10px] border bg-[color:var(--warning-soft)] px-4 py-3 text-sm text-[color:var(--warning)]"
        >
          This file contains no notes.
        </p>

        <p
          v-if="tracks.length === 0"
          class="rounded-[10px] border bg-secondary/60 px-4 py-3 text-sm text-muted-foreground"
        >
          This file contains zero tracks.
        </p>

        <!-- Track selector (vertical flow) -->
        <section
          v-if="tracks.length > 0"
          aria-label="Track selector"
          class="flex flex-col gap-2 rounded-[12px] bg-secondary p-3 shadow-[var(--sh-inset)]"
        >
          <h2 class="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
            Tracks
          </h2>
          <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <button
              v-for="track in trackSummaries"
              :key="track.index"
              type="button"
              class="flex min-h-[44px] w-full flex-col gap-0.5 rounded-[8px] border border-transparent px-3 py-2 text-left outline-none hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
              :class="selectedTrack === track.index ? 'border-primary/40 bg-card shadow-[var(--sh-sm)]' : 'bg-background/50'"
              :aria-current="selectedTrack === track.index ? 'true' : undefined"
              @click="selectTrack(track.index)"
            >
              <span class="truncate font-mono text-xs font-medium">
                #{{ track.index + 1 }} {{ track.name }}
              </span>
              <span
                v-if="track.instrumentName && track.instrumentName !== track.name"
                class="truncate text-[11px] text-muted-foreground"
              >
                {{ track.instrumentName }}
              </span>
              <span class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <span>{{ track.noteCount }} {{ track.noteCount === 1 ? "note" : "notes" }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ track.eventCount }} events</span>
                <template v-if="track.emptyReason === 'drums-only'">
                  <span aria-hidden="true">·</span>
                  <span class="rounded bg-[color:var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--warning)]">
                    Drums only
                  </span>
                </template>
                <template v-else-if="track.emptyReason === 'meta-only'">
                  <span aria-hidden="true">·</span>
                  <span>Tempo/meta only</span>
                  <span class="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    Zero notes
                  </span>
                </template>
              </span>
            </button>
          </div>
        </section>

        <!-- Raw events -->
        <section v-if="tracks.length > 0" aria-label="Raw events" class="flex min-w-0 flex-col gap-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-mono text-sm font-semibold">
              #{{ selectedTrack + 1 }} {{ activeTrack?.name || `Track ${selectedTrack + 1}` }} — Raw Events
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                :disabled="!viewModel?.trackHasNotes"
                :aria-disabled="!viewModel?.trackHasNotes ? 'true' : undefined"
                :aria-describedby="!viewModel?.trackHasNotes ? 'empty-track-message' : undefined"
                class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-card px-3.5 py-2 text-xs font-medium transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                :aria-expanded="Boolean(showSimpleNotes && viewModel?.trackHasNotes)"
                @click="viewModel?.trackHasNotes && (showSimpleNotes = !showSimpleNotes)"
              >{{ showSimpleNotes && viewModel?.trackHasNotes ? "Hide Simple Notes" : "Simple Notes" }}</button>
              <CopyButton :text="eventListText" label="Copy events" />
            </div>
          </div>
          <div
            class="max-h-[24rem] overflow-auto rounded-[10px] bg-secondary shadow-[var(--sh-inset)]"
          >
            <table class="w-full border-collapse text-xs">
              <tbody class="divide-y divide-border/60">
                <tr v-for="row in eventRows" :key="row.key" class="align-top hover:bg-card/70">
                  <td class="px-3 py-1.5 text-right font-mono text-muted-foreground tabular-nums">
                    {{ row.tick }}
                  </td>
                  <td class="px-3 py-1.5 font-mono break-words whitespace-pre-wrap">
                    {{ row.text }}
                  </td>
                </tr>
                <tr v-if="eventRows.length === 0">
                  <td colspan="2" class="px-3 py-6 text-center text-sm text-muted-foreground">
                    This track has no events.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="hiddenEventCount > 0" class="text-xs text-muted-foreground">
            Showing the first {{ MAX_EVENT_ROWS }} events. {{ hiddenEventCount }} more are in the
            copied list.
          </p>
        </section>

        <!-- Single empty-track message (only when file has notes elsewhere) -->
        <p
          v-if="viewModel && !viewModel.trackHasNotes && viewModel.fileHasNotes"
          id="empty-track-message"
          role="status"
          aria-live="polite"
          class="rounded-[10px] border bg-secondary/60 px-4 py-3 text-sm text-muted-foreground"
        >
          {{ viewModel.emptyMessage }}
        </p>

        <!-- Simple Notes, Key Detection, Simplification, and Player (only when selected track has notes) -->
        <section
          v-if="showSimpleNotes && viewModel && viewModel.trackHasNotes"
          aria-label="Simple notes, key detection, and simplification"
          class="flex flex-col gap-5 rounded-[14px] border bg-secondary/40 p-4"
        >
          <p class="sr-only" aria-live="polite">{{ resultSummaryAnnouncement }}</p>

          <!-- 1. Simple Notes Panel -->
          <div class="flex flex-col gap-3 rounded-[10px] border bg-card p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h2 class="text-base font-semibold">Simple Notes</h2>
              <div class="flex flex-wrap items-center gap-4 text-xs">
                <label class="inline-flex min-h-[44px] cursor-pointer items-center gap-2">
                  <input
                    v-model="showOctave"
                    type="checkbox"
                    class="size-4 accent-primary"
                  />
                  <span>Show octave numbers</span>
                </label>

                <fieldset class="flex flex-wrap items-center gap-3 rounded-[8px] border bg-secondary/40 px-3 py-1.5">
                  <legend class="px-1 text-[11px] font-medium text-muted-foreground">Note layout</legend>
                  <label class="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5">
                    <input
                      v-model="noteLayout"
                      type="radio"
                      name="note-layout"
                      value="continuous"
                      class="accent-primary"
                    />
                    <span>Continuous</span>
                  </label>
                  <label class="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5">
                    <input
                      v-model="noteLayout"
                      type="radio"
                      name="note-layout"
                      value="multiline"
                      class="accent-primary"
                    />
                    <span>Multiline</span>
                  </label>
                </fieldset>

                <CopyButton
                  :text="viewModel.originalNotes.text"
                  label="Copy Notes"
                  :disabled="!viewModel.originalNotes.text"
                />
              </div>
            </div>

            <!-- Chord reducer (shown only when selected track has >= 1 chord) -->
            <div
              v-if="viewModel.chordCount > 0"
              class="flex flex-wrap items-center gap-3 rounded-[8px] border bg-secondary/40 px-3 py-2 text-xs"
            >
              <button
                type="button"
                role="switch"
                :aria-checked="reduceChordsEnabled"
                :aria-pressed="reduceChordsEnabled"
                class="inline-flex min-h-[44px] items-center rounded-[8px] border px-3 py-2 font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                :class="
                  reduceChordsEnabled
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-card text-foreground hover:bg-muted'
                "
                @click="reduceChordsEnabled = !reduceChordsEnabled"
              >
                Chords -&gt; single notes
              </button>

              <fieldset class="flex flex-wrap items-center gap-3">
                <legend class="sr-only">Keep note from chord</legend>
                <span class="font-medium text-muted-foreground">Keep:</span>
                <label class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
                  <input
                    v-model="reduceMode"
                    type="radio"
                    name="reduce-mode"
                    value="highest"
                    class="accent-primary"
                  />
                  <span>Highest</span>
                </label>
                <label class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
                  <input
                    v-model="reduceMode"
                    type="radio"
                    name="reduce-mode"
                    value="lowest"
                    class="accent-primary"
                  />
                  <span>Lowest</span>
                </label>
                <label class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
                  <input
                    v-model="reduceMode"
                    type="radio"
                    name="reduce-mode"
                    value="nearest"
                    class="accent-primary"
                  />
                  <span>Nearest</span>
                </label>
              </fieldset>

              <p
                v-if="reduceChordsEnabled"
                role="status"
                aria-live="polite"
                class="font-medium text-foreground tabular-nums"
              >
                {{ viewModel.reducedChordCount }}
                {{ viewModel.reducedChordCount === 1 ? "chord" : "chords" }} reduced to single notes
              </p>
            </div>

            <PlayableNotes
              v-if="viewModel.originalNotes.text"
              :text="viewModel.originalNotes.text"
              :active="playSource === 'originalNotes' ? playingGroup : null"
              class="max-h-72 select-text overflow-auto rounded-[8px] bg-secondary p-4 shadow-[var(--sh-inset)]"
              @seek="(i) => playNote('originalNotes', i)"
            />
            <p
              v-else
              class="rounded-[8px] bg-secondary px-3 py-3 text-sm text-muted-foreground"
            >
              {{
                viewModel.status.isDrumOnly
                  ? "This track contains only drum channel (channel 10) events."
                  : "This track has no melodic notes."
              }}
            </p>
          </div>

          <!-- 2. Key Panel -->
          <div class="flex flex-col gap-3 rounded-[10px] border bg-card p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">Key Detection</h2>
              <span
                v-if="viewModel.detectedKey"
                class="rounded-full bg-[color:var(--accent-soft)] px-2.5 py-0.5 text-xs font-medium text-primary"
              >
                {{ viewModel.detectedKey.source }}
              </span>
              <span
                v-else
                class="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
              >
                Unknown
              </span>
            </div>

            <div v-if="viewModel.detectedKey" class="flex flex-col gap-1.5 text-sm">
              <div>
                <span class="font-semibold">{{ viewModel.detectedKey.key }}</span>
                <span class="text-muted-foreground">
                  (Relative: {{ viewModel.detectedKey.relativeKey }})
                </span>
              </div>
              <div
                v-if="viewModel.detectedKey.source === 'estimated'"
                class="text-xs text-muted-foreground tabular-nums"
              >
                Confidence: {{ viewModel.detectedKey.confidence.toFixed(2) }}
              </div>
              <p v-if="viewModel.detectedKey.alternatives.length" class="text-xs text-muted-foreground">
                Alternatives:
                {{
                  viewModel.detectedKey.alternatives
                    .slice(0, 3)
                    .map((a) => a.key + " (" + a.score.toFixed(2) + ")")
                    .join(", ")
                }}
              </p>
              <p
                v-if="viewModel.detectedKey.lowConfidence"
                class="rounded-[8px] bg-[color:var(--warning-soft)] px-3 py-2 text-xs text-[color:var(--warning)]"
              >
                Low confidence estimate — verify or override the source key below.
              </p>
              <p
                v-if="viewModel.detectedKey.signatureChanged"
                class="rounded-[8px] bg-[color:var(--warning-soft)] px-3 py-2 text-xs text-[color:var(--warning)]"
              >
                Multiple key signatures found in metadata; using the first one.
              </p>
            </div>
            <p v-else class="text-sm text-muted-foreground">
              Unknown — no melodic notes on this track.
            </p>

            <div class="flex flex-col gap-1.5">
              <label for="manual-source-key" class="text-xs font-medium text-muted-foreground">
                Manual key override (Smart mode only)
              </label>
              <select
                id="manual-source-key"
                :value="manualSourceKey ?? ''"
                class="min-h-[44px] max-w-xs rounded-[8px] border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                @change="
                  (e) => {
                    const val = (e.target as HTMLSelectElement).value;
                    manualSourceKey = val || null;
                  }
                "
              >
                <option value="">Auto (detected)</option>
                <optgroup label="Major">
                  <option v-for="k in MAJOR_KEY_NAMES" :key="k" :value="k">{{ k }}</option>
                </optgroup>
                <optgroup label="Minor">
                  <option v-for="k in MINOR_KEY_NAMES" :key="k" :value="k">{{ k }}</option>
                </optgroup>
              </select>
            </div>
          </div>

          <!-- 3. Simplify to natural notes (+ Octave) Panel -->
          <div class="flex flex-col gap-3 rounded-[10px] border bg-card p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">Simplify to natural notes</h2>
              <div class="flex flex-wrap items-center gap-2">
                <CopyButton
                  :text="viewModel.simplified.text"
                  label="Copy Simplified Notes"
                  :disabled="!viewModel.simplified.text"
                />
                <button
                  type="button"
                  class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-background px-3 py-2 text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  @click="applyControlDefaults"
                >
                  Reset
                </button>
              </div>
            </div>

            <div class="flex flex-wrap items-end gap-4">
              <label class="flex flex-col gap-1 text-xs">
                <span class="font-medium text-muted-foreground">Simplification mode</span>
                <select
                  v-model="simplifyMode"
                  class="min-h-[44px] rounded-[8px] border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="smart">Smart</option>
                  <option value="lower">Lower</option>
                  <option value="higher">Higher</option>
                </select>
              </label>

              <div class="flex flex-wrap items-center gap-2">
                <div class="flex items-center gap-1" role="group" aria-label="Octave shift">
                  <button
                    type="button"
                    :disabled="!viewModel.status.hasNotes"
                    class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-secondary px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    @click="octaveSteps -= 1"
                  >
                    - Octave
                  </button>
                  <button
                    type="button"
                    :disabled="!viewModel.status.hasNotes"
                    class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-secondary px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    @click="octaveSteps = 0"
                  >
                    Default
                  </button>
                  <button
                    type="button"
                    :disabled="!viewModel.status.hasNotes"
                    class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-secondary px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    @click="octaveSteps += 1"
                  >
                    + Octave
                  </button>
                </div>
                <span class="font-mono text-xs text-muted-foreground tabular-nums">
                  {{ formatOctaveShiftLabel(octaveSteps) }}
                </span>
              </div>
            </div>

            <p class="text-xs text-muted-foreground">
              {{
                simplifyMode === "smart"
                  ? "Use the selected key, then nearby notes to choose a natural neighbour."
                  : simplifyMode === "lower"
                    ? "Move accidentals down one semitone."
                    : "Move accidentals up one semitone."
              }}
            </p>

            <div class="flex flex-col gap-2">
              <template v-if="viewModel.simplified.text">
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {{ viewModel.simplified.changedCount }} of {{ viewModel.simplified.total }} notes changed
                    (changed notes underlined)
                  </span>
                </div>
                <ul
                  v-if="viewModel.simplified.changeSummary.length"
                  aria-label="Changed notes"
                  class="flex flex-wrap gap-2 text-xs"
                >
                  <li
                    v-for="item in viewModel.simplified.changeSummary"
                    :key="item.label"
                    class="rounded border bg-secondary px-2 py-0.5 font-mono"
                  >
                    * {{ item.label }} (x{{ item.count }})
                  </li>
                </ul>
                <p v-if="viewModel.simplified.merges.length" class="text-xs text-muted-foreground">
                  Duplicate chord notes merged: {{ viewModel.simplified.merges.length }}
                </p>

                <PlayableNotes
                  :text="viewModel.simplified.text"
                  :active="playSource === 'simplified' ? playingGroup : null"
                  :changed-groups="changedGroupIndices"
                  class="max-h-72 select-text overflow-auto rounded-[8px] bg-secondary p-4 shadow-[var(--sh-inset)]"
                  @seek="(i) => playNote('simplified', i)"
                />

                <ul
                  v-if="viewModel.simplified.warnings.length > 0"
                  class="flex flex-col gap-1 rounded-[8px] bg-[color:var(--destructive-soft)] px-3 py-2 text-xs text-[color:var(--destructive)]"
                >
                  <li v-for="(w, wi) in viewModel.simplified.warnings" :key="wi">
                    Range warning at note #{{ w.index + 1 }}: MIDI pitch {{ w.original }}
                    shifted to {{ w.pitch }} (outside 0–127).
                  </li>
                </ul>

                <p
                  v-if="viewModel.status.fluteOutOfRangeCount > 0"
                  class="rounded-[8px] bg-[color:var(--warning-soft)] px-3 py-2 text-xs text-[color:var(--warning)]"
                >
                  Flute range hint: {{ viewModel.status.fluteOutOfRangeCount }}
                  {{
                    viewModel.status.fluteOutOfRangeCount === 1 ? "note is" : "notes are"
                  }}
                  outside standard concert flute range (C4–C7).
                </p>
              </template>
              <p v-else class="text-sm text-muted-foreground">No notes on this track.</p>
            </div>
          </div>

          <!-- Legend under Simple Notes and Simplify output -->
          <details class="rounded-[10px] border bg-card px-4 py-3 text-xs text-muted-foreground">
            <summary class="cursor-pointer font-semibold text-foreground focus-visible:outline-none">
              How to read this
            </summary>
            <ul class="mt-2 list-disc space-y-1.5 pl-5">
              <li>
                <code class="font-mono text-foreground">[A C]</code> = a chord: these notes start
                together. Play them together, or press "Chords -&gt; single notes" to keep one.
              </li>
              <li>
                Underlined/marked notes in the Simplify panel = notes that were changed from a
                sharp/flat to a natural note.
              </li>
              <li>
                Highlighted note = the note currently playing. Click any note to start playing from
                it.
              </li>
            </ul>
          </details>

          <!-- 4. Player Bar -->
          <FlutePlayer
            v-if="file"
            ref="flute"
            :key="fileVersion"
            v-model="playSource"
            :model="viewModel"
            :division="file.header.division"
            :tempos="playTempos"
            @group="(i) => (playingGroup = i)"
          />
        </section>
      </template>
    </div>
  </div>
</template>
