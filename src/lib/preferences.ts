import {useCallback, useSyncExternalStore} from 'react'

const prefix='ai-laoshi:v2:'
export const settingsKeys=['xunye:settings:v1','xunye:note-editor','xunye-theme','xunye:coach-desk:v1','xunye:view:v1','xunye:ink-pen-only','pagetrace:optional-tools']
const kinds=['intro','tour','filters','sort','toc','choice','left','split','due','queue','chapter']
export type Preference='intro'|'tour'|'filters'|'sort'|'toc'|'choice'|'left'|'split'|'due'|'queue'|'chapter'
export function prefKey(kind:Preference,scope=''){return prefix+kind+':'+encodeURIComponent(scope)}
export function allowedSetting(key:string){
  return settingsKeys.includes(key)||kinds.some(kind=>key.startsWith(prefix+kind+':'))
}
export function readPref<T>(key:string,fallback:T):T{
  try {const raw=localStorage.getItem(key);return raw===null?fallback:JSON.parse(raw)}catch{return fallback}
}
export function savePref<T>(key:string,value:T){
  try {
    if(value===undefined)localStorage.removeItem(key)
    else localStorage.setItem(key,JSON.stringify(value))
    window.dispatchEvent(new Event('local-preference'))
    return true
  }catch{return false}
}
function subscribe(fn:()=>void){
  window.addEventListener('storage',fn)
  window.addEventListener('local-preference',fn)
  return ()=>{window.removeEventListener('storage',fn);window.removeEventListener('local-preference',fn)}
}
export function usePreference<T>(kind:Preference,scope:string,fallback:T){
  const key=prefKey(kind,scope)
  const raw=useSyncExternalStore(subscribe,()=>{try{return localStorage.getItem(key)}catch{return null}})
  const update=useCallback((value:T)=>savePref(key,value),[key])
  let value=fallback
  if(raw!==null)try{value=JSON.parse(raw)}catch{/* retain default */}
  return [value,update] as const
}
