import { shallowRef } from 'vue'

export type AiConfig = {csrf:string;provider:string;baseUrl:string;model:string;hasKey:boolean;providers:{id:string;name:string}[]}
export const aiConfig = shallowRef<AiConfig>()
let version = 0
export function updateAi(config?:AiConfig) {
  version++
  aiConfig.value=config
}
let pending:Promise<void>|undefined
export function loadAi() {
  return pending ??= readSettings().finally(()=>{pending=undefined})
}
async function readSettings() {
  const id=++version
  try {
    const response=await fetch('/finance-analysis.php',{cache:'no-store',redirect:'error',headers:{Accept:'application/json'}})
    if(!response.ok)throw Error()
    const data=await response.json()
    if(!data.csrf || typeof data.model!=='string' || typeof data.baseUrl!=='string' || typeof data.provider!=='string' || !Array.isArray(data.providers))throw Error()
    const prior=aiConfig.value
    if(id===version && (prior?.model!==data.model || prior?.provider!==data.provider || prior?.hasKey!==data.hasKey || prior?.baseUrl!==data.baseUrl || prior?.csrf!==data.csrf))aiConfig.value=data
  } catch {
    if(id===version)aiConfig.value=undefined
  }
}
