import { describe, expect, it } from 'vitest'
import { encodeRaster, parseRich, rasterInfo, richPlainText } from '../src/spa/knowledge/rich-format'
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5mQAAAAASUVORK5CYII='
const image={type:'image',attrs:{src:'data:image/png;base64,'+png,alt:'pixel',title:null,width:null,height:null}}
const doc=(...content:unknown[])=>JSON.stringify({type:'doc',content})
const paragraph=(...content:unknown[])=>({type:'paragraph',content})
const text=(value:string,marks?:unknown[])=>({type:'text',text:value,...(marks?{marks}:{})})
describe('Rich document allowlist',()=>{
  it('accepts known local raster and supports typography without leaking metadata to plain text',()=>{
    const source=doc(paragraph(text('Hello',[{type:'textStyle',attrs:{fontSize:'24pt',fontFamily:'Georgia'}}])),image)
    expect(parseRich(source)).not.toBeNull()
    expect(richPlainText(source).trim()).toBe('Hello')
    expect(rasterInfo(image.attrs.src)).toEqual({width:1,height:1,bytes:atob(png).length})
  })
  it('rejects external images, false MIME, malformed containers and SVG',()=>{
    for(const src of ['https://example.test/track.png','data:image/svg+xml;base64,PHN2Zy8+',image.attrs.src.replace('png','jpeg'),'data:image/png;base64,'+btoa(atob(png)+'payload')]){
      expect(parseRich(doc({...image,attrs:{...image.attrs,src}}))).toBeNull()
    }
  })
  it('rejects unsupported CSS, execution-capable links and unknown node attributes',()=>{
    for(const bad of [
      paragraph(text('x',[{type:'textStyle',attrs:{fontFamily:'Arial; background:url(https://example.test)'}}])),
      paragraph(text('x',[{type:'textStyle',attrs:{fontSize:'9999px'}}])),
      paragraph(text('x',[{type:'link',attrs:{href:'javascript:alert(1)'}}])),
      paragraph(text('x',[{type:'link',attrs:{href:'https://example.test',target:'_blank',rel:'nofollow'}}])),
      {...image,attrs:{...image.attrs,onerror:'alert(1)'}},
      {type:'script',content:[text('alert(1)')]},
    ])expect(parseRich(doc(bad))).toBeNull()
  })
  it('enforces image, document, table and nesting limits',()=>{
    expect(parseRich(doc(image,image))).not.toBeNull()
    expect(parseRich(doc(image,image,image))).toBeNull()
    expect(parseRich(doc(paragraph(text('x'.repeat(750001)))))).toBeNull()
    const cell={type:'tableCell',attrs:{colspan:1,rowspan:1,colwidth:null},content:[paragraph()]}
    const row={type:'tableRow',content:[cell]}
    expect(parseRich(doc({type:'table',content:Array.from({length:101},()=>row)}))).toBeNull()
    expect(parseRich(doc({type:'table',content:[{type:'tableRow',content:Array.from({length:101},()=>cell)}]}))).toBeNull()
    let nested:unknown=paragraph(text('x'));for(let i=0;i<42;i++)nested={type:'blockquote',content:[nested]}
    expect(parseRich(doc(nested))).toBeNull()
  })
  it('rejects SVG files before any attempt to decode',async()=>{
    await expect(encodeRaster(new File(['<svg/>'],'unsafe.svg',{type:'image/svg+xml'}))).rejects.toThrow('Choose a PNG')
  })
})
