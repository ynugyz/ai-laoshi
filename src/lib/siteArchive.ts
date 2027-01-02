import {buildNotebookBackup,verifyNotebookBackup} from './notebookBackup.ts'
import {photoUrl,photoBytes} from './photoStore.ts'
import {readHomeroom} from './homeroom.ts'
import {validProfile} from './studyProfile.ts'
import {allowedSetting} from './preferences.ts'
import {containsCredential} from './modelLocal.ts'
import {validatePack} from './ptpack.ts'
import type {NotebookSnapshot} from './db.ts'

const format='ai-laoshi-site'
export const maxArchiveBytes=128*1024*1024
const unsafeName=/^(?:__proto__|prototype|constructor|credential[s]?|password|authorization|access[_-]?token|api[_-]?key|token|secret|cookie|model[_-]?key)$/i
const secret=/(?:\b(?:sk-|ghp_|github_pat_)[\w-]{8,}|Bearer\s+\S+|(?:api[_-]?key|password|credential|token)\s*["']?\s*[:=]\s*["']?\S{4,})/i
function safe(value:string){return !secret.test(value)&&!containsCredential(value)}
function requireValid(ok:unknown):asserts ok{
  if(!ok)throw Error('整站存档格式、版本或校验信息不正确。未覆盖本机数据。')
}
export function settingsSnapshot(storage:Storage){
  const out:Record<string,string>={}
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i)!
    if(allowedSetting(key))out[key]=storage.getItem(key)!
  }
  return out
}
export function replaceSettings(storage:Storage,values:Record<string,string>){
  for(const key of Object.keys(settingsSnapshot(storage)))storage.removeItem(key)
  for(const [key,value] of Object.entries(values)){
    requireValid(allowedSetting(key))
    storage.setItem(key,value)
  }
}
function clean<T>(input:T):T{
  return JSON.parse(JSON.stringify(input,(k,v)=>{
    if(unsafeName.test(k))return undefined
    if(typeof v==='string'&&!safe(v))return '[已移除敏感信息]'
    return v
  }))
}

// The archive contains only learning data. Credentials, permission grants, arbitrary
// browser keys and cache entries never enter the format.
export function exportSite(books:NotebookSnapshot[],active:string,storage:Storage){
  const settings=Object.fromEntries(Object.entries(settingsSnapshot(storage)).filter(([k,v])=>safe(k)&&safe(v)))
  const body={format,version:1,active,created:Date.now(),settings,
    books:books.map(({notebook,workspace,docs,chunks,ink,photos})=>({
      backup:buildNotebookBackup(clean({notebook,workspace,docs,chunks,ink})),
      images:(photos??[]).map(row=>({key:row.key,urls:row.value.map(photoUrl)}))
    }))}
  const raw=JSON.stringify(body)
  if(containsCredential(raw))throw Error('检测到密钥，已停止导出。')
  requireValid(new TextEncoder().encode(raw).length<=maxArchiveBytes)
  parseSite(raw)
  return raw
}
function validSetting(key:string,raw:string){
  if(!allowedSetting(key)||typeof raw!=='string'||raw.length>100000||!safe(key)||!safe(raw))return false
  if(key==='xunye:note-editor')return ['live','plain'].includes(raw)
  if(key==='xunye-theme')return ['light','dark'].includes(raw)
  if(key==='xunye:view:v1')return ['coach','bench'].includes(raw)
  if(key==='xunye:ink-pen-only')return ['0','1'].includes(raw)
  const data=JSON.parse(raw)
  const field=key.split(':')[2]
  if(key==='pagetrace:optional-tools')return Array.isArray(data)&&data.every(s=>typeof s==='string')
  if(key==='xunye:settings:v1'||key==='xunye:coach-desk:v1')return !!data&&typeof data==='object'&&!Array.isArray(data)
  switch(field){
    case 'tour':case 'intro':case 'due':case 'chapter':return typeof data==='boolean'
    case 'toc':return Array.isArray(data)&&data.every(Number.isInteger)
    case 'sort':return ['default','name','length'].includes(data)
    case 'left':return ['notes','source'].includes(data)
    case 'split':return data===null||(['book','tab','previous'].every(k=>typeof data?.[k]==='string')&&(data.reader===undefined||typeof data.reader==='string'))
    case 'queue':return Array.isArray(data)&&data.every(x=>typeof x==='string'||Number.isInteger(x))
    case 'choice':case 'filters':return !!data&&typeof data==='object'&&!Array.isArray(data)&&Object.values(data).every(v=>typeof v==='string')
    default:return false
  }
}
function safeId(id:unknown){return typeof id==='string'&&id.length>0&&id.length<180&&!unsafeName.test(id)}
export function parseSite(raw:string){
  requireValid(typeof raw==='string'&&raw.length<=maxArchiveBytes)
  const data=JSON.parse(raw,(k,v)=>{
    requireValid(!unsafeName.test(k)&& (typeof v!=='string'||safe(v)))
    return v
  })
  requireValid(data?.format===format&&data.version===1&&Number.isSafeInteger(data.created)&&
    Object.keys(data).every(k=>['format','version','created','active','settings','books'].includes(k))&&
    data.settings&&typeof data.settings==='object'&&!Array.isArray(data.settings)&&
    Array.isArray(data.books)&&data.books.length>0&&data.books.length<=500)
  const settings:Record<string,string>=data.settings
  for(const [k,v] of Object.entries(settings))requireValid(validSetting(k,v))
  const ids=new Set<string>()
  const books:NotebookSnapshot[]=data.books.map((item:unknown)=>{
    const {backup,images}=item as {backup:unknown;images:{key:string;urls:string[]}[]}
    requireValid(Array.isArray(images))
    const photos=images.map(row=>{
      requireValid(typeof row.key==='string'&&row.key.startsWith('photo:')&&Array.isArray(row.urls)&&row.urls.length<=2)
      return {key:row.key,value:row.urls.map(url=>{
        const bytes=photoBytes(url)
        requireValid(bytes&&new Uint8Array(bytes)[0]===255&&new Uint8Array(bytes)[1]===216)
        return {type:'image/jpeg' as const,bytes}
      })}
    })
    const checked=verifyNotebookBackup(backup)
    requireValid(checked.ok&&checked.backup&&!checked.warnings.length)
    const {notebook,workspace,docs,chunks,ink}=checked.backup.payload
    requireValid(safeId(notebook.id)&&!ids.has(notebook.id)&&typeof notebook.isDefault==='boolean')
    ids.add(notebook.id)
    requireValid(Array.isArray(workspace.tabs)&&workspace.tabs.some(t=>t.id===workspace.activeTabId)&&
      workspace.layout&&workspace.panels&&workspace.tabStates&&Array.isArray(workspace.checkedDocIds)&&
      workspace.notes.every(n=>safeId(n.id))&&docs.every(d=>safeId(d.id)&&typeof d.readerText==='string')&&
      chunks.every(c=>safeId(c.id)&&typeof c.text==='string'))
    if(workspace.learn?.homeroom!==undefined){
      const state=readHomeroom(workspace.learn.homeroom)
      requireValid(state)
      workspace.learn.homeroom=state
    }
    if(workspace.learn?.profile)requireValid(validProfile(workspace.learn.profile))
    if(workspace.study?.pack?.ptpack)validatePack(workspace.study.pack.ptpack)
    return {notebook,workspace,docs,chunks,ink,photos,cacheKeys:[]}
  })
  requireValid(ids.has(data.active)&&ids.has('nb-default'))
  return {books,settings,active:data.active as string,created:data.created as number}
}
