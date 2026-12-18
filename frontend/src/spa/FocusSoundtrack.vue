<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { normalizeSoundtrack, playlistIds, TRACKS, type AudioSettings } from './focus-model'
type Translator=(key:string,params?:Record<string,unknown>)=>string
const props=defineProps<{saved?:AudioSettings; t:Translator;number:(number:number)=>string}>()
const emit=defineEmits<{change:[AudioSettings]}>()
const tracks=reactive(new Map<string,{name:string;src:string}>(TRACKS.map(([id,name])=>[id,{name,src:`/assets/music/${id}.mp3`}])))
const base=normalizeSoundtrack(props.saved)
const selected=ref(base.tracks),volume=ref(base.volume),current=ref<string|null>(null),playing=ref(false),message=ref('')
const currentTrack=computed(()=>current.value?tracks.get(current.value):undefined)
const failed=new Set<string>()
let player:HTMLAudioElement|null=null,index=0,request=0,localId=0
function persist(){emit('change',{tracks:selected.value.filter(id=>playlistIds.has(id)),volume:volume.value})}
function release(){
  index++;request++
  if(player){player.onended=null;player.onerror=null;player.pause();player.removeAttribute('src');player.load();player=null}
}
function skip(id:string,attempt:number){
  if(attempt!==index||!playing.value)return
  failed.add(id)
  const next=selected.value.find(item=>!failed.has(item))
  if(next){message.value='Unavailable track skipped';start(next)}
  else{playing.value=false;message.value='Audio could not play. Check your files or connection and press Play to retry.';release()}
}
async function play(audio:HTMLAudioElement,id:string){
  const attempt=index,token=++request
  playing.value=true
  try{await audio.play()}
  catch(error){
    if(attempt!==index||token!==request||!playing.value)return
    if(error&&typeof error==='object'&&'name' in error&&error.name==='NotAllowedError'){playing.value=false;message.value='Press Play to allow audio playback.';audio.pause()}
    else skip(id,attempt)
  }
}
function start(id:string){
  release();current.value=id
  const track=tracks.get(id)
  if(!track){playing.value=false;return}
  const attempt=index,audio=new Audio(track.src)
  player=audio;audio.volume=volume.value;audio.preload='auto'
  audio.onended=()=>{
    if(attempt!==index||!playing.value)return
    const available=selected.value.filter(candidate=>!failed.has(candidate))
    if(!available.length){playing.value=false;release();return}
    message.value='';start(available[(available.indexOf(id)+1)%available.length])
  }
  audio.onerror=()=>skip(id,attempt)
  void play(audio,id)
}
function toggle(){
  if(playing.value){request++;playing.value=false;player?.pause();message.value='';return}
  if(!selected.value.length)return
  failed.clear();message.value=''
  const id=current.value&&selected.value.includes(current.value)?current.value:selected.value[0]
  if(player&&id===current.value&&!player.ended&&!player.error)void play(player,id)
  else start(id)
}
function next(){
  if(selected.value.length<2)return
  const id=selected.value[((current.value?selected.value.indexOf(current.value):-1)+1)%selected.value.length]
  failed.clear();message.value=''
  if(playing.value)start(id)
  else {release();current.value=id}
}
function applyTracks(next:string[],previous=selected.value){
  selected.value=next;failed.clear();message.value=''
  if(current.value&&!next.includes(current.value)){
    const at=previous.indexOf(current.value),wasPlaying=playing.value
    release();current.value=null;playing.value=false
    if(wasPlaying&&next.length)start(next[Math.max(0,at)%next.length])
  }
}
function select(id:string,e:Event){
  const checked=(e.target as HTMLInputElement).checked
  applyTracks(checked?[...new Set([...selected.value,id])]:selected.value.filter(item=>item!==id));persist()
}
function adjust(e:Event){volume.value=Math.max(0,Math.min(1,Number((e.target as HTMLInputElement).value)/100));if(player)player.volume=volume.value}
function addLocal(e:Event){
  const input=e.target as HTMLInputElement
  let count=0
  for(const file of input.files??[]){
    if(file.type&&!file.type.startsWith('audio/'))continue
    const id='local-'+(++localId)
    tracks.set(id,{name:file.name,src:URL.createObjectURL(file)});selected.value.push(id);count++
  }
  input.value='';failed.clear()
  message.value=count?'Local audio added for this session':'Choose audio files to add.'
  persist()
}
watch(()=>props.saved,settings=>{
  const next=normalizeSoundtrack(settings)
  const local=selected.value.filter(id=>!playlistIds.has(id))
  if(JSON.stringify(next.tracks)!==JSON.stringify(selected.value.filter(id=>playlistIds.has(id))))applyTracks([...next.tracks,...local])
  volume.value=next.volume;if(player)player.volume=volume.value
})
function clearLocal(){
  release();playing.value=false
  for(const [id,track] of tracks)if(!playlistIds.has(id)){URL.revokeObjectURL(track.src);tracks.delete(id)}
}
function pageHide(event:PageTransitionEvent){if(!event.persisted)clearLocal()}
onMounted(()=>window.addEventListener('pagehide',pageHide))
onBeforeUnmount(()=>{window.removeEventListener('pagehide',pageHide);clearLocal()})
const countText=computed(()=>props.t(selected.value.length===1?'{count} track selected':'{count} tracks selected',{count:props.number(selected.value.length)}))
const statusText=computed(()=>props.t(message.value||(playing.value?'Playing':current.value?'Paused':'Ready when you are')))
</script>
<template>
  <section class="panel sound-panel" :aria-label="t('Focus soundtrack')">
    <div class="eyebrow">{{t('YOUR FOCUS SOUNDTRACK')}}</div>
    <div class="sound-player"><strong id="soundNowPlaying" dir="auto" data-i18n-skip>{{currentTrack?.name??t('Your focus soundtrack')}}</strong><span id="soundPlaybackStatus" role="status" aria-live="polite">{{statusText}}</span></div>
    <div class="sound-playback-controls"><button id="play" type="button" :aria-label="t(playing?'Pause soundtrack':'Play soundtrack')" :disabled="!selected.length" @click="toggle">{{t(playing?'Ⅱ Pause':'▶ Play')}}</button><button id="soundNext" type="button" :aria-label="t('Play next track')" :title="t('Next track')" :disabled="selected.length<2" @click="next">{{t('Next ↦')}}</button></div>
    <details class="sound-picker"><summary><span>{{t('Choose tracks')}}</span><small id="soundSelectionCount">{{countText}}</small></summary>
      <div id="soundTracks" class="sound-track-list" role="group" :aria-label="t('Playlist tracks')">
        <label v-for="[id,track] in tracks" :key="id" class="sound-track"><input type="checkbox" :value="id" :checked="selected.includes(id)" @change="e=>select(id,e)"/><span data-i18n-skip>{{track.name}}</span><small v-if="!playlistIds.has(id)">{{t('Local')}}</small></label>
      </div>
    </details>
    <p class="sound-queue-hint" id="soundQueueHint">{{t(selected.length?'Plays in selection order · repeats continuously':'Choose tracks to build your loop')}}</p>
    <label class="sound-volume" for="soundVolume"><span>{{t('Volume')}}</span><input id="soundVolume" type="range" min="0" max="100" :value="Math.round(volume*100)" @input="adjust" @change="persist"/></label>
    <label class="upload" for="musicFile">{{t('＋ Add your own audio')}}<input type="file" id="musicFile" accept="audio/*" multiple @change="addLocal"/></label>
    <p class="sound-local-note">{{t('Local files stay in this browser session.')}}</p>
  </section>
</template>
