const clamp=(value:number)=>Math.max(0,Math.min(1,value))
export function focusColors(hour:number):Record<string,string>{
  const sun=clamp((hour-6)/12), sunLift=Math.sin(Math.PI*sun)
  const moon=((((hour-18)%24)+24)%24)/12, moonLift=Math.sin(Math.PI*moon)
  const day=hour>=5&&hour<8?(hour-5)/3:hour>=8&&hour<17?1:hour>=17&&hour<20?(20-hour)/3:0
  const warm=hour>=5&&hour<8?Math.sin(Math.PI*(hour-5)/3):hour>=16&&hour<19?Math.sin(Math.PI*(hour-16)/3):0
  const night=1-day
  return {
    '--day-blend':day.toFixed(3),'--warm-blend':warm.toFixed(3),'--star-op':night.toFixed(3),
    '--firefly-op':clamp((night-.35)/.5).toFixed(3),'--shade-op':(night*.5).toFixed(3),
    '--sun-x':(8+sun*84).toFixed(2)+'%','--sun-y':(94-sunLift*70).toFixed(2)+'%','--sun-op':clamp(sunLift*6).toFixed(3),
    '--moon-x':(8+moon*84).toFixed(2)+'%','--moon-y':(94-moonLift*70).toFixed(2)+'%','--moon-op':clamp(moonLift*6).toFixed(3),
  }
}
