<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { buildSchedule } from "../../utils/playback-schedule";
import { createPlayer, type PlayerState } from "../../utils/flute-synth";
import type { buildInspectorViewModel } from "../../tools/midi-inspector/view-model";
import type { MidiDivision, TempoChange } from "../../tools/midi-inspector";

const props = defineProps<{
  model: ReturnType<typeof buildInspectorViewModel>;
  division: MidiDivision;
  tempos: TempoChange[];
}>();

const source = defineModel<"originalNotes" | "simplified">({ required: true });
const emit = defineEmits<{ group: [number | null] }>();

const rhythm = ref<"even" | "rhythm">("rhythm");
const bpm = ref(90);
const speed = ref(1);
const volume = ref(0.7);
const loop = ref(false);
const available = ref(false);
const message = ref("");
const elapsed = ref(0);
const state = ref<PlayerState>("idle");
let active: number | null = null;

const engine = createPlayer({
  audioContext: () => new AudioContext(),
  rafProvider: {
    request: (cb) =>
      requestAnimationFrame((t) => {
        cb(t);
        elapsed.value = engine.elapsed();
      }),
    cancel: (id) => {
      if (id) cancelAnimationFrame(id);
    },
  },
});

engine.onGroupChange((i) => {
  active = i;
  emit("group", i);
});
engine.onStateChange((s) => {
  state.value = s;
  elapsed.value = engine.elapsed();
});

const schedule = computed(() =>
  buildSchedule(props.model.groups, props.model[source.value].pitches, {
    division: props.division,
    tempoMap: props.tempos,
    mode: rhythm.value,
    bpm: Math.max(30, Math.min(240, Number(bpm.value) || 90)),
    speed: speed.value,
  }),
);

watch(
  schedule,
  (s) => {
    const playing = state.value === "playing";
    const i = active;
    engine.load(s);
    if (playing) void play(i ?? undefined);
  },
  { immediate: true },
);

async function play(i?: number) {
  if (!available.value || !schedule.value.events.length) return;
  try {
    await engine.play(i);
    message.value = "";
  } catch {
    engine.stop();
    message.value = "Audio could not start.";
  }
}

function stop() {
  engine.stop();
  elapsed.value = 0;
}

watch(source, stop, { flush: "sync" });
watch(volume, (v) => engine.setVolume(v));
watch(loop, (v) => engine.setLoop(v));

function onVisibility() {
  if (document.hidden) stop();
}
function onPageHide(event: PageTransitionEvent) {
  if (event.persisted) stop();
  else dispose();
}
onMounted(() => {
  available.value = typeof AudioContext !== "undefined";
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onPageHide);
});

function dispose() {
  engine.dispose();
}

onUnmounted(() => {
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("pagehide", onPageHide);
  dispose();
});

defineExpose({ play, stop });
</script>

<template>
  <section
    aria-label="Flute player"
    class="rounded-[12px] border bg-card p-4 shadow-[var(--sh-sm)] max-md:sticky max-md:bottom-2 max-md:z-20"
  >
    <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b">
      <h2 class="text-sm font-semibold">Flute Player</h2>
      <div class="flex flex-wrap items-center gap-3 text-xs">
        <span class="font-mono tabular-nums text-foreground">
          {{ elapsed.toFixed(1) }} / {{ schedule.totalSec.toFixed(1) }} s
        </span>
        <span aria-live="polite" class="text-muted-foreground">
          {{
            !available
              ? "Web Audio unavailable in this browser."
              : !schedule.events.length
                ? "No notes to play."
                : message || state[0].toUpperCase() + state.slice(1)
          }}
        </span>
      </div>
    </div>

    <div
      v-if="!available"
      class="mt-3 rounded-[8px] bg-[color:var(--warning-soft)] px-3 py-2 text-xs text-[color:var(--warning)]"
    >
      Audio playback is unavailable because this browser does not expose Web Audio (`AudioContext`).
    </div>

    <fieldset
      class="mt-3 flex flex-col gap-3 text-xs"
      :disabled="!available || !schedule.events.length"
    >
      <legend class="sr-only">Player controls</legend>

      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          :aria-pressed="state === 'playing'"
          class="inline-flex min-h-[44px] items-center justify-center rounded-[8px] bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          @click="state === 'playing' ? engine.pause() : play()"
        >
          {{ state === "playing" ? "Pause" : "Play" }}
        </button>
        <button
          type="button"
          class="inline-flex min-h-[44px] items-center justify-center rounded-[8px] border bg-secondary px-4 py-2 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          @click="stop"
        >
          Stop
        </button>
        <label class="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[8px] border bg-background px-3 py-2">
          <input v-model="loop" type="checkbox" class="size-4 accent-primary" />
          <span>Loop</span>
        </label>
      </div>

      <div class="flex flex-wrap items-start gap-4">
        <fieldset class="flex flex-wrap items-center gap-3 rounded-[8px] border bg-secondary/40 px-3 py-2">
          <legend class="px-1 text-[11px] font-medium text-muted-foreground">Play from</legend>
          <label class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
            <input v-model="source" type="radio" value="simplified" class="accent-primary" />
            <span>Simplified notes</span>
          </label>
          <label class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
            <input v-model="source" type="radio" value="originalNotes" class="accent-primary" />
            <span>Simple Notes</span>
          </label>
        </fieldset>

        <fieldset class="flex flex-wrap items-center gap-3 rounded-[8px] border bg-secondary/40 px-3 py-2">
          <legend class="px-1 text-[11px] font-medium text-muted-foreground">Timing</legend>
          <label class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
            <input v-model="rhythm" type="radio" value="rhythm" class="accent-primary" />
            <span>Original rhythm</span>
          </label>
          <label class="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5">
            <input v-model="rhythm" type="radio" value="even" class="accent-primary" />
            <span>Even steps</span>
          </label>
        </fieldset>
      </div>

      <div class="flex flex-wrap items-center gap-4">
        <label class="inline-flex min-h-[44px] items-center gap-2">
          <span class="font-medium text-muted-foreground">BPM</span>
          <input
            v-model.number="bpm"
            type="number"
            min="30"
            max="240"
            :disabled="rhythm !== 'even'"
            class="min-h-[36px] w-20 rounded-[8px] border bg-background px-2.5 py-1 font-mono tabular-nums disabled:cursor-not-allowed disabled:opacity-45"
          />
        </label>

        <label class="inline-flex min-h-[44px] items-center gap-2">
          <span class="font-medium text-muted-foreground tabular-nums">
            Speed {{ Math.round(speed * 100) }}%
          </span>
          <input
            v-model.number="speed"
            type="range"
            min="0.25"
            max="1.5"
            step="0.05"
            class="accent-primary"
          />
        </label>

        <label class="inline-flex min-h-[44px] items-center gap-2">
          <span class="font-medium text-muted-foreground">Volume</span>
          <input
            v-model.number="volume"
            type="range"
            min="0"
            max="1"
            step="0.01"
            class="accent-primary"
          />
        </label>
      </div>

      <p
        v-if="schedule.skipped.length"
        class="rounded-[8px] bg-[color:var(--warning-soft)] px-3 py-1.5 text-xs text-[color:var(--warning)]"
      >
        {{ schedule.skipped.length }} out-of-range
        {{ schedule.skipped.length === 1 ? "pitch" : "pitches" }} skipped from playback.
      </p>
    </fieldset>
  </section>
</template>
