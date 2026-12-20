import type { Point, Viewport } from './notes-model'
export type { Mode as BoardMode } from './notes-model'
export function scenePoint(e:{clientX:number;clientY:number},canvas:HTMLElement,viewport:Viewport):Point {
  const rect=canvas.getBoundingClientRect()
  return {x:(e.clientX-rect.left-viewport.x)/viewport.scale,y:(e.clientY-rect.top-viewport.y)/viewport.scale}
}
export function sceneCenter(canvas:HTMLElement,viewport:Viewport):Point {
  return {x:(canvas.clientWidth/2-viewport.x)/viewport.scale,y:(canvas.clientHeight/2-viewport.y)/viewport.scale}
}
export function releasePointer(el:Element,id:number){
  if(el.hasPointerCapture?.(id))el.releasePointerCapture(id)
}
export function strokePath(points:number[]) {
  const count=points.length/2
  if(!count)return ''
  if(count===1)return `M ${points[0]} ${points[1]} l 0.01 0`
  let path=`M ${points[0]} ${points[1]}`
  for(let i=1;i<count-1;i++){
    const offset=i*2,x=points[offset],y=points[offset+1]
    path+=` Q ${x} ${y} ${(x+points[offset+2])/2} ${(y+points[offset+3])/2}`
  }
  return path+` L ${points.at(-2)} ${points.at(-1)}`
}
