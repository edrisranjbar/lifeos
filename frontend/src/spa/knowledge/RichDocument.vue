<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Editor, EditorContent } from '@tiptap/vue-3'
import type { Editor as CoreEditor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import { SafeImage, SafeTextStyle } from './rich-extensions'
import { allowedLink, encodeRaster, FONTS, SIZES, parseRich, richPlainText } from './rich-format'
import { noteDirection } from './markdown'

const props = defineProps<{body:string; inputId?:string; format?:'markdown'|'rich'; label:string; active:boolean; t:(key:string)=>string}>()
type OutlineEntry = {position:number; level:number; label:string}
const emit = defineEmits<{change:[rich:string]; text:[plain:string]; outline:[headings:OutlineEntry[]]; save:[]; error:[message:string]}>()
const editor = shallowRef<Editor>()
const transaction = ref(0)
let lastSource = props.body
let lastFormat = props.format
let lastValid = ''
let adopting = false
let valid = false

// Legacy Markdown treats raw HTML as literal text. Keep that contract;
// code fences and inline code already preserve literal text.
function safeMarkdownSource(source:string) {
  const tokens = /(^[ \t]*\x60{3,}[\s\S]*?^[ \t]*\x60{3,}[^\n]*$)|(\x60+[^\x60\n]*?\x60+)|(<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*?)?\s*\/?>|<!--[\s\S]*?-->)|(!\[)/gm
  return source.replace(tokens, (full, fence, inline, tag, image) =>
    fence || inline ? full : image ? '\\![' : !tag ? full : tag.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'))
}
function syncText(instance:CoreEditor) {
  emit('text',instance.getText({blockSeparator:'\n'}))
  const headings:OutlineEntry[] = []
  instance.state.doc.descendants((node,position)=>{
    if(node.type.name === 'heading' && node.textContent.trim()){
      headings.push({position,level:Number(node.attrs.level)||1,label:node.textContent})
    }
  })
  emit('outline',headings)
}
function adopt() {
  const source=props.body
  const instance = editor.value
  if (!instance || valid && source === lastSource && props.format===lastFormat) return
  adopting = true
  try {
    if(props.format==='rich'){const parsed=parseRich(source); if(!parsed)throw Error('Invalid document'); instance.commands.setContent(parsed,{emitUpdate:false,errorOnInvalidContent:true})}
    else instance.commands.setContent(safeMarkdownSource(source), {contentType:'markdown',emitUpdate:false})
    lastFormat=props.format
    lastValid=JSON.stringify(instance.getJSON())
    lastSource = source
    valid=true
    instance.setEditable(props.active,false)
    syncText(instance)
  } catch {valid=false;lastValid='';instance.setEditable(false,false);instance.commands.clearContent(false);syncText(instance);emit('error',props.t('Unable to load workspace data.'))} finally { adopting = false }
}
onMounted(() => {
  try {
    const content=props.format==='rich'?parseRich(props.body):safeMarkdownSource(props.body)
    if(content===null)throw Error('Invalid document')
    const instance = new Editor({
      extensions:[StarterKit.configure({
        link:{openOnClick:false,autolink:false,linkOnPaste:true,
          isAllowedUri:(url,ctx)=>ctx.defaultValidate(url) && allowedLink(url)},
      }), Markdown.configure({markedOptions:{gfm:true,breaks:true}}),
        TaskList, TaskItem.configure({nested:true,onReadOnlyChecked:()=>false}), TableKit.configure({table:{resizable:false}}),SafeTextStyle,SafeImage],
      content, ...(props.format==='rich'?{}:{contentType:'markdown' as const}),enableContentCheck:true,
      onContentError:({error})=>{throw error},
      editable:props.active,
      editorProps:{
        attributes:{id:props.inputId??'notepadInput',role:'textbox','aria-multiline':'true','aria-label':props.label,
          spellcheck:'true',dir:noteDirection(props.format==='rich'?richPlainText(props.body):props.body)},
      },
      onTransaction:()=>{transaction.value++},
      onUpdate:({editor:current})=>{
        if(adopting || !valid || !props.active || !current.isEditable) return
        const json=JSON.stringify(current.getJSON())
        if(!parseRich(json)){
          if(lastValid){adopting=true;try{current.commands.setContent(JSON.parse(lastValid),{emitUpdate:false})}finally{adopting=false}}
          emit('error',props.t('This change exceeds the document limits or contains unsupported content.'));return
        }
        if(json!==lastValid){lastValid=json;lastSource=json;lastFormat='rich';emit('change',json)}
        syncText(current)
      },
      onBlur:()=>emit('save'),
    })
    editor.value = instance
    valid=true
    lastValid=JSON.stringify(instance.getJSON())
    syncText(instance)
  } catch {
    emit('error',props.t('Unable to load workspace data.'))
  }
})
watch(()=>[props.body,props.format],adopt)
watch(()=>props.active,value=>editor.value?.setEditable(valid&&value,false))
watch(()=>props.label,value=>{
  if(editor.value)editor.value.view.dom.setAttribute('aria-label',value)
})
watch(()=>props.body,source=>{
  const instance=editor.value
  if(instance)instance.view.dom.dir=noteDirection(props.format==='rich'?richPlainText(source):source)
})
onBeforeUnmount(()=>editor.value?.destroy())
function focus(){if(valid)editor.value?.commands.focus(undefined,{scrollIntoView:false})}
function format(kind:string){
  const e=editor.value
  if(!e || !valid || !props.active || !e.isEditable) return
  const chain=e.chain().focus(undefined,{scrollIntoView:false})
  switch(kind){
    case 'undo': return chain.undo().run()
    case 'redo': return chain.redo().run()
    case 'bold': return chain.toggleBold().run()
    case 'italic': return chain.toggleItalic().run()
    case 'strike': return chain.toggleStrike().run()
    case 'heading': return chain.toggleHeading({level:2}).run()
    case 'quote': return chain.toggleBlockquote().run()
    case 'ul': return chain.toggleBulletList().run()
    case 'ol': return chain.toggleOrderedList().run()
    case 'task': return chain.toggleTaskList().run()
    case 'code': return chain.toggleCode().run()
    case 'codeblock': return chain.toggleCodeBlock().run()
    case 'table': return chain.insertTable({rows:3,cols:3,withHeaderRow:true}).run()
    case 'divider': return chain.setHorizontalRule().run()
    case 'row-before': return chain.addRowBefore().run()
    case 'row-after': return chain.addRowAfter().run()
    case 'col-before': return chain.addColumnBefore().run()
    case 'col-after': return chain.addColumnAfter().run()
    case 'row-delete': return chain.deleteRow().run()
    case 'col-delete': return chain.deleteColumn().run()
    case 'link': {
      const current=e.getAttributes('link').href || ''
      const value=window.prompt(props.t('Link'),current)
      if(value===null)return
      if(!value.trim())return chain.extendMarkRange('link').unsetLink().run()
      const href=value.trim()
      if(!allowedLink(href)) return
      if(e.state.selection.empty && !e.isActive('link')){
        return chain.insertContent({type:'text',text:href,marks:[{type:'link',attrs:{href}}]}).run()
      }
      return chain.extendMarkRange('link').setLink({href}).run()
    }
  }
}
function isActive(kind:string){
  void transaction.value
  const names:Record<string,string>={bold:'bold',italic:'italic',strike:'strike',heading:'heading',quote:'blockquote',
    ul:'bulletList',ol:'orderedList',task:'taskList',code:'code',codeblock:'codeBlock',link:'link',table:'table'}
  return !!editor.value && !!names[kind] && editor.value.isActive(names[kind])
}
function dictate(text:string){
  const instance=editor.value
  if(!instance || !valid || !props.active || !instance.isEditable || !text.trim())return
  const {from,to}=instance.state.selection
  const before=instance.state.doc.textBetween(Math.max(0,from-1),from)
  const after=instance.state.doc.textBetween(to,Math.min(instance.state.doc.content.size,to+1))
  const value=(before&&!/\s$/.test(before)?' ':'')+text+(after&&!/^\s/.test(after)?' ':'')
  instance.chain().focus(undefined,{scrollIntoView:false}).insertContent({type:'text',text:value}).run()
}
function key(event:KeyboardEvent){
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
    event.preventDefault();emit('save')
  }
}
function jumpToHeading(position:number){
  const instance=editor.value
  if(!instance || instance.state.doc.nodeAt(position)?.type.name !== 'heading')return
  instance.commands.setTextSelection(position+1)
  instance.commands.focus(undefined,{scrollIntoView:false})
  const element=instance.view.nodeDOM(position)
  if(element instanceof HTMLElement)element.scrollIntoView?.({block:'start',behavior:'smooth'})
}
function fontValue(attr:'fontFamily'|'fontSize'){void transaction.value;return editor.value?.getAttributes('textStyle')[attr]??''}
function setFont(value:string){if(!valid||!props.active||!editor.value?.isEditable)return;if(FONTS.includes(value as typeof FONTS[number])||!value)editor.value?.chain().focus().setMark('textStyle',{fontFamily:value||null}).run()}
function setSize(value:string){if(!valid||!props.active||!editor.value?.isEditable)return;if(SIZES.includes(value)||!value)editor.value?.chain().focus().setMark('textStyle',{fontSize:value||null}).run()}
async function insertImage(file:File){
  const instance=editor.value;if(!instance||!valid||!props.active||!instance.isEditable)return
  try{
    const src=await encodeRaster(file)
    if(instance.isDestroyed||!valid||!props.active||!instance.isEditable)return
    let count=0;instance.state.doc.descendants(n=>{if(n.type.name==='image')count++})
    if(count>=2)throw Error('A note can contain up to two images.')
    instance.chain().focus().insertContent({type:'image',attrs:{src,alt:file.name.slice(0,500)}}).run()
  }catch(error){emit('error',props.t(error instanceof Error?error.message:'Unable to insert image.'))}
}
function isReady(){void transaction.value;return valid&&!!editor.value}
function exportHTML(){return valid?editor.value?.getHTML()??'':''}
defineExpose({editor,focus,format,isActive,dictate,jumpToHeading,fontValue,setFont,setSize,insertImage,exportHTML,isReady})
</script>
<template>
  <EditorContent v-if="editor" :editor="editor" class="document-paper" @keydown="key" />
</template>
