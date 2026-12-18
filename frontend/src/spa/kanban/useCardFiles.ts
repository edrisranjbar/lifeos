import { ref } from 'vue'
import type { CardTarget } from './model'
import type { Translator } from './card-utils'

interface FileAttachment { id: string; name: string; size: number }
interface AttachmentPayload { error?: string; csrf?: string; attachments?: FileAttachment[]; attachment?: FileAttachment; maxSize?: number }

export const attachmentSize = (bytes: number) => bytes >= 1048576
  ? (bytes / 1048576).toFixed(1)+' MB' : Math.max(1,Math.round(bytes / 1024))+' KB'
const url = '/attachments.php'
const owns = (file: unknown): file is FileAttachment => !!file && typeof file === 'object' &&
  typeof (file as FileAttachment).id === 'string' && typeof (file as FileAttachment).name === 'string' && Number.isFinite((file as FileAttachment).size)

export function useCardFiles(getTarget: () => CardTarget|null, t: Translator) {
  const files = ref<FileAttachment[]>([])
  const maxSize = ref(8 * 1048576)
  const error = ref('')
  const uploading = ref(false)
  const progress = ref(0)
  const status = ref('')
  const uploadFailed = ref(false)
  const removals = ref(new Set<string>())
  let sequence = 0
  let writeVersion = 0

  async function json(response: Response, message: string): Promise<AttachmentPayload> {
    if (!response.headers.get('Content-Type')?.includes('application/json')) throw new Error(t(message))
    const body = await response.json() as AttachmentPayload
    if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : t(message))
    return body
  }
  async function csrf() {
    const response = await fetch('/state.php',{headers:{Accept:'application/json'},cache:'no-store',redirect:'error'})
    const token = (await json(response,'Please sign in again and reload the page.')).csrf
    if (!token) throw new Error(t('Please sign in again and reload the page.'))
    return token
  }
  async function load() {
    const target = getTarget()
    if (!target) return
    const loadId = ++sequence
    const initialWriteVersion = writeVersion
    error.value = ''
    try {
      const query = new URLSearchParams({board:target.boardId,card:target.cardId})
      const response = await fetch(url+'?'+query,{headers:{Accept:'application/json'},cache:'no-store',redirect:'error'})
      const result = await json(response,'Unable to load attachments.')
      if (loadId !== sequence || writeVersion !== initialWriteVersion) return
      files.value = Array.isArray(result.attachments) ? result.attachments.filter(owns) : []
      if (result.maxSize && Number.isFinite(result.maxSize) && result.maxSize > 0) maxSize.value = result.maxSize
    } catch (cause) {
      if (loadId === sequence) error.value = cause instanceof Error ? cause.message : t('Unable to load attachments.')
    }
  }
  async function remove(file: FileAttachment) {
    if (removals.value.has(file.id) || !confirm(t('Remove attachment "{value0}"?',{value0:file.name}))) return
    removals.value.add(file.id)
    error.value = ''
    try {
      const response = await fetch(url+'?id='+encodeURIComponent(file.id),{
        method:'DELETE',headers:{Accept:'application/json','X-CSRF-Token':await csrf()},redirect:'error',
      })
      await json(response,'Unable to remove attachment.')
      writeVersion++
      files.value = files.value.filter(current => current.id !== file.id)
    } catch (cause) { error.value = cause instanceof Error ? cause.message : t('Unable to remove attachment.') }
    finally { removals.value.delete(file.id) }
  }
  function send(file: File, card: CardTarget, token: string) {
    return new Promise<FileAttachment>((resolve,reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST',url)
      xhr.setRequestHeader('Accept','application/json')
      xhr.setRequestHeader('X-CSRF-Token',token)
      xhr.timeout = 120000
      xhr.upload.onprogress = e => { if (e.lengthComputable) progress.value = Math.round(e.loaded / e.total * 100) }
      xhr.onload = () => {
        try {
          if (!xhr.getResponseHeader('Content-Type')?.includes('application/json')) throw new Error(t('Attachment service is unavailable. Reload the page and try again.'))
          const data = JSON.parse(xhr.responseText) as AttachmentPayload
          if (xhr.status < 200 || xhr.status >= 300 || !owns(data.attachment)) throw new Error(typeof data.error === 'string' ? data.error : t('Upload failed.'))
          resolve(data.attachment)
        } catch (cause) { reject(cause) }
      }
      xhr.onerror = () => reject(new Error(t('Connection lost. Please try again.')))
      xhr.ontimeout = () => reject(new Error(t('Upload timed out. Please try again.')))
      const form = new FormData()
      form.append('board', card.boardId)
      form.append('card', card.cardId)
      form.append('file', file)
      xhr.send(form)
    })
  }
  async function upload(selection: FileList|File[]) {
    if (!selection.length || uploading.value) return
    const target = getTarget()
    if (!target) return
    const uploaded = []
    const failures = []
    uploading.value = true
    uploadFailed.value = false
    try {
      const token = await csrf()
      for (const file of selection) {
        if (file.size > maxSize.value) { failures.push(file.name+': '+t('File is too large.')); continue }
        status.value = t('Uploading {value0}…',{value0:file.name})
        progress.value = 0
        try {
          const result = await send(file,target,token)
          writeVersion++
          files.value = [...files.value.filter(previous => previous.id !== result.id),result]
          uploaded.push(result)
        } catch (cause) { failures.push(file.name+': '+ (cause instanceof Error ? cause.message : t('Upload failed.'))) }
      }
      status.value = [t(uploaded.length === 1 ? '{value0} file attached.' : '{value0} files attached.',{value0:uploaded.length}),...failures].join('\n')
      uploadFailed.value = failures.length > 0
    } catch (cause) { status.value = cause instanceof Error ? cause.message : t('Upload failed.'); uploadFailed.value = true }
    finally { uploading.value = false }
  }
  return {files,maxSize,error,status,progress,uploading,uploadFailed,removals,load,remove,upload}
}
