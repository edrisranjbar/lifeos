export type Digest = {summary:string;count:number;total:number;model:string;createdAt:number}
export type Message = {id?:string;fromName:string;fromEmail:string;subject:string;snippet:string;unread:boolean;receivedAt:number;link?:string}
export type SummaryBlock = {kind:'heading'|'lead'|'paragraph';text:string} | {kind:'list';items:string[]}
export function summaryBlocks(text:string):SummaryBlock[] {
  const blocks:SummaryBlock[]=[]
  let list:string[]|undefined
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim().replace(/\*\*/g,'')
    if(!line){list=undefined;continue}
    if(line.startsWith('#')){list=undefined;blocks.push({kind:'heading',text:line.replace(/^#+\s*/,'')});continue}
    if(/^[-*•]\s+/.test(line)){
      if(!list){list=[];blocks.push({kind:'list',items:list})}
      list.push(line.replace(/^[-*•]\s+/,''))
      continue
    }
    list=undefined;blocks.push({kind:blocks.length?'paragraph':'lead',text:line})
  }
  return blocks
}
export function mailboxLink(link:unknown){
  if(typeof link!=='string')return undefined
  try{
    const url=new URL(link)
    return url.protocol==='https:'&&!url.username&&!url.password?url.href:undefined
  }catch{return undefined}
}
