import type { JSONContent } from '@tiptap/core'

export const FONTS = ['Arial','Georgia','Times New Roman','Verdana','Courier New','Tahoma','Inter','Vazirmatn','system-ui'] as const
export const SIZES = [8,9,10,11,12,14,16,18,20,24,28,32,36,48,60,72].map(n=>n+'pt')
const MAX_IMAGE = 256 * 1024
const MAX_DIMENSION = 1600
export const MAX_RICH_BYTES = 750000
export function allowedLink(url:string) {
  try { const parsed = new URL(url); return !/[\x00-\x20\x7f]/.test(url) && /^https?:\/\//i.test(url) && (parsed.protocol === 'https:' || parsed.protocol === 'http:') }
  catch { return false }
}
export function rasterInfo(src:unknown): {bytes:number; width:number; height:number}|null {
  if(typeof src !== 'string' || src.length > Math.ceil(MAX_IMAGE/3)*4+40) return null
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src)
  if(!match || match[2].length%4) return null
  try {
    const raw=atob(match[2]); if(!raw.length || raw.length>MAX_IMAGE || btoa(raw)!==match[2])return null
    const a=Uint8Array.from(raw,c=>c.charCodeAt(0)), view=new DataView(a.buffer)
    let w=0,h=0
    if(match[1]==='png' && a.length>=33 && a[0]===137 && raw.slice(1,8)==='PNG\r\n\x1a\n' && raw.slice(12,16)==='IHDR' && raw.endsWith('\0\0\0\0IEND\xae\x42\x60\x82')){
      w=view.getUint32(16); h=view.getUint32(20)
    } else if(match[1]==='jpeg' && a[0]===255 && a[1]===216 && a[2]===255 && a[a.length-2]===255 && a[a.length-1]===217) {
      let i=2
      while(i+9<a.length && a[i]===255){
        const marker=a[i+1]; if(marker===0xff){i++;continue}
        const len=view.getUint16(i+2)
        if(len<2 || i+2+len>a.length) return null
        if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){ h=view.getUint16(i+5);w=view.getUint16(i+7);break }
        i+=2+len
      }
    } else if(match[1]==='webp' && a.length>=30 && raw.slice(0,4)==='RIFF' && raw.slice(8,12)==='WEBP' && view.getUint32(4,true)+8===a.length){
      const kind=raw.slice(12,16)
      if(kind==='VP8X'){w=1+a[24]+(a[25]<<8)+(a[26]<<16);h=1+a[27]+(a[28]<<8)+(a[29]<<16)}
      else if(kind==='VP8 ' && a[23]===157 && a[24]===1 && a[25]===42){w=view.getUint16(26,true)&0x3fff;h=view.getUint16(28,true)&0x3fff}
      else if(kind==='VP8L' && a[20]===47){const bits=view.getUint32(21,true);w=1+(bits&0x3fff);h=1+((bits>>>14)&0x3fff)}
    }
    return w>0&&h>0&&w<=MAX_DIMENSION&&h<=MAX_DIMENSION?{bytes:a.length,width:w,height:h}:null
  } catch{return null}
}
const object = (v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)
const integer=(v:unknown,min:number,max:number)=>Number.isInteger(v)&&Number(v)>=min&&Number(v)<=max
const bounded=(v:unknown,max:number)=>typeof v==='string'&&v.length<=max&&!v.includes('\0')
const keys=(v:Record<string,unknown>,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k))
export function parseRich(source:string):JSONContent|null{
  if(new TextEncoder().encode(source).length>MAX_RICH_BYTES)return null
  let value:unknown; try{value=JSON.parse(source)}catch{return null}
  let count=0,images=0,imageBytes=0
  const attrs=(type:string,a:unknown,mark=false):boolean=>{
    if(a===undefined)return !['image','link'].includes(type)
    if(!object(a))return false
    const nullable=(k:string,check:(v:unknown)=>boolean)=>a[k]==null||check(a[k])
    const only=(...allowed:string[])=>keys(a,allowed)
    if(mark&&type==='textStyle')return only('fontFamily','fontSize')&&nullable('fontFamily',v=>FONTS.includes(v as typeof FONTS[number]))&&nullable('fontSize',v=>SIZES.includes(v as string))
    if(mark&&type==='link')return only('href','target','rel','class','title')&&typeof a.href==='string'&&a.href.length<=2048&&allowedLink(a.href)&&nullable('target',v=>v==='_blank')&&nullable('class',v=>v===null)&&nullable('title',v=>bounded(v,500))&&nullable('rel',v=>typeof v==='string'&&v.split(/\s+/).every(t=>['noopener','noreferrer','nofollow'].includes(t)))&&(a.target!=='_blank'||typeof a.rel==='string'&&a.rel.split(/\s+/).includes('noopener')&&a.rel.split(/\s+/).includes('noreferrer'))
    if(type==='heading')return only('level')&&integer(a.level,1,6)
    if(type==='orderedList')return only('start','type')&&nullable('start',v=>integer(v,1,9999999))&&nullable('type',v=>typeof v==='string'&&['1','a','A','i','I'].includes(v))
    if(type==='taskItem')return only('checked')&&nullable('checked',v=>typeof v==='boolean')
    if(type==='codeBlock')return only('language')&&nullable('language',v=>bounded(v,50))
    if(type==='tableCell'||type==='tableHeader')return only('colspan','rowspan','colwidth','align')&&nullable('align',v=>typeof v==='string'&&['left','right','center'].includes(v))&&nullable('colspan',v=>integer(v,1,100))&&nullable('rowspan',v=>integer(v,1,100))&&nullable('colwidth',v=>Array.isArray(v)&&v.length===Number(a.colspan??1)&&v.every(n=>integer(n,1,5000)))
    if(type==='image'){
      const info=rasterInfo(a.src)
      if(!info||!only('src','alt','title','width','height')||!nullable('alt',v=>bounded(v,500))||!nullable('title',v=>bounded(v,500))||!nullable('width',v=>integer(v,1,1600))||!nullable('height',v=>integer(v,1,1600)))return false
      images++;imageBytes+=info.bytes;return images<=2&&imageBytes<=2*MAX_IMAGE
    }
    return only()
  }
  const node=(v:unknown,depth:number):boolean=>{
    if(!object(v)||depth>40||++count>10000||!keys(v,['type','attrs','content','text','marks'])||typeof v.type!=='string')return false
    if(!['doc','paragraph','text','heading','bulletList','orderedList','listItem','taskList','taskItem','blockquote','codeBlock','hardBreak','horizontalRule','table','tableRow','tableHeader','tableCell','image'].includes(v.type)||!attrs(v.type,v.attrs))return false
    if(v.type==='text'?typeof v.text!=='string'||!v.text.length||v.text.includes('\0'):v.text!==undefined)return false
    if(v.marks!==undefined&&(!['text','hardBreak'].includes(v.type)||!Array.isArray(v.marks)||v.marks.length>8||new Set(v.marks.map(m=>object(m)?m.type:null)).size!==v.marks.length||!v.marks.every(m=>object(m)&&keys(m,['type','attrs'])&&typeof m.type==='string'&&['bold','italic','strike','code','underline','link','textStyle'].includes(m.type)&&attrs(m.type,m.attrs,true))))return false
    const blocks=['paragraph','heading','bulletList','orderedList','taskList','blockquote','codeBlock','horizontalRule','table','image']
    const permitted:Record<string,string[]>={doc:blocks,paragraph:['text','hardBreak'],heading:['text','hardBreak'],bulletList:['listItem'],orderedList:['listItem'],taskList:['taskItem'],listItem:blocks,taskItem:blocks,blockquote:blocks,codeBlock:['text'],table:['tableRow'],tableRow:['tableHeader','tableCell'],tableHeader:blocks,tableCell:blocks}
    const required=['doc','bulletList','orderedList','taskList','listItem','taskItem','blockquote','table','tableRow','tableHeader','tableCell'].includes(v.type)
    if(v.content===undefined)return !required
    if(!Array.isArray(v.content)||(required&&!v.content.length))return false
    if(v.type==='table'&&v.content.length>100)return false
    if(v.type==='tableRow'&&(v.content.length>100||v.content.reduce((n,c)=>n+(object(c)&&object(c.attrs)?Number(c.attrs.colspan??1):1),0)>100))return false
    return v.content.every(c=>object(c)&&typeof c.type==='string'&&(permitted[v.type as string]??[]).includes(c.type)&&!(v.type==='codeBlock'&&c.marks!==undefined)&&node(c,depth+1))
  }
  return object(value)&&value.type==='doc'&&Array.isArray(value.content)&&node(value,0)?value as JSONContent:null
}
export function richPlainText(source:string):string{
  const doc=parseRich(source)
  if(!doc)return ''
  function walk(node:JSONContent):string {return node.text??(node.content??[]).map(walk).join(['doc','table','tableRow','bulletList','orderedList','taskList','listItem','taskItem'].includes(node.type??'')?'\n':'')}
  return walk(doc)
}
export async function encodeRaster(file:File):Promise<string>{
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>12*1024*1024)throw Error('Choose a PNG, JPEG or WebP image under 12 MB.')
  // Check only the local file header before decoding. Re-encode every
  // image from pixels to strip EXIF, location and other application metadata.
  const signature=await new Promise<Uint8Array>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror=()=>reject(Error('Unable to read image.'))
    reader.readAsArrayBuffer(file.slice(0,12))
  })
  const sig=String.fromCharCode(...signature)
  if(!(file.type==='image/png'&&sig.slice(1,4)==='PNG'||file.type==='image/jpeg'&&signature[0]===255&&signature[1]===216||file.type==='image/webp'&&sig.startsWith('RIFF')&&sig.slice(8,12)==='WEBP'))throw Error('Choose a valid PNG, JPEG or WebP image.')
  const bitmap=await createImageBitmap(file)
  try {
    if(bitmap.width*bitmap.height>40000000)throw Error('Image is too large.')
    const canvas=document.createElement('canvas'), scale=Math.min(1,MAX_DIMENSION/bitmap.width,MAX_DIMENSION/bitmap.height)
    let w=Math.max(1,Math.round(bitmap.width*scale)),h=Math.max(1,Math.round(bitmap.height*scale))
    for(let i=0;i<8;i++){
      canvas.width=w;canvas.height=h
      const ctx=canvas.getContext('2d');if(!ctx)break
      ctx.drawImage(bitmap,0,0,w,h)
      const src=canvas.toDataURL('image/webp',.8-i*.05)
      if(rasterInfo(src))return src
      w=Math.max(1,Math.floor(w*.75));h=Math.max(1,Math.floor(h*.75))
    }
    throw Error('Image could not be compressed to 256 KB.')
  } finally {bitmap.close()}
}
