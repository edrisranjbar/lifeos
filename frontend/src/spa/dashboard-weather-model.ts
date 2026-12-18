export const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
export type CurrentWeather = {temperature_2m:number;weather_code?:number;is_day?:boolean|number;apparent_temperature?:number;wind_speed_10m?:number;wind_direction_10m?:number;relative_humidity_2m?:number;time?:string}
export type DaysWeather = {time:string[];weather_code?:number[];temperature_2m_max?:number[];temperature_2m_min?:number[]}
export type Marine = {current?:{sea_level_height_msl?:number;time?:string};hourly?:{time?:string[];sea_level_height_msl?:number[]}}
export type WeatherResponse = {location?:string;weather?:{current?:CurrentWeather;daily?:DaysWeather};marine?:Marine}
export function description(code?:number) {
  if(finite(code)&&code>=0&&code<=3&&Number.isInteger(code))return ['Clear sky','Mostly clear','Partly cloudy','Overcast'][code]
  if(code===undefined)return 'Weather forecast'
  if([45,48].includes(code))return 'Foggy'
  if([51,53,55,56,57].includes(code))return 'Drizzle'
  if([61,63,65,66,67,80,81,82].includes(code))return 'Rain showers'
  if([71,73,75,77,85,86].includes(code))return 'Snow'
  if([95,96,99].includes(code))return 'Thunderstorms'
  return 'Weather forecast'
}
export function windDirection(degrees?:number) {
  if(!finite(degrees))return ''
  return ['N','NE','E','SE','S','SW','W','NW'][Math.round(((degrees%360)+360)%360/45)%8]
}
export function extractForecast(response:WeatherResponse){
  const current=response.weather?.current, daily=response.weather?.daily
  if(!current||!finite(current.temperature_2m)||!Array.isArray(daily?.time)||daily.time.length<8)return null
  const days=daily.time.slice(1,8).map((key,index)=>{
    const date=new Date(key+'T12:00:00Z')
    return {date,key,code:daily.weather_code?.[index+1],high:daily.temperature_2m_max?.[index+1],low:daily.temperature_2m_min?.[index+1]}
  })
  return days.every(day=>Number.isFinite(+day.date))?{current,days}:null
}
export function extractMarine(response:WeatherResponse) {
  const current=response.marine?.current, times=response.marine?.hourly?.time, heights=response.marine?.hourly?.sea_level_height_msl
  const height=current?.sea_level_height_msl,now=current?.time
  if(!finite(height)||typeof now!=='string'||!Array.isArray(times)||!Array.isArray(heights))return null
  const nextIndex=times.findIndex(time=>time>now)
  const future=nextIndex>=0?heights[nextIndex]:null, delta=finite(future)?future-height:0
  const phase=delta>0.015?'Rising tide':delta<-0.015?'Falling tide':'Near a turn'
  let turn:null|{type:'high'|'low';time:string;sameDay:boolean}=null
  for(let i=Math.max(nextIndex,1);i<heights.length-1;i++){
    if(!finite(heights[i-1])||!finite(heights[i])||!finite(heights[i+1])||typeof times[i]!=='string')continue
    const type=heights[i]>=heights[i-1]&&heights[i]>heights[i+1]?'high':heights[i]<=heights[i-1]&&heights[i]<heights[i+1]?'low':null
    if(type){turn={type,time:times[i].slice(11,16),sameDay:times[i].slice(0,10)===now.slice(0,10)};break}
  }
  return {phase,turn,height:(height>=0?'+':'')+height.toFixed(2)}
}
