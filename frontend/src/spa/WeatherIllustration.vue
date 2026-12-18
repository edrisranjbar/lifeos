<script setup lang="ts">
import {useId} from 'vue'
withDefaults(defineProps<{code?:number;day?:boolean}>(),{day:true})
const id=useId()
const paint=(name:string)=>`url(#${id}-${name})`
const shape=(name:string)=>id+'-'+name+'-shape'
const link=(name:string)=>'#'+shape(name)
</script>
<template>
<svg class="weather-illustration" viewBox="0 0 160 145" fill="none" aria-hidden="true">
<defs>
    <radialGradient :id="id+'-sun'" cx=".3" cy=".23" r=".8"><stop stop-color="#fff1bd"/><stop offset=".4" stop-color="#f3c969"/><stop offset=".8" stop-color="#dca641"/><stop offset="1" stop-color="#b17b2d"/></radialGradient>
    <linearGradient :id="id+'-cloud'" x1="55" y1="33" x2="98" y2="114" gradientUnits="userSpaceOnUse"><stop stop-color="#fffdf5"/><stop offset=".38" stop-color="#e6ece5"/><stop offset=".72" stop-color="#b8ccc7"/><stop offset="1" stop-color="#75988f"/></linearGradient>
    <linearGradient :id="id+'-moon'" x1="76" y1="24" x2="111" y2="84" gradientUnits="userSpaceOnUse"><stop stop-color="#fff6d7"/><stop offset=".5" stop-color="#e0d6b6"/><stop offset="1" stop-color="#8c9f98"/></linearGradient>
    <linearGradient :id="id+'-shine'" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient :id="id+'-rain'" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#b3f4de"/><stop offset=".55" stop-color="#39e6ad"/><stop offset="1" stop-color="#137d65"/></linearGradient>
    <radialGradient :id="id+'-shadow'"><stop stop-color="#020c0b" stop-opacity=".32"/><stop offset="1" stop-color="#020c0b" stop-opacity="0"/></radialGradient>
  <g :id="shape('sun')"><g stroke="#d9a64c" stroke-width="5" stroke-linecap="round"><path d="M80 9v5m0 76v5M37 52h5m76 0h5M49 21l4 4m54 54 4 4m0-62-4 4M53 79l-4 4"/></g><circle cx="80" cy="52" r="31" :fill="paint('sun')"/><circle cx="80" cy="52" r="30" fill="none" stroke="#ffe4a4" stroke-opacity=".55"/><ellipse cx="69" cy="39" rx="17" ry="10" transform="rotate(-34 69 39)" :fill="paint('shine')"/><path d="M64 78c14 8 30 0 38-12" fill="none" stroke="#9c6a24" stroke-opacity=".24" stroke-width="3" stroke-linecap="round"/></g>
<g :id="shape('moon')"><path d="M94 18c-14 1-27 12-29 28-3 20 11 37 31 39 13 1 24-4 31-14-19 5-38-6-42-25-2-11 1-20 9-28Z" :fill="paint('moon')"/><path d="M86 24c-18 9-25 31-14 47" fill="none" stroke="#fffaf0" stroke-opacity=".65" stroke-width="2" stroke-linecap="round"/><g fill="#d7c79d"><path d="m48 29 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/><circle cx="122" cy="29" r="2"/><circle cx="45" cy="64" r="1.5"/></g></g>
<g :id="shape('cloud')"><path d="M42 107c-15 0-25-10-25-23 0-11 8-21 20-23 3-19 17-32 35-32 17 0 31 10 36 25 3-1 6-2 9-2 16 0 28 12 28 27 0 16-12 28-28 28Z" :fill="paint('cloud')"/><path d="M26 90c5 9 12 12 23 12h65c12 0 21-4 26-13" fill="none" stroke="#344856" stroke-opacity=".18" stroke-width="5" stroke-linecap="round"/><path d="M43 61c4-15 15-25 29-25 14 0 24 7 30 19" fill="none" stroke="#fffef6" stroke-opacity=".78" stroke-width="3" stroke-linecap="round"/><ellipse cx="39" cy="75" rx="12" ry="8" transform="rotate(-32 39 75)" :fill="paint('shine')"/><path d="M107 59c4-2 7-2 11-2 11 0 20 7 23 16" fill="none" stroke="#fffef6" stroke-opacity=".48" stroke-width="2" stroke-linecap="round"/></g>
</defs>
<ellipse cx="82" cy="133" rx="54" ry="10" :fill="paint('shadow')"/>
<g v-if="code===0" :transform="day?undefined:'translate(-9 0)'"><use :href="link(day?'sun':'moon')" /></g>
<g v-else-if="code===1 || code===2"><use transform="translate(-20 -6) scale(.83)" :href="link(day?'sun':'moon')" /><use transform="translate(5 20) scale(.9)" :href="link('cloud')" /></g>
<g v-else-if="[95,96,99].includes(code ?? -1)"><use transform="translate(0 -13)" :href="link('cloud')" /><path d="m84 88-19 27h14l-7 20 26-30H83l9-17Z" :fill="paint('sun')" stroke="#ffdd8e" stroke-width="1"/></g>
<g v-else-if="[71,73,75,77,85,86].includes(code ?? -1)"><use transform="translate(0 -16)" :href="link('cloud')" /><g stroke="#a9d9cd" stroke-width="2.5" stroke-linecap="round"><path d="M48 105v16m-7-12 14 8m-14 0 14-8M82 111v16m-7-12 14 8m-14 0 14-8M115 104v16m-7-12 14 8m-14 0 14-8"/></g></g>
<g v-else-if="[45,48].includes(code ?? -1)"><use transform="translate(0 -13)" :href="link('cloud')" /><g stroke="#8fa9aa" stroke-width="4" stroke-linecap="round"><path d="M40 110h81M52 121h57"/></g></g>
<use v-else-if="code===undefined || code<=3" :href="link('cloud')" />
<g v-else><use transform="translate(0 -16)" :href="link('cloud')" /><g :fill="paint('rain')"><path d="M46 100c0 0-10 13-10 18a6 6 0 0 0 12 0c0-5-2-18-2-18Z"/><path d="M82 105c0 0-10 13-10 18a6 6 0 0 0 12 0c0-5-2-18-2-18Z"/><path d="M118 98c0 0-10 13-10 18a6 6 0 0 0 12 0c0-5-2-18-2-18Z"/></g></g>
</svg>
</template>
