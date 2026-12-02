<script setup lang="ts">
import { computed, ref, watch } from "vue";

const props = defineProps<{
  text: string;
  active: number | null;
  changedGroups?: ReadonlySet<number>;
}>();

defineEmits<{ seek: [number] }>();

const box = ref<HTMLElement>();
const tokens = computed(() => Array.from(props.text.matchAll(/(\s*)(\[[^\]]*\]|[^\s]+)/g)));

watch(
  () => props.active,
  (i) => {
    if (i === null || !box.value) return;
    const el = box.value.querySelector<HTMLElement>('[data-index="' + i + '"]');
    if (!el) return;
    const a = el.getBoundingClientRect();
    const b = box.value.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom || a.left < b.left || a.right > b.right) {
      el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
    }
  },
  { flush: "post" },
);
</script>

<template>
  <pre ref="box" class="note-output"><template v-for="(token, i) in tokens" :key="i">{{ token[1] }}<span
    role="button"
    tabindex="0"
    :data-index="i"
    :aria-label="'Play from ' + token[2] + (changedGroups?.has(i) ? ' (simplified)' : '')"
    :aria-current="active === i ? 'true' : undefined"
    class="inline-block cursor-pointer rounded px-1 py-0.5 transition-none hover:bg-card/80 hover:outline-1 hover:outline-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    :class="{
      'underline decoration-dotted decoration-2 underline-offset-4 bg-[color:var(--accent-soft)]':
        changedGroups?.has(i) && active !== i,
      'bg-primary text-primary-foreground font-semibold outline-2 outline-offset-1 outline-foreground hover:bg-primary hover:outline-foreground':
        active === i,
      'underline decoration-dotted decoration-2 underline-offset-4':
        changedGroups?.has(i) && active === i,
    }"
    @click="$emit('seek', i)"
    @keydown.enter.prevent="$emit('seek', i)"
    @keydown.space.prevent="$emit('seek', i)"
  >{{ token[2] }}</span></template></pre>
</template>
