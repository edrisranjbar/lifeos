<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import WeatherIllustration from './WeatherIllustration.vue'
import {description,extractForecast,extractMarine,finite,windDirection,type WeatherResponse} from './dashboard-weather-model'

const props=withDefaults(defineProps<{active?:boolean}>(),{active:true})
const i18n=(window as unknown as {lifeOsI18n:{
  t:(key:string,params?:Record<string,string|number>)=>string
  number:(number:number)=>string
  digits:(text:string)=>string
  locale:()=>string
  date:(date:Date,options:Intl.DateTimeFormatOptions)=>string
}}).lifeOsI18n
const {t,number,digits}=i18n
const degrees=(n:number)=>t('{value}°C',{value:number(Math.round(n))})
const button=ref<HTMLButtonElement>()
const dialog=ref<HTMLDialogElement>()
const weather=shallowRef<ReturnType<typeof extractForecast>>()
const tide=shallowRef<ReturnType<typeof extractMarine>>()
const label=ref('')
const busy=ref(true)
const location=computed(()=>t(label.value||'Local forecast'))
const current=computed(()=>weather.value?.current)
const condition=computed(()=>current.value?t(description(current.value.weather_code)):t(weather.value===null?'Weather unavailable':'Loading forecast'))
const hours=computed(()=>{
  const row=current.value
  return !row?t(weather.value===null?'Local forecast unavailable':'Loading local forecast'):t('Updated {time} · local time',{time:digits(row.time?.slice(11,16)||'—')})
})
const wind=computed(()=>{
  const row=current.value
  if(!finite(row?.wind_speed_10m))return '—'
  const dir=windDirection(row.wind_direction_10m)
  return (t('{speed} km/h',{speed:number(Math.round(row.wind_speed_10m))})+' '+(dir?t(dir):'')).trim()
})
const days=computed(()=>{
  const names=new Intl.DateTimeFormat(i18n.locale(),{weekday:'short',timeZone:'UTC'})
  return weather.value?.days.map(day=>{
    const name=names.format(day.date),date=i18n.date(day.date,{month:'short',day:'numeric',timeZone:'UTC'})
    const high=finite(day.high)?number(Math.round(day.high))+'°':'—',low=finite(day.low)?number(Math.round(day.low))+'°':'—'
    const aria=t('{day}, {date}: {condition}, high {high}, low {low}',{day:name,date,condition:t(description(day.code)),high,low})
    return {...day,name,date,high,low,aria}
  })
})
const marineDetail=computed(()=>{
  if(!tide.value)return t(tide.value===null?'Try again shortly':'Near Qeshm · above mean sea level')
  const {turn,height}=tide.value
  const level=t('{height} m vs mean sea level',{height:digits(height)})
  if(!turn)return level
  const key=turn.type==='high'?(turn.sameDay?'Next high {time}':'Next high tomorrow {time}'):(turn.sameDay?'Next low {time}':'Next low tomorrow {time}')
  return t(key,{time:digits(turn.time)})+' · '+level
})
let refreshTime=0
let request:AbortController|undefined
let interval:ReturnType<typeof setInterval>|undefined
let timeout:ReturnType<typeof setTimeout>|undefined
const lifetime=new AbortController()
async function refresh(){
  if(!props.active||request||lifetime.signal.aborted||(refreshTime&&Date.now()-refreshTime<15*60*1000))return
  const controller=new AbortController()
  request=controller;refreshTime=Date.now();busy.value=true
  timeout=setTimeout(()=>controller.abort(),16000)
  try{
    const response=await fetch('/weather.php',{headers:{Accept:'application/json'},signal:controller.signal})
    if(!response.ok)throw Error('Weather unavailable')
    const data=await response.json() as WeatherResponse
    if(lifetime.signal.aborted)return
    if(typeof data?.location==='string')label.value=data.location
    weather.value=extractForecast(data||{});tide.value=extractMarine(data||{})
  }catch{if(!lifetime.signal.aborted){weather.value=null;tide.value=null}}
  finally{clearTimeout(timeout);request=undefined;if(!lifetime.signal.aborted)busy.value=false}
}
function open(){
  if(!props.active||!dialog.value||dialog.value.open)return
  dialog.value.showModal()
  document.documentElement.classList.add('weather-modal-open')
  void refresh()
}
function closed(){
  document.documentElement.classList.remove('weather-modal-open')
  if(props.active&&!lifetime.signal.aborted)button.value?.focus()
}
function close(){if(dialog.value?.open)dialog.value.close()}
function visible(){if(!document.hidden)void refresh()}
onMounted(()=>{
  window.addEventListener('focus',refresh,{signal:lifetime.signal})
  document.addEventListener('visibilitychange',visible,{signal:lifetime.signal})
  interval=setInterval(visible,60000)
  void refresh()
})
watch(()=>props.active,active=>{if(active)void refresh();else close()})
onBeforeUnmount(()=>{lifetime.abort();request?.abort();clearTimeout(timeout);clearInterval(interval);close();closed()})
defineExpose({refresh})
</script>
<template>
<button ref="button" type="button" class="weather-peek" id="weather-open" aria-haspopup="dialog" aria-controls="weather-dialog" @click="open">
  <span id="weather-peek-icon" aria-hidden="true"><WeatherIllustration v-if="current" :code="current.weather_code" :day="!!current.is_day" /></span><span class="weather-peek-copy"><strong><span id="weather-peek-location">{{ location }}</span><span id="weather-peek-temperature">{{ current?degrees(current.temperature_2m):'—°C' }}</span></strong><span id="weather-peek-condition">{{ condition }}</span></span><span class="weather-peek-arrow" aria-hidden="true">↗</span>
