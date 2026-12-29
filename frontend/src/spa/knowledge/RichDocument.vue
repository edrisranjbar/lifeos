<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Editor, EditorContent } from '@tiptap/vue-3'
import type { Editor as CoreEditor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import { noteDirection } from './markdown'

const props = defineProps<{body:string; label:string; active:boolean; t:(key:string)=>string}>()
type OutlineEntry = {position:number; level:number; label:string}
const emit = defineEmits<{change:[markdown:string]; text:[plain:string]; outline:[headings:OutlineEntry[]]; save:[]; error:[message:string]}>()
const editor = shallowRef<Editor>()
const transaction = ref(0)
let lastSource = props.body
let adopting = false

// Legacy Markdown treats raw HTML as literal text. Keep that contract;
// code fences and inline code already preserve literal text.
function safeMarkdownSource(source:string) {
  const tokens = /(^[ \t]*\x60{3,}[\s\S]*?^[ \t]*\x60{3,}[^\n]*$)|(\x60+[^\x60\n]*?\x60+)|(<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*?)?\s*\/?>|<!--[\s\S]*?-->)/gm
  return source.replace(tokens, (full, fence, inline, tag) =>
    fence || inline || !tag ? full : tag.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'))
}
function allowedLink(url:string) {
  try { const parsed = new URL(url); return parsed.protocol === 'https:' || parsed.protocol === 'http:' }
  catch { return false }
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
function adopt(source:string) {
  const instance = editor.value
  if (!instance || source === lastSource) return
  adopting = true
  try {
    instance.commands.setContent(safeMarkdownSource(source), {contentType:'markdown',emitUpdate:false})
    lastSource = source
    syncText(instance)
  } finally { adopting = false }
}
onMounted(() => {
  try {
    const instance = new Editor({
      extensions:[StarterKit.configure({
        link:{openOnClick:false,autolink:false,linkOnPaste:true,
          isAllowedUri:(url,ctx)=>ctx.defaultValidate(url) && allowedLink(url)},
        underline:false,
      }), Markdown.configure({markedOptions:{gfm:true,breaks:true}}),
        TaskList, TaskItem.configure({nested:true}), TableKit.configure({table:{resizable:false}})],
      content:safeMarkdownSource(props.body),contentType:'markdown',
      editable:props.active,
      editorProps:{
        attributes:{id:'notepadInput',role:'textbox','aria-multiline':'true','aria-label':props.label,
          spellcheck:'true',dir:noteDirection(props.body)},
      },
      onTransaction:()=>{transaction.value++},
      onUpdate:({editor:current})=>{
        if(adopting || !props.active) return
        const markdown = current.getMarkdown()
        // Never normalize a stored source merely by opening it.
        if(markdown !== lastSource){lastSource = markdown; emit('change',markdown)}
        syncText(current)
      },
      onBlur:()=>emit('save'),
    })
    editor.value = instance
    syncText(instance)
  } catch {
    emit('error',props.t('Unable to load workspace data.'))
  }
})
watch(()=>props.body,adopt)
watch(()=>props.active,value=>editor.value?.setEditable(value,false))
watch(()=>props.label,value=>{
  if(editor.value)editor.value.view.dom.setAttribute('aria-label',value)
})
watch(()=>props.body,source=>{
  const instance=editor.value
  if(instance)instance.view.dom.dir=noteDirection(source)
})
onBeforeUnmount(()=>editor.value?.destroy())
function focus(){editor.value?.commands.focus(undefined,{scrollIntoView:false})}
function format(kind:string){
  const e=editor.value
  if(!e || !props.active) return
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
  if(!instance || !props.active || !text.trim())return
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
defineExpose({editor,focus,format,isActive,dictate,jumpToHeading})
</script>
<template>
  <EditorContent v-if="editor" :editor="editor" class="document-paper" @keydown="key" />
</template>
