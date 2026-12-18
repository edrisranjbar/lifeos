import {isRoute,type RouteName} from './targets'
function frame(name:string){const element=document.getElementById(name);return element instanceof HTMLIFrameElement?element:null}
const syncTheme=(target:HTMLIFrameElement)=>{try{const root=target.contentDocument?.documentElement;if(root)root.dataset.theme=document.documentElement.dataset.theme}catch{/* Only same-origin frames participate. */}}
const isId=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=200&&!/[\x00-\x1f\x7f]/.test(value)
export function mountFrameSupport(signal:AbortSignal,navigate:(page:RouteName,params:Record<string,string>)=>void){
  const legacyRoots=new WeakMap<HTMLIFrameElement,MutationObserver>()
  const connected=new WeakSet<HTMLIFrameElement>()
  const frameTheme=new MutationObserver(()=>{for(const element of document.querySelectorAll('iframe[data-src]'))if(element instanceof HTMLIFrameElement)syncTheme(element)})
  frameTheme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
  signal.addEventListener('abort',()=>{frameTheme.disconnect();for(const element of document.querySelectorAll('iframe[data-src]'))if(element instanceof HTMLIFrameElement)legacyRoots.get(element)?.disconnect()},{once:true})
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||!event.source)return
    const payload=event.data
    if(!payload||typeof payload!=='object')return
    if(event.source===frame('calendar')?.contentWindow){
      if(payload.type==='calendar-open-card'&&isId(payload.boardId)&&isId(payload.cardId))navigate('kanban',{board:payload.boardId,card:payload.cardId})
      if(payload.type==='calendar-open-payment'&&isId(payload.occurrenceId)&&typeof payload.dueDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(payload.dueDate))navigate('finance',{payment:payload.occurrenceId,due:payload.dueDate})
    }
    if(event.source===frame('growth')?.contentWindow&&payload.type==='growth-open'&&isRoute(payload.page)&&['goals','kanban','habittify','finance'].includes(payload.page)){
      const params:Record<string,string>={}
      if(payload.page==='goals'&&isId(payload.goalId))params.goal=payload.goalId
      if(payload.page==='kanban'&&isId(payload.boardId))params.board=payload.boardId
      if(payload.page==='kanban'&&isId(payload.cardId))params.card=payload.cardId
      navigate(payload.page,params)
    }
  },{signal})
  return (name:RouteName,params:Record<string,string>)=>{
    const current=frame(name)
    if(!current||!current.dataset.src)return
    if(!connected.has(current)){
      connected.add(current)
      current.addEventListener('load',()=>{
        legacyRoots.get(current)?.disconnect()
        syncTheme(current)
        const root=current.contentDocument?.documentElement
        if(!root)return
        const observer=new MutationObserver(()=>{
          if(root.dataset.theme!==document.documentElement.dataset.theme)window.dispatchEvent(new CustomEvent('lifeos-theme-changed',{detail:root.dataset.theme}))
        })
        observer.observe(root,{attributes:true,attributeFilter:['data-theme']});legacyRoots.set(current,observer)
      },{signal})
    }
    if(!current.getAttribute('src')||Object.keys(params).length){
      const url=new URL(current.dataset.src,location.href)
      if(url.origin!==location.origin)return
      for(const [key,value] of Object.entries(params))if(isId(value))url.searchParams.set(key,value)
      if(current.src!==url.href)current.src=url.href
    }
    if(['goals','finance','growth','calendar'].includes(name))current.contentWindow?.postMessage({type:name+'-refresh'},location.origin)
  }
}
