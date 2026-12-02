<script setup lang="ts">
import {computed,ref,watch} from "vue";
const props=defineProps<{text:string;active:number|null}>();
defineEmits<{seek:[number]}>();
const box=ref<HTMLElement>();
const tokens=computed(()=>Array.from(props.text.matchAll(/(\s*)(\[[^\]]*\]|[^\s]+)/g)));
watch(()=>props.active,i=>{
  if(i===null || !box.value)return;
  const el=box.value.querySelector<HTMLElement>('[data-index="'+i+'"]');
  if(!el)return;
  const a=el.getBoundingClientRect(), b=box.value.getBoundingClientRect();
  if(a.top<b.top || a.bottom>b.bottom || a.left<b.left || a.right>b.right)
    el.scrollIntoView({block:"nearest",inline:"nearest",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
},{flush:"post"});
</script>
<template><pre ref="box"><template v-for="(token,i) in tokens" :key="i">{{ token[1] }}<span role="button" tabindex="0" :data-index="i" :aria-current="active===i?'true':undefined" :class="{'bg-primary text-primary-foreground underline outline':active===i}" @click="$emit('seek',i)" @keydown.enter.prevent="$emit('seek',i)" @keydown.space.prevent="$emit('seek',i)">{{ token[2] }}</span></template></pre></template>