</button>
<dialog ref="dialog" class="weather-dialog" id="weather-dialog" aria-labelledby="kish-weather-title" @close="closed">
  <div class="weather-dialog-toolbar"><span>{{ t('Weather forecast') }}</span><button type="button" id="weather-close" autofocus :aria-label="t('Close weather forecast')" @click="close">×</button></div>
  <section class="kish-weather dash-card" id="kish-weather" aria-labelledby="kish-weather-title" :aria-busy="busy">
    <div class="kish-weather-glow" aria-hidden="true"></div>
    <div class="kish-weather-header"><div><span class="card-kicker">{{ t('LOCAL WEATHER') }}</span><h2 id="kish-weather-title">{{ location }}</h2></div><span class="kish-weather-live" id="kish-weather-status"><i v-if="weather!==null"></i> {{ weather?t('Live forecast'):condition }}</span></div>
    <div class="kish-weather-main"><div class="kish-weather-now">
      <div class="kish-weather-icon" id="kish-weather-icon" aria-hidden="true"><WeatherIllustration v-if="current" :code="current.weather_code" :day="!!current.is_day" /></div><div><div class="kish-weather-temperature" id="kish-weather-temperature">{{ current?number(Math.round(current.temperature_2m)):'—' }}<small>°C</small></div><p id="kish-weather-condition">{{ current?condition:t(weather===null?'Forecast temporarily unavailable':'Fetching current conditions…') }}</p></div>
    </div><div class="kish-weather-details"><div><span>{{ t('FEELS LIKE') }}</span><strong id="kish-weather-feels">{{ finite(current?.apparent_temperature)?degrees(current.apparent_temperature):'—' }}</strong></div><div><span>{{ t('WIND') }}</span><strong id="kish-weather-wind">{{ wind }}</strong></div><div><span>{{ t('HUMIDITY') }}</span><strong id="kish-weather-humidity">{{ finite(current?.relative_humidity_2m)?t('{value}%',{value:number(Math.round(current.relative_humidity_2m))}):'—' }}</strong></div></div></div>
    <div class="kish-weather-bottom"><div class="kish-weather-tide"><div class="kish-tide-icon" aria-hidden="true">≈</div><div><span class="kish-weather-label">{{ t('SEA LEVEL · MODELED TIDE') }}</span><strong id="kish-tide-state">{{ tide?t(tide.phase):t(tide===null?'Tide estimate unavailable':'Loading sea conditions…') }}</strong><small id="kish-tide-detail">{{ marineDetail }}</small></div></div>
      <div class="kish-weather-forecast" id="kish-weather-forecast" :aria-label="t('Next seven days forecast')"><span class="kish-weather-label">{{ t('NEXT 7 DAYS') }}</span><div class="kish-forecast-days">
        <div v-for="day in days" :key="day.key" class="kish-forecast-day" :aria-label="day.aria"><span>{{ day.name }}<small class="kish-forecast-date">{{ day.date }}</small></span><WeatherIllustration :code="day.code" /><strong>{{ day.high }} <small>{{ day.low }}</small></strong></div>
        <span v-if="!days">{{ t(weather===null?'7-day forecast unavailable':'Loading forecast…') }}</span>
      </div></div>
    </div>
    <div class="kish-weather-footer"><span id="kish-weather-updated">{{ hours }}</span><span>{{ t('Coastal tide estimate; not for navigation') }} · <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> / <a href="https://open-meteo.com/en/docs/marine-weather-api" target="_blank" rel="noopener noreferrer">DWD</a></span></div>
  </section>
</dialog>
</template>
