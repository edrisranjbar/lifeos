import { Mark, Node, mergeAttributes } from '@tiptap/core'
import { FONTS, SIZES, rasterInfo } from './rich-format'

const font = (value:unknown)=>typeof value==='string'&&FONTS.includes(value as typeof FONTS[number])?value:null
const size = (value:unknown)=>typeof value==='string'&&SIZES.includes(value)?value:null
const dimension = (value:unknown)=>Number.isInteger(Number(value))&&Number(value)>=1&&Number(value)<=1600?Number(value):null

// Narrow schema: only the permitted style properties can be parsed or rendered.
export const SafeTextStyle = Mark.create({
  name:'textStyle',
  addAttributes(){return {
    fontFamily:{default:null,parseHTML:el=>font(el.style.fontFamily.replace(/^['"]|['"]$/g,'')),renderHTML:attrs=>font(attrs.fontFamily)?{style:'font-family: '+attrs.fontFamily}:{}},
    fontSize:{default:null,parseHTML:el=>size(el.style.fontSize),renderHTML:attrs=>size(attrs.fontSize)?{style:'font-size: '+attrs.fontSize}:{}}
  }},
  parseHTML(){return [{tag:'span[style]',getAttrs:el=>font(el.style.fontFamily.replace(/^['"]|['"]$/g,''))||size(el.style.fontSize)?null:false}]},
  renderHTML({HTMLAttributes}){return ['span',mergeAttributes(HTMLAttributes),0]},
})

// Local-raster-only block image. No external URL can be parsed or rendered.
export const SafeImage = Node.create({
  name:'image',group:'block',atom:true,draggable:true,
  addAttributes(){return {
    src:{default:null,parseHTML:el=>rasterInfo(el.getAttribute('src'))?el.getAttribute('src'):null},
    alt:{default:null,parseHTML:el=>el.getAttribute('alt')?.slice(0,500)??null},
    title:{default:null,parseHTML:el=>el.getAttribute('title')?.slice(0,500)??null},
    width:{default:null,parseHTML:el=>dimension(el.getAttribute('width'))},
    height:{default:null,parseHTML:el=>dimension(el.getAttribute('height'))},
  }},
  parseHTML(){return [{tag:'img[src]',getAttrs:el=>rasterInfo(el.getAttribute('src'))?null:false}]},
  renderHTML({node}){
    if(!rasterInfo(node.attrs.src))return ['span',{'aria-label':'Unsupported image'}]
    const attributes:Record<string,string|number>={src:node.attrs.src}
    for(const k of ['alt','title'])if(typeof node.attrs[k]==='string')attributes[k]=node.attrs[k].slice(0,500)
    for(const k of ['width','height']){const d=dimension(node.attrs[k]);if(d)attributes[k]=d}
    return ['img',attributes]
  },
})
